import { maskDuplicateClient } from './duplicate-privacy';

describe('maskDuplicateClient', () => {
  it('hides names, numbers and address but keeps what is needed to compare', () => {
    const out = maskDuplicateClient({
      name: 'Kamal Perera',
      age: 24,
      phoneE164: '+94771234567',
      whatsappE164: null,
      address: '12 Temple Road',
      household: { houseNo: '12/A', serialNo: 4, gnId: 'gn' },
    });
    expect(out).toMatchObject({
      name: 'K. P.',
      age: 24,
      phoneE164: '••••••567',
      whatsappE164: null,
      address: null,
      household: { houseNo: null, serialNo: null, gnId: 'gn' },
    });
  });
});
