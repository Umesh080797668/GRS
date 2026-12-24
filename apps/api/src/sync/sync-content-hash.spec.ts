import { computeClientContentHash } from './sync-content-hash';
import { SyncService } from './sync.service';

const minimal = {
  householdId: 'h1',
  name: '  Nimal Perera ',
  age: 34,
  gender: 'male',
  infoProvidedBy: 'self',
  consentGiven: true,
};
const full = {
  householdId: 'h1',
  name: 'සඳුනි',
  age: 20,
  gender: 'female',
  address: ' 12 Main St ',
  phoneE164: '+94771234567',
  whatsappE164: '+94771234567',
  highestEducation: 'al',
  highestVocational: 'nvq4',
  interestedVocationalStream: 'ict',
  interestedJob: 'dev',
  isEpf: true,
  isEtf: false,
  isAswesuma: true,
  isSamurdhi: false,
  hasSpecialNeeds: true,
  futureHopes: ['b', 'a'],
  infoProvidedBy: 'other',
  infoProvidedByOther: ' neighbour ',
  consentGiven: true,
};

describe('computeClientContentHash', () => {
  // Golden values captured from the original SyncService.computeContentHash BEFORE extraction.
  it('matches the pre-extraction golden hashes (idempotency contract)', () => {
    expect(computeClientContentHash(minimal)).toBe(
      '717de6493072e5addbfdcd4952479c57a97a8036b3aa988076a4044eb3ba9af9',
    );
    expect(computeClientContentHash(full)).toBe(
      '72eb8ad114d023b64fc7db69ed0c4e3facaf04db871f78a8b3c4915d11bf10e1',
    );
  });

  it('SyncService.computeContentHash delegates to the same implementation', () => {
    expect(SyncService.computeContentHash(full)).toBe(
      computeClientContentHash(full),
    );
  });

  it('ignores surrounding whitespace and futureHopes order', () => {
    const a = computeClientContentHash({
      ...full,
      futureHopes: ['a', 'b'],
      name: '  සඳුනි  ',
    });
    expect(a).toBe(computeClientContentHash(full));
  });

  it('changes when any core field changes', () => {
    const base = computeClientContentHash(full);
    expect(computeClientContentHash({ ...full, age: 21 })).not.toBe(base);
    expect(computeClientContentHash({ ...full, isEtf: true })).not.toBe(base);
    expect(computeClientContentHash({ ...full, consentGiven: false })).not.toBe(
      base,
    );
  });
});
