import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import * as crypto from 'crypto';
import * as ExcelJS from 'exceljs';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { LookupService } from '../lookups/lookup.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { ExportJobService } from './export-job.service';
import { ExportStorageService } from './export-storage.service';

jest.setTimeout(60000);

describe('ExportJobService Real-DB & Private Storage Integration (M7.1)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let storage: ExportStorageService;
  let service: ExportJobService;

  const tag = `m7_real_${Date.now()}`;
  const districtId = crypto.randomUUID();
  const dsId = crypto.randomUUID();
  const gnId = crypto.randomUUID();
  const teamId = crypto.randomUUID();
  const requesterId = crypto.randomUUID();
  const approverId = crypto.randomUUID();
  const householdId = crypto.randomUUID();
  const clientAId = crypto.randomUUID();
  const clientBId = crypto.randomUUID();
  const dupId = crypto.randomUUID();

  const createdJobIds: string[] = [];
  const uploadedPaths: string[] = [];

  const l4Caller: ScopeContext = {
    userId: requesterId,
    role: UserRole.cdc_secretary,
    gnId,
  };

  const approver: ScopeContext = {
    userId: approverId,
    role: UserRole.sda,
    dsId,
  };

  async function runExport(
    dto: { kind: string; format?: 'xlsx' | 'csv'; lang?: 'en' | 'si' | 'ta' },
  ) {
    const requested = await service.createExportForCaller(l4Caller, {
      ...dto,
      reason: 'Real database export test',
      async: true,
    });
    createdJobIds.push(requested.id);
    await service.approveExport(approver, requested.id);
    expect(await service.claimAndProcessNextJob(requested.id)).toBe(true);
    const done = await service.getExportJobForCaller(l4Caller, requested.id);
    if (done.filePath) uploadedPaths.push(done.filePath);
    return done;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
      providers: [LookupService, ExportStorageService, ExportJobService],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    storage = moduleRef.get(ExportStorageService);
    service = new ExportJobService(
      prisma,
      storage,
      moduleRef.get(LookupService),
    );

    await prisma.district.create({
      data: {
        id: districtId,
        nameEn: `Test District ${tag}`,
        nameSi: 'කොළඹ පරීක්ෂණ',
        nameTa: 'கொழும்பு சோதனை',
      },
    });

    await prisma.divisionalSecretariat.create({
      data: {
        id: dsId,
        districtId,
        nameEn: `Test DS ${tag}`,
        nameSi: 'ප්‍රාදේශීය ලේකම්',
        nameTa: 'பிரதேச செயலகம்',
        sdoName: 'SDO Test',
      },
    });

    await prisma.gnDivision.create({
      data: {
        id: gnId,
        dsId,
        gnNumber: `999-${tag.slice(-4)}`,
        gnName: `Test GN ${tag}`,
        secretaryName: 'Secretary Test',
        secretaryContact: '0771234567',
      },
    });

    await prisma.team.create({
      data: {
        id: teamId,
        gnId,
        teamNo: 1,
      },
    });

    await prisma.profile.create({
      data: {
        id: requesterId,
        userCode: `GRS${String(Date.now()).slice(-10)}`,
        passwordHash: 'm7-test-not-for-login',
        role: UserRole.cdc_secretary,
        fullName: 'Test CDC Secretary',
        preferredLanguage: 'en',
        gnId,
        dsId,
        districtId,
      },
    });

    await prisma.profile.create({
      data: {
        id: approverId,
        userCode: `GRS${String(Date.now() + 1).slice(-10)}`,
        passwordHash: 'm7-test-not-for-login',
        role: UserRole.sda,
        fullName: 'Test SDA Approver',
        preferredLanguage: 'en',
        dsId,
        districtId,
      },
    });

    await prisma.household.create({
      data: {
        id: householdId,
        gnId,
        teamId,
        districtId,
        dsId,
        serialNo: 1,
        houseNo: '100/A',
        houseNoNorm: '100/a',
        houseLeaderName: '=CMD|calc',
        address: '100 Temple Road',
        villageName: 'ශ්‍රී ලංකා ගම',
        isEpf: true,
        targetFemale: 1,
        targetMale: 1,
        langSinhala: true,
        langTamil: true,
        createdBy: requesterId,
      },
    });

    await prisma.client.createMany({
      data: [
        {
          id: clientAId,
          householdId,
          districtId,
          dsId,
          gnId,
          teamId,
          name: 'සඳුනි தமிழ் ஸ்ரீ',
          nameNorm: 'saduni',
          age: 24,
          gender: 'F',
          address: '@SUM(1+1)',
          phoneRaw: '0771234567',
          phoneE164: '+94771234567',
          highestEducation: 'al',
          highestVocational: 'nvq_3',
          interestedVocationalStream: 'ict',
          interestedJob: 'software_dev',
          isEpf: true,
          futureHopes: ['vocational_training', 'employment_local'],
          infoProvidedBy: 'self',
          consentGiven: true,
          collectedBy: requesterId,
          collectedAt: new Date(),
          clientUpdatedAt: new Date(),
          contentHash: crypto.randomBytes(16).toString('hex'),
          createdBy: requesterId,
        },
        {
          id: clientBId,
          householdId,
          districtId,
          dsId,
          gnId,
          teamId,
          name: 'කමල් கமல்',
          nameNorm: 'kamal',
          age: 26,
          gender: 'M',
          phoneRaw: '0777654321',
          phoneE164: '+94777654321',
          highestEducation: 'ol',
          interestedVocationalStream: 'ict',
          futureHopes: ['vocational_training'],
          infoProvidedBy: 'self',
          consentGiven: true,
          collectedBy: requesterId,
          collectedAt: new Date(),
          clientUpdatedAt: new Date(),
          contentHash: crypto.randomBytes(16).toString('hex'),
          createdBy: requesterId,
        },
      ],
    });

    await prisma.duplicateCandidate.create({
      data: {
        id: dupId,
        clientA: clientAId,
        clientB: clientBId,
        score: 85,
        reasons: { factors: [{ key: 'same_household', score: 20 }] },
        status: 'open',
      },
    });

    await prisma.teamStat.create({
      data: {
        teamId,
        gnId,
        dsId,
        districtId,
        housesAssigned: 10,
        housesStarted: 5,
        housesDone: 3,
        clientsCount: 2,
        epfCount: 1,
        etfCount: 0,
        aswesumaCount: 0,
        samurdhiCount: 0,
        specialNeedsCount: 0,
      },
    });

    await prisma.areaStat.create({
      data: {
        areaType: 'gn',
        areaId: gnId,
        housesAssigned: 10,
        housesStarted: 5,
        housesDone: 3,
        clientsCount: 2,
        epfCount: 1,
        etfCount: 0,
        aswesumaCount: 0,
        samurdhiCount: 0,
        specialNeedsCount: 0,
      },
    });
  });

  afterAll(async () => {
    if (!prisma) {
      await moduleRef?.close().catch(() => undefined);
      return;
    }
    for (const p of uploadedPaths) {
      await storage.deleteObject(p).catch(() => undefined);
    }
    if (createdJobIds.length > 0) {
      await prisma.exportJob
        .deleteMany({ where: { id: { in: createdJobIds } } })
        .catch(() => undefined);
    }
    await prisma.areaStat
      .deleteMany({ where: { areaType: 'gn', areaId: gnId } })
      .catch(() => undefined);
    await prisma.teamStat
      .deleteMany({ where: { teamId } })
      .catch(() => undefined);
    await prisma.duplicateCandidate
      .deleteMany({ where: { id: dupId } })
      .catch(() => undefined);
    await prisma.client
      .deleteMany({ where: { id: { in: [clientAId, clientBId] } } })
      .catch(() => undefined);
    await prisma.household
      .deleteMany({ where: { id: householdId } })
      .catch(() => undefined);
    await prisma.team
      .deleteMany({ where: { id: teamId } })
      .catch(() => undefined);
    await prisma.profile
      .deleteMany({ where: { id: { in: [requesterId, approverId] } } })
      .catch(() => undefined);
    await prisma.gnDivision
      .deleteMany({ where: { id: gnId } })
      .catch(() => undefined);
    await prisma.divisionalSecretariat
      .deleteMany({ where: { id: dsId } })
      .catch(() => undefined);
    await prisma.district
      .deleteMany({ where: { id: districtId } })
      .catch(() => undefined);
    await moduleRef.close();
  });

  it('creates real R2 XLSX in private Supabase Storage, rejects unsigned public fetch, and downloads cleanly via 24h signed URL', async () => {
    const res = await runExport({ kind: 'clients', format: 'xlsx', lang: 'si' });
    expect(res.status).toBe(JobStatus.done);
    const link = await service.downloadExport(l4Caller, res.id);
    expect(await prisma.exportDownload.count({ where: { jobId: res.id } })).toBe(1);

    // Verify private bucket enforcement: unauthenticated/unsigned fetch must fail
    const supabaseUrl = process.env.SUPABASE_URL!.replace(/\/+$/, '');
    const publicAttempt = await fetch(
      `${supabaseUrl}/storage/v1/object/${storage.getBucketName()}/${res.filePath}`,
    );
    expect(publicAttempt.ok).toBe(false);

    // Verify signed URL download succeeds and parses valid XLSX with NFC Sinhala/Tamil + formula escaping
    const dlRes = await fetch(link.url);
    expect(dlRes.ok).toBe(true);
    const arrayBuf = await dlRes.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(arrayBuf) as any);
    const sheet = wb.worksheets[1];
    expect(sheet.columnCount).toBe(47);
    expect(sheet.rowCount).toBe(3); // 1 header + 2 clients
    expect(sheet.getRow(2).getCell(11).value).toBe("'=CMD|calc");
    expect(sheet.getRow(2).getCell(27).value).toBe(
      'සඳුනි தமிழ் ஸ்ரீ'.normalize('NFC'),
    );
  });

  // Storage-free coverage of ExportReportQueries (scope resolution + live report queries) against real Postgres.
  it('previews progress, beneficiaries, interests and duplicates from live data without touching storage', async () => {
    for (const kind of ['progress', 'beneficiaries'] as const) {
      const preview = await service.getReportPreview(l4Caller, {
        kind,
        lang: 'en',
      });
      expect(preview.kind).toBe(kind);
      expect(preview.scope).toBeDefined();
      expect(preview).toHaveProperty('summary');
      expect(Array.isArray(preview.rows)).toBe(true);
      expect(preview.rows.length).toBeGreaterThanOrEqual(1);
    }

    const interests = await service.getReportPreview(l4Caller, {
      kind: 'interests',
      lang: 'ta',
    });
    expect(interests.kind).toBe('interests');
    expect(
      (interests as { totalClients: number }).totalClients,
    ).toBeGreaterThanOrEqual(1);
    expect(interests.rows.length).toBeGreaterThanOrEqual(1);

    const duplicates = await service.getReportPreview(l4Caller, {
      kind: 'duplicates',
      lang: 'en',
    });
    expect(duplicates.kind).toBe('duplicates');
    expect(Array.isArray(duplicates.rows)).toBe(true);
  });

  it('runs R1, R3, R4 (with real UNNEST), R5, and worker-claimed async queue against real Postgres', async () => {
    const r4 = await runExport({ kind: 'interests', lang: 'ta' });
    expect(r4.status).toBe(JobStatus.done);
    for (const kind of ['progress', 'beneficiaries', 'duplicates']) {
      expect((await runExport({ kind, lang: 'en' })).status).toBe(JobStatus.done);
    }

    // The database itself refuses self-approval and running without approval.
    const pending = await service.createExportForCaller(l4Caller, {
      kind: 'clients',
      reason: 'Real database constraint test',
    });
    createdJobIds.push(pending.id);
    await expect(
      prisma.exportJob.update({ where: { id: pending.id }, data: { approverId: requesterId } }),
    ).rejects.toThrow();
    await expect(
      prisma.exportJob.update({ where: { id: pending.id }, data: { status: JobStatus.queued } }),
    ).rejects.toThrow();
  });
});
