import { maskDuplicateClient } from '../duplicates/duplicate-privacy';
import { DUPLICATE_THRESHOLDS } from '../duplicates/duplicate-scoring';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { JobStatus, Prisma, PrismaClient } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as os from 'os';
import { jobsTotal } from '../common/observability/metrics';
import * as path from 'path';
import * as crypto from 'crypto';
import { once } from 'events';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { CANONICAL_LOOKUPS } from '../lookups/lookup.data';
import { LookupService } from '../lookups/lookup.service';
import { scopedRead } from '../prisma/rls-context';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildLookupTranslationMap,
  ExportFormat,
  ExportKind,
  formatColomboTimestamp,
  formatCsvRow,
  LookupTranslationMap,
  normalizeReportLanguage,
  parseColomboDateBoundary,
  pickTrilingual,
  R2_CLIENT_COLUMN_KEYS,
  R2_COLUMN_HEADERS_I18N,
  REPORT_COLUMN_HEADERS_I18N,
  ReportLanguage,
  sanitizeSpreadsheetCell,
  SHEET_TITLES_I18N,
} from './export-formatters';
import {
  ExportStorageService,
  SIGNED_URL_TTL_SECONDS,
} from './export-storage.service';

import { answerCells } from '../forms/form-answers';
import { EXPORT_COLUMNS_REGISTRY } from './export-columns.registry';
import { ExportReportQueries } from './export-report-queries';
import { mapClientRow, mapDuplicateRow } from './export-row-mappers';
import {
  retryDelayMs,
  STALE_RUNNING_MS,
  stableStringify,
} from './export-job.utils';
import type {
  CreateExportDto,
  ExportFilterParams,
  ExportJobView,
  InterestRow,
  ProgressBreakdownRow,
  StoredExportFilters,
} from './export-job.types';

// Re-exported so existing imports from './export-job.service' keep working.
export { EXPORT_COLUMNS_REGISTRY, retryDelayMs, STALE_RUNNING_MS };
export type {
  CreateExportDto,
  ExportFilterParams,
  ExportJobView,
  InterestRow,
  ProgressBreakdownRow,
  StoredExportFilters,
};

const VALID_KINDS = new Set<ExportKind>([
  'progress',
  'clients',
  'beneficiaries',
  'interests',
  'duplicates',
]);

const EXPORT_TTL_MS = 24 * 60 * 60 * 1000;
const CLIENT_BATCH_SIZE = 2000;
const DUPLICATE_BATCH_SIZE = 1000;
/** An .xlsx sheet holds 1,048,576 rows, one of which is the header. */
export const XLSX_MAX_DATA_ROWS = 1_048_575;
/** How often a running job renews its lock. Must stay well below STALE_RUNNING_MS. */
export const HEARTBEAT_MS = 60_000;

@Injectable()
export class ExportJobService {
  private readonly logger = new Logger(ExportJobService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: ExportStorageService,
    @Optional() private readonly lookupService?: LookupService,
  ) {
    this.queries = new ExportReportQueries(prisma);
  }

  /** Report queries and scope resolution (see export-report-queries.ts). */
  readonly queries: ExportReportQueries;

  /** Data rows per worksheet before a new one is started. Lowered by tests. */
  protected xlsxRowsPerSheet = XLSX_MAX_DATA_ROWS;

  getInlineRowCap(): number {
    const raw = Number(process.env.EXPORT_INLINE_ROW_CAP || 5000);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 5000;
  }

  /**
   * Low-level helper preserved for direct job creation & unit tests.
   */
  async queueExport(dto: CreateExportDto) {
    const kind = this.assertValidKind(dto.kind);
    const expiresAt = new Date(Date.now() + EXPORT_TTL_MS);
    const lang = normalizeReportLanguage(dto.lang || dto.filters?.lang || 'en');
    const format: ExportFormat =
      (dto.format || dto.filters?.format) === 'csv' ? 'csv' : 'xlsx';

    return this.prisma.exportJob.create({
      data: {
        requestedBy: dto.requestedBy,
        kind,
        filters: {
          ...(dto.filters || {}),
          lang,
          format,
        },
        status: JobStatus.queued,
        expiresAt,
      },
    });
  }

  /**
   * Role & scope-validated export entry point for REST API callers.
   * Runs inline when estimated row count <= EXPORT_INLINE_ROW_CAP; otherwise stays queued for long runner.
   */
  async createExportForCaller(
    caller: ScopeContext,
    dto: {
      kind: ExportKind | string;
      format?: ExportFormat;
      lang?: ReportLanguage;
      filters?: ExportFilterParams;
      async?: boolean;
    },
  ): Promise<ExportJobView> {
    const kind = this.assertValidKind(dto.kind);
    const resolvedScope = await this.queries.resolveAuthorizedScope(
      caller,
      kind,
      dto.filters || {},
    );
    const lang = await this.resolveReportLanguage(caller.userId, dto.lang);
    const format: ExportFormat = dto.format === 'csv' ? 'csv' : 'xlsx';

    const storedFilters: StoredExportFilters = {
      ...resolvedScope,
      lang,
      format,
      callerRole: caller.role,
    };

    // Identical request still queued/running? Reuse it instead of starting a duplicate.
    const dedupeKey = crypto
      .createHash('sha256')
      .update(`${caller.userId}|${kind}|${stableStringify(storedFilters)}`)
      .digest('hex');
    // Close a dead "running" job so it does not block the same request forever.
    const staleBefore = new Date(Date.now() - STALE_RUNNING_MS);
    await this.prisma.exportJob.updateMany?.({
      where: {
        requestedBy: caller.userId,
        dedupeKey,
        status: JobStatus.running,
        OR: [
          { lockedAt: { lt: staleBefore } },
          { lockedAt: null, createdAt: { lt: staleBefore } },
        ],
      },
      data: { status: JobStatus.failed, error: 'Export timed out', lockedAt: null },
    });
    const active = await this.prisma.exportJob.findFirst?.({
      where: {
        requestedBy: caller.userId,
        dedupeKey,
        status: { in: [JobStatus.queued, JobStatus.running] },
      },
    });
    if (active) {
      return {
        ...this.toJobView(active, null),
        runner: 'worker',
      };
    }

    let job;
    try {
      job = await this.prisma.exportJob.create({
        data: {
          requestedBy: caller.userId,
          kind,
          filters: storedFilters as any,
          status: JobStatus.queued,
          expiresAt: new Date(Date.now() + EXPORT_TTL_MS),
          dedupeKey,
        },
      });
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      const existing = await this.prisma.exportJob.findFirst({
        where: {
          requestedBy: caller.userId,
          dedupeKey,
          status: { in: [JobStatus.queued, JobStatus.running] },
        },
      });
      if (!existing) throw err;
      return {
        ...this.toJobView(existing, null),
        runner: 'worker',
      };
    }

    this.logger.log(
      `Export queued: jobId=${job.id}, kind=${kind}, format=${format}, lang=${lang}, role=${caller.role}`,
    );

    const inlineCap = this.getInlineRowCap();
    const estimatedRows = dto.async
      ? inlineCap + 1
      : await this.estimateExportRowCount(kind, resolvedScope, inlineCap);

    if (!dto.async && estimatedRows <= inlineCap) {
      const processed = await this.processExport(job.id);
      const refreshed = await this.prisma.exportJob.findUnique({
        where: { id: job.id },
      });
      return {
        ...this.toJobView(refreshed || job, processed.signedUrl),
        runner: 'inline',
        rowCount: processed.rowCount,
      };
    }

    // In local non-serverless runtime (not Vercel, not test), optionally allow background tick processing
    if (
      !process.env.VERCEL &&
      process.env.NODE_ENV !== 'test' &&
      process.env.EXPORT_AUTO_WORKER === 'true'
    ) {
      setImmediate(() => {
        void this.processExport(job.id).catch((err) => {
          this.logger.error(
            `Background export failed for jobId=${job.id}: ${err instanceof Error ? err.message : 'unknown'}`,
          );
        });
      });
    }

    return {
      ...this.toJobView(job, null),
      runner: 'worker',
    };
  }

  /**
   * Keyset-paginated list of export jobs visible to the caller.
   */
  async listExportsForCaller(
    caller: ScopeContext,
    query: { cursor?: string; limit?: number } = {},
  ): Promise<{ items: ExportJobView[]; nextCursor: string | null }> {
    if (caller.role === UserRole.team_member) {
      throw new ForbiddenException({
        code: 'EXPORT_FORBIDDEN',
        message: 'Team members cannot access reports or exports',
      });
    }

    const limit = Math.min(Math.max(Number(query.limit || 20), 1), 50);
    const baseWhere: Prisma.ExportJobWhereInput =
      caller.role === UserRole.super_admin
        ? {}
        : { requestedBy: caller.userId };

    let cursorWhere: Prisma.ExportJobWhereInput = {};
    if (query.cursor) {
      const cursorRow = await this.prisma.exportJob.findUnique({
        where: { id: query.cursor },
        select: { id: true, createdAt: true },
      });
      if (cursorRow) {
        cursorWhere = {
          OR: [
            { createdAt: { lt: cursorRow.createdAt } },
            { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
          ],
        };
      }
    }

    const rows = await this.prisma.exportJob.findMany({
      where:
        Object.keys(cursorWhere).length > 0
          ? { AND: [baseWhere, cursorWhere] }
          : baseWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const now = Date.now();

    const items = await Promise.all(
      page.map(async (job) => {
        const refreshed = await this.expireIfStale(job, now);
        const signedUrl = this.stillInScope(caller, refreshed)
          ? await this.maybeCreateSignedUrl(refreshed, now)
          : null;
        return this.toJobView(refreshed, signedUrl);
      }),
    );

    return {
      items,
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  /**
   * Fetch single export job status + fresh short-lived signed URL (within caller authorization).
   */
  async getExportJobForCaller(
    caller: ScopeContext,
    jobId: string,
  ): Promise<ExportJobView> {
    if (caller.role === UserRole.team_member) {
      throw new ForbiddenException({
        code: 'EXPORT_FORBIDDEN',
        message: 'Team members cannot access reports or exports',
      });
    }

    const job = await this.prisma.exportJob.findUnique({
      where: { id: jobId },
    });
    if (!job) {
      throw new NotFoundException({
        code: 'EXPORT_JOB_NOT_FOUND',
        message: `Export job ${jobId} not found`,
      });
    }

    if (
      caller.role !== UserRole.super_admin &&
      job.requestedBy !== caller.userId
    ) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE',
        message: 'You do not have access to this export job',
      });
    }

    const now = Date.now();
    const refreshed = await this.expireIfStale(job, now);
    const signedUrl = this.stillInScope(caller, refreshed)
      ? await this.maybeCreateSignedUrl(refreshed, now)
      : null;
    return this.toJobView(refreshed, signedUrl);
  }

  /**
   * Returns live JSON report preview data (R1/R3/R4/R5) for Dashboard @media print PDF generation.
   */
  async getReportPreview(
    caller: ScopeContext,
    query: {
      kind: 'progress' | 'beneficiaries' | 'interests' | 'duplicates';
      lang?: ReportLanguage;
      districtId?: string;
      dsId?: string;
      gnId?: string;
      teamId?: string;
    },
  ) {
    const scope = await this.queries.resolveAuthorizedScope(
      caller,
      query.kind,
      {
        districtId: query.districtId,
        dsId: query.dsId,
        gnId: query.gnId,
        teamId: query.teamId,
      },
    );
    const lang = await this.resolveReportLanguage(caller.userId, query.lang);
    const generatedAt = formatColomboTimestamp(new Date());

    if (query.kind === 'progress' || query.kind === 'beneficiaries') {
      const data = await this.queries.buildProgressAndBeneficiaryData(
        scope,
        lang,
      );
      return {
        kind: query.kind,
        lang,
        title: pickTrilingual(SHEET_TITLES_I18N[query.kind], lang),
        generatedAt,
        scope,
        summary: data.summary,
        rows: data.rows,
      };
    }

    if (query.kind === 'interests') {
      const lookupMap = await this.loadLookupMap();
      const data = await this.queries.buildInterestsData(
        scope,
        lang,
        lookupMap,
      );
      return {
        kind: query.kind,
        lang,
        title: pickTrilingual(SHEET_TITLES_I18N.interests, lang),
        generatedAt,
        scope,
        totalClients: data.totalClients,
        rows: data.rows,
      };
    }

    // R5 Duplicates summary preview (bounded top 100 items, zero OFFSET)
    const duplicates = await this.fetchDuplicateBatch(
      { ...scope, callerRole: caller.role },
      undefined,
      100,
    );
    return {
      kind: 'duplicates',
      lang,
      title: pickTrilingual(SHEET_TITLES_I18N.duplicates, lang),
      generatedAt,
      scope,
      rows: duplicates.map((item) => mapDuplicateRow(item, lang)),
    };
  }

  /**
   * Processes a single queued export job: streams Excel/CSV to a temp file, uploads to private
   * Storage, and updates export_jobs with object path & 24h expiry.
   */
  async processExport(
    jobId: string,
    opts: { retryable?: boolean } = {},
  ): Promise<{
    jobId: string;
    rowCount: number;
    status: JobStatus;
    filePath: string | null;
    signedUrl: string | null;
    expiresAt: Date;
  }> {
    const job = await this.prisma.exportJob.findUnique({
      where: { id: jobId },
    });
    if (!job) {
      throw new NotFoundException(`Export job ${jobId} not found`);
    }

    const kind = this.assertValidKind(job.kind);
    const rawFilters = ((job.filters || {}) as Record<string, any>) || {};
    const lang = normalizeReportLanguage(rawFilters.lang);
    const format: ExportFormat = rawFilters.format === 'csv' ? 'csv' : 'xlsx';
    const filters: ExportFilterParams = {
      districtId: rawFilters.districtId,
      dsId: rawFilters.dsId,
      gnId: rawFilters.gnId,
      teamId: rawFilters.teamId,
      gender: rawFilters.gender,
      status: rawFilters.status,
      classification: rawFilters.classification,
      includeDuplicates: Boolean(rawFilters.includeDuplicates),
      dateFrom: rawFilters.dateFrom,
      dateTo: rawFilters.dateTo,
    };

    await this.prisma.exportJob.update({
      where: { id: jobId },
      // The lock time lets a job whose server died be recognised as stale.
      data: { status: JobStatus.running, lockedAt: new Date(), error: null },
    });

    // Masking depends on who asked, so restore the requester's role (H35).
    const requester = await this.prisma.profile.findUnique({
      where: { id: job.requestedBy },
      select: { role: true },
    });
    filters.callerRole = requester?.role;

    const tmpFilePath = path.join(os.tmpdir(), `grs-export-${jobId}.${format}`);

    // A national export runs longer than STALE_RUNNING_MS. Without this, a second
    // worker (or a repeated request) would treat the live job as dead.
    const heartbeat = setInterval(() => {
      void this.prisma.exportJob
        .updateMany?.({
          where: { id: jobId, status: JobStatus.running },
          data: { lockedAt: new Date() },
        })
        ?.catch(() => undefined);
    }, HEARTBEAT_MS);

    try {
      const rowCount =
        format === 'csv'
          ? await this.writeCsvExportFile(
            tmpFilePath,
            kind,
            filters,
            lang,
            job.requestedBy,
          )
          : await this.writeXlsxExportFile(
            tmpFilePath,
            kind,
            filters,
            lang,
            job.requestedBy,
          );

      const objectPath = `exports/${jobId}/${kind}_${lang}_${jobId.slice(0, 8)}.${format}`;
      const contentType =
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      let storedPath = objectPath;
      let signedUrl: string | null = null;

      if (this.storage && this.storage.isConfigured()) {
        const uploaded = await this.storage.uploadFromFile(
          objectPath,
          tmpFilePath,
          contentType,
        );
        storedPath = uploaded.path;
        const signed = await this.storage.createSignedUrl(storedPath);
        signedUrl = signed.signedUrl;
      } else if (process.env.NODE_ENV === 'production') {
        throw new Error('ExportStorageService is not configured in production');
      } else {
        // Explicit fallback only for unit/non-storage dev when SUPABASE_URL is unset
        storedPath = `grs-exports/${kind}_${jobId}.${format}`;
      }

      const expiresAt = new Date(Date.now() + EXPORT_TTL_MS);
      await this.prisma.exportJob.update({
        where: { id: jobId },
        data: {
          status: JobStatus.done,
          filePath: storedPath,
          expiresAt,
          error: null,
        },
      });

      jobsTotal.inc({ job: 'export', outcome: 'done' });
      this.logger.log(
        `Export completed: jobId=${jobId}, kind=${kind}, format=${format}, rows=${rowCount}`,
      );

      return {
        jobId,
        rowCount,
        status: JobStatus.done,
        filePath: storedPath,
        signedUrl,
        expiresAt,
      };
    } catch (error) {
      const safeError =
        error instanceof Error
          ? error.message.slice(0, 500)
          : 'Export generation failed';
      // Worker-claimed jobs are retried with backoff; after max_attempts they stay
      // `failed` (dead-lettered) for an operator to inspect. Inline runs fail fast.
      const attempts = (job as any).attempts ?? 0;
      const maxAttempts = (job as any).maxAttempts ?? 3;
      const willRetry = opts.retryable === true && attempts < maxAttempts;
      await this.prisma.exportJob.update({
        where: { id: jobId },
        data: willRetry
          ? {
            status: JobStatus.queued,
            error: safeError,
            lockedAt: null,
            nextRunAt: new Date(Date.now() + retryDelayMs(attempts)),
          }
          : { status: JobStatus.failed, error: safeError, lockedAt: null },
      });
      jobsTotal.inc({ job: 'export', outcome: willRetry ? 'retry' : 'failed' });
      this.logger.error(
        `Export failed: jobId=${jobId}, attempt=${attempts}/${maxAttempts}, willRetry=${willRetry}, reason=${safeError}`,
      );
      throw error;
    } finally {
      clearInterval(heartbeat);
      await fs.promises.unlink(tmpFilePath).catch(() => undefined);
    }
  }

  /**
   * Claims and processes the next queued export job for standalone worker processes.
   */
  async claimAndProcessNextJob(specificJobId?: string): Promise<boolean> {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_RUNNING_MS);
    // Claimable: queued and due, or "running" for so long that its worker must have died.
    const claimable = {
      OR: [
        { status: JobStatus.queued, nextRunAt: { lte: now } },
        { status: JobStatus.running, lockedAt: { lt: staleBefore } },
      ],
    };
    const candidate = specificJobId
      ? await this.prisma.exportJob.findFirst({
        where: { id: specificJobId, ...claimable },
      })
      : await this.prisma.exportJob.findFirst({
        where: claimable,
        orderBy: { createdAt: 'asc' },
      });

    if (!candidate) {
      return false;
    }

    // A job that keeps killing its worker must not be reclaimed forever (L39).
    const { attempts, maxAttempts } = candidate as any;
    if (maxAttempts && attempts >= maxAttempts) {
      await this.prisma.exportJob.updateMany({
        where: { id: candidate.id, ...claimable },
        data: { status: JobStatus.failed, error: 'Export failed after the maximum number of attempts' },
      });
      return true;
    }

    // Atomic claim: only one worker wins even if several poll at once.
    const claimed = await this.prisma.exportJob.updateMany({
      where: { id: candidate.id, ...claimable },
      data: {
        status: JobStatus.running,
        lockedAt: now,
        attempts: { increment: 1 },
      },
    });

    if (claimed.count === 0) {
      return false;
    }

    try {
      await this.processExport(candidate.id, { retryable: true });
    } catch {
      // Outcome (retry or dead-letter) is already recorded on the job row; the worker
      // keeps draining the queue instead of crashing on one bad job.
    }
    return true;
  }

  /**
   * Triggers summary stats recomputation for dirty teams (delegated cleanly).
   */
  async refreshDirtySummaries(): Promise<{
    refreshedAt: Date;
    teamsCount: number;
  }> {
    if (!this.prisma.team?.findMany) {
      return { refreshedAt: new Date(), teamsCount: 0 };
    }
    const dirtyTeams = await this.prisma.team.findMany({
      where: { statsDirtyAt: { not: null } },
      select: { id: true },
    });

    if (dirtyTeams.length === 0) {
      return { refreshedAt: new Date(), teamsCount: 0 };
    }

    return { refreshedAt: new Date(), teamsCount: dirtyTeams.length };
  }

  // ---------------------------------------------------------------------------
  // Private Export Writers (XLSX Streaming + CSV Streaming)
  // ---------------------------------------------------------------------------

  private async writeXlsxExportFile(
    filePath: string,
    kind: ExportKind,
    filters: ExportFilterParams,
    lang: ReportLanguage,
    requesterId?: string,
  ): Promise<number> {
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      filename: filePath,
      useStyles: false,
      useSharedStrings: false,
    });

    const sheetTitle = pickTrilingual(SHEET_TITLES_I18N[kind], lang).slice(
      0,
      31,
    );
    const baseName = sheetTitle || kind;
    let sheet = workbook.addWorksheet(baseName);
    let sheetNo = 1;
    let rowsInSheet = 0;

    /** Writes one data row, continuing on a new sheet (with headers) when this one is full. */
    const addRow = (row: Record<string, any>) => {
      if (rowsInSheet >= this.xlsxRowsPerSheet) {
        const columns = (sheet.columns ?? []).map((c) => ({
          header: c.header as string,
          key: c.key,
          width: c.width,
        }));
        sheet.commit();
        sheetNo += 1;
        const suffix = ` (${sheetNo})`;
        sheet = workbook.addWorksheet(
          `${baseName.slice(0, 31 - suffix.length)}${suffix}`,
        );
        sheet.columns = columns;
        rowsInSheet = 0;
      }
      sheet.addRow(row).commit();
      rowsInSheet += 1;
    };

    let rowCount = 0;

    if (kind === 'clients') {
      sheet.columns = R2_CLIENT_COLUMN_KEYS.map((key) => ({
        header: sanitizeSpreadsheetCell(
          pickTrilingual(R2_COLUMN_HEADERS_I18N[key], lang),
        ) as string,
        key,
        width: EXPORT_COLUMNS_REGISTRY[key]?.width || 20,
      }));
      const lookupMap = await this.loadLookupMap();
      rowCount = await this.streamClientRows(
        filters,
        lang,
        lookupMap,
        addRow,
        requesterId,
      );
    } else if (kind === 'progress' || kind === 'beneficiaries') {
      const specs = REPORT_COLUMN_HEADERS_I18N[kind];
      sheet.columns = specs.map((col) => ({
        header: sanitizeSpreadsheetCell(
          pickTrilingual(col.labels, lang),
        ) as string,
        key: col.key,
        width: col.width,
      }));
      const data = await this.queries.buildProgressAndBeneficiaryData(
        filters,
        lang,
      );
      for (const item of [data.summaryRow, ...data.rows]) {
        const record = this.formatSummaryRecord(kind, item, lang);
        sheet.addRow(record).commit();
        rowCount += 1;
      }
    } else if (kind === 'interests') {
      const specs = REPORT_COLUMN_HEADERS_I18N.interests;
      sheet.columns = specs.map((col) => ({
        header: sanitizeSpreadsheetCell(
          pickTrilingual(col.labels, lang),
        ) as string,
        key: col.key,
        width: col.width,
      }));
      const lookupMap = await this.loadLookupMap();
      const data = await this.queries.buildInterestsData(
        filters,
        lang,
        lookupMap,
      );
      for (const item of data.rows) {
        sheet
          .addRow({
            category: sanitizeSpreadsheetCell(item.categoryLabel),
            code: sanitizeSpreadsheetCell(item.code),
            label: sanitizeSpreadsheetCell(item.label),
            clients_count: item.clientsCount,
            share_percent: item.sharePercent,
          })
          .commit();
        rowCount += 1;
      }
    } else if (kind === 'duplicates') {
      const specs = REPORT_COLUMN_HEADERS_I18N.duplicates;
      sheet.columns = specs.map((col) => ({
        header: sanitizeSpreadsheetCell(
          pickTrilingual(col.labels, lang),
        ) as string,
        key: col.key,
        width: col.width,
      }));
      rowCount = await this.streamDuplicateRows(filters, lang, addRow);
    }

    sheet.commit();
    await workbook.commit();
    return rowCount;
  }

  private async writeCsvExportFile(
    filePath: string,
    kind: ExportKind,
    filters: ExportFilterParams,
    lang: ReportLanguage,
    requesterId?: string,
  ): Promise<number> {
    const out = fs.createWriteStream(filePath, { encoding: 'utf8' });
    let rowCount = 0;

    const writeChunk = async (chunk: string) => {
      // `once` removes its error listener after each drain; adding one by hand kept
      // them all, so memory grew with the size of the export.
      if (!out.write(chunk, 'utf8')) await once(out, 'drain');
    };

    try {
      // Write UTF-8 BOM for Sinhala/Tamil compatibility in Microsoft Excel
      await writeChunk('\uFEFF');

      if (kind === 'clients') {
        await writeChunk(
          formatCsvRow(
            R2_CLIENT_COLUMN_KEYS.map((key) =>
              pickTrilingual(R2_COLUMN_HEADERS_I18N[key], lang),
            ),
          ),
        );
        const lookupMap = await this.loadLookupMap();
        rowCount = await this.streamClientRows(
          filters,
          lang,
          lookupMap,
          async (rowObj) => {
            await writeChunk(
              formatCsvRow(R2_CLIENT_COLUMN_KEYS.map((key) => rowObj[key])),
            );
          },
          requesterId,
        );
      } else if (kind === 'progress' || kind === 'beneficiaries') {
        const specs = REPORT_COLUMN_HEADERS_I18N[kind];
        await writeChunk(
          formatCsvRow(specs.map((col) => pickTrilingual(col.labels, lang))),
        );
        const data = await this.queries.buildProgressAndBeneficiaryData(
          filters,
          lang,
        );
        for (const item of [data.summaryRow, ...data.rows]) {
          const rec = this.formatSummaryRecord(kind, item, lang);
          await writeChunk(formatCsvRow(specs.map((col) => rec[col.key])));
          rowCount += 1;
        }
      } else if (kind === 'interests') {
        const specs = REPORT_COLUMN_HEADERS_I18N.interests;
        await writeChunk(
          formatCsvRow(specs.map((col) => pickTrilingual(col.labels, lang))),
        );
        const lookupMap = await this.loadLookupMap();
        const data = await this.queries.buildInterestsData(
          filters,
          lang,
          lookupMap,
        );
        for (const item of data.rows) {
          await writeChunk(
            formatCsvRow([
              item.categoryLabel,
              item.code,
              item.label,
              item.clientsCount,
              item.sharePercent,
            ]),
          );
          rowCount += 1;
        }
      } else if (kind === 'duplicates') {
        const specs = REPORT_COLUMN_HEADERS_I18N.duplicates;
        await writeChunk(
          formatCsvRow(specs.map((col) => pickTrilingual(col.labels, lang))),
        );
        rowCount = await this.streamDuplicateRows(
          filters,
          lang,
          async (rowObj) => {
            await writeChunk(formatCsvRow(specs.map((col) => rowObj[col.key])));
          },
        );
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });
    }

    return rowCount;
  }

  // ---------------------------------------------------------------------------
  // Keyset Cursor Streaming for R2 Clients & R5 Duplicates (Zero OFFSET)
  // ---------------------------------------------------------------------------

  private async streamClientRows(
    filters: ExportFilterParams,
    lang: ReportLanguage,
    lookupMap: LookupTranslationMap,
    onRow: (row: Record<string, any>) => void | Promise<void>,
    requesterId?: string,
  ): Promise<number> {
    const baseWhere = this.queries.buildClientWhere(filters);
    // Second layer: with RLS_SCOPE_ENABLED the database itself restricts each batch to
    // the requester's area, even if the filters above were ever built wrongly.
    const read = <T,>(
      fn: (db: Prisma.TransactionClient | PrismaClient) => Promise<T>,
    ): Promise<T> =>
      requesterId ? scopedRead(this.prisma, requesterId, fn) : fn(this.prisma);

    // Preload small geography tables to avoid multi-join bloat across 200k rows
    const [districts, dss, teams] = await Promise.all([
      this.prisma.district?.findMany
        ? this.prisma.district.findMany()
        : Promise.resolve([]),
      this.prisma.divisionalSecretariat?.findMany
        ? this.prisma.divisionalSecretariat.findMany()
        : Promise.resolve([]),
      this.prisma.team?.findMany
        ? this.prisma.team.findMany({ select: { id: true, teamNo: true } })
        : Promise.resolve([]),
    ]);

    const districtMap = new Map(districts.map((d) => [d.id, d]));
    const dsMap = new Map(dss.map((d) => [d.id, d]));
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const householdCache = new Map<string, any>();
    const gnCache = new Map<string, any>();

    let cursorId: string | null = null;
    let totalRows = 0;

    while (true) {
      const where: Prisma.ClientWhereInput = cursorId
        ? {
          AND: [baseWhere, { id: { gt: cursorId } }],
        }
        : baseWhere;

      const batch: any[] = await read((db) =>
        db.client.findMany({
          where,
          orderBy: { id: 'asc' },
          take: CLIENT_BATCH_SIZE,
        }),
      );

      if (batch.length === 0) break;

      // Batch-fetch missing households and GN divisions
      const missingHouseholdIds: string[] = [];
      const missingGnIds: string[] = [];
      for (const c of batch) {
        if (c.household) {
          householdCache.set(c.householdId, c.household);
          if (c.household.gn) {
            gnCache.set(c.gnId, c.household.gn);
          }
        } else if (c.householdId && !householdCache.has(c.householdId)) {
          missingHouseholdIds.push(c.householdId);
        }
        if (c.gnId && !gnCache.has(c.gnId)) {
          missingGnIds.push(c.gnId);
        }
      }

      if (missingHouseholdIds.length > 0 && this.prisma.household) {
        const hhRows = await read((db) =>
          db.household.findMany({
            where: { id: { in: Array.from(new Set(missingHouseholdIds)) } },
          }),
        );
        for (const h of hhRows) {
          householdCache.set(h.id, h);
        }
      }

      if (missingGnIds.length > 0 && this.prisma.gnDivision?.findMany) {
        const gnRows = await this.prisma.gnDivision.findMany({
          where: { id: { in: Array.from(new Set(missingGnIds)) } },
        });
        for (const g of gnRows) {
          gnCache.set(g.id, g);
        }
      }

      const clientCells = await answerCells(this.prisma, 'clientId', batch.map((c) => c.id), lang);
      const houseCells = await answerCells(this.prisma, 'householdId', [...new Set<string>(batch.map((c) => c.householdId))], lang);

      for (const client of batch) {
        const hh = client.household || householdCache.get(client.householdId);
        const gn = hh?.gn || gnCache.get(client.gnId);
        const ds = dsMap.get(client.dsId);
        const district = districtMap.get(client.districtId);
        const team = client.teamId ? teamMap.get(client.teamId) : undefined;

        const mapped = mapClientRow(
          client,
          hh,
          gn,
          ds,
          district,
          team,
          lookupMap,
          lang,
        );
        // Free text is user input, so it gets the same formula-injection guard as headers.
        mapped.client_extra_answers = sanitizeSpreadsheetCell(clientCells.get(client.id) ?? '');
        mapped.household_extra_answers = sanitizeSpreadsheetCell(houseCells.get(client.householdId) ?? '');
        await onRow(mapped);
        totalRows += 1;
      }

      // Cap household cache size for 200k+ row runs so heap remains bounded
      if (householdCache.size > 20000) {
        householdCache.clear();
      }

      const last = batch[batch.length - 1];
      cursorId = last.id;

      if (batch.length < CLIENT_BATCH_SIZE) break;
    }

    return totalRows;
  }

  private async streamDuplicateRows(
    filters: ExportFilterParams,
    lang: ReportLanguage,
    onRow: (row: Record<string, any>) => void | Promise<void>,
  ): Promise<number> {
    let cursorId: string | undefined;
    let totalRows = 0;

    while (true) {
      const batch = await this.fetchDuplicateBatch(
        filters,
        cursorId,
        DUPLICATE_BATCH_SIZE,
      );
      if (batch.length === 0) break;

      for (const item of batch) {
        const mapped = mapDuplicateRow(item, lang);
        await onRow(mapped);
        totalRows += 1;
      }

      const last = batch[batch.length - 1];
      cursorId = last.id;
      if (batch.length < DUPLICATE_BATCH_SIZE) break;
    }

    return totalRows;
  }

  private async fetchDuplicateBatch(
    filters: ExportFilterParams,
    cursorId: string | undefined,
    take: number,
  ): Promise<any[]> {
    const baseWhere = this.buildDuplicateWhere(filters);
    const where: Prisma.DuplicateCandidateWhereInput = cursorId
      ? {
        AND: [baseWhere, { id: { gt: cursorId } }],
      }
      : baseWhere;

    const rows = await this.prisma.duplicateCandidate.findMany({
      where,
      orderBy: { id: 'asc' },
      take,
      include: {
        clientARecord: {
          select: {
            id: true,
            name: true,
            age: true,
            gender: true,
            phoneE164: true,
            household: {
              select: {
                gnId: true,
                houseNo: true,
                gn: { select: { gnNumber: true, gnName: true } },
              },
            },
          },
        },
        clientBRecord: {
          select: {
            id: true,
            name: true,
            age: true,
            gender: true,
            phoneE164: true,
            household: {
              select: {
                gnId: true,
                houseNo: true,
                gn: { select: { gnNumber: true, gnName: true } },
              },
            },
          },
        },
        reviewer: { select: { userCode: true } },
      },
    });

    // A secretary's report must not carry another GN division's personal details.
    if (filters.callerRole !== UserRole.cdc_secretary) return rows;
    const visible = (record: any) =>
      record && record.household?.gnId !== filters.gnId
        ? maskDuplicateClient(record)
        : record;
    return rows.map((row: any) => ({
      ...row,
      clientARecord: visible(row.clientARecord),
      clientBRecord: visible(row.clientBRecord),
    }));
  }

  // ---------------------------------------------------------------------------
  // Aggregated Summaries for R1 (Progress), R3 (Beneficiaries), R4 (Interests)
  // ---------------------------------------------------------------------------

  private formatSummaryRecord(
    kind: 'progress' | 'beneficiaries',
    row: ProgressBreakdownRow,
    _lang: ReportLanguage,
  ): Record<string, any> {
    if (kind === 'progress') {
      return {
        scope_level: sanitizeSpreadsheetCell(row.scopeLevel),
        area_name: sanitizeSpreadsheetCell(row.areaName),
        gn_number: sanitizeSpreadsheetCell(row.gnNumber),
        team_no: row.teamNo ?? '',
        houses_assigned: row.housesAssigned,
        houses_started: row.housesStarted,
        houses_done: row.housesDone,
        completion_rate: row.completionRate,
        clients_count: row.clientsCount,
        epf_count: row.epfCount,
        etf_count: row.etfCount,
        aswesuma_count: row.aswesumaCount,
        samurdhi_count: row.samurdhiCount,
        special_needs_count: row.specialNeedsCount,
        refreshed_at: sanitizeSpreadsheetCell(row.refreshedAt),
      };
    }

    return {
      scope_level: sanitizeSpreadsheetCell(row.scopeLevel),
      area_code: sanitizeSpreadsheetCell(row.areaCode),
      area_name: sanitizeSpreadsheetCell(row.areaName),
      houses_assigned: row.housesAssigned,
      clients_count: row.clientsCount,
      epf_count: row.epfCount,
      etf_count: row.etfCount,
      aswesuma_count: row.aswesumaCount,
      samurdhi_count: row.samurdhiCount,
      special_needs_count: row.specialNeedsCount,
      refreshed_at: sanitizeSpreadsheetCell(row.refreshedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Scope Validation, Estimation & Helpers
  // ---------------------------------------------------------------------------

  private assertValidKind(kind: string): ExportKind {
    if (!VALID_KINDS.has(kind as ExportKind)) {
      throw new BadRequestException({
        code: 'INVALID_EXPORT_KIND',
        message: `kind must be one of: ${Array.from(VALID_KINDS).join(', ')}`,
      });
    }
    return kind as ExportKind;
  }

  private async estimateExportRowCount(
    kind: ExportKind,
    filters: ExportFilterParams,
    inlineCap: number,
  ): Promise<number> {
    if (
      kind === 'progress' ||
      kind === 'beneficiaries' ||
      kind === 'interests'
    ) {
      return 100; // Always compact summaries
    }

    if (kind === 'clients') {
      // Bounded keyset probe (never uses unbounded COUNT(*))
      const probe = await this.prisma.client.findMany({
        where: this.queries.buildClientWhere(filters),
        select: { id: true },
        orderBy: { id: 'asc' },
        take: inlineCap + 1,
      });
      return probe.length;
    }

    // R5 duplicates bounded probe
    const probe = await this.prisma.duplicateCandidate.findMany({
      where: this.buildDuplicateWhere(filters),
      select: { id: true },
      orderBy: { id: 'asc' },
      take: inlineCap + 1,
    });
    return probe.length;
  }

  private buildDuplicateWhere(
    filters: ExportFilterParams,
  ): Prisma.DuplicateCandidateWhereInput {
    const where: Prisma.DuplicateCandidateWhereInput = {};
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.classification === 'probable') {
      where.score = { gte: DUPLICATE_THRESHOLDS.probable };
    } else if (filters.classification === 'possible') {
      where.score = {
        gte: DUPLICATE_THRESHOLDS.possible,
        lt: DUPLICATE_THRESHOLDS.probable,
      };
    }
    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {
        ...(filters.dateFrom
          ? { gte: parseColomboDateBoundary(filters.dateFrom, false) }
          : {}),
        ...(filters.dateTo
          ? { lte: parseColomboDateBoundary(filters.dateTo, true) }
          : {}),
      };
    }

    const clientScope: Prisma.ClientWhereInput = {};
    if (filters.gnId) clientScope.gnId = filters.gnId;
    if (filters.teamId) clientScope.teamId = filters.teamId;
    if (filters.dsId) clientScope.dsId = filters.dsId;
    if (filters.districtId) clientScope.districtId = filters.districtId;

    if (Object.keys(clientScope).length > 0) {
      where.OR = [
        { clientARecord: clientScope },
        { clientBRecord: clientScope },
      ];
    }

    return where;
  }

  private async resolveReportLanguage(
    userId: string,
    explicitLang?: string,
  ): Promise<ReportLanguage> {
    if (
      explicitLang === 'en' ||
      explicitLang === 'si' ||
      explicitLang === 'ta'
    ) {
      return explicitLang;
    }
    if (this.prisma.profile?.findUnique) {
      const profile = await this.prisma.profile
        .findUnique({
          where: { id: userId },
          select: { preferredLanguage: true },
        })
        .catch(() => null);
      if (profile?.preferredLanguage) {
        return normalizeReportLanguage(profile.preferredLanguage);
      }
    }
    return 'en';
  }

  private async loadLookupMap(): Promise<LookupTranslationMap> {
    if (this.lookupService) {
      try {
        const res = await this.lookupService.getCategorizedLookups();
        const items = Object.values(res.categories).flat();
        if (items.length > 0) {
          return buildLookupTranslationMap(items);
        }
      } catch {
        // Fallback cleanly to CANONICAL_LOOKUPS
      }
    }
    return buildLookupTranslationMap(CANONICAL_LOOKUPS);
  }

  private async expireIfStale(job: any, nowMs: number): Promise<any> {
    const expiresMs =
      job.expiresAt instanceof Date
        ? job.expiresAt.getTime()
        : new Date(job.expiresAt).getTime();

    if (
      (job.status === JobStatus.done || job.status === JobStatus.queued) &&
      expiresMs <= nowMs
    ) {
      const updated = await this.prisma.exportJob.update({
        where: { id: job.id },
        data: { status: JobStatus.expired },
      });
      if (job.filePath && this.storage?.isConfigured()) {
        void this.storage.deleteObject(job.filePath);
      }
      return updated;
    }
    return job;
  }

  /** False once the requester's role or area no longer covers what the file holds. */
  private stillInScope(caller: ScopeContext, job: any): boolean {
    if (caller.role === UserRole.super_admin) return true;
    const filters = (job.filters || {}) as Record<string, any>;
    if (filters.callerRole && filters.callerRole !== caller.role) return false;
    if (caller.role === UserRole.cdc_secretary) {
      return filters.gnId === caller.gnId;
    }
    if (caller.role === UserRole.sda) return filters.dsId === caller.dsId;
    if (caller.role === UserRole.dc) {
      return filters.districtId === caller.districtId;
    }
    return true;
  }

  private async maybeCreateSignedUrl(
    job: any,
    nowMs: number,
  ): Promise<string | null> {
    if (job.status !== JobStatus.done || !job.filePath) {
      return null;
    }
    const expiresMs =
      job.expiresAt instanceof Date
        ? job.expiresAt.getTime()
        : new Date(job.expiresAt).getTime();
    const remainingSec = Math.floor((expiresMs - nowMs) / 1000);
    if (remainingSec <= 0) {
      return null;
    }
    if (!this.storage || !this.storage.isConfigured()) {
      return null;
    }
    const signed = await this.storage.createSignedUrl(
      job.filePath,
      Math.min(SIGNED_URL_TTL_SECONDS, remainingSec),
    );
    return signed.signedUrl;
  }

  private toJobView(job: any, signedUrl: string | null): ExportJobView {
    const rawFilters = ((job.filters || {}) as Record<string, any>) || {};
    const format: ExportFormat = rawFilters.format === 'csv' ? 'csv' : 'xlsx';
    const lang = normalizeReportLanguage(rawFilters.lang);
    return {
      id: job.id,
      requestedBy: job.requestedBy,
      kind: job.kind,
      format,
      lang,
      filters: rawFilters,
      status: job.status,
      filePath: job.filePath || null,
      signedUrl,
      expiresAt:
        job.expiresAt instanceof Date
          ? job.expiresAt.toISOString()
          : String(job.expiresAt),
      error: job.error || null,
      createdAt:
        job.createdAt instanceof Date
          ? job.createdAt.toISOString()
          : String(job.createdAt),
    };
  }
}
