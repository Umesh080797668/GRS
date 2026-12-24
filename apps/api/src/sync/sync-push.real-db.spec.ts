import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { SyncService } from './sync.service';
import { UserRole, ScopeContext } from '../common/scope/scope.types';
import { SyncPushDto } from './dto/sync-push.dto';
import { createHash, randomUUID } from 'crypto';

describe('Real PostgreSQL Push Sync & Atomic Invariants (M3.1)', () => {
  let appModule: TestingModule;
  let prisma: PrismaService;
  let syncService: SyncService;

  let testGnId: string;
  let testDsId: string;
  let testDistrictId: string;
  let testUserId: string;

  let teamA: any;
  let teamB: any;
  let houseA: any;
  let houseB: any;
  let houseDeleted: any;

  beforeAll(async () => {
    appModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    prisma = appModule.get<PrismaService>(PrismaService);
    syncService = appModule.get<SyncService>(SyncService);

    let retries = 5;
    while (retries > 0) {
      try {
        await prisma.$connect();
        break;
      } catch (e) {
        retries--;
        if (retries === 0) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }

    // Baseline territory
    let gn = await prisma.gnDivision.findFirst({
      include: { ds: { include: { district: true } } },
    });

    if (!gn) {
      const dist = await prisma.district.create({
        data: { nameSi: 'කොළඹ', nameTa: 'கொழும்பு', nameEn: 'Colombo' },
      });
      const ds = await prisma.divisionalSecretariat.create({
        data: {
          districtId: dist.id,
          nameSi: 'කොළඹ',
          nameTa: 'கொழும்பு',
          nameEn: 'Colombo',
        },
      });
      gn = await prisma.gnDivision.create({
        data: {
          dsId: ds.id,
          gnNumber: 'TEST-M31',
          gnName: 'Test GN M31',
        },
        include: { ds: { include: { district: true } } },
      });
    }

    testGnId = gn.id;
    testDsId = gn.ds.id;
    testDistrictId = gn.ds.district.id;

    let testUser = await prisma.profile.findFirst();
    if (!testUser) {
      testUser = await prisma.profile.create({
        data: {
          userCode: `GRS${String(Math.floor(Math.random() * 9_000_000_000) + 1_000_000_000)}`, // must match ^GRS[0-9]{10}$
          passwordHash: 'dummyhash',
          role: UserRole.admin,
          fullName: 'Test Admin User',
          phoneE164: '+94771234567',
        },
      });
    }
    testUserId = testUser.id;

    const randA = Math.floor(Math.random() * 80000 + 10000);
    const randB = Math.floor(Math.random() * 80000 + 10000);

    teamA = await prisma.team.create({
      data: { gnId: testGnId, teamNo: randA, maxMembers: 10 },
    });

    teamB = await prisma.team.create({
      data: { gnId: testGnId, teamNo: randB, maxMembers: 10 },
    });

    const randSerial = Math.floor(Math.random() * 800000 + 100000);
    houseA = await prisma.household.create({
      data: {
        districtId: testDistrictId,
        dsId: testDsId,
        gnId: testGnId,
        teamId: teamA.id,
        serialNo: randSerial + 1,
        houseNo: `A-${randA}`,
        houseNoNorm: `A-${randA}`,
        houseLeaderName: 'Leader A',
        createdBy: testUserId,
      },
    });

    houseB = await prisma.household.create({
      data: {
        districtId: testDistrictId,
        dsId: testDsId,
        gnId: testGnId,
        teamId: teamB.id,
        serialNo: randSerial + 2,
        houseNo: `B-${randB}`,
        houseNoNorm: `B-${randB}`,
        houseLeaderName: 'Leader B',
        createdBy: testUserId,
      },
    });

    houseDeleted = await prisma.household.create({
      data: {
        districtId: testDistrictId,
        dsId: testDsId,
        gnId: testGnId,
        teamId: teamA.id,
        serialNo: randSerial + 3,
        houseNo: `DEL-${randA}`,
        houseNoNorm: `DEL-${randA}`,
        houseLeaderName: 'Leader Deleted',
        createdBy: testUserId,
        deletedAt: new Date(),
      },
    });
  }, 45000);

  afterAll(async () => {
    try {
      if (houseA)
        await prisma.client.deleteMany({ where: { householdId: houseA.id } });
      if (houseB)
        await prisma.client.deleteMany({ where: { householdId: houseB.id } });
      if (houseA) await prisma.household.delete({ where: { id: houseA.id } });
      if (houseB) await prisma.household.delete({ where: { id: houseB.id } });
      if (houseDeleted)
        await prisma.household.delete({ where: { id: houseDeleted.id } });
      if (teamA) await prisma.team.delete({ where: { id: teamA.id } });
      if (teamB) await prisma.team.delete({ where: { id: teamB.id } });
    } catch (_) { }
    await prisma.$disconnect();
    await appModule?.close();
  }, 45000);

  it('REAL DB PUSH: Agent pushes client record; CTE writes client and dirties team stats atomically', async () => {
    const caller: ScopeContext = {
      userId: testUserId,
      role: UserRole.team_member,
      teamId: teamA.id,
      gnId: testGnId,
      dsId: testDsId,
      districtId: testDistrictId,
    };

    const clientId = randomUUID();
    const dto: SyncPushDto = {
      device_id: 'real-device-1',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: houseA.id,
            name: 'Sunil Perera',
            age: 35,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v1',
            phone_raw: '0771234567',
          },
        },
      ],
    };

    const res = await syncService.pushRecords(caller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
    expect(res.results[0].server_version).toBe(1);

    // Verify row in real Postgres
    const clientRow = await prisma.client.findUnique({
      where: { id: clientId },
    });
    expect(clientRow).toBeDefined();
    expect(clientRow!.name).toBe('Sunil Perera');
    expect(clientRow!.serverVersion).toBe(1);

    // Verify team stats_dirty_at was updated by CTE in the same statement
    const teamRow = await prisma.team.findUnique({ where: { id: teamA.id } });
    expect(teamRow!.statsDirtyAt).toBeDefined();
    expect(teamRow!.statsDirtyAt).not.toBeNull();
  }, 30000);

  it('REAL DB PUSH + FIELD ENCRYPTION: a pushed phone number is stored encrypted, with working blind index and last-4', async () => {
    // Field encryption is switched on through the environment, so build a second application with it enabled.
    const saved = {
      keys: process.env.DATA_ENCRYPTION_KEYS,
      bidx: process.env.BLIND_INDEX_KEY,
      enabled: process.env.FIELD_ENCRYPTION_ENABLED,
    };
    process.env.DATA_ENCRYPTION_KEYS = `t1:${createHash('sha256').update('enc-key').digest('base64')}`;
    process.env.BLIND_INDEX_KEY = createHash('sha256')
      .update('bidx-key')
      .digest('base64');
    process.env.FIELD_ENCRYPTION_ENABLED = 'true';

    const encModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const clientId = randomUUID();
    try {
      const encSync = encModule.get(SyncService);
      const caller: ScopeContext = {
        userId: testUserId,
        role: UserRole.team_member,
        teamId: teamA.id,
        gnId: testGnId,
        dsId: testDsId,
        districtId: testDistrictId,
      };
      const res = await encSync.pushRecords(caller, {
        device_id: 'enc-device',
        app_version: '2.0.0',
        schema_version: 2,
        records: [
          {
            id: clientId,
            base_version: 0,
            data: {
              household_id: houseA.id,
              name: 'Encrypted Phone',
              age: 30,
              gender: 'F',
              consent_given: true,
              consent_version: 'consent.v1',
              phone_raw: '0771234567',
              whatsapp_raw: '0719876543',
            },
          },
        ],
      });
      expect(res.results[0].status).toBe('ok');

      // Read the raw column values straight from Postgres (bypassing any transparent decryption).
      const rows = await prisma.$queryRawUnsafe<
        Array<{
          phone_e164: string;
          phone_raw: string;
          whatsapp_e164: string;
          phone_e164_bidx: string;
          whatsapp_e164_bidx: string;
          phone_last4: string;
        }>
      >(
        `SELECT phone_e164, phone_raw, whatsapp_e164, phone_e164_bidx, whatsapp_e164_bidx, phone_last4 FROM clients WHERE id = $1::uuid`,
        clientId,
      );
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.phone_e164).not.toContain('94771234567');
      expect(row.phone_raw).not.toContain('0771234567');
      expect(row.whatsapp_e164).not.toContain('94719876543');
      expect(row.phone_e164_bidx).toMatch(
        /^[0-9a-f]{16,}$|^[A-Za-z0-9+/=_-]{16,}$/,
      );
      expect(row.whatsapp_e164_bidx).toBeTruthy();
      expect(row.phone_e164_bidx).not.toBe(row.whatsapp_e164_bidx);
      expect(row.phone_last4).toBe('4567');
    } finally {
      await prisma.client.deleteMany({ where: { id: clientId } });
      await encModule.close();
      for (const [k, v] of [
        ['DATA_ENCRYPTION_KEYS', saved.keys],
        ['BLIND_INDEX_KEY', saved.bidx],
        ['FIELD_ENCRYPTION_ENABLED', saved.enabled],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 60000);

  it('REAL DB BATCH RESILIENCE: Duplicate client IDs in the same batch do NOT throw Postgres 500 error 21000', async () => {
    const caller: ScopeContext = {
      userId: testUserId,
      role: UserRole.team_member,
      teamId: teamA.id,
      gnId: testGnId,
      dsId: testDsId,
      districtId: testDistrictId,
    };

    const dupClientId = randomUUID();
    const dto: SyncPushDto = {
      device_id: 'real-device-dup',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: dupClientId,
          base_version: 0,
          data: {
            household_id: houseA.id,
            name: 'First Occurrence',
            age: 25,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
        {
          id: dupClientId,
          base_version: 0,
          data: {
            household_id: houseA.id,
            name: 'Second Occurrence Duplicate',
            age: 26,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };

    // Must not throw an unhandled exception or 500
    const res = await syncService.pushRecords(caller, dto);
    expect(res.results.length).toBe(2);
    expect(res.results[0].status).toBe('ok');
    expect(res.results[1].status).toBe('rejected');
    expect(res.results[1].code).toBe('DUPLICATE_IN_BATCH');
  }, 30000);

  it('REAL DB LEVEL 4 SCOPE: CDC Secretary cannot write into a household in a different GN division (§8.3, C23)', async () => {
    // Containment holds under every reading of the Level 4 scope policy: a session scoped to GN A never writes into GN B.
    const otherGn = await prisma.gnDivision.create({
      data: {
        dsId: testDsId,
        gnNumber: `OTHER-${Math.floor(Math.random() * 1e6)}`,
        gnName: 'Other GN (scope containment)',
      },
    });
    const otherTeam = await prisma.team.create({
      data: { gnId: otherGn.id, teamNo: 1, maxMembers: 10 },
    });
    const otherHouse = await prisma.household.create({
      data: {
        districtId: testDistrictId,
        dsId: testDsId,
        gnId: otherGn.id,
        teamId: otherTeam.id,
        serialNo: Math.floor(Math.random() * 800000 + 100000),
        houseNo: 'O-1',
        houseNoNorm: 'O-1',
        houseLeaderName: 'Leader Other GN',
        createdBy: testUserId,
      },
    });

    try {
      const secretaryCaller: ScopeContext = {
        userId: randomUUID(),
        role: UserRole.cdc_secretary,
        teamId: teamA.id,
        gnId: testGnId, // session active in GN A
        dsId: testDsId,
        districtId: testDistrictId,
      };
      const dto: SyncPushDto = {
        device_id: 'sec-device-scope',
        app_version: '2.0.0',
        schema_version: 2,
        records: [
          {
            id: randomUUID(),
            base_version: 0,
            data: {
              household_id: otherHouse.id, // belongs to a different GN
              name: 'Cross GN Entry',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v1',
            },
          },
        ],
      };

      const res = await syncService.pushRecords(secretaryCaller, dto);
      expect(res.results.length).toBe(1);
      expect(res.results[0].status).toBe('forbidden');
      expect(res.results[0].code).toBe('HOUSEHOLD_OUT_OF_SCOPE');
    } finally {
      await prisma.household
        .delete({ where: { id: otherHouse.id } })
        .catch(() => undefined);
      await prisma.team
        .delete({ where: { id: otherTeam.id } })
        .catch(() => undefined);
      await prisma.gnDivision
        .delete({ where: { id: otherGn.id } })
        .catch(() => undefined);
    }
  }, 30000);

  // Level 4 scope design (Decision C23, see sync-push-scope.ts): the GN division is the primary scope and a team is
  // optional, so a secretary whose session is in GN A may write into ANY team's household inside GN A.
  it('REAL DB LEVEL 4 SCOPE: CDC Secretary may write into another team household inside the same GN (GN is the primary scope)', async () => {
    const secretaryCaller: ScopeContext = {
      userId: testUserId, // an existing profile, so the collected_by foreign key is satisfied
      role: UserRole.cdc_secretary,
      teamId: teamA.id,
      gnId: testGnId,
      dsId: testDsId,
      districtId: testDistrictId,
    };
    const clientId = randomUUID();
    const dto: SyncPushDto = {
      device_id: 'sec-device-same-gn',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: houseB.id, // other team, same GN
            name: 'Same GN Other Team',
            age: 30,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };

    try {
      const res = await syncService.pushRecords(secretaryCaller, dto);
      expect(res.results[0].status).toBe('ok');
    } finally {
      await prisma.client.deleteMany({ where: { id: clientId } });
    }
  }, 30000);
  it('REAL DB SOFT-DELETED HOUSEHOLD: Records for soft-deleted households are rejected with HOUSEHOLD_DELETED (§8.3)', async () => {
    const caller: ScopeContext = {
      userId: testUserId,
      role: UserRole.team_member,
      teamId: teamA.id,
      gnId: testGnId,
      dsId: testDsId,
      districtId: testDistrictId,
    };

    const clientId = randomUUID();
    const dto: SyncPushDto = {
      device_id: 'real-device-del',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: houseDeleted.id,
            name: 'Deleted House Member',
            age: 22,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };

    const res = await syncService.pushRecords(caller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('forbidden');
    expect(res.results[0].code).toBe('HOUSEHOLD_DELETED');
  }, 30000);

  it('REAL DB DECISION C2: Level 5 cannot edit synced records (returns locked)', async () => {
    const caller: ScopeContext = {
      userId: testUserId,
      role: UserRole.team_member,
      teamId: teamA.id,
      gnId: testGnId,
      dsId: testDsId,
      districtId: testDistrictId,
    };

    const clientId = randomUUID();
    // 1. Initial push -> ok
    const push1: SyncPushDto = {
      device_id: 'real-device-c2',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: houseA.id,
            name: 'Original Record Name',
            age: 30,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };
    const res1 = await syncService.pushRecords(caller, push1);
    expect(res1.results[0].status).toBe('ok');

    // 2. Agent attempts to edit the record after sync
    const push2: SyncPushDto = {
      device_id: 'real-device-c2',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 1,
          data: {
            household_id: houseA.id,
            name: 'Attempted Name Change',
            age: 31,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };
    const res2 = await syncService.pushRecords(caller, push2);
    expect(res2.results[0].status).toBe('locked');

    // Confirm database value did not change
    const row = await prisma.client.findUnique({ where: { id: clientId } });
    expect(row!.name).toBe('Original Record Name');
  }, 30000);

  it('REAL DB DIVISIONAL SCOPING: SDA (Level 3) can push within their DS division (Blueprint §10.3)', async () => {
    const sdaCaller: ScopeContext = {
      userId: testUserId,
      role: UserRole.sda,
      dsId: testDsId,
      districtId: testDistrictId,
    };

    const clientId = randomUUID();
    const dto: SyncPushDto = {
      device_id: 'sda-device-real',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: houseA.id, // In testDsId
            name: 'SDA Surveyed Client',
            age: 31,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v1',
          },
        },
      ],
    };

    const res = await syncService.pushRecords(sdaCaller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
    expect(res.results[0].server_version).toBe(1);
  }, 30000);
});
