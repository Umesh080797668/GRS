import { JwtStrategy } from '../auth/jwt.strategy';
import { SdaPlanService } from '../sda/sda-plan.service';
import { validatePushRecord } from './sync-push-validation';

describe('session area (Medium 13)', () => {
  const profile = {
    id: 'u1', role: 'cdc_secretary', isActive: true, tokenVersion: 1,
    districtId: 'd1', dsId: 's1', gnId: 'gn1', teamId: 't1',
  };
  const make = (assignment: unknown) =>
    new JwtStrategy(
      { get: () => 'test-secret' } as any,
      {
        profile: { findUnique: jest.fn().mockResolvedValue(profile) },
        profileAssignment: { findFirst: jest.fn().mockResolvedValue(assignment) },
      } as any,
    );
  const token = { sub: 'u1', userCode: 'x', role: 'cdc_secretary', tokenVersion: 1 };

  it('uses the area chosen for this session', async () => {
    const user = await make({ teamId: 't2' }).validate({ ...token, gnId: 'gn2' });
    expect(user).toMatchObject({ gnId: 'gn2', teamId: 't2' });
  });
  it('does not borrow the other team when the area has none', async () => {
    const user = await make({ teamId: null }).validate({ ...token, gnId: 'gn2' });
    expect(user).toMatchObject({ gnId: 'gn2', teamId: null });
  });
  it('falls back once the assignment has ended', async () => {
    const user = await make(null).validate({ ...token, gnId: 'gn2' });
    expect(user).toMatchObject({ gnId: 'gn1', teamId: 't1' });
  });
});

describe('SDA plan conflicts (High 6)', () => {
  const run = (previousCount: number, programmesCount: number) => {
    const upsert = jest.fn();
    const tx = {
      $executeRaw: jest.fn(),
      sdaPlanEntry: {
        findMany: jest.fn(),
        upsert,
        deleteMany: jest.fn(),
      },
    };
    const service = new SdaPlanService(
      { $transaction: (fn: any) => fn(tx) } as any,
      { prepare: jest.fn().mockResolvedValue(jest.fn()) } as any,
    );
    jest.spyOn(service, 'getPlan').mockResolvedValue({} as any);
    const code = inPlanCode();
    tx.sdaPlanEntry.findMany.mockResolvedValue([
      { programmeCode: code, month: 1, programmesCount: 5, beneficiaries: null },
    ]);
    const saved = service.savePlan(
      { userId: 'u', role: 'sda', dsId: 'ds' } as any,
      { year: 2026, cells: [{ programmeCode: code, month: 1, programmesCount, previousCount }] },
    );
    return { saved, upsert };
  };
  const inPlanCode = (): string => {
    const { SDA_PROGRAMME_BY_CODE } = jest.requireActual('../sda/sda-programmes.data');
    return Object.entries(SDA_PROGRAMME_BY_CODE).find(([, p]: any) => p.inPlan)![0];
  };

  it('refuses to overwrite a cell someone else changed', async () => {
    const { saved, upsert } = run(2, 3);
    await expect(saved).rejects.toMatchObject({ response: { code: 'PLAN_CONFLICT' } });
    expect(upsert).not.toHaveBeenCalled();
  });
  it('saves when the editor saw the stored value', async () => {
    const { saved, upsert } = run(5, 3);
    await saved;
    expect(upsert).toHaveBeenCalled();
  });
});

describe('retired lookup codes (High 8)', () => {
  const check = (consentAt: string) =>
    validatePushRecord(
      {
        id: 'r1',
        data: {
          household_id: '11111111-1111-1111-1111-111111111111',
          name: 'Nimal Perera', age: 30, gender: 'M',
          consent_given: true, consent_version: 'consent.v1', consent_at: consentAt,
          interested_job: 'old_job',
        },
      } as any,
      {
        activeLookups: new Map(),
        retiredLookups: new Map([['job:old_job', new Date('2026-06-01')]]),
        currentConsentVersion: 'consent.v1',
      },
    );

  it('accepts a code that was active when the record was collected', () => {
    expect(check('2026-05-01')).toHaveProperty('normalized');
  });
  it('rejects a code already retired at collection', () => {
    expect(check('2026-07-01')).toMatchObject({ rejected: { code: 'INVALID_LOOKUP' } });
  });
});

describe('deleted school (Medium 7)', () => {
  const resolve = (schoolDeleted: boolean) => {
    const { SdaEntriesService } = jest.requireActual('../sda/sda-entries.service');
    const service = new SdaEntriesService({}, {});
    return service.resolvePlace('ds', { code: 'x', placeType: 'school' }, { schoolId: null }, schoolDeleted);
  };

  it('keeps an entry editable after its school was deleted', async () => {
    await expect(resolve(true)).resolves.toMatchObject({ schoolId: null });
  });
  it('still requires a school otherwise', async () => {
    await expect(resolve(false)).rejects.toMatchObject({ response: { code: 'SCHOOL_REQUIRED' } });
  });
});
