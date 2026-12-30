import { Test, TestingModule } from '@nestjs/testing';
import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { PiiCodec } from '../common/crypto/pii-codec';
import { SyncService } from './sync.service';
import { PrismaService } from '../prisma/prisma.service';
import { LookupService } from '../lookups/lookup.service';
import { AppConfigService } from '../config/app-config.service';
import { CANONICAL_LOOKUPS } from '../lookups/lookup.data';
import { ScopeService } from '../common/scope/scope.service';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { SyncPushDto } from './dto/sync-push.dto';

describe('SyncService — M3.1 Contract & Scaling Tests (§8.3 & §8.5)', () => {
  let service: SyncService;
  let mockPrisma: any;

  const caller: ScopeContext = {
    userId: '11111111-1111-1111-1111-111111111111',
    role: UserRole.team_member,
    teamId: '22222222-2222-2222-2222-222222222222',
    gnId: '33333333-3333-3333-3333-333333333333',
    dsId: '44444444-4444-4444-4444-444444444444',
    districtId: '55555555-5555-5555-5555-555555555555',
  };

  const validHouseholdId = '66666666-6666-6666-6666-666666666666';

  beforeEach(async () => {
    mockPrisma = {
      deletedRecord: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      client: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      household: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: validHouseholdId,
            teamId: caller.teamId,
            gnId: caller.gnId,
            dsId: caller.dsId,
            districtId: caller.districtId,
            address: '123 Main Street',
            deletedAt: null,
            updatedAt: new Date(),
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      householdUnassignment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      team: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $queryRawUnsafe: jest
        .fn()
        .mockImplementation(async (sql: string, ...params: any[]) => {
          // Return simulated returning rows for all inserted IDs
          const ids = [];
          for (let i = 0; i < params.length; i += 36) {
            if (params[i]) ids.push(params[i]);
          }
          return ids.map((id) => ({ id, server_version: 1 }));
        }),
    };

    const mockActiveLookups = new Map<string, Set<string>>();
    for (const item of CANONICAL_LOOKUPS) {
      if (item.isActive ?? true) {
        let set = mockActiveLookups.get(item.category);
        if (!set) {
          set = new Set<string>();
          mockActiveLookups.set(item.category, set);
        }
        set.add(item.code);
      }
    }

    const mockLookupService = {
      getCategorizedLookups: jest.fn(),
      getRetiredLookupCodes: jest.fn().mockResolvedValue(new Map()),
      getActiveLookupCodesByCategory: jest
        .fn()
        .mockResolvedValue(mockActiveLookups),
    };

    const mockAppConfigService = {
      getConsentVersion: jest.fn().mockResolvedValue('consent.v0'),
      getConfig: jest.fn().mockResolvedValue({ consentVersion: 'consent.v0' }),
      getSetting: jest.fn().mockResolvedValue('consent.v0'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SyncService,
        ScopeService,
        // Same wiring as production (SecurityModule): index + optional encryption of phone numbers.
        FieldEncryptionService,
        PiiCodec,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: LookupService,
          useValue: mockLookupService,
        },
        {
          provide: AppConfigService,
          useValue: mockAppConfigService,
        },
      ],
    }).compile();

    service = module.get<SyncService>(SyncService);
  });

  it('Contract Test: Partial Success batch with ok, rejected, forbidden, locked results (§8.3)', async () => {
    const clientIdOk = 'a0000000-0000-0000-0000-000000000001';
    const clientIdRejected = 'a0000000-0000-0000-0000-000000000002';
    const clientIdForbiddenScope = 'a0000000-0000-0000-0000-000000000003';
    const clientIdLocked = 'a0000000-0000-0000-0000-000000000004';

    // Mock existing clients
    mockPrisma.client.findMany.mockResolvedValueOnce([
      {
        id: clientIdLocked,
        collectedBy: caller.userId,
        householdId: validHouseholdId,
        serverVersion: 1,
        contentHash: 'hash-original-old',
      },
    ]);

    // Mock households query: validHouseholdId is in scope, other-household is out of scope
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: validHouseholdId,
        teamId: caller.teamId,
        gnId: caller.gnId,
        dsId: caller.dsId,
        districtId: caller.districtId,
        address: '123 Main Street',
        deletedAt: null,
      },
      {
        id: '77777777-7777-7777-7777-777777777777',
        teamId: 'other-team-id', // outside caller team
        gnId: caller.gnId,
        dsId: caller.dsId,
        districtId: caller.districtId,
        address: '777 Other Way',
        deletedAt: null,
      },
    ]);

    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce([
      { id: clientIdOk, server_version: 1 },
    ]);

    const dto: SyncPushDto = {
      device_id: 'test-device-1',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        // 1. Valid record -> ok
        {
          id: clientIdOk,
          base_version: 0,
          data: {
            household_id: validHouseholdId,
            name: 'Sunil Perera',
            age: 32,
            gender: 'M',
            phone_raw: '0771234567',
            future_hopes: ['local_job'],
            info_provided_by: 'self',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
        // 2. Invalid record (no consent) -> rejected
        {
          id: clientIdRejected,
          base_version: 0,
          data: {
            household_id: validHouseholdId,
            name: 'Kamal Silva',
            age: 25,
            gender: 'M',
            consent_given: false,
          },
        },
        // 3. Out of scope household -> forbidden
        {
          id: clientIdForbiddenScope,
          base_version: 0,
          data: {
            household_id: '77777777-7777-7777-7777-777777777777',
            name: 'Nimal Bandara',
            age: 30,
            gender: 'M',
            info_provided_by: 'self',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
        // 4. Existing confirmed record (base_version >= 1) edited by Level 5 -> locked
        {
          id: clientIdLocked,
          base_version: 1,
          data: {
            household_id: validHouseholdId,
            name: 'Updated Sunil',
            age: 33,
            gender: 'M',
            info_provided_by: 'self',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(4);

    const rOk = res.results.find((r) => r.id === clientIdOk);
    const rRejected = res.results.find((r) => r.id === clientIdRejected);
    const rForbidden = res.results.find((r) => r.id === clientIdForbiddenScope);
    const rLocked = res.results.find((r) => r.id === clientIdLocked);

    expect(rOk?.status).toBe('ok');
    expect(rOk?.server_version).toBe(1);

    expect(rRejected?.status).toBe('rejected');
    expect(rRejected?.code).toBe('CONSENT_REQUIRED');

    expect(rForbidden?.status).toBe('forbidden');
    expect(rForbidden?.code).toBe('HOUSEHOLD_OUT_OF_SCOPE');

    expect(rLocked?.status).toBe('locked');
    expect(rLocked?.code).toBe('RECORD_LOCKED');
  });

  it('locks an existing record when edited by Level 5 agent even when base_version is 0 (Decision C2)', async () => {
    const existingClientId = 'a0000000-0000-0000-0000-000000000099';
    mockPrisma.client.findMany.mockResolvedValueOnce([
      {
        id: existingClientId,
        collectedBy: caller.userId,
        householdId: validHouseholdId,
        serverVersion: 2,
        contentHash: 'hash-original-server-content',
      },
    ]);
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: validHouseholdId,
        teamId: caller.teamId,
        gnId: caller.gnId,
        dsId: caller.dsId,
        districtId: caller.districtId,
        address: '123 Main Street',
        deletedAt: null,
      },
    ]);

    const dto: SyncPushDto = {
      device_id: 'test-device-base-0',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: existingClientId,
          base_version: 0, // Stale phone pushing with base_version: 0
          data: {
            household_id: validHouseholdId,
            name: 'Sunil Overwrite Attempt',
            age: 35,
            gender: 'M',
            info_provided_by: 'self',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('locked');
    expect(res.results[0].code).toBe('RECORD_LOCKED');
  });

  it('Scaling Invariant: A 50-record batch uses <= 3 database queries (M3.1 Done When)', async () => {
    // Generate 50 valid client records
    const records = [];
    for (let i = 1; i <= 50; i++) {
      const hex = i.toString(16).padStart(12, '0');
      records.push({
        id: `b0000000-0000-0000-0000-${hex}`,
        base_version: 0,
        data: {
          household_id: validHouseholdId,
          name: `Batch Member ${i}`,
          age: 20 + (i % 16),
          gender: i % 2 === 0 ? 'M' : 'F',
          phone_raw: '0712345678',
          future_hopes: ['local_job'],
          info_provided_by: 'self',
          consent_given: true,
          consent_version: 'consent.v0',
        },
      });
    }

    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce(
      records.map((r) => ({ id: r.id, server_version: 1 })),
    );

    const dto: SyncPushDto = {
      device_id: 'batch-device-50',
      app_version: '2.0.0',
      schema_version: 2,
      records,
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(50);
    expect(res.results.every((r) => r.status === 'ok')).toBe(true);

    // Count Prisma calls
    const clientFindManyCalls = mockPrisma.client.findMany.mock.calls.length;
    const householdFindManyCalls =
      mockPrisma.household.findMany.mock.calls.length;
    const rawSqlUpsertCalls = mockPrisma.$queryRawUnsafe.mock.calls.length;
    const totalBatchQueries =
      clientFindManyCalls + householdFindManyCalls + rawSqlUpsertCalls;

    expect(clientFindManyCalls).toBe(1); // Query 1: load existing clients
    expect(householdFindManyCalls).toBe(1); // Query 2: load households
    expect(rawSqlUpsertCalls).toBe(1); // Query 3: single bulk upsert with stats CTE
    expect(mockPrisma.team.updateMany).not.toHaveBeenCalled(); // Atomic stats update inside CTE, not separate query!
    expect(totalBatchQueries).toBeLessThanOrEqual(3);
  });

  it('bulk upsert: every SQL placeholder has a parameter, and phone numbers are indexed (blind index + last 4)', async () => {
    const rec = {
      id: 'c0000000-0000-0000-0000-0000000000a1',
      base_version: 0,
      data: {
        household_id: validHouseholdId,
        name: 'Index Member',
        age: 30,
        gender: 'F',
        phone_raw: '0712345678',
        future_hopes: ['local_job'],
        info_provided_by: 'self',
        consent_given: true,
        consent_version: 'consent.v0',
      },
    };
    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce([{ id: rec.id, server_version: 1 }]);
    await service.pushRecords(caller, {
      device_id: 'idx-device',
      app_version: '2.0.0',
      schema_version: 2,
      records: [rec],
    } as SyncPushDto);

    const call = mockPrisma.$queryRawUnsafe.mock.calls[0];
    const sql: string = call[0];
    const params: unknown[] = call.slice(1);
    const placeholders = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...placeholders)).toBe(params.length); // no missing / extra parameters
    const columns = sql
      .slice(sql.indexOf('INSERT INTO'), sql.indexOf('VALUES'))
      .match(/"?[a-z_0-9]+"?(?=[,\s)])/g)!;
    for (const col of ['phone_e164_bidx', 'whatsapp_e164_bidx', 'phone_last4']) {
      expect(sql).toContain(col);
    }
    expect(params).toContain('5678'); // last 4 digits of +94712345678
    expect(params.some((p) => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p))).toBe(true); // blind index
    expect(columns.length).toBeGreaterThan(30);
  });

  it('Batch Resilience: Duplicate client IDs in the same batch reject duplicate without Postgres 500', async () => {
    const dupClientId = 'd0000000-0000-0000-0000-000000000001';
    const otherClientId = 'd0000000-0000-0000-0000-000000000002';

    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce([
      { id: dupClientId, server_version: 1 },
      { id: otherClientId, server_version: 1 },
    ]);

    const dto: SyncPushDto = {
      device_id: 'dev-dup-batch',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: dupClientId,
          base_version: 0,
          data: {
            household_id: validHouseholdId,
            name: 'Sunil Silva',
            age: 30,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
        // Duplicate in same batch
        {
          id: dupClientId,
          base_version: 0,
          data: {
            household_id: validHouseholdId,
            name: 'Sunil Silva (Dup)',
            age: 30,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
        {
          id: otherClientId,
          base_version: 0,
          data: {
            household_id: validHouseholdId,
            name: 'Nimal Perera',
            age: 35,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(3);

    const first = res.results.find(
      (r) => r.id === dupClientId && r.status === 'ok',
    );
    const duplicate = res.results.find(
      (r) => r.id === dupClientId && r.status === 'rejected',
    );
    const other = res.results.find(
      (r) => r.id === otherClientId && r.status === 'ok',
    );

    expect(first).toBeDefined();
    expect(duplicate).toBeDefined();
    expect(duplicate?.code).toBe('DUPLICATE_IN_BATCH');
    expect(other).toBeDefined();
  });

  it('Soft-deleted household: Records targeting a soft-deleted household are rejected with HOUSEHOLD_DELETED (§8.3)', async () => {
    const clientId = 'e0000000-0000-0000-0000-000000000001';
    const deletedHouseId = 'e0000000-0000-0000-0000-000000000099';

    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: deletedHouseId,
        gnId: caller.gnId,
        teamId: caller.teamId,
        districtId: caller.districtId,
        dsId: caller.dsId,
        deletedAt: new Date('2026-10-30T10:00:00Z'),
        deletedReason: 'Demolished',
      },
    ]);

    const dto: SyncPushDto = {
      device_id: 'dev-deleted-house',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: {
            household_id: deletedHouseId,
            name: 'Deleted House Resident',
            age: 30,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('forbidden');
    expect(res.results[0].code).toBe('HOUSEHOLD_DELETED');
  });

  it('Role Scope Matrix: Level 4 Secretary strictly restricted to assigned GN divisions (Decision C20)', async () => {
    const secretaryCaller = {
      userId: 'sec-001',
      role: UserRole.cdc_secretary,
      gnId: 'gn-001',
      teamId: 'team-sec-1',
      districtId: 'dist-001',
      dsId: 'ds-001',
    };

    const otherTeamHouseId = 'f0000000-0000-0000-0000-000000000088';
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: otherTeamHouseId,
        gnId: 'gn-OUT-OF-SCOPE', // Different GN outside assigned divisions!
        teamId: 'team-sec-OTHER',
        districtId: 'dist-001',
        dsId: 'ds-001',
        deletedAt: null,
      },
    ]);

    const dto: SyncPushDto = {
      device_id: 'sec-device',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: 'f0000000-0000-0000-0000-000000000001',
          base_version: 0,
          data: {
            household_id: otherTeamHouseId,
            name: 'Other Team Member',
            age: 28,
            gender: 'M',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(secretaryCaller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('forbidden');
    expect(res.results[0].code).toBe('HOUSEHOLD_OUT_OF_SCOPE');
  });

  it('Role Scope Matrix: CDC Secretary without team CAN push within their assigned GN division', async () => {
    const secWithoutTeam = {
      userId: 'sec-no-team',
      role: UserRole.cdc_secretary,
      gnId: 'gn-001',
      districtId: 'dist-001',
      dsId: 'ds-001',
    };

    const gnHouseId = 'f0000000-0000-0000-0000-000000000098';
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: gnHouseId,
        gnId: 'gn-001',
        teamId: null,
        districtId: 'dist-001',
        dsId: 'ds-001',
        deletedAt: null,
      },
    ]);
    mockPrisma.client.findMany.mockResolvedValueOnce([]);

    const dto: SyncPushDto = {
      device_id: 'sec-device-2',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: 'f0000000-0000-0000-0000-000000000003',
          base_version: 0,
          data: {
            household_id: gnHouseId,
            name: 'GN Secretary Survey Client',
            age: 26,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(secWithoutTeam, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
  });

  it('Role Scope Matrix: CDC Secretary can write into an unassigned house in their assigned GN division', async () => {
    const secretaryCaller = {
      userId: 'sec-001',
      role: UserRole.cdc_secretary,
      gnId: 'gn-001',
      teamId: 'team-sec-1',
      districtId: 'dist-001',
      dsId: 'ds-001',
    };

    const unassignedHouseId = 'f0000000-0000-0000-0000-000000000099';
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: unassignedHouseId,
        gnId: 'gn-001', // Same GN, unassigned house
        teamId: null,
        districtId: 'dist-001',
        dsId: 'ds-001',
        deletedAt: null,
      },
    ]);

    const dto: SyncPushDto = {
      device_id: 'sec-device',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: 'f0000000-0000-0000-0000-000000000002',
          base_version: 0,
          data: {
            household_id: unassignedHouseId,
            name: 'Unassigned House Member',
            age: 30,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(secretaryCaller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
  });

  it('Role Scope Matrix: SDA and DC can push within their administrative divisions (Blueprint §10.3)', async () => {
    const sdaCaller = {
      userId: 'sda-001',
      role: UserRole.sda,
      districtId: 'dist-001',
      dsId: 'ds-001',
    };

    const sdaHouseId = 'e0000000-0000-0000-0000-000000000001';
    mockPrisma.household.findMany.mockResolvedValueOnce([
      {
        id: sdaHouseId,
        gnId: 'gn-999',
        teamId: 'team-any',
        districtId: 'dist-001',
        dsId: 'ds-001', // Matching DS
        deletedAt: null,
      },
    ]);

    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce([
      { id: 'e0000000-0000-0000-0000-000000000011', server_version: 1 },
    ]);

    const dto: SyncPushDto = {
      device_id: 'sda-device',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: 'e0000000-0000-0000-0000-000000000011',
          base_version: 0,
          data: {
            household_id: sdaHouseId,
            name: 'SDA Survey Client',
            age: 33,
            gender: 'F',
            consent_given: true,
            consent_version: 'consent.v0',
          },
        },
      ],
    };

    const res = await service.pushRecords(sdaCaller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
  });

  it('Idempotency: Retry after lost response (same content hash) returns ok without conflict (§8.3 & §12.4 #15)', async () => {
    const clientId = 'c0000000-0000-0000-0000-000000000001';
    const clientData = {
      household_id: validHouseholdId,
      name: 'Anura Kumara',
      age: 31,
      gender: 'M',
      phone_raw: '0779998877',
      future_hopes: ['local_job'],
      info_provided_by: 'self',
      consent_given: true,
      consent_version: 'consent.v0',
    };

    const contentHash = SyncService.computeContentHash({
      householdId: validHouseholdId,
      name: 'Anura Kumara',
      age: 31,
      gender: 'M',
      phoneE164: '+94779998877',
      futureHopes: ['local_job'],
      infoProvidedBy: 'self',
      consentGiven: true,
    });

    mockPrisma.client.findMany.mockResolvedValueOnce([
      {
        id: clientId,
        collectedBy: caller.userId,
        householdId: validHouseholdId,
        serverVersion: 3,
        contentHash,
      },
    ]);

    const dto: SyncPushDto = {
      device_id: 'phone-retry',
      app_version: '2.0.0',
      schema_version: 2,
      records: [
        {
          id: clientId,
          base_version: 0,
          data: clientData,
        },
      ],
    };

    const res = await service.pushRecords(caller, dto);
    expect(res.results.length).toBe(1);
    expect(res.results[0].status).toBe('ok');
    expect(res.results[0].server_version).toBe(3);
    // When all items in batch are identical retries, raw SQL query is skipped
    expect(mockPrisma.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  describe('Lookup codes & Consent Version validation in /sync/push', () => {
    it('rejects records with missing or mismatched consent_version (CONSENT_REQUIRED)', async () => {
      mockPrisma.household.findMany.mockResolvedValueOnce([
        {
          id: validHouseholdId,
          gnId: caller.gnId,
          teamId: caller.teamId,
          districtId: caller.districtId,
          dsId: caller.dsId,
          deletedAt: null,
        },
      ]);

      const dto: SyncPushDto = {
        device_id: 'test-consent-ver',
        app_version: '2.0.0',
        schema_version: 2,
        records: [
          // Missing consent_version
          {
            id: 'c1000000-0000-0000-0000-000000000001',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Missing Consent Version',
              age: 26,
              gender: 'M',
              consent_given: true,
            },
          },
          // Mismatched consent_version
          {
            id: 'c2000000-0000-0000-0000-000000000002',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Wrong Consent Version',
              age: 27,
              gender: 'F',
              consent_given: true,
              consent_version: 'consent.v999',
            },
          },
        ],
      };

      const res = await service.pushRecords(caller, dto);
      expect(res.results.length).toBe(2);
      expect(res.results[0].status).toBe('rejected');
      expect(res.results[0].code).toBe('CONSENT_REQUIRED');
      expect(res.results[1].status).toBe('rejected');
      expect(res.results[1].code).toBe('CONSENT_REQUIRED');
    });

    it('rejects records with unknown or inactive lookup codes (INVALID_LOOKUP)', async () => {
      mockPrisma.household.findMany.mockResolvedValueOnce([
        {
          id: validHouseholdId,
          gnId: caller.gnId,
          teamId: caller.teamId,
          districtId: caller.districtId,
          dsId: caller.dsId,
          deletedAt: null,
        },
      ]);

      const dto: SyncPushDto = {
        device_id: 'test-invalid-lookups',
        app_version: '2.0.0',
        schema_version: 2,
        records: [
          {
            id: 'fa000000-0000-0000-0000-000000000001',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Invalid Education',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v0',
              highest_education: 'UNKNOWN_EDU_123',
            },
          },
          {
            id: 'fa000000-0000-0000-0000-000000000002',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Invalid Vocational',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v0',
              highest_vocational: 'UNKNOWN_VOC_XYZ',
            },
          },
          {
            id: 'fa000000-0000-0000-0000-000000000003',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Invalid Stream',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v0',
              interested_vocational_stream: 'STREAM_FAKE',
            },
          },
          {
            id: 'fa000000-0000-0000-0000-000000000004',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Invalid Job',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v0',
              interested_job: 'JOB_ASTRONAUT',
            },
          },
          {
            id: 'fa000000-0000-0000-0000-000000000005',
            base_version: 0,
            data: {
              household_id: validHouseholdId,
              name: 'Invalid GCE_OL',
              age: 30,
              gender: 'M',
              consent_given: true,
              consent_version: 'consent.v0',
              education: 'GCE_OL',
            },
          },
        ],
      };

      const res = await service.pushRecords(caller, dto);
      expect(res.results.length).toBe(5);
      expect(res.results[0].status).toBe('rejected');
      expect(res.results[0].code).toBe('INVALID_LOOKUP');
      expect(res.results[1].status).toBe('rejected');
      expect(res.results[1].code).toBe('INVALID_LOOKUP');
      expect(res.results[2].status).toBe('rejected');
      expect(res.results[2].code).toBe('INVALID_LOOKUP');
      expect(res.results[3].status).toBe('rejected');
      expect(res.results[3].code).toBe('INVALID_LOOKUP');
      expect(res.results[4].status).toBe('rejected');
      expect(res.results[4].code).toBe('INVALID_LOOKUP');
    });
  });

  it('never accepts a record that was permanently deleted', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    mockPrisma.deletedRecord.findMany.mockResolvedValueOnce([{ id }]);
    const queryRaw = mockPrisma.$queryRawUnsafe;
    queryRaw.mockClear();

    const res = await service.pushRecords(
      {
        userId: '11111111-1111-1111-1111-111111111111',
        role: UserRole.team_member,
        teamId: '22222222-2222-2222-2222-222222222222',
      },
      {
        device_id: 'dev-1',
        app_version: '2.0.0',
        schema_version: 2,
        records: [
          {
            id,
            base_version: 0,
            data: {
              household_id: '77777777-7777-7777-7777-777777777777',
              name: 'Nimal Bandara',
              age: 30,
              gender: 'M',
              info_provided_by: 'self',
              consent_given: true,
              consent_version: 'consent.v0',
            },
          },
        ],
      },
    );

    expect(res.results[0].code).toBe('RECORD_DELETED');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('Incremental Changes: GET /v1/sync/changes returns updated and deleted households', async () => {
    const mockUpdatedHouseholds = [
      {
        id: 'house-updated-1',
        gnId: caller.gnId,
        teamId: caller.teamId,
        districtId: caller.districtId,
        dsId: caller.dsId,
        serialNo: 10,
        houseNo: 'HN-10',
        houseNoNorm: 'HN-10',
        houseLeaderName: 'Leader 10',
        address: '10 High Street',
        villageName: 'Sample Village',
        isEpf: false,
        isEtf: false,
        isAswesuma: false,
        isSamurdhi: false,
        hasSpecialNeeds: false,
        targetFemale: 1,
        targetMale: 1,
        ageGroupMin: 20,
        ageGroupMax: 40,
        langSinhala: true,
        langTamil: false,
        langEnglish: false,
        version: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const mockDeletedHouseholds = [
      {
        id: 'house-deleted-2',
        deletedAt: new Date(),
        deletedReason: 'Demolished',
      },
    ];

    mockPrisma.household.findMany.mockResolvedValueOnce(mockUpdatedHouseholds);
    mockPrisma.deletedRecord.findMany
      .mockResolvedValueOnce(mockDeletedHouseholds)
      .mockResolvedValueOnce([{ id: 'client-deleted-1', deletedAt: new Date() }]);

    const changes = await service.getChanges(caller, '2026-10-30T00:00:00Z');
    expect(changes.serverTime).toBeDefined();
    expect(changes.households.length).toBe(1);
    expect(changes.households[0].id).toBe('house-updated-1');
    expect(changes.deletedHouseholds.length).toBe(1);
    expect(changes.deletedHouseholds[0].id).toBe('house-deleted-2');
    expect(changes.deletedClients).toEqual(['client-deleted-1']);
  });

  it('drops unassignments for houses currently on team (re-claimed houses) and returns clients', async () => {
    const caller: ScopeContext = {
      userId: '11111111-1111-1111-1111-111111111111',
      role: UserRole.team_member,
      teamId: '22222222-2222-2222-2222-222222222222',
      gnId: '33333333-3333-3333-3333-333333333333',
    };

    const reClaimedHouseId = 'house-reclaimed-1';
    mockPrisma.household.findMany
      .mockResolvedValueOnce([
        {
          id: reClaimedHouseId,
          districtId: 'dist-1',
          dsId: 'ds-1',
          gnId: caller.gnId,
          teamId: caller.teamId,
          serialNo: 1,
          houseNo: '10',
          houseNoNorm: '10',
          houseLeaderName: 'Leader',
          version: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]) // updatedHouseholds
      .mockResolvedValueOnce([]) // deletedHouseholds
      .mockResolvedValueOnce([{ id: reClaimedHouseId }]); // activeOnTeam query for unassigned houses

    mockPrisma.householdUnassignment.findMany.mockResolvedValueOnce([
      {
        householdId: reClaimedHouseId,
        unassignedAt: new Date(),
      },
    ]);

    mockPrisma.client.findMany.mockResolvedValueOnce([
      {
        id: 'client-corrected-1',
        householdId: reClaimedHouseId,
        name: 'Corrected Person',
        nameNorm: 'corrected person',
        age: 35,
        gender: 'M',
        phoneRaw: '0771234567',
        phoneE164: '+94771234567',
        whatsappRaw: null,
        whatsappE164: null,
        highestEducation: 'EDU_AL_PASSED',
        highestVocational: null,
        interestedVocationalStream: null,
        interestedJob: null,
        isEpf: false,
        isEtf: false,
        isAswesuma: false,
        isSamurdhi: false,
        hasSpecialNeeds: false,
        futureHopes: [],
        infoProvidedBy: 'self',
        infoProvidedByOther: null,
        consentGiven: true,
        consentAt: new Date(),
        serverVersion: 2,
        contentHash: 'hash-corrected-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const changes = await service.getChanges(caller, '2026-10-30T00:00:00Z');
    expect(changes.households.length).toBe(1);
    expect(changes.households[0].id).toBe(reClaimedHouseId);
    // Unassignment for reClaimedHouseId should be dropped!
    expect(
      changes.deletedHouseholds.find((d) => d.id === reClaimedHouseId),
    ).toBeUndefined();
    // Corrected client should be returned!
    expect(changes.clients.length).toBe(1);
    expect(changes.clients[0].id).toBe('client-corrected-1');
    expect(changes.clients[0].name).toBe('Corrected Person');
  });

  it('getChanges uses safeServerTime buffer and supports cursor/limit pagination', async () => {
    const caller: ScopeContext = {
      userId: 'agent-1',
      role: UserRole.team_member,
      teamId: 'team-pagination-1',
      gnId: 'gn-1',
    };

    const mockHouseholds = Array.from({ length: 5 }, (_, i) => ({
      id: `house-page-${i + 1}`,
      teamId: 'team-pagination-1',
      serialNo: i + 1,
      houseNo: `H-${i + 1}`,
      houseNoNorm: `H${i + 1}`,
      houseLeaderName: `Leader ${i + 1}`,
      address: `Address ${i + 1}`,
      version: 1,
      createdAt: new Date('2026-10-30T00:00:00Z'),
      updatedAt: new Date(`2026-10-30T01:00:0${i}Z`),
    }));

    (mockPrisma.household.findMany as jest.Mock).mockResolvedValueOnce(
      mockHouseholds.slice(0, 3), // 2 items + 1 to check hasMore when limit=2
    );
    (mockPrisma.household.findMany as jest.Mock).mockResolvedValueOnce([]); // deletedHouseholds
    (mockPrisma.client.findMany as jest.Mock).mockResolvedValueOnce([]); // updatedClients

    const nowBefore = Date.now();
    const page1 = await service.getChanges(
      caller,
      '2026-10-30T00:00:00Z',
      undefined,
      2,
    );

    // Verify safeServerTime is buffered backward by ~2 minutes (longer than the slowest write)
    const serverTimeMs = new Date(page1.serverTime).getTime();
    expect(serverTimeMs).toBeLessThanOrEqual(nowBefore - 119_000);
    expect(serverTimeMs).toBeGreaterThanOrEqual(nowBefore - 130_000);

    // Verify pagination metadata
    expect(page1.households.length).toBe(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeDefined();
    const decodedCursor1 = JSON.parse(
      Buffer.from(page1.nextCursor!, 'base64url').toString('utf8'),
    );
    expect(decodedCursor1.h.id).toBe('house-page-2');
  });

  it('pages correctly across >500 houses sharing identical timestamp using composite (updatedAt, id) cursor', async () => {
    const caller: ScopeContext = {
      userId: 'agent-1',
      role: UserRole.team_member,
      teamId: 'team-tie-1',
      gnId: 'gn-1',
    };

    const sharedTimestamp = new Date('2026-10-30T10:00:00.000Z');
    // Generate 600 houses sharing the EXACT same updatedAt timestamp
    const all600Households = Array.from({ length: 600 }, (_, i) => {
      const padIndex = String(i + 1).padStart(3, '0');
      return {
        id: `house-bulk-${padIndex}`,
        teamId: 'team-tie-1',
        serialNo: i + 1,
        houseNo: `H-${padIndex}`,
        houseNoNorm: `H${padIndex}`,
        houseLeaderName: `Leader ${padIndex}`,
        address: `Address ${padIndex}`,
        version: 1,
        createdAt: sharedTimestamp,
        updatedAt: sharedTimestamp,
      };
    });

    // Page 1: fetch first 500 (Prisma takes limit + 1 = 501)
    (mockPrisma.household.findMany as jest.Mock).mockImplementationOnce(
      (args) => {
        expect(args.orderBy).toEqual([{ updatedAt: 'asc' }, { id: 'asc' }]);
        expect(args.take).toBe(501);
        return Promise.resolve(all600Households.slice(0, 501));
      },
    );
    (mockPrisma.client.findMany as jest.Mock).mockResolvedValueOnce([]); // updatedClients

    const page1 = await service.getChanges(
      caller,
      '2026-10-30T00:00:00Z',
      undefined,
      500,
    );

    expect(page1.households.length).toBe(500);
    expect(page1.hasMore).toBe(true);
    const decodedCursor = JSON.parse(
      Buffer.from(page1.nextCursor!, 'base64url').toString('utf8'),
    );
    expect(decodedCursor.h.id).toBe('house-bulk-500');

    // Page 2: fetch remaining using composite nextCursor
    (mockPrisma.household.findMany as jest.Mock).mockImplementationOnce(
      (args) => {
        expect(args.orderBy).toEqual([{ updatedAt: 'asc' }, { id: 'asc' }]);
        expect(args.take).toBe(501);
        expect(args.where.AND).toBeDefined();
        return Promise.resolve(all600Households.slice(500));
      },
    );
    (mockPrisma.client.findMany as jest.Mock).mockResolvedValueOnce([]); // updatedClients

    const page2 = await service.getChanges(
      caller,
      '2026-10-30T00:00:00Z',
      page1.nextCursor!,
      500,
    );

    expect(page2.households.length).toBe(100);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();

    // Verify union of IDs across page1 and page2 has no duplicates and no missing items
    const collectedIds = new Set([
      ...page1.households.map((h) => h.id),
      ...page2.households.map((h) => h.id),
    ]);
    expect(collectedIds.size).toBe(600);
    expect(collectedIds.has('house-bulk-001')).toBe(true);
    expect(collectedIds.has('house-bulk-500')).toBe(true);
    expect(collectedIds.has('house-bulk-501')).toBe(true);
    expect(collectedIds.has('house-bulk-600')).toBe(true);
  });

  describe('Finished Household Sync: Idempotency & Per-ID Results', () => {
    it('returns per-id results and avoids re-stamping completed houses', async () => {
      const houseInScope = 'h-in-scope';
      const houseAlreadyDone = 'h-already-done';
      const houseOutOfScope = 'h-out-of-scope';

      (mockPrisma.household.findMany as jest.Mock).mockResolvedValueOnce([
        {
          id: houseInScope,
          teamId: caller.teamId,
          visitStatus: 'in_progress',
        },
        {
          id: houseAlreadyDone,
          teamId: caller.teamId,
          visitStatus: 'completed',
        },
        {
          id: houseOutOfScope,
          teamId: 'different-team',
          visitStatus: 'in_progress',
        },
      ]);

      const res = await service.pushRecords(caller, {
        device_id: 'dev-1',
        app_version: '1.0.0',
        records: [],
        finishedHouseholdIds: [
          houseInScope,
          houseAlreadyDone,
          houseOutOfScope,
          'non-existent-house',
        ],
      });

      expect(res.results).toEqual([]);
      expect(res.finishedHouseholds).toBeDefined();
      expect(res.finishedHouseholds).toHaveLength(4);

      const inScopeRes = res.finishedHouseholds?.find(
        (f) => f.id === houseInScope,
      );
      expect(inScopeRes?.status).toBe('ok');

      const alreadyDoneRes = res.finishedHouseholds?.find(
        (f) => f.id === houseAlreadyDone,
      );
      expect(alreadyDoneRes?.status).toBe('already_finished');

      const outOfScopeRes = res.finishedHouseholds?.find(
        (f) => f.id === houseOutOfScope,
      );
      expect(outOfScopeRes?.status).toBe('forbidden');

      const notFoundRes = res.finishedHouseholds?.find(
        (f) => f.id === 'non-existent-house',
      );
      expect(notFoundRes?.status).toBe('not_found');

      // Verify updateMany was called only for houseInScope
      expect(mockPrisma.household.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: [houseInScope] },
          visitStatus: { not: 'completed' },
        },
        data: expect.objectContaining({
          visitStatus: 'completed',
        }),
      });
    });
  });
});
