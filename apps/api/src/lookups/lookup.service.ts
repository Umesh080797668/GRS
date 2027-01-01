import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CANONICAL_LOOKUPS, LookupItem } from './lookup.data';
import * as crypto from 'crypto';
import { CacheService } from '../common/cache/cache.service';
import { CacheNamespaces } from '../common/cache/cache.policies';

export interface CategorizedLookups {
  version: string;
  count: number;
  categories: Record<string, LookupItem[]>;
}

@Injectable()
export class LookupService implements OnModuleInit {
  private cachedVersion: string = '';
  private readonly cache: CacheService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() cache?: CacheService,
  ) {
    this.cache = cache ?? CacheService.disabled();
  }

  async onModuleInit() {
    this.cachedVersion = this.computeStaticVersion(CANONICAL_LOOKUPS);
  }

  /**
   * Returns all active lookup values grouped by category.
   */
  async getCategorizedLookups(category?: string): Promise<CategorizedLookups> {
    // Served to every mobile client and web dashboard. A database failure falls back to the
    // canonical list, and that fallback is returned but never cached (it would pin stale data).
    let degraded = false;
    return this.cache.getOrLoad(
      CacheNamespaces.lookups,
      ['categorized', category ?? '*'],
      () => this.loadCategorizedLookups(category, () => (degraded = true)),
      { shouldCache: () => !degraded },
    );
  }

  private async loadCategorizedLookups(
    category: string | undefined,
    markDegraded: () => void,
  ): Promise<CategorizedLookups> {
    const where: any = { isActive: true };
    if (category) {
      where.category = category;
    }

    let items: LookupItem[];
    try {
      const dbItems = await this.prisma.lookupValue.findMany({
        where,
        orderBy: [{ category: 'asc' }, { sort: 'asc' }],
        select: {
          category: true,
          code: true,
          labelEn: true,
          labelSi: true,
          labelTa: true,
          sort: true,
          isActive: true,
        },
      });

      if (dbItems.length > 0) {
        items = dbItems;
      } else {
        items = CANONICAL_LOOKUPS.filter(
          (l) =>
            (category ? l.category === category : true) && (l.isActive ?? true),
        );
      }
    } catch {
      markDegraded();
      items = CANONICAL_LOOKUPS.filter(
        (l) =>
          (category ? l.category === category : true) && (l.isActive ?? true),
      );
    }

    const categories: Record<string, LookupItem[]> = {};
    for (const item of items) {
      if (!categories[item.category]) {
        categories[item.category] = [];
      }
      categories[item.category].push(item);
    }

    const version = this.computeStaticVersion(items);

    return {
      version,
      count: items.length,
      categories,
    };
  }

  /**
   * Returns a map of category -> Set of active codes from lookup_values table (falling back to CANONICAL_LOOKUPS if empty).
   */
  async getActiveLookupCodesByCategory(): Promise<Map<string, Set<string>>> {
    // Called on every sync push / import validation. The plain array is cached; the Map is rebuilt.
    let degraded = false;
    const items = await this.cache.getOrLoad(
      CacheNamespaces.lookups,
      ['active-codes'],
      () => this.loadActiveCodes(() => (degraded = true)),
      { shouldCache: () => !degraded },
    );
    const map = new Map<string, Set<string>>();
    for (const item of items) {
      let set = map.get(item.category);
      if (!set) {
        set = new Set<string>();
        map.set(item.category, set);
      }
      set.add(item.code);
    }
    return map;
  }

  /** Retired codes by `category:code`, so records collected before retirement still sync. */
  async getRetiredLookupCodes(): Promise<Map<string, Date>> {
    const rows = await this.prisma.lookupValue.findMany({
      where: { isActive: false, retiredAt: { not: null } },
      select: { category: true, code: true, retiredAt: true },
    });
    return new Map(rows.map((r) => [`${r.category}:${r.code}`, r.retiredAt!]));
  }

  private async loadActiveCodes(
    markDegraded: () => void,
  ): Promise<{ category: string; code: string }[]> {
    let items: { category: string; code: string }[];
    try {
      const dbItems = await this.prisma.lookupValue.findMany({
        where: { isActive: true },
        select: { category: true, code: true },
      });
      if (dbItems.length > 0) {
        items = dbItems;
      } else {
        items = CANONICAL_LOOKUPS.filter((l) => l.isActive ?? true).map(
          (l) => ({
            category: l.category,
            code: l.code,
          }),
        );
      }
    } catch {
      markDegraded();
      items = CANONICAL_LOOKUPS.filter((l) => l.isActive ?? true).map((l) => ({
        category: l.category,
        code: l.code,
      }));
    }
    return items;
  }

  /**
   * Returns current lookup version string and total lookup count.
   */
  async getVersion(): Promise<{ version: string; count: number }> {
    const result = await this.getCategorizedLookups();
    return {
      version: result.version,
      count: result.count,
    };
  }

  /**
   * Seeds database with canonical lookups if not present.
   */
  async seed(): Promise<number> {
    let seeded = 0;
    for (const item of CANONICAL_LOOKUPS) {
      await this.prisma.lookupValue.upsert({
        where: { code: item.code },
        update: {
          category: item.category,
          labelEn: item.labelEn,
          labelSi: item.labelSi,
          labelTa: item.labelTa,
          sort: item.sort,
          // isActive is left alone, so re-seeding keeps retired codes retired.
        },
        create: {
          category: item.category,
          code: item.code,
          labelEn: item.labelEn,
          labelSi: item.labelSi,
          labelTa: item.labelTa,
          sort: item.sort,
          isActive: item.isActive !== undefined ? item.isActive : true,
        },
      });
      seeded++;
    }
    return seeded;
  }

  private computeStaticVersion(items: LookupItem[]): string {
    const sorted = [...items].sort((a, b) => a.code.localeCompare(b.code));
    const fingerprint = sorted
      .map((i) => `${i.code}:${i.sort}:${i.labelEn}:${i.labelSi}:${i.labelTa}`)
      .join('|');
    return crypto
      .createHash('sha256')
      .update(fingerprint)
      .digest('hex')
      .slice(0, 16);
  }
}
