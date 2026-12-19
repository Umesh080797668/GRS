import { BadRequestException } from '@nestjs/common';

/** Mobile app flavors. "full" is the original all-in-one app. */
export const RELEASE_FLAVORS = ['full', 'sda', 'dc', 'cdc', 'team'] as const;
export type ReleaseFlavor = (typeof RELEASE_FLAVORS)[number];
export const DEFAULT_FLAVOR: ReleaseFlavor = 'full';

/** Empty/missing flavor means the original all-in-one app (older clients). */
export function normalizeFlavor(raw?: string | null): ReleaseFlavor {
  const value = (raw ?? '').trim().toLowerCase();
  if (!value) return DEFAULT_FLAVOR;
  if ((RELEASE_FLAVORS as readonly string[]).includes(value)) {
    return value as ReleaseFlavor;
  }
  throw new BadRequestException({
    code: 'INVALID_FLAVOR',
    message: `Unknown app flavor. Allowed: ${RELEASE_FLAVORS.join(', ')}`,
  });
}

/** APK file name published to GitHub Releases for a flavor. */
export function flavorApkAssetName(flavor: ReleaseFlavor): string {
  return flavor === 'full' ? 'app-release.apk' : `grs-${flavor}.apk`;
}
