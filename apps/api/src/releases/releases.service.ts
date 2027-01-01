import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReleaseManifest } from './release-manifest.interface';
import {
  DEFAULT_FLAVOR,
  RELEASE_FLAVORS,
  ReleaseFlavor,
  flavorApkAssetName,
  normalizeFlavor,
} from './release-flavor';

export type LatestReleaseResponse = ReleaseManifest;

@Injectable()
export class ReleasesService {
  private readonly logger = new Logger(ReleasesService.name);
  // Latest release per app flavor, so one flavor's release never serves another.
  private readonly latestCache = new Map<
    ReleaseFlavor,
    { manifest: ReleaseManifest; expiry: number }
  >();
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes cache

  constructor(private readonly prisma: PrismaService) { }

  /**
   * Compares two semantic version strings (e.g. "1.1.0" vs "1.0.0").
   * Returns:
   *  1 if v1 > v2
   * -1 if v1 < v2
   *  0 if v1 === v2
   */
  compareSemver(v1: string, v2: string): number {
    const clean = (v: string) =>
      v
        .split('+')[0]
        .split('-')[0]
        .replace(/[^0-9.]/g, '');

    const p1 = clean(v1)
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
    const p2 = clean(v2)
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

    const maxLen = Math.max(p1.length, p2.length);
    for (let i = 0; i < maxLen; i++) {
      const num1 = p1[i] ?? 0;
      const num2 = p2[i] ?? 0;
      if (num1 > num2) return 1;
      if (num1 < num2) return -1;
    }
    return 0;
  }

  private getCached(flavor: ReleaseFlavor): ReleaseManifest | null {
    const hit = this.latestCache.get(flavor);
    return hit && Date.now() < hit.expiry ? hit.manifest : null;
  }

  private setCached(flavor: ReleaseFlavor, manifest: ReleaseManifest) {
    this.latestCache.set(flavor, {
      manifest,
      expiry: Date.now() + this.CACHE_TTL_MS,
    });
  }

  /** The shared local download endpoint serves the requested flavor's APK. */
  private withFlavorDownloadUrl(
    apkUrl: string,
    flavor: ReleaseFlavor,
  ): string {
    if (flavor !== DEFAULT_FLAVOR && apkUrl === '/v1/releases/download') {
      return `/v1/releases/download?flavor=${flavor}`;
    }
    return apkUrl;
  }

  /**
   * Syncs the latest published release directly from GitHub Releases API.
   * Upserts one row per flavor whose APK asset is attached to the release
   * (app-release.apk = full, grs-<flavor>.apk = per-level apps) and returns the
   * "full" manifest, which is what older clients and callers expect.
   */
  async syncFromGitHub(): Promise<ReleaseManifest | null> {
    const repo = process.env.GITHUB_REPO || process.env.GITHUB_REPOSITORY;

    if (!repo) {
      this.logger.log(
        'GITHUB_REPO not configured, skipping GitHub release sync.',
      );
      return null;
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'GRS-Backend-Updater',
      };
      if (process.env.GITHUB_TOKEN) {
        headers['Authorization'] = `token ${process.env.GITHUB_TOKEN}`;
      }

      const res = await fetch(
        `https://api.github.com/repos/${repo}/releases/latest`,
        { headers },
      );

      if (!res.ok) {
        this.logger.warn(
          `GitHub releases API returned ${res.status}: ${res.statusText}`,
        );
        return null;
      }

      const data = await res.json();
      if (!data || !data.tag_name) return null;

      const tag = String(data.tag_name);
      const version = tag.replace(/^v/, '');
      const assets = Array.isArray(data.assets) ? data.assets : [];

      let manifestData: Partial<ReleaseManifest> & {
        flavors?: Record<string, { sha256?: string; fileSize?: number }>;
      } = {};

      // Check if manifest.json asset is attached
      const manifestAsset = assets.find((a: any) => a.name === 'manifest.json');
      if (manifestAsset && manifestAsset.browser_download_url) {
        try {
          const mRes = await fetch(manifestAsset.browser_download_url);
          if (mRes.ok) {
            manifestData = (await mRes.json()) as typeof manifestData;
          }
        } catch (mErr) {
          this.logger.warn(`Failed to parse manifest.json asset: ${mErr}`);
        }
      }

      // checksum.txt lines look like "<sha256>  <file name>"
      const checksumsByFile = new Map<string, string>();
      let firstChecksum = '';
      const checksumAsset = assets.find((a: any) => a.name === 'checksum.txt');
      if (checksumAsset && checksumAsset.browser_download_url) {
        try {
          const cRes = await fetch(checksumAsset.browser_download_url);
          if (cRes.ok) {
            for (const line of (await cRes.text()).split(/\r?\n/)) {
              const m = line.match(/([a-f0-9]{64})\s+\*?(\S+)?/i);
              if (!m) continue;
              if (!firstChecksum) firstChecksum = m[1];
              if (m[2]) checksumsByFile.set(m[2], m[1]);
            }
          }
        } catch (_) { }
      }

      const releaseNotes =
        manifestData.releaseNotes ||
        data.body ||
        `Release ${tag} from GitHub Releases`;
      const releasedAt = manifestData.releasedAt
        ? new Date(manifestData.releasedAt)
        : data.published_at
          ? new Date(data.published_at)
          : new Date();
      const buildNumber = manifestData.buildNumber || 2;
      const mandatory = manifestData.mandatory ?? false;

      let fullManifest: ReleaseManifest | null = null;

      for (const flavor of RELEASE_FLAVORS) {
        const assetName = flavorApkAssetName(flavor);
        const isFull = flavor === DEFAULT_FLAVOR;
        let apkAsset = assets.find((a: any) => a.name === assetName);
        if (!apkAsset && isFull) {
          // Legacy releases: any .apk that is not a per-flavor build
          apkAsset = assets.find(
            (a: any) =>
              String(a.name || '').endsWith('.apk') &&
              !String(a.name).startsWith('grs-'),
          );
        }
        // Only "full" has a fallback URL; per-level apps need a real asset.
        if (!apkAsset && !isFull) continue;

        const apkUrl =
          (isFull ? manifestData.apkUrl : undefined) ||
          apkAsset?.browser_download_url ||
          `https://github.com/${repo}/releases/download/${tag}/${assetName}`;

        let checksum = isFull
          ? manifestData.checksum || manifestData.sha256 || ''
          : manifestData.flavors?.[flavor]?.sha256 || '';
        if (!checksum && apkAsset?.digest?.startsWith('sha256:')) {
          checksum = apkAsset.digest.replace('sha256:', '');
        }
        if (!checksum) {
          checksum =
            checksumsByFile.get(assetName) ||
            (isFull ? firstChecksum : '') ||
            '';
        }
        // Never publish a release without a verified checksum.
        if (!/^[a-f0-9]{64}$/i.test(checksum)) {
          this.logger.warn(
            `Skipping ${flavor} release v${version}: no SHA-256 checksum found.`,
          );
          continue;
        }

        const fileSize =
          (isFull
            ? manifestData.fileSize
            : manifestData.flavors?.[flavor]?.fileSize) || apkAsset?.size;

        // Without a value in manifest.json, keep the minimum already in force.
        let minSupportedVersion = manifestData.minSupportedVersion;
        if (!minSupportedVersion) {
          try {
            const previous = await this.prisma.appRelease.findFirst({
              where: { flavor },
              orderBy: { releasedAt: 'desc' },
              select: { minSupportedVersion: true },
            });
            minSupportedVersion = previous?.minSupportedVersion;
          } catch (dbErr) {
            this.logger.warn(
              `Could not read the current ${flavor} minimum version: ${dbErr}`,
            );
          }
        }
        minSupportedVersion ||= '1.0.0';

        const manifest: ReleaseManifest = {
          version,
          buildNumber,
          minSupportedVersion,
          apkUrl,
          sha256: checksum,
          checksum,
          fileSize,
          releaseNotes,
          releasedAt,
          mandatory,
        };

        try {
          await this.prisma.appRelease.upsert({
            where: { version_flavor: { version, flavor } },
            update: {
              minSupportedVersion,
              apkUrl,
              checksum,
              releaseNotes,
              mandatory,
              releasedAt,
            },
            create: {
              version,
              flavor,
              minSupportedVersion,
              apkUrl,
              checksum,
              releaseNotes,
              mandatory,
              releasedAt,
            },
          });
          this.logger.log(
            `Synced ${flavor} release v${version} into database.`,
          );
        } catch (dbErr) {
          this.logger.warn(
            `Could not persist synced ${flavor} release to DB: ${dbErr}`,
          );
        }

        this.setCached(flavor, manifest);
        if (isFull) fullManifest = manifest;
      }

      return fullManifest;
    } catch (err) {
      this.logger.warn(`GitHub Releases auto-sync error: ${err}`);
      return null;
    }
  }

  private withUpdateInfo(
    latest: ReleaseManifest,
    currentVersion?: string,
  ): ReleaseManifest {
    if (!currentVersion) return latest;
    const cmp = this.compareSemver(latest.version, currentVersion);
    return {
      ...latest,
      isUpdateAvailable: cmp > 0,
      isLatest: cmp <= 0,
      currentVersion,
      message:
        cmp > 0
          ? `Update v${latest.version} is available.`
          : 'You are already up to date.',
    };
  }

  /**
   * Retrieves the authoritative latest release manifest for one app flavor
   * (default "full", i.e. the original all-in-one app).
   * If [currentVersion] is supplied, evaluates if client is already up-to-date.
   */
  async getLatestRelease(
    currentVersion?: string,
    flavorInput?: string,
  ): Promise<ReleaseManifest> {
    const flavor = normalizeFlavor(flavorInput);

    // 1. Check in-memory cache first to avoid database or network pressure
    const cached = this.getCached(flavor);
    if (cached) return this.withUpdateInfo(cached, currentVersion);

    // 2. Check if DB has a release
    let dbRelease: any = null;
    try {
      dbRelease = await this.prisma.appRelease.findFirst({
        where: { flavor },
        orderBy: { releasedAt: 'desc' },
      });
    } catch (e) {
      this.logger.warn(`Error querying database for app release: ${e}`);
    }

    let latestManifest: ReleaseManifest | null = null;

    if (dbRelease) {
      latestManifest = {
        version: dbRelease.version,
        buildNumber: 2,
        minSupportedVersion: dbRelease.minSupportedVersion,
        apkUrl: this.withFlavorDownloadUrl(dbRelease.apkUrl, flavor),
        sha256: dbRelease.checksum,
        checksum: dbRelease.checksum,
        releaseNotes: dbRelease.releaseNotes,
        releasedAt: dbRelease.releasedAt,
        mandatory: dbRelease.mandatory ?? false,
      };
      this.setCached(flavor, latestManifest);
    }

    // 3. Optional fallback to GitHub only when explicitly enabled and no DB release exists
    const shouldSyncGithub =
      process.env.ENABLE_GITHUB_SYNC === 'true' && !latestManifest;

    if (shouldSyncGithub) {
      await this.syncFromGitHub(); // fills the per-flavor cache
      const ghRelease = this.getCached(flavor);
      if (ghRelease) latestManifest = ghRelease;
    }

    // 4. If still no release found anywhere:
    if (!latestManifest) {
      if (currentVersion) {
        // If client reported its version, reassure client that it's up to date
        return {
          version: currentVersion,
          buildNumber: 1,
          minSupportedVersion: '1.0.0',
          apkUrl: '',
          sha256: '',
          checksum: '',
          releaseNotes: 'You are on the latest available version.',
          releasedAt: new Date(),
          mandatory: false,
          isUpdateAvailable: false,
          isLatest: true,
          message: 'You are already up to date.',
          currentVersion,
        };
      }

      throw new NotFoundException({
        code: 'RELEASE_NOT_FOUND',
        message: 'No published application releases found.',
      });
    }

    return this.withUpdateInfo(latestManifest, currentVersion);
  }

  /**
   * Dedicated update check comparing client version with latest release.
   */
  async checkUpdate(currentVersion?: string, flavor?: string) {
    const release = await this.getLatestRelease(currentVersion, flavor);
    const clientVer = currentVersion || release.version;
    const isUpdateAvailable =
      this.compareSemver(release.version, clientVer) > 0;

    return {
      isUpdateAvailable,
      isLatest: !isUpdateAvailable,
      currentVersion: clientVer,
      latestVersion: release.version,
      release,
      message: isUpdateAvailable
        ? `Update v${release.version} is available.`
        : 'You are already up to date.',
    };
  }

  async createRelease(data: {
    version: string;
    flavor?: string;
    minSupportedVersion: string;
    apkUrl: string;
    checksum?: string;
    sha256?: string;
    releaseNotes?: string;
    buildNumber?: number;
    fileSize?: number;
    mandatory?: boolean;
  }): Promise<ReleaseManifest> {
    const flavor = normalizeFlavor(data.flavor);
    const hash = (data.sha256 || data.checksum || '').trim().toLowerCase();
    if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
      throw new BadRequestException({
        code: 'INVALID_CHECKSUM',
        message:
          'A valid 64-character SHA-256 checksum is mandatory for release integrity.',
      });
    }

    const isOfficialUrl =
      data.apkUrl.startsWith(
        'https://github.com/Umesh080797668/GRS/releases/download/',
      ) ||
      data.apkUrl.startsWith('https://objects.githubusercontent.com/') ||
      data.apkUrl === '/v1/releases/download' ||
      data.apkUrl.startsWith('/v1/releases/download?');

    if (!isOfficialUrl) {
      throw new BadRequestException({
        code: 'UNTRUSTED_APK_HOST',
        message:
          'apkUrl must point to an official GitHub release under /Umesh080797668/GRS/releases/download/, objects.githubusercontent.com, or local download endpoint (/v1/releases/download).',
      });
    }

    // Invalidate this flavor's cached release so the new one is served immediately
    this.latestCache.delete(flavor);

    const created = await this.prisma.appRelease.create({
      data: {
        version: data.version,
        flavor,
        minSupportedVersion: data.minSupportedVersion,
        apkUrl: data.apkUrl,
        checksum: hash,
        releaseNotes: data.releaseNotes,
        mandatory: data.mandatory ?? false,
      },
    });

    return {
      version: created.version,
      buildNumber: data.buildNumber ?? 2,
      minSupportedVersion: created.minSupportedVersion,
      apkUrl: this.withFlavorDownloadUrl(created.apkUrl, flavor),
      sha256: created.checksum,
      checksum: created.checksum,
      fileSize: data.fileSize,
      releaseNotes: created.releaseNotes,
      releasedAt: created.releasedAt,
      mandatory: created.mandatory,
    };
  }
}
