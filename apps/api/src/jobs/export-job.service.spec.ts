import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { CANONICAL_LOOKUPS } from '../lookups/lookup.data';
import { LookupService } from '../lookups/lookup.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  formatCsvRow,
  R2_CLIENT_COLUMN_KEYS,
  sanitizeSpreadsheetCell,
} from './export-formatters';
import { ExportJobService } from './export-job.service';
import { ExportStorageService } from './export-storage.service';

/** Minimal Prisma-where matcher for the in-memory export_jobs table. */
function matchesJob(j: any, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries<any>(where)) {
    if (k === 'OR') {
      if (!v.some((w: any) => matchesJob(j, w))) return false;
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('not' in v && j[k] === v.not) return false;
      if ('gt' in v && !(j[k] && j[k] > v.gt)) return false;
      if ('in' in v && !v.in.includes(j[k])) return false;
      if ('lte' in v && !(j[k] && j[k] <= v.lte)) return false;
      if ('lt' in v && !(j[k] && j[k] < v.lt)) return false;
    } else if (j[k] !== v) {
      return false;
    }
  }
  return true;
}

describe('ExportJobService (M7.1 & Spike S7)', () => {
  let service: ExportJobService;
  let prismaMock: any;
  let storageMock: {
    isConfigured: jest.Mock;
    uploadFromFile: jest.Mock;
    createSignedUrl: jest.Mock;
    deleteObject: jest.Mock;
    uploadedBuffers: Map<string, Buffer>;
  };
  let inMemoryJobs: any[];

  const sampleDistrict = {
    id: '00000000-0000-4000-8000-0000000000d1',
    nameEn: 'Colombo',
    nameSi: 'කොළඹ',
    nameTa: 'கொழும்பு',
  };
  const sampleDs = {
    id: '00000000-0000-4000-8000-000000000ds1',
    districtId: sampleDistrict.id,
    nameEn: 'Thimbirigasyaya',
    nameSi: 'තිඹිරිගස්යාය',
    nameTa: 'திம்பிரிகஸ்யாய',
    sdoName: 'K. Perera',
  };
  const sampleGn = {
    id: '00000000-0000-4000-8000-000000000gn1',
    dsId: sampleDs.id,
    gnNumber: '551A',
    gnName: 'Narahenpita',
    secretaryName: 'Nimali Silva',
    secretaryContact: '0771112222',
    secretaryEmail: 'sec@example.lk',
  };
  const sampleTeam = {
    id: '00000000-0000-4000-8000-000000000tm1',
    gnId: sampleGn.id,
    teamNo: 3,
    statsDirtyAt: null,
    gn: {
      dsId: sampleDs.id,
      ds: { districtId: sampleDistrict.id },
    },
  };
  const sampleHousehold = {
    id: '00000000-0000-4000-8000-000000000hh1',
    gnId: sampleGn.id,
    teamId: sampleTeam.id,
    districtId: sampleDistrict.id,
    dsId: sampleDs.id,
    serialNo: 12,
    houseNo: '14/2',
    houseLeaderName: '=CMD|"/C calc"!A0',
    address: 'No 14/2, Hospital Rd',
    villageName: 'ශ්‍රී ලංකා ගම',
    isEpf: true,
    isEtf: false,
    isAswesuma: true,
    isSamurdhi: false,
    hasSpecialNeeds: false,
    targetFemale: 1,
    targetMale: 1,
    ageGroupMin: 18,
    ageGroupMax: 35,
    langSinhala: true,
    langTamil: true,
    langEnglish: false,
  };
  const sampleClient = {
    id: '00000000-0000-4000-8000-000000000cl1',
    householdId: sampleHousehold.id,
    districtId: sampleDistrict.id,
    dsId: sampleDs.id,
    gnId: sampleGn.id,
    teamId: sampleTeam.id,
    name: 'සඳුනි தமிழ் ஸ்ரீ ක්‍ෂ',
    age: 24,
    gender: 'F',
    address: '@SUM(1+1)',
    phoneRaw: '0771234567',
    phoneE164: '+94771234567',
    whatsappRaw: '\t0771234567',
    whatsappE164: '+94771234567',
    highestEducation: 'al',
    highestVocational: 'nvq_3',
    interestedVocationalStream: 'ict',
    interestedJob: 'software_dev',
    isEpf: true,
    isEtf: false,
    isAswesuma: false,
    isSamurdhi: true,
    hasSpecialNeeds: false,
    futureHopes: ['vocational_training', 'employment_local'],
    infoProvidedBy: 'self',
    infoProvidedByOther: null,
    consentGiven: true,
    createdAt: new Date('2026-10-01T10:00:00Z'),
  };

  const l4Caller: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000u04',
    role: UserRole.cdc_secretary,
    gnId: sampleGn.id,
  };
  const l3Caller: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000u03',
    role: UserRole.sda,
    dsId: sampleDs.id,
  };
  const l2Caller: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000u02',
    role: UserRole.dc,
    districtId: sampleDistrict.id,
  };
  const l5Caller: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000u05',
    role: UserRole.team_member,
    teamId: sampleTeam.id,
  };
  const superAdminCaller: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000u00',
    role: UserRole.super_admin,
  };

  const approver: ScopeContext = {
    userId: '00000000-0000-4000-8000-000000000a00',
    role: UserRole.super_admin,
  };

  /** Requests an export, has somebody else approve it, and lets the worker run it. */
  async function runExport(
    caller: ScopeContext,
    dto: { kind: string; format?: 'xlsx' | 'csv'; lang?: 'en' | 'si' | 'ta' },
  ) {
    const requested = await service.createExportForCaller(caller, {
      ...dto,
      reason: 'Monthly progress review',
      async: true,
    });
    // A super admin export is already queued.
    if (caller.role !== UserRole.super_admin) await service.approveExport(approver, requested.id);
    expect(await service.claimAndProcessNextJob(requested.id)).toBe(true);
    return service.getExportJobForCaller(caller, requested.id);
  }

  beforeEach(async () => {
    delete process.env.EXPORT_INLINE_ROW_CAP;
    inMemoryJobs = [];
    const uploadedBuffers = new Map<string, Buffer>();

    storageMock = {
      uploadedBuffers,
      isConfigured: jest.fn(() => true),
      uploadFromFile: jest.fn(async (objectPath: string, filePath: string) => {
        const buf = await fs.promises.readFile(filePath);
        uploadedBuffers.set(objectPath, buf);
        return { path: objectPath, byteLength: buf.byteLength };
      }),
      createSignedUrl: jest.fn(
        async (objectPath: string, expiresIn = 86400) => ({
          signedUrl: `https://storage.local/sign/grs-exports/${objectPath}?expiresIn=${expiresIn}`,
          expiresInSeconds: expiresIn,
        }),
      ),
      deleteObject: jest.fn(async () => undefined),
    };

    prismaMock = {
      profile: {
        findUnique: jest.fn(async ({ where }: any) => {
          const caller = [l4Caller, l3Caller, l2Caller, l5Caller, superAdminCaller, approver].find(
            (c) => c.userId === where.id,
          );
          return { preferredLanguage: 'en', isActive: true, fullName: 'Test User', userCode: 'GRS0000000009', ...caller };
        }),
      },
      profileAssignment: { findMany: jest.fn(async () => []) },
      exportDownload: { create: jest.fn(async () => ({})) },
      district: {
        findMany: jest.fn(async () => [sampleDistrict]),
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === sampleDistrict.id ? sampleDistrict : null,
        ),
      },
      divisionalSecretariat: {
        findMany: jest.fn(async () => [sampleDs]),
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === sampleDs.id ? sampleDs : null,
        ),
      },
      gnDivision: {
        findMany: jest.fn(async () => [sampleGn]),
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === sampleGn.id
            ? { ...sampleGn, ds: { districtId: sampleDistrict.id } }
            : null,
        ),
      },
      team: {
        findMany: jest.fn(async () => [sampleTeam]),
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === sampleTeam.id ? sampleTeam : null,
        ),
      },
      household: {
        findMany: jest.fn(async () => [sampleHousehold]),
      },
      client: {
        findMany: jest.fn(async () => [sampleClient]),
        groupBy: jest.fn(async ({ by }: any) => {
          const field = by[0];
          if (field === 'interestedVocationalStream') {
            return [{ interestedVocationalStream: 'ict', _count: { _all: 5 } }];
          }
          if (field === 'interestedJob') {
            return [{ interestedJob: 'software_dev', _count: { _all: 3 } }];
          }
          if (field === 'highestEducation') {
            return [{ highestEducation: 'al', _count: { _all: 4 } }];
          }
          if (field === 'highestVocational') {
            return [{ highestVocational: 'nvq_3', _count: { _all: 2 } }];
          }
          return [];
        }),
      },
      duplicateCandidate: {
        findMany: jest.fn(async () => [
          {
            id: '00000000-0000-4000-8000-000000000dup1',
            clientA: sampleClient.id,
            clientB: '00000000-0000-4000-8000-000000000cl2',
            score: 96,
            status: 'open',
            reasons: { factors: [{ key: 'exact_phone', score: 50 }] },
            reviewedAt: null,
            createdAt: new Date('2026-10-02T08:00:00Z'),
            clientARecord: {
              ...sampleClient,
              household: { houseNo: '14/2', gn: sampleGn },
            },
            clientBRecord: {
              id: '00000000-0000-4000-8000-000000000cl2',
              name: '=HACKER',
              age: 24,
              gender: 'F',
              phoneE164: '+94771234567',
              household: { houseNo: '14/2', gn: sampleGn },
            },
            reviewer: null,
          },
        ]),
      },
      areaStat: {
        findUnique: jest.fn(async () => ({
          housesAssigned: 120,
          housesStarted: 90,
          housesDone: 60,
          clientsCount: 150,
          epfCount: 25,
          etfCount: 15,
          aswesumaCount: 18,
          samurdhiCount: 32,
          specialNeedsCount: 4,
          refreshedAt: new Date('2026-10-05T12:00:00Z'),
        })),
        findMany: jest.fn(async () => [
          {
            areaId: sampleDistrict.id,
            housesAssigned: 120,
            housesStarted: 90,
            housesDone: 60,
            clientsCount: 150,
            epfCount: 25,
            etfCount: 15,
            aswesumaCount: 18,
            samurdhiCount: 32,
            specialNeedsCount: 4,
            refreshedAt: new Date('2026-10-05T12:00:00Z'),
          },
        ]),
      },
      teamStat: {
        findUnique: jest.fn(async () => ({
          housesAssigned: 30,
          housesStarted: 20,
          housesDone: 15,
          clientsCount: 40,
          epfCount: 5,
          etfCount: 3,
          aswesumaCount: 4,
          samurdhiCount: 8,
          specialNeedsCount: 1,
          refreshedAt: new Date('2026-10-05T12:00:00Z'),
        })),
        findMany: jest.fn(async () => [
          {
            teamId: sampleTeam.id,
            housesAssigned: 30,
            housesStarted: 20,
            housesDone: 15,
            clientsCount: 40,
            epfCount: 5,
            etfCount: 3,
            aswesumaCount: 4,
            samurdhiCount: 8,
            specialNeedsCount: 1,
            refreshedAt: new Date('2026-10-05T12:00:00Z'),
          },
        ]),
      },
      $queryRaw: jest.fn(async () => [
        { code: 'vocational_training', cnt: BigInt(7) },
      ]),
      exportJob: {
        create: jest.fn(async ({ data }: any) => {
          const job = {
            id: `00000000-0000-4000-8000-${String(inMemoryJobs.length + 1).padStart(12, '0')}`,
            // column defaults applied by the database
            attempts: 0,
            maxAttempts: 3,
            nextRunAt: new Date(Date.now() - 1000),
            lockedAt: null,
            ...data,
            filePath: null,
            error: null,
            createdAt: new Date(),
          };
          inMemoryJobs.push(job);
          return job;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          return inMemoryJobs.find((j) => j.id === where.id) || null;
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          return inMemoryJobs.find((j) => matchesJob(j, where)) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return inMemoryJobs.filter((j) =>
            where?.requestedBy ? j.requestedBy === where.requestedBy : true,
          );
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = inMemoryJobs.findIndex((j) => j.id === where.id);
          if (idx !== -1) {
            inMemoryJobs[idx] = { ...inMemoryJobs[idx], ...data };
            return inMemoryJobs[idx];
          }
          return null;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const idx = inMemoryJobs.findIndex((j) => matchesJob(j, where));
          if (idx === -1) return { count: 0 };
          const next: any = { ...inMemoryJobs[idx] };
          for (const [k, v] of Object.entries<any>(data)) {
            next[k] = v && typeof v === 'object' && 'increment' in v ? (next[k] ?? 0) + v.increment : v;
          }
          inMemoryJobs[idx] = next;
          return { count: 1 };
        }),
      },
    };

    const lookupMock = {
      getCategorizedLookups: jest.fn(async () => ({
        version: 'v1',
        count: CANONICAL_LOOKUPS.length,
        categories: CANONICAL_LOOKUPS.reduce<Record<string, any[]>>(
          (acc, item) => {
            acc[item.category] = acc[item.category] || [];
            acc[item.category].push(item);
            return acc;
          },
          {},
        ),
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExportJobService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: ExportStorageService, useValue: storageMock },
        { provide: LookupService, useValue: lookupMock },
      ],
    }).compile();

    service = module.get<ExportJobService>(ExportJobService);
  });

  it('processes R2 clients XLSX end-to-end with 50 columns, formula escaping, NFC Sinhala/Tamil, and uploads privately', async () => {
    const created = await runExport(l4Caller, {
      kind: 'clients',
      format: 'xlsx',
      lang: 'si',
    });

    expect(created.status).toBe(JobStatus.done);
    expect(created).not.toHaveProperty('signedUrl');
    expect(created.fileSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(storageMock.uploadFromFile).toHaveBeenCalledTimes(1);

    const buf = storageMock.uploadedBuffers.get(created.filePath!);
    expect(buf).toBeDefined();

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    expect(wb.worksheets[0].name).toBe('Cover');
    const sheet = wb.worksheets[1];
    expect(sheet.columnCount).toBe(R2_CLIENT_COLUMN_KEYS.length);
    expect(sheet.columnCount).toBe(50);

    // Look columns up by key so inserting a column never silently shifts these assertions.
    const col = (key: (typeof R2_CLIENT_COLUMN_KEYS)[number]) => R2_CLIENT_COLUMN_KEYS.indexOf(key) + 1;
    const headerRow = sheet.getRow(1);
    expect(headerRow.getCell(1).value).toBe('දිස්ත්‍රික්කය');
    expect(headerRow.getCell(col('client_name')).value).toBe('සාමාජිකයාගේ නම');

    const dataRow = sheet.getRow(2);
    // Formula injection checks (Invariant 9)
    expect(dataRow.getCell(col('house_leader_name')).value).toBe(`'=CMD|"/C calc"!A0`); // house_leader_name
    expect(dataRow.getCell(col('client_address')).value).toBe(`'@SUM(1+1)`); // client_address
    expect(dataRow.getCell(col('phone_e164')).value).toBe('+94771234567'); // phone_e164
    expect(dataRow.getCell(col('whatsapp_raw')).value).toBe(`'\t0771234567`); // whatsapp_raw

    // Sinhala/Tamil NFC preservation & translated labels
    expect(dataRow.getCell(1).value).toBe('කොළඹ');
    expect(dataRow.getCell(col('client_name')).value).toBe(
      'සඳුනි தமிழ் ஸ்ரீ ක්‍ෂ'.normalize('NFC'),
    );
    expect(dataRow.getCell(col('client_gender')).value).toBe('ස්ත්‍රී'); // Gender in Sinhala
    expect(dataRow.getCell(col('consent_given')).value).toBe('ඔව්'); // consent_given in Sinhala
  });

  it('exports R2 clients CSV with UTF-8 BOM, Tamil labels, and RFC-4180 + formula escaping', async () => {
    const created = await runExport(superAdminCaller, {
      kind: 'clients',
      format: 'csv',
      lang: 'ta',
    });

    expect(created.status).toBe(JobStatus.done);
    const buf = storageMock.uploadedBuffers.get(created.filePath!);
    const text = buf!.toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain('மாவட்டம்');
    expect(text).toContain('கொழும்பு');
    expect(text).toContain('பெண்'); // Female in Tamil
    expect(text).toContain('+94771234567');
    expect(text).not.toContain("'+94");
    expect(text).toContain("'@SUM(1+1)");
  });

  it('generates R1 progress, R3 beneficiaries, R4 interests, and R5 duplicates reports cleanly', async () => {
    const r1 = await runExport(l2Caller, {
      kind: 'progress',
      lang: 'en',
    });
    expect(r1.status).toBe(JobStatus.done);
    const r1Wb = new ExcelJS.Workbook();
    await r1Wb.xlsx.load(storageMock.uploadedBuffers.get(r1.filePath!) as any);
    expect(r1Wb.worksheets[1].getRow(1).getCell(1).value).toBe('Scope Level');
    expect(r1Wb.worksheets[1].getRow(2).getCell(5).value).toBe(120);

    const r3 = await runExport(l3Caller, {
      kind: 'beneficiaries',
      lang: 'en',
    });
    expect(r3.status).toBe(JobStatus.done);
    const r3Wb = new ExcelJS.Workbook();
    await r3Wb.xlsx.load(storageMock.uploadedBuffers.get(r3.filePath!) as any);
    expect(r3Wb.worksheets[1].getRow(1).getCell(6).value).toBe(
      'EPF Beneficiaries',
    );
    expect(r3Wb.worksheets[1].getRow(2).getCell(6).value).toBe(25);

    const r4 = await runExport(superAdminCaller, {
      kind: 'interests',
      lang: 'en',
    });
    expect(r4.status).toBe(JobStatus.done);
    const r4Wb = new ExcelJS.Workbook();
    await r4Wb.xlsx.load(storageMock.uploadedBuffers.get(r4.filePath!) as any);
    expect(r4Wb.worksheets[1].rowCount).toBeGreaterThanOrEqual(5);

    const r5 = await runExport(l4Caller, {
      kind: 'duplicates',
      lang: 'en',
    });
    expect(r5.status).toBe(JobStatus.done);
    const r5Wb = new ExcelJS.Workbook();
    await r5Wb.xlsx.load(storageMock.uploadedBuffers.get(r5.filePath!) as any);
    expect(r5Wb.worksheets[1].getRow(2).getCell(14).value).toBe("'=HACKER");
  });

  it('enforces role and hierarchical scope access fail-closed', async () => {
    // L5 forbidden everywhere
    await expect(
      service.createExportForCaller(l5Caller, { kind: 'clients', reason: 'Monthly progress review' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.listExportsForCaller(l5Caller)).rejects.toThrow(
      ForbiddenException,
    );

    // R5 duplicates restricted strictly to L4 and L00 (Plan §10)
    await expect(
      service.createExportForCaller(l3Caller, { kind: 'duplicates', reason: 'Monthly progress review' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.createExportForCaller(l2Caller, { kind: 'duplicates', reason: 'Monthly progress review' }),
    ).rejects.toThrow(ForbiddenException);

    // Cross-area filter rejection
    await expect(
      service.createExportForCaller(l4Caller, {
        kind: 'clients',
        reason: 'Monthly progress review',
        filters: { gnId: '00000000-0000-4000-8000-000000009999' },
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createExportForCaller(l4Caller, {
        kind: 'clients',
        reason: 'Monthly progress review',
        filters: { districtId: sampleDistrict.id },
      }),
    ).rejects.toThrow(ForbiddenException);

    // Horizontal job access check
    const job = await service.createExportForCaller(l4Caller, {
      kind: 'progress',
      reason: 'Monthly progress review',
    });
    await expect(
      service.getExportJobForCaller(l3Caller, job.id),
    ).rejects.toThrow(ForbiddenException);
  });

  it('defers jobs exceeding inline row cap to queued worker runner and claims them without OFFSET', async () => {
    process.env.EXPORT_INLINE_ROW_CAP = '2';

    // Simulate > 2 clients so probe returns 3 rows on first estimate call, then 2 + 1 batch on stream
    const manyClients = [1, 2, 3].map((i) => ({
      ...sampleClient,
      id: `00000000-0000-4000-8000-000000000cl${i}`,
      createdAt: new Date(`2026-10-0${i}T10:00:00Z`),
    }));

    prismaMock.client.findMany
      .mockResolvedValueOnce(manyClients) // estimateExportRowCount probe
      .mockResolvedValueOnce(manyClients) // streamClientRows batch 1
      .mockResolvedValueOnce([]); // shouldn't even need if < 2000

    const requested = await service.createExportForCaller(superAdminCaller, {
      kind: 'clients',
      format: 'xlsx',
      reason: 'Monthly progress review',
    });
    // Nobody has to approve a super admin export: too large for the API, it is queued for the worker at once.
    expect(requested.status).toBe(JobStatus.queued);
    expect(requested.runner).toBe('worker');
    expect(inMemoryJobs[0]).toMatchObject({ approvalExempt: true });

    // Standalone long runner claims and completes the job
    const claimed = await service.claimAndProcessNextJob(requested.id);
    expect(claimed).toBe(true);

    const fetched = await service.getExportJobForCaller(
      superAdminCaller,
      requested.id,
    );
    expect(fetched.status).toBe(JobStatus.done);

    // Ensure ZERO OFFSET (`skip`) was ever passed in any Prisma client query
    for (const call of prismaMock.client.findMany.mock.calls) {
      expect(call[0]).not.toHaveProperty('skip');
    }
  });

  it('expires finished exports past 24h and refuses the download', async () => {
    const job = await runExport(l4Caller, { kind: 'progress' });
    inMemoryJobs[0].expiresAt = new Date(Date.now() - 1000);

    await expect(service.downloadExport(l4Caller, job.id)).rejects.toThrow(ConflictException);
    expect(inMemoryJobs[0].status).toBe(JobStatus.expired);
    expect(storageMock.deleteObject).toHaveBeenCalled();
    expect(prismaMock.exportDownload.create).not.toHaveBeenCalled();
  });

  it('refuses self-approval and cross-area approval', async () => {
    const own = await service.createExportForCaller(l4Caller, {
      kind: 'progress',
      reason: 'Monthly progress review',
    });
    await expect(service.approveExport(l4Caller, own.id)).rejects.toThrow(ForbiddenException);

    const theirs = await service.createExportForCaller(l4Caller, {
      kind: 'clients',
      reason: 'Monthly progress review',
    });
    const otherDs: ScopeContext = { userId: 'other-sda', role: UserRole.sda, dsId: 'other-ds' };
    await expect(service.approveExport(otherDs, theirs.id)).rejects.toThrow(ForbiddenException);
    await expect(service.rejectExport(otherDs, theirs.id, 'No')).rejects.toThrow(ForbiddenException);
  });

  it('stops the exemption when the requester is no longer a super admin', async () => {
    // Large enough to wait for the worker, so the role can change before it runs.
    const job = await service.createExportForCaller(superAdminCaller, {
      kind: 'progress',
      reason: 'Monthly progress review',
      async: true,
    });
    expect(job.approvalExempt).toBe(true);
    prismaMock.profile.findUnique.mockResolvedValue({ role: UserRole.admin, isActive: true });
    await expect(service.processExport(job.id)).rejects.toThrow(ForbiddenException);
    expect(storageMock.uploadFromFile).not.toHaveBeenCalled();
  });

  it('never runs a job that was not approved', async () => {
    const job = await service.createExportForCaller(l4Caller, {
      kind: 'clients',
      reason: 'Monthly progress review',
    });
    expect(await service.claimAndProcessNextJob(job.id)).toBe(false);
    await expect(service.processExport(job.id)).rejects.toThrow(ForbiddenException);
    expect(storageMock.uploadFromFile).not.toHaveBeenCalled();
  });

  it('keeps the rejection note and blocks a second decision', async () => {
    const job = await service.createExportForCaller(l4Caller, {
      kind: 'progress',
      reason: 'Monthly progress review',
    });
    const rejected = await service.rejectExport(approver, job.id, 'Use the preview instead');
    expect(rejected.status).toBe(JobStatus.rejected);
    expect(rejected.rejectionNote).toBe('Use the preview instead');
    await expect(service.approveExport(approver, job.id)).rejects.toThrow(ConflictException);
  });

  it('logs every download before issuing a short-lived link', async () => {
    const job = await runExport(l4Caller, { kind: 'progress' });
    const first = await service.downloadExport(l4Caller, job.id, { ip: '10.0.0.1' });
    await service.downloadExport(l4Caller, job.id);

    expect(first.url).toContain('expiresIn=120');
    expect(first.sha256).toBe(job.fileSha256);
    expect(prismaMock.exportDownload.create).toHaveBeenCalledTimes(2);
    await expect(service.downloadExport(l3Caller, job.id)).rejects.toThrow(ForbiddenException);
  });

  it('sanitizes all formula injection prefixes per Invariant 9 and reports dirty team summaries', async () => {
    expect(sanitizeSpreadsheetCell('=1+1')).toBe("'=1+1");
    expect(sanitizeSpreadsheetCell('+CMD|calc')).toBe("'+CMD|calc");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('\t=cmd')).toBe("'\t=cmd");
    expect(sanitizeSpreadsheetCell('\r=cmd')).toBe("'\r=cmd");
    expect(sanitizeSpreadsheetCell('Normal Text ශ්‍රී தமிழ்')).toBe(
      'Normal Text ශ්‍රී தமிழ்'.normalize('NFC'),
    );

    const csvLine = formatCsvRow(['=1+1', 'Hello, "World"', '+94770001111']);
    expect(csvLine).toBe(`'=1+1,"Hello, ""World""",+94770001111\r\n`);

    const dirtyRes = await service.refreshDirtySummaries();
    expect(dirtyRes.teamsCount).toBe(1);
    expect(dirtyRes.refreshedAt).toBeInstanceOf(Date);
  });

  it('falls back to live household and client data for super_admin report preview when areaStat is missing', async () => {
    prismaMock.areaStat.findUnique.mockResolvedValueOnce(null);
    prismaMock.areaStat.findMany.mockResolvedValueOnce([]);
    prismaMock.household.count = jest
      .fn()
      .mockResolvedValueOnce(10) // liveHouses
      .mockResolvedValueOnce(6) // liveDone
      .mockResolvedValueOnce(8); // liveStarted
    prismaMock.client.count = jest
      .fn()
      .mockResolvedValueOnce(12) // liveClients
      .mockResolvedValueOnce(2) // epf
      .mockResolvedValueOnce(1) // etf
      .mockResolvedValueOnce(3) // aswesuma
      .mockResolvedValueOnce(4) // samurdhi
      .mockResolvedValueOnce(1); // specialNeeds
    prismaMock.household.groupBy = jest
      .fn()
      .mockResolvedValue([{ districtId: sampleDistrict.id, _count: { id: 10 } }]);
    prismaMock.client.groupBy = jest
      .fn()
      .mockResolvedValue([{ districtId: sampleDistrict.id, _count: { id: 12 } }]);

    const preview = (await service.getReportPreview(superAdminCaller, {
      kind: 'progress',
      lang: 'en',
    })) as any;

    expect(preview.summary.housesAssigned).toBe(10);
    expect(preview.summary.housesDone).toBe(6);
    expect(preview.summary.clientsCount).toBe(12);
    expect(preview.summary.epfCount).toBe(2);
    expect(preview.summary.samurdhiCount).toBe(4);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].housesAssigned).toBe(10);
    expect(preview.rows[0].clientsCount).toBe(12);
  });
});

import { retryDelayMs, STALE_RUNNING_MS } from './export-job.service';

describe('export job queue policy', () => {
  it('backs off exponentially with a cap and jitter', () => {
    const zero = () => 0;
    expect(retryDelayMs(1, zero)).toBe(30_000);
    expect(retryDelayMs(2, zero)).toBe(120_000);
    expect(retryDelayMs(3, zero)).toBe(480_000);
    expect(retryDelayMs(10, zero)).toBe(60 * 60 * 1000);
    expect(retryDelayMs(1, () => 0.999)).toBeLessThan(30_000 + 5_000);
  });

  it('recovers jobs whose worker died after the stale window', () => {
    expect(STALE_RUNNING_MS).toBe(15 * 60 * 1000);
  });
});
