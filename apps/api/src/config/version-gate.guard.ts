import {
  Injectable,
  CanActivate,
  ExecutionContext,
  HttpException,
  Optional
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from './app-config.service';
import { JwtKeyService } from '../auth/jwt-keys.service';

@Injectable()
export class VersionGateGuard implements CanActivate {
  constructor(
    private readonly configService: AppConfigService,
    @Optional() private readonly jwtService?: JwtService,
    @Optional() private readonly keys?: JwtKeyService,
  ) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const path: string = request.path || request.url || '';

    // Exempt endpoints: /health, /v1/config, /v1/releases, Swagger/OpenAPI docs, and root
    const headers = request.headers || {};
    const clientVersion =
      headers['x-app-version'] || request.query?.app_version;

    // Check if authenticated caller is a mobile field user (team_member or cdc_secretary)
    let isMobileCaller = false;
    const authHeader = headers['authorization'];
    if (
      authHeader &&
      typeof authHeader === 'string' &&
      authHeader.startsWith('Bearer ')
    ) {
      // Only a token whose signature, algorithm and expiry verify may influence the
      // decision. An unverifiable token is treated like no token: it cannot reach any
      // data anyway (the auth guard rejects it), and it must never be trusted for a claim.
      const token = authHeader.substring(7).trim();
      let payload: { role?: string } | null = null;
      if (this.keys) {
        payload = this.keys.verifyToken<{ role?: string }>(token);
      } else if (this.jwtService && process.env.JWT_ACCESS_SECRET) {
        try {
          payload = this.jwtService.verify(token, {
            secret: process.env.JWT_ACCESS_SECRET,
            algorithms: ['HS256'],
          });
        } catch {
          payload = null;
        }
      }
      if (payload?.role === 'team_member' || payload?.role === 'cdc_secretary') {
        isMobileCaller = true;
      }
    }

    const isSyncEndpoint = path.startsWith('/v1/sync');

    // Only allow web client exemption if:
    // 1. Explicitly declares x-client-type === 'web'
    // 2. Caller is NOT a field mobile agent (team_member or cdc_secretary)
    // 3. Endpoint is NOT a mobile sync feed (/v1/sync)
    // 4. No clientVersion was provided (if clientVersion was sent, it must always be validated)
    const isExemptWebClient =
      headers['x-client-type'] === 'web' &&
      !isMobileCaller &&
      !isSyncEndpoint &&
      !clientVersion;

    // The minimum version is the mobile app's. The dashboard has its own version
    // header, so raising the minimum cannot lock web users out. Sync stays gated.
    const isDashboard =
      headers['x-client-type'] === 'web' &&
      !!headers['x-web-version'] &&
      !isSyncEndpoint &&
      !clientVersion;

    const isDocsEndpoint =
      process.env.NODE_ENV !== 'production' &&
      (path.startsWith('/api/docs') ||
        path.startsWith('/docs') ||
        path === '/swagger' ||
        path.startsWith('/swagger/'));

    if (
      path === '/' ||
      path === '/health' ||
      path.startsWith('/health/') ||
      path === '/metrics' ||
      path === '/.well-known/jwks.json' ||
      path.startsWith('/v1/config') ||
      path.startsWith('/v1/releases') ||
      isDocsEndpoint ||
      isExemptWebClient ||
      isDashboard
    ) {
      return true;
    }

    const config = await this.configService.getConfig();

    if (!clientVersion || typeof clientVersion !== 'string') {
      throw new HttpException(
        {
          statusCode: 426,
          error: 'UPGRADE_REQUIRED',
          code: 'UPGRADE_REQUIRED',
          message_key: 'error.upgrade_required',
          message:
            'App version header (X-App-Version) is required to access this service.',
          clientVersion: null,
          minSupportedVersion: config.minSupportedVersion,
          apkDownloadUrl: config.apkDownloadUrl,
          details: { min_version: config.minSupportedVersion },
        },
        426, // HTTP 426 Upgrade Required
      );
    }

    const comparison = this.configService.compareSemver(
      clientVersion,
      config.minSupportedVersion,
    );

    if (comparison < 0) {
      throw new HttpException(
        {
          statusCode: 426,
          error: 'UPGRADE_REQUIRED',
          code: 'UPGRADE_REQUIRED',
          message_key: 'error.upgrade_required',
          message:
            'Your app version is no longer supported. Please update to continue.',
          clientVersion,
          minSupportedVersion: config.minSupportedVersion,
          apkDownloadUrl: config.apkDownloadUrl,
          details: { min_version: config.minSupportedVersion },
        },
        426, // HTTP 426 Upgrade Required
      );
    }

    return true;
  }
}
