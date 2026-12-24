import {
  computeRate,
  pickLocalizedGeo,
  retryDelayMs,
  stableStringify,
  translateOrRaw,
} from './export-job.utils';
import { LookupTranslationMap } from './export-formatters';

describe('export-job.utils', () => {
  describe('computeRate', () => {
    it('returns 0 when nothing is assigned', () => {
      expect(computeRate(5, 0)).toBe(0);
      expect(computeRate(0, -3)).toBe(0);
    });
    it('rounds to one decimal place', () => {
      expect(computeRate(1, 3)).toBe(33.3);
      expect(computeRate(6, 10)).toBe(60);
      expect(computeRate(10, 10)).toBe(100);
    });
  });

  describe('pickLocalizedGeo', () => {
    const row = { nameEn: 'Colombo', nameSi: 'කොළඹ', nameTa: 'கொழும்பு' };
    it('picks the requested language', () => {
      expect(pickLocalizedGeo(row, 'en')).toBe('Colombo');
      expect(pickLocalizedGeo(row, 'si')).toBe('කොළඹ');
      expect(pickLocalizedGeo(row, 'ta')).toBe('கொழும்பு');
    });
    it('falls back to English when a translation is missing', () => {
      expect(pickLocalizedGeo({ nameEn: 'Galle', nameSi: null }, 'si')).toBe(
        'Galle',
      );
      expect(pickLocalizedGeo({ nameEn: 'Galle' }, 'ta')).toBe('Galle');
    });
    it('normalises to NFC', () => {
      const decomposed = 'Cafe\u0301';
      expect(pickLocalizedGeo({ nameEn: decomposed }, 'en')).toBe('Caf\u00e9');
    });
  });

  describe('translateOrRaw', () => {
    const map: LookupTranslationMap = new Map([
      ['education', new Map([['ol', { en: 'O/L', si: 'සා.පෙළ', ta: 'சா.த' }]])],
    ]);
    it('returns empty string for missing codes', () => {
      expect(translateOrRaw(map, 'education', null, 'en')).toBe('');
      expect(translateOrRaw(map, 'education', undefined, 'en')).toBe('');
    });
    it('translates known codes and passes unknown ones through', () => {
      expect(translateOrRaw(map, 'education', 'ol', 'si')).toBe('සා.පෙළ');
      expect(translateOrRaw(map, 'education', 'mystery', 'en')).toBe('mystery');
      expect(translateOrRaw(map, 'nope', 'ol', 'en')).toBe('ol');
    });
  });

  describe('retryDelayMs', () => {
    it('backs off 30s, 2m, 8m with jitter and caps at one hour', () => {
      const zero = () => 0;
      expect(retryDelayMs(1, zero)).toBe(30_000);
      expect(retryDelayMs(2, zero)).toBe(120_000);
      expect(retryDelayMs(3, zero)).toBe(480_000);
      expect(retryDelayMs(10, zero)).toBe(3_600_000);
      expect(retryDelayMs(1, () => 0.999)).toBeLessThan(30_000 + 5_000);
    });
  });

  describe('stableStringify', () => {
    it('is independent of key order', () => {
      expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(
        stableStringify({ a: [2, { c: 2, d: 1 }], b: 1 }),
      );
    });
    it('distinguishes different values', () => {
      expect(stableStringify({ a: 1 })).not.toBe(stableStringify({ a: 2 }));
    });
  });
});
