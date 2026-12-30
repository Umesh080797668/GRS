/**
 * Escapes CSV cell to defend against Excel / Calc formula injection (Plan Invariant 9 & M5.2).
 * Any cell starting with =, +, -, @, tab (\t), or carriage return (\r) is prefixed with a single quote (').
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  const str = String(value);
  if (str.length === 0) return '""';

  let sanitized = str;
  if (
    sanitized.startsWith('=') ||
    sanitized.startsWith('+') ||
    sanitized.startsWith('-') ||
    sanitized.startsWith('@') ||
    sanitized.startsWith('\t') ||
    sanitized.startsWith('\r')
  ) {
    sanitized = `'${sanitized}`;
  }

  return `"${sanitized.replace(/"/g, '""')}"`;
}

/**
 * Builds injection-safe CSV content from credential items (M5.2).
 */
export function buildCredentialsCsv(
  credentials: Array<{ userCode: string; role: string; fullName?: string; initialPassword?: string }>
): string {
  const header = ['User Code', 'Role', 'Full Name', 'Initial Password'];
  const rows = credentials.map((c) => [
    sanitizeCsvCell(c.userCode),
    sanitizeCsvCell(c.role),
    sanitizeCsvCell(c.fullName || ''),
    sanitizeCsvCell(c.initialPassword || ''),
  ]);

  return [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Triggers a client-side file download in the browser.
 */
export function downloadFile(content: string, filename: string, mimeType = 'text/csv;charset=utf-8;') {
  // Excel needs a byte-order mark to read Sinhala and Tamil in a CSV.
  const needsBom = mimeType.startsWith('text/csv') && !content.startsWith('\uFEFF');
  const blob = new Blob([needsBom ? `\uFEFF${content}` : content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Official CSV template for household bulk import (M5.4 & Appendix B).
 */
export function getOfficialHouseholdTemplateCsv(): string {
  return [
    'house_no,house_leader_name,address,village_name,aswesuma,etf,epf,samurdhi,special_needs,target_female,target_male,age_group,lang_sinhala,lang_tamil,lang_english,num_members,non_beneficiary',
    '102/B,Sunil Perera,No. 102/B Kandy Road,Pallekele,yes,no,yes,no,no,2,1,18-35,yes,no,yes,4,no',
    '104,කමල් සිරිවර්ධන,ප්‍රධාන වීදිය,නුවර,ඔව්,නැත,ඔව්,නැත,නැත,1,2,18-25,ඔව්,නැත,නැත,5,නැත',
    '105/A,கமலேஸ்வரன்,கோயில் வீதி,யாழ்ப்பாணம்,ஆம்,இல்லை,ஆம்,இல்லை,ஆம்,0,2,20-40,இல்லை,ஆம்,இல்லை,3,இல்லை',
  ].join('\n');
}

/**
 * 25 Official administrative districts in Sri Lanka.
 */
export const SRI_LANKA_25_DISTRICTS = [
  'Ampara',
  'Anuradhapura',
  'Badulla',
  'Batticaloa',
  'Colombo',
  'Galle',
  'Gampaha',
  'Hambantota',
  'Jaffna',
  'Kalutara',
  'Kandy',
  'Kegalle',
  'Kilinochchi',
  'Kurunegala',
  'Mannar',
  'Matale',
  'Matara',
  'Monaragala',
  'Mullaitivu',
  'Nuwara Eliya',
  'Polonnaruwa',
  'Puttalam',
  'Ratnapura',
  'Trincomalee',
  'Vavuniya',
] as const;

/**
 * Official CSV template for pilot area bulk hierarchy import (M1.7).
 * initial_teams can be 0-50 (set to 0 to create areas without initial field teams).
 */
export function getPilotAreaTemplateCsv(): string {
  return [
    'district,ds_division,gn_number,gn_name,secretary_name,secretary_contact,secretary_email,sdo_name,initial_teams,max_members_per_team',
    'Colombo,Thimbirigasyaya,514A,Kirulapone,Nimal Perera,+94771234567,nimal@example.com,Sunil Jayakody,2,10',
    'Colombo,Thimbirigasyaya,514B,Pamankada,Sunethra Silva,+94772345678,sunethra@example.com,Sunil Jayakody,0,10',
    'Gampaha,Kelaniya,123,Peliyagoda,Kamal Fernando,+94773456789,kamal@example.com,Anura Kumara,2,10',
    'Kalutara,Panadura,675,Wekada,Sarath Perera,+94774567890,sarath@example.com,Bandara Silva,0,10',
  ].join('\n');
}

export const APP_TIMEZONE = 'Asia/Colombo';

export function formatDate(isoString?: string): string {
  if (!isoString) return '-';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleString('en-GB', {
      timeZone: APP_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

export function formatDateOnly(isoString?: string): string {
  if (!isoString) return '-';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('en-GB', {
      timeZone: APP_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoString;
  }
}

export function formatTimeOnly(isoString?: string): string {
  if (!isoString) return '-';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleTimeString('en-GB', {
      timeZone: APP_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

export function getColomboDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export interface DurationLabels {
  ltMin?: string;
  min?: string;
  mins?: string;
  hr?: string;
  hrs?: string;
}

/**
 * Formats an active duration in seconds into concise minutes/hours text (e.g. "45 mins", "2 hrs 15 mins").
 */
export function formatActiveDuration(
  seconds?: number | null,
  labels?: DurationLabels,
): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '-';
  }
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) {
    return labels?.ltMin ?? '< 1 min';
  }
  const totalMinutes = Math.floor(safe / 60);
  const minLabel = totalMinutes === 1 ? (labels?.min ?? 'min') : (labels?.mins ?? 'mins');
  if (totalMinutes < 60) {
    return `${totalMinutes} ${minLabel}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const remMins = totalMinutes % 60;
  const hrLabel = hours === 1 ? (labels?.hr ?? 'hr') : (labels?.hrs ?? 'hrs');
  if (remMins === 0) {
    return `${hours} ${hrLabel}`;
  }
  const remMinLabel = remMins === 1 ? (labels?.min ?? 'min') : (labels?.mins ?? 'mins');
  return `${hours} ${hrLabel} ${remMins} ${remMinLabel}`;
}

export interface RelativeTimeLabels {
  justNow?: string;
  minAgo?: string;
  minsAgo?: string;
  hrAgo?: string;
  hrsAgo?: string;
  dayAgo?: string;
  daysAgo?: string;
}

/**
 * Formats an ISO timestamp into relative time for recent activity, falling back to full date after 7 days.
 */
export function formatRelativeTime(
  isoString?: string | null,
  nowMs: number = Date.now(),
  labels?: RelativeTimeLabels,
): string {
  if (!isoString) return '-';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return isoString;

  const diffSeconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSeconds < 60) {
    return labels?.justNow ?? 'Just now';
  }
  const diffMins = Math.floor(diffSeconds / 60);
  if (diffMins < 60) {
    return `${diffMins} ${diffMins === 1 ? (labels?.minAgo ?? 'min ago') : (labels?.minsAgo ?? 'mins ago')}`;
  }
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    return `${diffHours} ${diffHours === 1 ? (labels?.hrAgo ?? 'hr ago') : (labels?.hrsAgo ?? 'hrs ago')}`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays} ${diffDays === 1 ? (labels?.dayAgo ?? 'day ago') : (labels?.daysAgo ?? 'days ago')}`;
  }
  return formatDate(isoString);
}

const ROLE_LABELS_FULL: Record<string, string> = {
  super_admin: 'Super Admin (Level 00)',
  admin: 'Admin (Level 0)',
  cg: 'Commissioner General (Level 1)',
  dc: 'District Coordinator (Level 2)',
  sda: 'SDA Officer (Level 3)',
  cdc_secretary: 'CDC Secretary (Level 4)',
  team_member: 'Team Member (Level 5)',
};

const ROLE_LABELS_COMPACT: Record<string, string> = {
  super_admin: 'Super Admin (L00)',
  admin: 'Admin (L0)',
  cg: 'CG Officer (L1)',
  dc: 'DC Officer (L2)',
  sda: 'SDA Officer (L3)',
  cdc_secretary: 'CDC Secretary (L4)',
  team_member: 'Team Member (L5)',
};

/**
 * Formats an internal backend role code into a user-facing label.
 */
export function formatRoleLabel(role?: string | null, compact = false): string {
  if (!role) return '-';
  const map = compact ? ROLE_LABELS_COMPACT : ROLE_LABELS_FULL;
  return map[role] || role;
}

/**
 * Determines whether a household entity is finished/completed.
 * Checks boolean flag, visit_status enum, or timestamp presence.
 */
export function isHouseholdFinished(h: any): boolean {
  if (!h) return false;
  return Boolean(
    h.isFinished === true ||
    h.visitStatus === 'completed' ||
    h.finishedAt != null
  );
}

