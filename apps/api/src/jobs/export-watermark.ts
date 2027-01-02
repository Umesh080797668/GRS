/**
 * What marks an export file as released to one person: a cover sheet and page headers in .xlsx, leading rows in
 * .csv, and a SHA-256 of the finished file kept on the job.
 */
import * as crypto from 'crypto';
import type * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import {
  formatColomboTimestamp,
  pickTrilingual,
  ReportLanguage,
  sanitizeSpreadsheetCell,
  TrilingualText,
} from './export-formatters';

export interface ExportStamp {
  exportId: string;
  requester: string;
  approver: string;
  requestedAt: string;
  approvedAt: string;
  reason: string;
  /** A super admin export, which nobody approved. */
  exempt: boolean;
}

type Person = { fullName?: string | null; userCode?: string | null } | null | undefined;

const personLabel = (p: Person) =>
  [p?.fullName, p?.userCode ? `(${p.userCode})` : ''].filter(Boolean).join(' ') || '-';

export function buildStamp(
  job: {
    id: string;
    createdAt?: Date | null;
    decidedAt?: Date | null;
    reason?: string | null;
    approvalExempt?: boolean | null;
  },
  requester: Person,
  approver: Person,
): ExportStamp {
  return {
    exportId: job.id,
    requester: personLabel(requester),
    approver: job.approvalExempt ? 'Not required (Super Admin)' : personLabel(approver),
    requestedAt: formatColomboTimestamp(job.createdAt),
    approvedAt: formatColomboTimestamp(job.decidedAt),
    reason: job.reason ?? '',
    exempt: Boolean(job.approvalExempt),
  };
}

const TITLE: TrilingualText = {
  en: 'Confidential: contains data released for one approved purpose',
  si: 'රහස්‍යයි: අනුමත එක් අරමුණක් සඳහා නිකුත් කළ දත්ත',
  ta: 'இரகசியம்: அங்கீகரிக்கப்பட்ட ஒரு நோக்கத்திற்காக வழங்கப்பட்ட தரவு',
};

const LABELS: Array<[Exclude<keyof ExportStamp, 'exempt'>, TrilingualText]> = [
  ['exportId', { en: 'Export ID', si: 'අපනයන අංකය', ta: 'ஏற்றுமதி அடையாளம்' }],
  ['requester', { en: 'Requested by', si: 'ඉල්ලුම් කළේ', ta: 'கோரியவர்' }],
  ['requestedAt', { en: 'Requested at', si: 'ඉල්ලුම් කළ වේලාව', ta: 'கோரிய நேரம்' }],
  ['approver', { en: 'Approved by', si: 'අනුමත කළේ', ta: 'அங்கீகரித்தவர்' }],
  ['approvedAt', { en: 'Approved at', si: 'අනුමත කළ වේලාව', ta: 'அங்கீகரித்த நேரம்' }],
  ['reason', { en: 'Reason', si: 'හේතුව', ta: 'காரணம்' }],
];

/** Label and value pairs, in cover sheet order. */
export function stampRows(stamp: ExportStamp, lang: ReportLanguage): string[][] {
  return LABELS.map(([key, label]) => [pickTrilingual(label, lang), stamp[key]]);
}

export function stampCsvRows(stamp: ExportStamp, lang: ReportLanguage): string[][] {
  return [[pickTrilingual(TITLE, lang)], ...stampRows(stamp, lang)];
}

/** "&" starts a formatting code in Excel headers, so a literal one is doubled. */
const headerText = (value: string) =>
  value.replace(/[\r\n]+/g, ' ').slice(0, 80).replace(/&/g, '&&');

/** Printed on every page of every sheet. Excel limits each string to 255 characters. */
export function watermarkHeaderFooter(stamp: ExportStamp): Partial<ExcelJS.HeaderFooter> {
  const header = `&L&8CONFIDENTIAL&R&8${headerText(stamp.requester)}`;
  const approval = stamp.exempt
    ? 'Super Admin export, no approval required'
    : `Approved by ${headerText(stamp.approver)}, ${stamp.approvedAt}`;
  const footer = `&L&8Export ${stamp.exportId}&C&8${approval}&R&8&P/&N`;
  return { oddHeader: header.slice(0, 255), oddFooter: footer.slice(0, 255) };
}

/** First sheet of the workbook. Committed at once so the streaming writer can free it. */
export function addCoverSheet(
  workbook: ExcelJS.stream.xlsx.WorkbookWriter,
  stamp: ExportStamp,
  lang: ReportLanguage,
  options: Partial<ExcelJS.AddWorksheetOptions>,
): void {
  const cover = workbook.addWorksheet('Cover', options);
  cover.columns = [
    { key: 'label', width: 22 },
    { key: 'value', width: 70 },
  ];
  cover.addRow([pickTrilingual(TITLE, lang)]).commit();
  cover.addRow([]).commit();
  for (const row of stampRows(stamp, lang)) {
    cover.addRow(row.map((cell) => sanitizeSpreadsheetCell(cell))).commit();
  }
  cover.commit();
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
