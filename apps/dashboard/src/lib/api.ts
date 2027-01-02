import { translateMessageKey } from './translations.ts';
import type { SdaReport, SdaContext, SdaEntry, SdaEntryInput, SdaPlanCell, SdaProgramme, SdaProgrammeGroup } from './sda.ts';

/**
 * Returned by sign-in / change-password when a second factor is needed.
 * mfaRequired: the account has an authenticator; ask for a code.
 * mfaSetupRequired: the role must enrol before it gets a session.
 */
export type MapArea = { id: string; en: string; si: string; ta: string; code: string; count: number };
export type MapData = { district: MapArea | null; ds: MapArea | null; areas: MapArea[] };

export type MfaChallenge =
  | { mfaRequired: true; mfaToken: string; methods?: string[] }
  | { mfaSetupRequired: true; mfaToken: string };

export function isMfaChallenge(value: unknown): value is MfaChallenge {
  return !!value && typeof value === 'object' && 'mfaToken' in (value as object);
}

export interface SessionTokens {
  accessToken: string;
  /** Never sent to the browser: the refresh token lives in an HttpOnly cookie. */
  refreshToken?: string;
  platformLocked?: boolean;
  lockReason?: string;
  user: {
    id: string;
    userCode: string;
    email?: string;
    role: string;
    fullName?: string;
    mustChangePassword?: boolean;
    platformLocked?: boolean;
    lockReason?: string;
    districtId?: string;
    dsId?: string;
    gnId?: string;
    teamId?: string;
    assignments?: Array<{
      gnId: string;
      gnName?: string;
      gnNumber?: string;
      gnCode?: string;
      teamId?: string;
      teamNo?: string;
      validFrom: string;
    }>;
  };
}

export type AuditSource = 'action' | 'read' | 'account' | 'client' | 'security' | 'session';

export interface AuditFeedParams {
  actorId?: string;
  sources?: AuditSource[];
  from?: string;
  to?: string;
  q?: string;
  outcome?: 'success' | 'failure';
  cursor?: string;
  limit?: number;
}

export interface AuditFeedItem {
  id: string;
  at: string;
  source: AuditSource;
  actor: { id: string; userCode: string | null; fullName: string | null; role: string | null } | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  outcome: 'success' | 'failure';
  ip: string | null;
  detail: Record<string, unknown> | null;
}

export interface AuditFeedPage {
  items: AuditFeedItem[];
  nextCursor: string | null;
  window: { from: string; to: string };
}

export interface AuditActor {
  id: string;
  userCode: string;
  fullName: string;
  role: string;
  isActive: boolean;
  lastActiveAt: string | null;
}

export interface AuditActorSummary {
  profile: AuditActor & { lastLoginAt: string | null };
  days: number;
  counts: Record<AuditSource, number>;
  topRoutes: Array<{ method: string; route: string; count: number }>;
  lastActionAt: string | null;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly messageKey?: string;
  public readonly retryAfter?: number;
  public readonly details?: any;

  constructor(params: {
    message: string;
    status: number;
    code?: string;
    messageKey?: string;
    retryAfter?: number;
    details?: any;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.messageKey = params.messageKey;
    this.retryAfter = params.retryAfter;
    this.details = params.details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

const DEFAULT_API_URL = 'http://localhost:3000';
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '1.0.0';

export type ActivityStatus = 'online' | 'offline' | 'never';
export type ActivityClientType = 'web' | 'mobile' | 'unknown';

export interface AccountActivitySummary {
  totalAccounts: number;
  onlineNow: number;
  onlineWeb: number;
  onlineMobile: number;
  offlinePreviouslyActive: number;
  neverSignedIn: number;
  activeToday: number;
}

export interface AccountActivityItem {
  id: string;
  userCode: string;
  email: string | null;
  fullName: string;
  role: string;
  isActive: boolean;
  districtName: string | null;
  dsName: string | null;
  gnName: string | null;
  teamName: string | null;
  status: ActivityStatus;
  activeClients: ActivityClientType[];
  lastClientType: ActivityClientType | null;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  currentSessionStartedAt: string | null;
  currentSessionDurationSeconds: number | null;
  lastSessionStartedAt: string | null;
  lastSessionEndedAt: string | null;
  lastSessionDurationSeconds: number | null;
  todayActiveSeconds: number;
}

export interface AccountActivityListResponse {
  generatedAt: string;
  idleTimeoutSeconds: number;
  summary: AccountActivitySummary;
  items: AccountActivityItem[];
  total: number;
  page: number;
  limit: number;
}

export interface UserSessionHistoryItem {
  id: string;
  clientType: ActivityClientType;
  deviceId: string | null;
  startedAt: string;
  lastActiveAt: string;
  endedAt: string | null;
  effectiveEndedAt: string | null;
  endReason: string | null;
  isOnline: boolean;
  durationSeconds: number;
}

export interface AccountActivityDetailResponse {
  generatedAt: string;
  idleTimeoutSeconds: number;
  account: {
    id: string;
    userCode: string;
    email: string | null;
    fullName: string;
    role: string;
    isActive: boolean;
    districtName: string | null;
    dsName: string | null;
    gnName: string | null;
    teamName: string | null;
    status: ActivityStatus;
    activeClients: ActivityClientType[];
    lastLoginAt: string | null;
    lastActiveAt: string | null;
    currentSessionStartedAt: string | null;
    currentSessionDurationSeconds: number | null;
    lastSessionDurationSeconds: number | null;
    todayActiveSeconds: number;
  };
  sessions: UserSessionHistoryItem[];
}

/**
 * Result of a token refresh:
 *  - 'ok'          new tokens stored
 *  - 'invalid'     the server rejected the refresh token (logged out, revoked, deleted user)
 *  - 'unavailable' network error / 5xx / rate limit: the session may still be perfectly valid
 */
type RefreshOutcome = 'ok' | 'invalid' | 'unavailable';

export type BackCheckOutcome = 'confirmed' | 'needs_correction' | 'not_reached' | 'no_action';

interface SampleEstimate {
  sampled: number;
  confirmed: number;
  needsCorrection: number;
  notReached: number;
  removed: number;
  pending: number;
  accuracy: number | null;
  interval: [number, number] | null;
  bounds: [number, number] | null;
}

export const RETURN_REASONS = [
  'wrong_name',
  'wrong_age',
  'wrong_phone',
  'wrong_education',
  'wrong_job',
  'wrong_benefits',
  'duplicate_record',
  'wrong_household',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export interface ReturnReasonReport {
  days: number;
  total: number;
  unrecorded: number;
  reasons: { reason: ReturnReason; count: number; share: number; previous: number; fix: 'validation' | 'training' }[];
}

export interface RedeploymentPlan {
  nearlyDone: number;
  lagging: number;
  note: string;
  areas: {
    gnId: string;
    gnName: string;
    name: string;
    dsName: string;
    districtName: string;
    households: number;
    remaining: number;
    donePercent: number;
    agents: number;
    status: 'nearly_done' | 'on_track' | 'lagging';
  }[];
  moves: {
    agentId: string;
    agentName: string;
    fromGnId: string;
    fromArea: string;
    toGnId: string;
    toArea: string;
    toTeamId: string;
    toTeamNo: number;
  }[];
}

export interface ForecastPlan {
  today: string;
  windowDays: number;
  areas: {
    gnId: string;
    gnName: string;
    dsName: string;
    households: number;
    remaining: number;
    deadline: string | null;
    daysLeft: number | null;
    status: 'overdue' | 'at_risk' | 'watch' | 'on_track' | 'too_early' | 'no_target' | 'done';
    perDay: number;
    finishDate: string | null;
    agents: number;
    neededAgents: number | null;
    extraAgents: number;
    idleAgents: number;
    newStaff: number;
  }[];
  moves: RedeploymentPlan['moves'];
}

export interface CoverageMapData {
  districts: { id: string; en: string; si: string; ta: string; gnTotal: number; households: number; done: number }[];
  district: { id: string; en: string; si: string; ta: string } | null;
  areas: {
    gnId: string; gnName: string; gnNumber: string; gnCode: string | null;
    dsId: string; dsEn: string; dsSi: string; dsTa: string;
    households: number; done: number; deadline: string | null; overdue: boolean;
  }[];
}

export type DeviceProblem = 'silent' | 'stuck' | 'outdated';

export interface DeviceHealthReport {
  generated_at: string;
  summary: { total: number } & Record<DeviceProblem, number>;
  devices: Array<{
    user_code: string;
    full_name: string;
    role: string;
    install_id: string;
    app_version: string | null;
    last_seen_at: string;
    last_sync_at: string | null;
    free_storage_mb: number | null;
    battery_percent: number | null;
    queue_count: number | null;
    last_error_code: string | null;
    problems: DeviceProblem[];
  }>;
  truncated: boolean;
}

export interface CoverageReport {
  /** Set when the figures come from the national rollup. */
  asOf: string | null;
  totals: {
    households: number;
    noVisit: number;
    interviewed: number;
    partly: number;
    nobodyHome: number;
    refused: number;
    vacant: number;
    onlyTriedByDay: number;
  };
  bySlot: { slot: string; attempts: number; answered: number }[];
  missedPeople: { reason: string; people: number }[];
  areas: { gnName: string; households: number; toRevisit: number; noVisit: number }[];
}

export interface BackCheckReport {
  rounds: {
    id: string;
    periodStart: string;
    periodEnd: string;
    population: number;
    random: SampleEstimate;
    risk: { sampled: number; checked: number; needsCorrection: number };
  }[];
  overall: { accuracy: number; interval: [number, number]; rounds: number; population: number; pending: number } | null;
}

export interface ReviewQueueItem {
  id: string;
  score: number;
  reasons: { key: string; points: number }[];
  client: BackCheckItem['client'];
}

export interface BackCheckItem {
  id: string;
  reasons: string[];
  outcome: BackCheckOutcome | null;
  returnReason: ReturnReason | null;
  note: string | null;
  client: {
    name: string;
    age: number;
    phoneRaw: string | null;
    household: { houseNo: string; address: string | null; houseLeaderName: string };
  };
}

export interface FormQuestion {
  key: string;
  type: 'text' | 'number' | 'yesno' | 'single' | 'multi';
  label: { en: string; si?: string; ta?: string };
  required?: boolean;
  options?: { code: string; label: { en: string; si?: string; ta?: string } }[];
}
export type FormTarget = 'client' | 'household' | 'sda_profile' | 'sda_school' | 'sda_institute' | 'sda_plan' | 'sda_activity' | 'sda_upcoming';
export interface SavedExtra { form: FormVersion; answers: Record<string, unknown> }
/** The request body part of an SDA save. */
export const extraBody = (v: FormAnswers | null) => (v ? { formVersionId: v.formVersionId, answers: v.answers } : undefined);
export interface FormVersion {
  target: FormTarget;
  id: string;
  version: number;
  title: string;
  status: 'draft' | 'pilot' | 'national' | 'retired';
  questions: FormQuestion[];
  pilotGnIds: string[];
}
export interface FormAnswers { formVersionId: string; answers: Record<string, unknown>; missing: string[]; base?: Record<string, unknown> }
export interface FormResult { target: FormTarget; version: number; key: string; question: string; value: string; count: number }

type Named = { si: string; ta: string; en: string };
export interface SkillRow {
  areaId: string;
  code: string;
  interested: number;
  untrained: number | null;
  courses: number;
  action: 'open' | 'expand' | 'check';
}
export interface SkillsDemand {
  minGroup: number;
  streams: SkillRow[];
  jobs: SkillRow[];
  areas: (Named & { id: string })[];
  labels: (Named & { code: string })[];
}

export class ApiClient {
  private baseUrl: string;
  private refreshPromise: Promise<RefreshOutcome> | null = null;
  private inMemoryAccessToken: string | null = null;

  constructor() {
    // In production builds, NEXT_PUBLIC_API_BASE_URL unset (or empty) means "same origin":
    // the dashboard host proxies /v1/* to the API (see worker/index.mjs). That keeps the
    // HttpOnly SameSite=Strict refresh cookie first-party, which is what lets a page reload
    // resume the session. Set the variable only if the API really is on another host.
    const configured = (process.env.NEXT_PUBLIC_API_BASE_URL || '').trim();
    this.baseUrl =
      configured ||
      (process.env.NODE_ENV === 'production'
        ? ''
        : typeof window !== 'undefined' && window.location.hostname === 'localhost'
          ? 'http://localhost:3000'
          : DEFAULT_API_URL);
  }

  public getToken(): string | null {
    if (this.inMemoryAccessToken) return this.inMemoryAccessToken;
    // Security migration: migrate existing token from storage to memory, then remove from storage
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('grs_access_token');
      if (stored) {
        this.inMemoryAccessToken = stored;
        localStorage.removeItem('grs_access_token');
        return this.inMemoryAccessToken;
      }
    }
    return null;
  }

  public setAccessToken(token: string | null) {
    this.inMemoryAccessToken = token;
  }

  public getAccessToken(): string | null {
    return this.getToken();
  }

  /**
   * The refresh token is an HttpOnly cookie that script cannot read, so XSS cannot steal
   * it. All we keep client-side is the non-secret profile, which also tells us whether a
   * cookie session is worth trying to resume.
   */
  private hasSession(): boolean {
    if (typeof window === 'undefined') return false;
    return !!localStorage.getItem('grs_user');
  }

  public saveSession(tokens: SessionTokens) {
    this.inMemoryAccessToken = tokens.accessToken;
    if (typeof window === 'undefined') return;
    localStorage.removeItem('grs_access_token');
    // Clean up tokens stored by older versions of the dashboard.
    localStorage.removeItem('grs_refresh_token');
    localStorage.setItem('grs_user', JSON.stringify(tokens.user));
  }

  public clearSession() {
    this.inMemoryAccessToken = null;
    if (typeof window === 'undefined') return;
    localStorage.removeItem('grs_access_token');
    localStorage.removeItem('grs_refresh_token');
    localStorage.removeItem('grs_user');
    // The DS a DC was working on must not carry over to the next sign-in.
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('sdaDsId');
  }

  public getStoredUser(): SessionTokens['user'] | null {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem('grs_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private async request<T = any>(
    path: string,
    options: RequestInit = {},
    retryAuth = true
  ): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    let token = this.getToken();

    // If access token is not yet in memory but we have a valid refresh token session, refresh silently first
    if (
      !token &&
      retryAuth &&
      this.hasSession() &&
      !path.includes('/v1/auth/login') &&
      !path.includes('/v1/auth/refresh')
    ) {
      const refreshed = await this.refreshSession();
      if (refreshed) {
        token = this.getToken();
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Client-Type': 'web',
      'X-Web-Version': APP_VERSION,
      ...((options.headers as Record<string, string>) || {}),
    };

    if (!(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const dsId = url.includes('/v1/sda/') && typeof window !== 'undefined' ? window.sessionStorage.getItem('sdaDsId') : null;
      if (dsId) headers['X-Ds-Id'] = dsId;
      const response = await fetch(url, { ...options, headers, credentials: 'include' });

      // Handle 401 Refresh flow
      if (response.status === 401 && retryAuth) {
        const currentToken = this.getToken();
        // If the token in storage already changed while this request was in flight, retry with new token
        if (currentToken && token && currentToken !== token) {
          return this.request<T>(path, options, false);
        }

        if (this.hasSession()) {
          const outcome = await this.refreshSessionOutcome();
          if (outcome === 'ok') {
            return this.request<T>(path, options, false);
          } else if (outcome === 'unavailable') {
            // Transient failure (network / 5xx / rate limit): keep the session and let the
            // caller retry instead of throwing the user out and losing unsaved work.
            throw new ApiError({
              message:
                translateMessageKey('errors.network') ||
                'Could not reach the GRS servers. Please try again.',
              status: 0,
              code: 'NETWORK_ERROR',
              messageKey: 'errors.network',
            });
          } else {
            this.clearSession();
            if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
              window.location.href = '/login';
            }
            throw new ApiError({
              message: 'Session expired. Please sign in again.',
              status: 401,
              code: 'SESSION_EXPIRED',
              messageKey: 'errors.auth.session_revoked',
            });
          }
        }
      }

      if (!response.ok) {
        let errData: any = {};
        try {
          errData = await response.json();
        } catch { }

        const retryAfterHeader =
          response.headers.get('Retry-After') ||
          response.headers.get('retry-after');
        const retryAfterSeconds = retryAfterHeader
          ? parseInt(retryAfterHeader, 10)
          : undefined;

        const code =
          errData.code ||
          (response.status === 423
            ? 'PLATFORM_LOCKED'
            : response.status === 426
              ? 'UPGRADE_REQUIRED'
              : response.status === 429
                ? 'RATE_LIMITED'
                : undefined);

        if (response.status === 423 || code === 'PLATFORM_LOCKED') {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('grs:platform-locked', {
                detail: { reason: errData?.reason },
              }),
            );
          }
        }

        const messageKey =
          errData.message_key ||
          (response.status === 426 ? 'errors.upgrade_required' : undefined) ||
          (response.status === 429 ? 'errors.rate_limited' : undefined) ||
          (response.status === 503 ? 'errors.server_busy' : undefined);

        // Translate via messageKey when available
        const translated = messageKey ? translateMessageKey(messageKey) : null;

        let serverMessage = '';
        if (Array.isArray(errData.message)) {
          serverMessage = errData.message.join('; ');
        } else if (typeof errData.message === 'string') {
          serverMessage = errData.message;
        } else if (errData.error) {
          serverMessage = String(errData.error);
        }

        let message =
          translated ||
          serverMessage ||
          `HTTP ${response.status}: ${response.statusText}`;

        if (retryAfterSeconds && !translated) {
          message += ` (Retry after ${retryAfterSeconds}s)`;
        }

        throw new ApiError({
          message,
          status: response.status,
          code,
          messageKey,
          retryAfter: retryAfterSeconds,
          details: errData,
        });
      }

      if (response.status === 204 || response.status === 205) {
        return undefined as unknown as T;
      }

      if (typeof response.text === 'function') {
        const text = await response.text();
        if (!text || text.trim() === '') {
          return undefined as unknown as T;
        }
        try {
          return JSON.parse(text) as T;
        } catch {
          return text as unknown as T;
        }
      }

      if (typeof response.json === 'function') {
        try {
          return (await response.json()) as T;
        } catch {
          return undefined as unknown as T;
        }
      }

      return undefined as unknown as T;
    } catch (err: any) {
      if (err instanceof ApiError) {
        throw err;
      }
      const networkTranslated = translateMessageKey('errors.network');
      throw new ApiError({
        message: err.message || networkTranslated || 'Network error communicating with GRS servers.',
        status: 0,
        code: 'NETWORK_ERROR',
        messageKey: 'errors.network',
      });
    }
  }

  // --- AUTH ENDPOINTS ---

  /** Training environment to sign in to; null for live. Only sign-in needs it: afterwards the tokens carry it. */
  trainingEnvironment: string | null = null;

  /** The training environment of this session, or null when it is live. */
  sessionEnvironment(): string | null {
    const payload = this.getToken()?.split('.')[1];
    if (!payload) return null;
    try {
      const issuer = String(JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).iss);
      return issuer.startsWith('grs-training:') ? issuer.slice('grs-training:'.length) : null;
    } catch {
      return null;
    }
  }

  async login(identifier: string, password: string): Promise<SessionTokens | MfaChallenge> {
    const data = await this.request<SessionTokens | MfaChallenge>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
      headers: this.trainingEnvironment !== null
        ? { 'X-GRS-Mode': `training:${this.trainingEnvironment}` }
        : undefined,
    }, false);
    if (isMfaChallenge(data)) return data;
    this.saveSession(data);
    return data;
  }

  // --- Two-step verification (TOTP) ---

  async mfaVerify(
    mfaToken: string,
    input: { code?: string; recoveryCode?: string },
  ): Promise<SessionTokens> {
    const data = await this.request<SessionTokens>('/v1/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, ...input }),
    }, false);
    this.saveSession(data);
    return data;
  }

  async mfaSetupStart(mfaToken: string): Promise<{ secret: string; otpauthUri: string }> {
    return this.request('/v1/auth/mfa/setup/start', {
      method: 'POST',
      body: JSON.stringify({ mfaToken }),
    }, false);
  }

  async mfaSetupConfirm(
    mfaToken: string,
    code: string,
  ): Promise<SessionTokens & { recoveryCodes: string[] }> {
    const data = await this.request<SessionTokens & { recoveryCodes: string[] }>(
      '/v1/auth/mfa/setup/confirm',
      { method: 'POST', body: JSON.stringify({ mfaToken, code }) },
      false,
    );
    this.saveSession(data);
    return data;
  }

  async mfaReplaceStart(
    mfaToken: string,
    recoveryCode: string,
  ): Promise<{ secret: string; otpauthUri: string; replaceToken: string }> {
    return this.request('/v1/auth/mfa/replace/start', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, recoveryCode }),
    }, false);
  }

  async mfaReplaceConfirm(
    replaceToken: string,
    code: string,
  ): Promise<SessionTokens & { recoveryCodes: string[] }> {
    const data = await this.request<SessionTokens & { recoveryCodes: string[] }>(
      '/v1/auth/mfa/replace/confirm',
      { method: 'POST', body: JSON.stringify({ replaceToken, code }) },
      false,
    );
    this.saveSession(data);
    return data;
  }

  /** Super admin: removes an account's authenticator so it can be set up again. */
  async resetMfa(accountId: string): Promise<void> {
    await this.request(`/v1/security-admin/accounts/${accountId}/reset-mfa`, { method: 'POST' });
  }

  // --- Signed-in devices ---

  async listSessions(): Promise<{
    sessions: Array<{
      id: string;
      clientType: string | null;
      userAgent: string | null;
      ipMasked: string | null;
      createdAt: string;
      lastUsedAt: string | null;
      current: boolean;
      deviceName: string;
      deviceKind: 'mobile' | 'tablet' | 'desktop' | 'unknown';
      os: string | null;
      browser: string | null;
      appVersion: string | null;
      signedInAt: string;
    }>;
  }> {
    return this.request('/v1/auth/sessions');
  }

  // --- DEVICE SECURITY (remote lock/wipe, root/tamper signals, app crash reports) ---

  async listAccountDevices(accountId: string): Promise<{
    devices: Array<{
      session_device_id: string;
      install_id: string | null;
      last_active_at: string;
      active: boolean;
      sessions: number;
    }>;
  }> {
    return this.request(`/v1/security-admin/accounts/${encodeURIComponent(accountId)}/devices`);
  }

  async listDeviceCommands(accountId: string): Promise<{
    commands: Array<{
      id: string;
      command: 'lock' | 'wipe';
      device_id: string | null;
      issued_at: string;
      expires_at: string;
      acked_at: string | null;
      reason: string | null;
      issued_by: string | null;
      status: 'pending' | 'acknowledged' | 'expired';
    }>;
  }> {
    return this.request(`/v1/security-admin/accounts/${encodeURIComponent(accountId)}/device-commands`);
  }

  async issueDeviceCommand(
    accountId: string,
    body: { command: 'lock' | 'wipe'; device_id?: string; reason?: string; revoke_sessions?: boolean },
  ): Promise<{ id: string; command: 'lock' | 'wipe'; device_id: string | null; issued_at: string }> {
    return this.request(`/v1/security-admin/accounts/${encodeURIComponent(accountId)}/device-commands`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async listDeviceEvents(limit = 100): Promise<{
    events: Array<{
      id: string;
      type: string;
      profile_id: string | null;
      user_code: string | null;
      at: string;
      meta: Record<string, unknown>;
    }>;
  }> {
    return this.request(`/v1/security-admin/device-events?limit=${limit}`);
  }

  async listDiagnostics(limit = 50, category?: string): Promise<{
    diagnostics: Array<{
      id: string;
      user_code: string | null;
      install_id: string;
      app_version: string | null;
      category: string;
      message: string;
      occurred_at: string;
      received_at: string;
    }>;
  }> {
    const q = new URLSearchParams({ limit: String(limit) });
    if (category) q.set('category', category);
    return this.request(`/v1/security-admin/diagnostics?${q.toString()}`);
  }

  async revokeSession(id: string): Promise<void> {
    await this.request(`/v1/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async revokeOtherSessions(): Promise<{ revoked: number }> {
    return this.request('/v1/auth/sessions/revoke-others', { method: 'POST', body: JSON.stringify({}) });
  }

  async logout(): Promise<void> {
    try {
      // Works even when the access token has expired: revokes the cookie session
      // and clears the cookie.
      const signedOut = await this.request<{ revoked?: boolean }>('/v1/auth/web/signout', {
        method: 'POST',
        body: JSON.stringify({}),
      }, false).catch(() => undefined);
      // /logout without a device ID ends every browser session, so it is only the
      // fallback for when this browser's own session could not be ended.
      if (!signedOut?.revoked && this.getToken()) {
        await this.request('/v1/auth/logout', {
          method: 'POST',
        }, false);
      }
    } catch {
      // Invariant: Silently handle network errors during sign-out
    } finally {
      this.clearSession();
    }
  }

  async getDraftKey(): Promise<{ key: string }> {
    return this.request('/v1/auth/draft-key');
  }

  async sendHeartbeat(): Promise<{ ok: boolean; lastActiveAt?: string }> {
    return this.request<{ ok: boolean; lastActiveAt?: string }>(
      '/v1/auth/heartbeat',
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<SessionTokens | MfaChallenge> {
    const data = await this.request<SessionTokens | MfaChallenge>('/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (isMfaChallenge(data)) return data;
    this.saveSession(data);
    return data;
  }

  async requestPasswordReset(email: string): Promise<{ success: boolean; message: string }> {
    return this.request('/v1/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }, false);
  }

  async confirmPasswordReset(email: string, code: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return this.request('/v1/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword }),
    }, false);
  }

  async addPendingEmail(email: string, currentPassword: string): Promise<{ success: boolean; message: string }> {
    return this.request('/v1/auth/email/add', {
      method: 'POST',
      body: JSON.stringify({ email, currentPassword }),
    });
  }

  async verifyEmail(code: string): Promise<{ success: boolean; email: string }> {
    return this.request('/v1/auth/email/verify', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async refreshSession(): Promise<boolean> {
    return (await this.refreshSessionOutcome()) === 'ok';
  }

  private refreshSessionOutcome(): Promise<RefreshOutcome> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    if (!this.hasSession()) return Promise.resolve('invalid');

    this.refreshPromise = (async (): Promise<RefreshOutcome> => {
      try {
        // Two attempts at most: the cookie is shared by every tab, so if another tab
        // rotated it while this request was in flight we simply retry once with the
        // fresh cookie instead of logging every tab out.
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await fetch(`${this.baseUrl}/v1/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Client-Type': 'web',
              'X-Web-Version': APP_VERSION,
            },
            body: JSON.stringify({}),
          });

          if (res.ok) {
            const data = await res.json();
            if (data.accessToken) {
              this.inMemoryAccessToken = data.accessToken;
              if (typeof window !== 'undefined') {
                localStorage.removeItem('grs_access_token');
              }
            }
            return 'ok';
          }

          if (res.status === 401 || res.status === 403) {
            if (attempt === 0) continue;
            return 'invalid';
          }

          // 5xx / 429 / 426 ...: not an auth verdict, the session may still be valid
          return 'unavailable';
        }
        return 'invalid';
      } catch {
        return 'unavailable';
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async switchArea(gnId: string): Promise<SessionTokens> {
    const data = await this.request<SessionTokens>('/v1/auth/switch-area', {
      method: 'POST',
      body: JSON.stringify({ gnId }),
    });
    this.saveSession(data);
    return data;
  }

  async getAssignments(): Promise<{
    assignments: Array<{
      gnId: string;
      gnName?: string;
      gnNumber?: string;
      gnCode?: string;
      teamId?: string;
      teamNo?: string;
      validFrom: string;
    }>;
  }> {
    return this.request('/v1/auth/assignments');
  }

  // --- CONFIG ---

  async getConfig(): Promise<any> {
    return this.request('/v1/config');
  }

  async updateConfig(data: Record<string, any>): Promise<any> {
    return this.request('/v1/config', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  private patch(path: string, data: Record<string, any>): Promise<any> {
    return this.request(path, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  private get<T = any>(path: string): Promise<T> {
    return this.request<T>(path);
  }

  async getPlatformLockStatus(): Promise<{ platformLocked: boolean }> {
    const cfg = await this.getConfig();
    return { platformLocked: cfg.platformLocked ?? false };
  }

  async updatePlatformLock(locked: boolean): Promise<any> {
    return this.patch('/v1/config', { platform_locked: locked });
  }

  async setAreaLock(type: 'gn' | 'ds' | 'district', id: string, locked: boolean): Promise<any> {
    return this.patch('/v1/config/area-lock', { type, id, locked });
  }

  async updateFeatureFlag(data: { flag: 'export' | 'import' | 'form'; formId?: string; enabled: boolean; reason: string }): Promise<any> {
    return this.patch('/v1/config/features', data);
  }

  async getAreaLocks(): Promise<{ key: string; locked: boolean }[]> {
    return this.get('/v1/config/area-locks');
  }

  // --- PROGRESS & SYNC HEALTH (M5.6 & M5.7) ---

  async getMapCounts(parent: { districtId?: string; dsId?: string } = {}): Promise<MapData> {
    const query = new URLSearchParams(parent as Record<string, string>).toString();
    return this.request(`/v1/stats/map${query ? `?${query}` : ''}`);
  }

  async getDeviceHealth(problem?: DeviceProblem): Promise<DeviceHealthReport> {
    return this.request(`/v1/device-health${problem ? `?problem=${problem}` : ''}`);
  }

  async getCoverageMap(districtId?: string): Promise<CoverageMapData> {
    return this.request(`/v1/stats/coverage-map${districtId ? `?districtId=${encodeURIComponent(districtId)}` : ''}`);
  }

  async getProgressStats(areaType?: string, areaId?: string, forceRefresh?: boolean): Promise<any> {
    const params = new URLSearchParams();
    if (areaType) params.append('areaType', areaType);
    if (areaId) params.append('areaId', areaId);
    if (forceRefresh) params.append('refresh', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/v1/stats/progress${query}`);
  }

  // --- USER MANAGEMENT (M5.2) ---

  async getAccounts(params: { cursor?: string; limit?: number; take?: number; search?: string; role?: string; teamId?: string; gnId?: string } = {}): Promise<any> {
    const p = new URLSearchParams();
    if (params.cursor) p.append('cursor', params.cursor);
    if (params.limit !== undefined) p.append('limit', params.limit.toString());
    if (params.take !== undefined) p.append('take', params.take.toString());
    if (params.search) p.append('search', params.search);
    if (params.role) p.append('role', params.role);
    if (params.teamId) p.append('teamId', params.teamId);
    if (params.gnId) p.append('gnId', params.gnId);
    const q = p.toString() ? `?${p.toString()}` : '';
    return this.request(`/v1/accounts${q}`);
  }

  async createAccount(data: any): Promise<any> {
    return this.request('/v1/accounts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createBulkAccounts(data: { role: string; count: number; teamId?: string; gnId?: string; dsId?: string; districtId?: string }): Promise<any> {
    return this.request('/v1/accounts/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async reissueBatch(batchId: string): Promise<{
    batchId: string;
    totalReissued: number;
    failedCount?: number;
    credentials: Array<{
      id: string;
      userCode: string;
      fullName: string;
      initialPassword: string;
      passwordExpiresAt: string;
    }>;
  }> {
    return this.request(`/v1/accounts/batches/${batchId}/reissue`, {
      method: 'POST',
    });
  }

  async updateAccount(
    id: string,
    data: {
      fullName?: string;
      phoneE164?: string;
      teamId?: string | null;
      isActive?: boolean;
      preferredLanguage?: 'si' | 'ta' | 'en';
    },
  ): Promise<any> {
    return this.request(`/v1/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteAccount(id: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/accounts/${id}`, { method: 'DELETE' });
  }

  async deactivateAccount(id: string): Promise<void> {
    await this.request(`/v1/accounts/${id}/deactivate`, { method: 'PATCH' });
  }

  async reactivateAccount(id: string): Promise<void> {
    await this.request(`/v1/accounts/${id}/reactivate`, { method: 'PATCH' });
  }

  async resetAccountPassword(id: string): Promise<any> {
    return this.request(`/v1/accounts/${id}/reset-password`, { method: 'POST' });
  }

  // --- ASSIGNMENT MANAGEMENT ---

  async getAccountAssignments(params: {
    profileId?: string;
    gnId?: string;
    dsId?: string;
    districtId?: string;
    status?: 'active' | 'all';
  } = {}): Promise<{ items: any[]; total: number }> {
    const p = new URLSearchParams();
    if (params.profileId) p.append('profileId', params.profileId);
    if (params.gnId) p.append('gnId', params.gnId);
    if (params.dsId) p.append('dsId', params.dsId);
    if (params.districtId) p.append('districtId', params.districtId);
    if (params.status) p.append('status', params.status);
    const items: any[] = [];
    let cursor: string | undefined;
    do {
      if (cursor) p.set('cursor', cursor);
      const q = p.toString() ? `?${p.toString()}` : '';
      const page = await this.request<{ items?: any[]; nextCursor?: string }>(`/v1/accounts/assignments${q}`);
      items.push(...(page.items || []));
      cursor = page.nextCursor;
    } while (cursor);
    return { items, total: items.length };
  }

  async getProfileAssignmentHistory(profileId: string): Promise<{ profileId: string; items: any[] }> {
    return this.request(`/v1/accounts/${profileId}/assignments`);
  }

  async assignAccount(
    profileId: string,
    territory: { districtId?: string; dsId?: string; gnId?: string; teamId?: string; note?: string },
  ): Promise<any> {
    return this.request(`/v1/accounts/${profileId}/assign`, {
      method: 'POST',
      body: JSON.stringify(territory),
    });
  }

  async endAccountAssignment(profileId: string, assignmentId?: string): Promise<any> {
    return this.request(`/v1/accounts/${profileId}/end-assignment`, {
      method: 'POST',
      ...(assignmentId ? { body: JSON.stringify({ assignmentId }) } : {}),
    });
  }

  async transferAccountAssignment(
    fromProfileId: string,
    dto: { toProfileId: string; assignmentId?: string; districtId?: string; dsId?: string; gnId?: string; teamId?: string; note?: string },
  ): Promise<any> {
    return this.request(`/v1/accounts/${fromProfileId}/transfer`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async getAccountActivity(params?: {
    status?: 'all' | 'online' | 'offline' | 'never';
    role?: string;
    clientType?: 'all' | 'web' | 'mobile';
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<AccountActivityListResponse> {
    const search = new URLSearchParams();
    if (params?.status) search.set('status', params.status);
    if (params?.role) search.set('role', params.role);
    if (params?.clientType) search.set('clientType', params.clientType);
    if (params?.search) search.set('search', params.search);
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    return this.request<AccountActivityListResponse>(
      `/v1/accounts/activity${qs ? `?${qs}` : ''}`,
    );
  }

  async getAccountActivityDetail(
    profileId: string,
  ): Promise<AccountActivityDetailResponse> {
    return this.request<AccountActivityDetailResponse>(
      `/v1/accounts/${profileId}/activity`,
    );
  }

  // --- SUPER ADMIN AUDIT TRAIL ---

  async getAuditActions(params?: AuditFeedParams): Promise<AuditFeedPage> {
    const search = new URLSearchParams();
    if (params?.actorId) search.set('actorId', params.actorId);
    if (params?.sources?.length) search.set('sources', params.sources.join(','));
    if (params?.from) search.set('from', params.from);
    if (params?.to) search.set('to', params.to);
    if (params?.q) search.set('q', params.q);
    if (params?.outcome) search.set('outcome', params.outcome);
    if (params?.cursor) search.set('cursor', params.cursor);
    if (params?.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    return this.request<AuditFeedPage>(`/v1/admin/audit/actions${qs ? `?${qs}` : ''}`);
  }

  async searchAuditActors(q: string): Promise<AuditActor[]> {
    return this.request<AuditActor[]>(`/v1/admin/audit/actors?q=${encodeURIComponent(q)}`);
  }

  async getAuditActorSummary(id: string, days = 30): Promise<AuditActorSummary> {
    return this.request<AuditActorSummary>(`/v1/admin/audit/actors/${id}/summary?days=${days}`);
  }

  // --- GEOGRAPHIC HIERARCHY & TEAMS (M5.3) ---

  private async fetchAllAreaItems(
    path: string,
    params: Record<string, string | undefined> = {},
  ): Promise<any[]> {
    const collected: any[] = [];
    let cursor: string | undefined;

    // GN divisions number in the thousands, so they are read in larger pages.
    const pageSize = path === '/v1/areas/gn' ? 1000 : 100;
    for (; ;) {
      const search = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v) search.set(k, v);
      }
      search.set('limit', String(pageSize));
      if (cursor) search.set('cursor', cursor);

      const res = await this.request(`${path}?${search.toString()}`);
      if (Array.isArray(res)) {
        return res;
      }
      const items = res?.items || [];
      collected.push(...items);
      cursor = res?.nextCursor;
      if (!cursor || items.length < pageSize) {
        break;
      }
    }

    return collected;
  }

  async getDistricts(): Promise<any[]> {
    const res = await this.request('/v1/areas/districts');
    return Array.isArray(res) ? res : res.items || [];
  }

  async createDsDivision(data: {
    districtId: string;
    nameEn: string;
    nameSi?: string;
    nameTa?: string;
    sdoName?: string;
  }): Promise<any> {
    return this.request('/v1/areas/ds', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getDsDivisions(districtId?: string): Promise<any[]> {
    return this.fetchAllAreaItems('/v1/areas/ds', { districtId });
  }

  async updateDsDivision(
    id: string,
    data: { nameEn?: string; nameSi?: string; nameTa?: string; sdoName?: string },
  ): Promise<any> {
    return this.request(`/v1/areas/ds/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteDsDivision(id: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/areas/ds/${id}`, { method: 'DELETE' });
  }

  async createGnDivision(data: {
    dsId: string;
    gnNumber: string;
    gnName: string;
    secretaryName?: string;
    secretaryContact?: string;
    secretaryEmail?: string;
  }): Promise<any> {
    return this.request('/v1/areas/gn', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // The GN list leaves out secretary details; this scoped read includes them.
  async getGnDivision(id: string): Promise<any> {
    return this.request(`/v1/areas/gn/${id}`);
  }

  async updateGnDivision(id: string, data: {
    gnNumber?: string;
    gnName?: string;
    secretaryName?: string;
    secretaryContact?: string;
    secretaryEmail?: string;
    gnCode?: string | null;
  }): Promise<any> {
    return this.request(`/v1/areas/gn/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteGnDivision(id: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/areas/gn/${id}`, { method: 'DELETE' });
  }

  async getGnDivisions(dsId?: string): Promise<any[]> {
    return this.fetchAllAreaItems('/v1/areas/gn', { dsId });
  }

  async createTeam(data: {
    gnId: string;
    teamNo: number;
    maxMembers?: number;
  }): Promise<any> {
    return this.request('/v1/areas/teams', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getTeams(gnId?: string): Promise<any[]> {
    return this.fetchAllAreaItems('/v1/areas/teams', { gnId });
  }

  async updateTeam(
    id: string,
    data: { teamNo?: number; maxMembers?: number; memberLimit?: number; leaderId?: string },
  ): Promise<any> {
    const payload: { teamNo?: number; maxMembers?: number; leaderId?: string } = {};
    if (data.teamNo !== undefined) {
      payload.teamNo = data.teamNo;
    }
    if (data.maxMembers !== undefined) {
      payload.maxMembers = data.maxMembers;
    } else if (data.memberLimit !== undefined) {
      payload.maxMembers = data.memberLimit;
    }
    if (data.leaderId !== undefined) {
      payload.leaderId = data.leaderId;
    }
    return this.request(`/v1/areas/teams/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteTeam(id: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/areas/teams/${id}`, { method: 'DELETE' });
  }

  async importPilotAreaCsv(csvContent: string, dryRun: boolean = false): Promise<any> {
    return this.request('/v1/areas/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvContent, dryRun }),
    });
  }

  // --- LOOKUPS ---

  async getLookups(category?: string): Promise<{ version: string; count: number; categories: Record<string, any[]> }> {
    const p = category ? `?category=${category}` : '';
    return this.request(`/v1/lookups${p}`);
  }

  // --- HOUSEHOLDS & IMPORT (M5.4) ---

  async getHouseholds(params: { gnId?: string; search?: string; limit?: number; cursor?: string; status?: string } = {}): Promise<any> {
    const p = new URLSearchParams();
    if (params.gnId) p.append('gnId', params.gnId);
    if (params.search) p.append('search', params.search);
    if (params.limit) p.append('limit', params.limit.toString());
    if (params.cursor) p.append('cursor', params.cursor);
    if (params.status) p.append('status', params.status);
    const q = p.toString() ? `?${p.toString()}` : '';
    return this.request(`/v1/houses${q}`);
  }

  async createHousehold(data: any): Promise<any> {
    return this.request('/v1/houses', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateHousehold(id: string, data: any): Promise<any> {
    return this.request(`/v1/houses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteHousehold(id: string, reason?: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/houses/${id}`, {
      method: 'DELETE',
      ...(reason ? { body: JSON.stringify({ reason }) } : {}),
    });
  }

  async assignHousesToTeam(teamId: string, houseIds: string[]): Promise<any> {
    return this.request(`/v1/teams/${teamId}/houses`, {
      method: 'POST',
      body: JSON.stringify({ houseIds }),
    });
  }

  async unassignHouseFromTeam(teamId: string, houseId: string): Promise<any> {
    return this.request(`/v1/teams/${teamId}/houses/${houseId}`, {
      method: 'DELETE',
    });
  }

  async finishHousehold(houseId: string): Promise<any> {
    return this.request(`/v1/houses/${houseId}/finish`, {
      method: 'POST',
    });
  }

  async reopenHousehold(houseId: string): Promise<any> {
    return this.request(`/v1/houses/${houseId}/reopen`, {
      method: 'POST',
    });
  }

  // --- SERVER-SIDE IMPORT (PREVIEW / CONFIRM) ---

  async previewImport(gnId: string, file: File): Promise<any> {
    const formData = new FormData();
    formData.append('gnId', gnId);
    formData.append('file', file);
    return this.request('/v1/imports/preview', {
      method: 'POST',
      body: formData,
    });
  }

  async confirmImport(batchId: string): Promise<any> {
    return this.request(`/v1/imports/${batchId}/confirm`, {
      method: 'POST',
    });
  }

  async getImportBatch(batchId: string): Promise<any> {
    return this.request(`/v1/imports/${batchId}`);
  }

  async downloadImportErrors(batchId: string): Promise<string> {
    return this.request<string>(`/v1/imports/${batchId}/errors`, {
      headers: {
        Accept: 'text/csv, */*',
      },
    });
  }

  // --- RECORDS & SUPERVISOR AUDIT (M5.5) & ONLINE ENTRY (M5.8) ---

  async getClients(params: {
    teamId?: string;
    districtId?: string;
    dsId?: string;
    gnId?: string;
    householdId?: string;
    gender?: string;
    beneficiary?: string;
    language?: string;
    search?: string;
    limit?: number;
    cursor?: string;
    includeCount?: boolean;
  } = {}): Promise<any> {
    const p = new URLSearchParams();
    if (params.teamId) p.append('teamId', params.teamId);
    if (params.districtId) p.append('districtId', params.districtId);
    if (params.dsId) p.append('dsId', params.dsId);
    if (params.gnId) p.append('gnId', params.gnId);
    if (params.householdId) p.append('householdId', params.householdId);
    if (params.gender && params.gender !== 'all') p.append('gender', params.gender);
    if (params.beneficiary && params.beneficiary !== 'all') p.append('beneficiary', params.beneficiary);
    if (params.language && params.language !== 'all') p.append('language', params.language);
    if (params.search) p.append('search', params.search);
    if (params.limit) p.append('limit', params.limit.toString());
    if (params.cursor) p.append('cursor', params.cursor);
    if (params.includeCount !== undefined) p.append('includeCount', String(params.includeCount));
    const q = p.toString() ? `?${p.toString()}` : '';
    return this.request(`/v1/clients${q}`);
  }

  /** Keys of creates with no confirmed reply, so a resubmit cannot save the person twice. */
  private pendingCreateKeys = new Map<string, string>();

  async createClient(data: any): Promise<any> {
    const body = JSON.stringify(data);
    const key = this.pendingCreateKeys.get(body) ?? crypto.randomUUID();
    this.pendingCreateKeys.set(body, key);
    const created = await this.request('/v1/clients', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    });
    this.pendingCreateKeys.delete(body);
    return created;
  }

  async updateClient(id: string, data: any, reason: string): Promise<any> {
    const { auditReason: _omit, ...rest } = data;
    return this.request(`/v1/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...rest, correctionReason: reason }),
    });
  }

  async deleteClient(id: string, reason?: string): Promise<{ success: boolean; id: string }> {
    return this.request(`/v1/clients/${id}`, {
      method: 'DELETE',
      ...(reason ? { body: JSON.stringify({ reason }) } : {}),
    });
  }

  async getReviewQueue(): Promise<{ items: ReviewQueueItem[]; total: number; truncated: boolean }> {
    return this.request('/v1/back-checks/queue');
  }

  async reviewRecord(clientId: string, action: 'back_check' | 'no_action'): Promise<void> {
    await this.request(`/v1/back-checks/queue/${encodeURIComponent(clientId)}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  }

  async getBackChecks(status: 'open' | 'done', offset = 0): Promise<{ items: BackCheckItem[]; total: number }> {
    return this.request(`/v1/back-checks?status=${status}${offset ? `&offset=${offset}` : ''}`);
  }

  async startBackCheckRound(): Promise<{ population: number; random: number; risk: number }> {
    return this.request('/v1/back-checks/rounds', { method: 'POST', body: JSON.stringify({}) });
  }

  async getBackCheckRounds(): Promise<BackCheckReport> {
    return this.request('/v1/back-checks/rounds');
  }

  async getCoverage(): Promise<CoverageReport> {
    return this.request('/v1/visits/coverage');
  }

  async getSkillsDemand(level: 'district' | 'ds'): Promise<SkillsDemand> {
    return this.request(`/v1/stats/skills-demand?level=${level}`);
  }

  async getAnnouncements(): Promise<{ id: string; title: string; body: string; createdAt: string; read: boolean; readCount?: number }[]> {
    return this.request('/v1/announcements');
  }

  async getAnnouncementSuggestions(): Promise<{
    repeated: { gnId: string; reason: string; count: number }[];
    areas: { id: string; gnNumber: string; gnName: string }[];
  }> {
    return this.request('/v1/announcements/suggestions');
  }

  async sendAnnouncement(body: { gnId?: string; title: string; body: string }) {
    return this.request('/v1/announcements', { method: 'POST', body: JSON.stringify(body) });
  }

  async markAnnouncementRead(id: string) {
    return this.request(`/v1/announcements/${id}/read`, { method: 'POST' });
  }

  async removeAnnouncement(id: string) {
    return this.request(`/v1/announcements/${id}`, { method: 'DELETE' });
  }

  async getForecast(): Promise<ForecastPlan> {
    return this.request('/v1/visits/forecast');
  }

  async setTargets(gnIds: string[], deadline: string | null): Promise<{ updated: number }> {
    // The API takes at most 1000 areas a call; "all areas" nationally is far more.
    let updated = 0;
    for (let i = 0; i < gnIds.length; i += 1000) {
      const result = await this.request<{ updated: number }>('/v1/visits/targets', {
        method: 'PUT',
        body: JSON.stringify({ gnIds: gnIds.slice(i, i + 1000), deadline }),
      });
      updated += result.updated;
    }
    return { updated };
  }

  async getRedeployment(): Promise<RedeploymentPlan> {
    return this.request('/v1/visits/redeployment');
  }

  async getReturnReasons(days = 90): Promise<ReturnReasonReport> {
    return this.request(`/v1/back-checks/return-reasons?days=${days}`);
  }

  async completeBackCheck(
    id: string,
    outcome: BackCheckOutcome,
    note?: string,
    returnReason?: ReturnReason,
  ): Promise<void> {
    await this.request(`/v1/back-checks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ outcome, note, returnReason }),
    });
  }

  async getDuplicates(params: {
    status?: string;
    classification?: string;
    minScore?: number;
    districtId?: string;
    dsId?: string;
    gnId?: string;
    teamId?: string;
    cursor?: string;
    limit?: number;
  } = {}): Promise<any> {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.classification) query.set('classification', params.classification);
    if (params.minScore !== undefined) query.set('minScore', String(params.minScore));
    if (params.districtId) query.set('districtId', params.districtId);
    if (params.dsId) query.set('dsId', params.dsId);
    if (params.gnId) query.set('gnId', params.gnId);
    if (params.teamId) query.set('teamId', params.teamId);
    if (params.cursor) query.set('cursor', params.cursor);
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    const qs = query.toString();
    return this.request(`/v1/duplicates${qs ? `?${qs}` : ''}`);
  }

  async confirmDuplicate(
    id: string,
    payload: { canonicalClientId?: string; reason?: string } = {},
  ): Promise<any> {
    return this.request(`/v1/duplicates/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async dismissDuplicate(
    id: string,
    payload: { reason?: string } = {},
  ): Promise<any> {
    return this.request(`/v1/duplicates/${id}/dismiss`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Exports & Reports (M7)
  async createExport(payload: {
    kind: 'progress' | 'clients' | 'beneficiaries' | 'interests' | 'duplicates' | 'form_answers';
    /** Why the data is needed. The approver sees it and it is printed on the file. */
    reason: string;
    format?: 'xlsx' | 'csv';
    lang?: 'en' | 'si' | 'ta';
    filters?: {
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
    };
    async?: boolean;
  }): Promise<any> {
    return this.request('/v1/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listExports(
    params: { cursor?: string; limit?: number } = {},
  ): Promise<{ items: any[]; nextCursor: string | null }> {
    const sp = new URLSearchParams();
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.limit !== undefined) sp.set('limit', String(params.limit));
    const q = sp.toString();
    return this.request(`/v1/exports${q ? `?${q}` : ''}`);
  }

  async getExportJob(id: string): Promise<any> {
    return this.request(`/v1/exports/${encodeURIComponent(id)}`);
  }

  async listExportApprovals(): Promise<{ items: any[] }> {
    return this.request('/v1/exports/approvals');
  }

  async approveExport(id: string): Promise<any> {
    return this.request(`/v1/exports/${encodeURIComponent(id)}/approve`, { method: 'POST' });
  }

  async rejectExport(id: string, note: string): Promise<any> {
    return this.request(`/v1/exports/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  }

  /** The server logs the request, then returns a link that works for two minutes. */
  async downloadExport(id: string): Promise<{ url: string; expiresInSeconds: number; sha256: string | null }> {
    return this.request(`/v1/exports/${encodeURIComponent(id)}/download`, { method: 'POST' });
  }

  async getReportPreview(params: {
    kind: 'progress' | 'beneficiaries' | 'interests' | 'duplicates';
    lang?: 'en' | 'si' | 'ta';
    districtId?: string;
    dsId?: string;
    gnId?: string;
    teamId?: string;
  }): Promise<any> {
    const sp = new URLSearchParams();
    sp.set('kind', params.kind);
    if (params.lang) sp.set('lang', params.lang);
    if (params.districtId) sp.set('districtId', params.districtId);
    if (params.dsId) sp.set('dsId', params.dsId);
    if (params.gnId) sp.set('gnId', params.gnId);
    if (params.teamId) sp.set('teamId', params.teamId);
    return this.request(`/v1/exports/preview?${sp.toString()}`);
  }

  // ---------------------------------------------------------------------------
  // SDA (Level 3) modules
  // ---------------------------------------------------------------------------

  async getSdaProgrammes(): Promise<{ groups: SdaProgrammeGroup[]; programmes: SdaProgramme[] }> {
    return this.request('/v1/sda/programmes');
  }

  async getSdaDsDivisions(): Promise<{ id: string; nameEn: string }[]> {
    return this.request('/v1/sda/ds-divisions');
  }

  async getSdaContext(): Promise<SdaContext> {
    return this.request('/v1/sda/context');
  }

  async getSdaForms(): Promise<Partial<Record<FormTarget, FormVersion | null>>> {
    return this.request('/v1/sda/forms');
  }

  async getSdaPethikada(): Promise<any> {
    return this.request('/v1/sda/pethikada');
  }

  async saveSdaProfile(data: Record<string, any>): Promise<any> {
    return this.request('/v1/sda/pethikada/profile', { method: 'PUT', body: JSON.stringify(data) });
  }

  async createSdaSchool(data: Record<string, any>): Promise<any> {
    return this.request('/v1/sda/pethikada/schools', { method: 'POST', body: JSON.stringify(data) });
  }

  async updateSdaSchool(id: string, data: Record<string, any>): Promise<any> {
    return this.request(`/v1/sda/pethikada/schools/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
  }

  async deleteSdaSchool(id: string): Promise<any> {
    return this.request(`/v1/sda/pethikada/schools/${id}`, { method: 'DELETE' });
  }

  async createSdaInstitute(data: Record<string, any>): Promise<any> {
    return this.request('/v1/sda/pethikada/institutes', { method: 'POST', body: JSON.stringify(data) });
  }

  async updateSdaInstitute(id: string, data: Record<string, any>): Promise<any> {
    return this.request(`/v1/sda/pethikada/institutes/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
  }

  async deleteSdaInstitute(id: string): Promise<any> {
    return this.request(`/v1/sda/pethikada/institutes/${id}`, { method: 'DELETE' });
  }

  async getSdaPlan(year?: number): Promise<{
    year: number;
    cells: SdaPlanCell[];
    totals: Record<string, { programmesCount: number; beneficiaries: number }>;
    extra?: SavedExtra;
  }> {
    return this.request(`/v1/sda/plan${year ? `?year=${year}` : ''}`);
  }

  async saveSdaPlan(year: number, cells: SdaPlanCell[], extra?: ReturnType<typeof extraBody>): Promise<any> {
    return this.request('/v1/sda/plan', { method: 'PUT', body: JSON.stringify({ year, cells, extra }) });
  }

  async listSdaEntries(kind: 'activities' | 'upcoming', month?: string): Promise<{ month: string; items: SdaEntry[] }> {
    return this.request(`/v1/sda/${kind}${month ? `?month=${month}` : ''}`);
  }

  async createSdaEntry(kind: 'activities' | 'upcoming', data: SdaEntryInput): Promise<SdaEntry> {
    return this.request(`/v1/sda/${kind}`, { method: 'POST', body: JSON.stringify(data) });
  }

  async updateSdaEntry(
    kind: 'activities' | 'upcoming',
    id: string,
    data: Partial<SdaEntryInput> & { status?: 'planned' | 'cancelled'; cancellationReason?: string | null },
  ): Promise<SdaEntry> {
    return this.request(`/v1/sda/${kind}/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
  }

  async deleteSdaEntry(kind: 'activities' | 'upcoming', id: string): Promise<any> {
    return this.request(`/v1/sda/${kind}/${id}`, { method: 'DELETE' });
  }

  // ---- SDA report + super admin read-only views --------------------------------

  async getSdaReport(params: { year?: number; month?: number; districtId?: string; dsId?: string }): Promise<SdaReport> {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && q.set(k, String(v)));
    return this.request(`/v1/sda-report${q.toString() ? `?${q}` : ''}`);
  }

  async getSdaAdminOverview(params: { districtId?: string; year?: number } = {}): Promise<any> {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && q.set(k, String(v)));
    return this.request(`/v1/sda-admin/overview${q.toString() ? `?${q}` : ''}`);
  }

  async getSdaAdminData(
    kind: 'pethikada' | 'plan' | 'activities' | 'upcoming',
    params: { dsId: string; year?: number; month?: string },
  ): Promise<any> {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && q.set(k, String(v)));
    return this.request(`/v1/sda-admin/${kind}?${q}`);
  }

  async getForms(): Promise<FormVersion[]> {
    return this.request('/v1/forms');
  }

  async getActiveForms(): Promise<{ versions: FormVersion[] }> {
    return this.request('/v1/forms/active');
  }

  async getFormAnswers(target: FormTarget, id: string): Promise<{ saved: { form: FormVersion; answers: Record<string, unknown> } | null }> {
    return this.request(`/v1/forms/answers/${target}/${id}`);
  }

  async saveFormAnswers(target: FormTarget, subjectId: string, extra: FormAnswers | null | undefined, reason?: string) {
    if (!extra) return;
    const { formVersionId, answers, base } = extra;
    const res = await this.request<{ results: { status: string }[] }>('/v1/forms/answers', {
      method: 'PUT',
      body: JSON.stringify({ items: [{ target, subjectId, formVersionId, answers, reason, base: target === 'household' ? base : undefined }] }),
    });
    if (res.results[0]?.status !== 'ok') throw new Error('The extra answers were not accepted');
  }

  async getFormResults(lang = 'en'): Promise<FormResult[]> {
    return this.request(`/v1/forms/results?lang=${lang}`);
  }

  async createForm(title: string, target: FormTarget, questions: FormQuestion[]) {
    return this.request('/v1/forms', { method: 'POST', body: JSON.stringify({ title, target, questions }) });
  }

  async pilotForm(id: string, gnIds: string[]) {
    return this.request(`/v1/forms/${id}/pilot`, { method: 'POST', body: JSON.stringify({ gnIds }) });
  }

  async releaseForm(id: string) {
    return this.request(`/v1/forms/${id}/release`, { method: 'POST' });
  }

  async stopForm(id: string) {
    return this.request(`/v1/forms/${id}/stop`, { method: 'POST' });
  }
}

export const api = new ApiClient();
