import { MfaService } from './mfa.service';

describe('MFA_ENFORCE_AFTER', () => {
  const original = process.env.MFA_ENFORCE_AFTER;
  afterEach(() => {
    if (original === undefined) delete process.env.MFA_ENFORCE_AFTER;
    else process.env.MFA_ENFORCE_AFTER = original;
  });

  const hardNow = (after: string) => {
    process.env.MFA_ENFORCE_AFTER = after;
    return (MfaService.prototype as any).hardNow.call({ enforcement: 'hard' });
  };

  it('stays enforced when the date is mistyped', () => {
    expect(hardNow('2027-13-45')).toBe(true);
  });

  it('waits for a valid future date', () => {
    expect(hardNow('2999-01-01T00:00:00Z')).toBe(false);
  });
});
