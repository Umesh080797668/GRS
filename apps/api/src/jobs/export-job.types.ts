/**
 * Public shapes for export jobs and report breakdowns.
 * Extracted from export-job.service.ts; still re-exported from there for existing imports.
 */
import { JobStatus } from '@prisma/client';
import { UserRole } from '../common/scope/scope.types';
import { ExportFormat, ReportLanguage } from './export-formatters';

export interface ExportFilterParams {
  /** Set by the server from the signed-in caller, never taken from the request. */
  callerRole?: UserRole;
  districtId?: string;
  dsId?: string;
  gnId?: string;
  teamId?: string;
  gender?: 'M' | 'F';
  status?: 'open' | 'confirmed' | 'dismissed';
  classification?: 'probable' | 'possible';
  includeDuplicates?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

export interface CreateExportDto {
  requestedBy: string;
  /** Validated at runtime against the supported kinds (see ExportKind). */
  kind: string;
  format?: ExportFormat;
  lang?: ReportLanguage;
  filters?: ExportFilterParams & Record<string, any>;
  async?: boolean;
}

export interface StoredExportFilters extends ExportFilterParams {
  lang: ReportLanguage;
  format: ExportFormat;
}

export interface ExportJobView {
  id: string;
  requestedBy: string;
  kind: string;
  format: ExportFormat;
  lang: ReportLanguage;
  filters: Record<string, any>;
  status: JobStatus;
  filePath: string | null;
  signedUrl: string | null;
  expiresAt: string;
  error: string | null;
  createdAt: string;
  runner?: 'inline' | 'worker';
  rowCount?: number;
}

export interface ProgressBreakdownRow {
  scopeLevel: string;
  areaId: string;
  areaCode: string;
  areaName: string;
  gnNumber: string;
  teamNo: number | null;
  housesAssigned: number;
  housesStarted: number;
  housesDone: number;
  completionRate: number;
  clientsCount: number;
  epfCount: number;
  etfCount: number;
  aswesumaCount: number;
  samurdhiCount: number;
  specialNeedsCount: number;
  refreshedAt: string;
}

export interface InterestRow {
  category: string;
  categoryLabel: string;
  code: string;
  label: string;
  clientsCount: number;
  sharePercent: number;
}
