/** Pure helpers for the Device security page (kept free of React so they can be unit-tested). */

export type DeviceEventType = 'device_integrity_flagged' | 'device_command_issued' | 'device_command_acked';

export interface DeviceEvent {
  id: string;
  type: string;
  profile_id: string | null;
  user_code: string | null;
  at: string;
  meta: Record<string, unknown>;
}

export interface AccountDevice {
  session_device_id: string;
  install_id: string | null;
  last_active_at: string;
  active: boolean;
  sessions: number;
}

/** Translation key for an event's headline. */
export function eventTitleKey(type: string): string {
  switch (type) {
    case 'device_integrity_flagged':
      return 'devsec.ev_integrity';
    case 'device_command_issued':
      return 'devsec.ev_issued';
    case 'device_command_acked':
      return 'devsec.ev_acked';
    default:
      return 'devsec.events';
  }
}

/** Short, human-readable detail line for an event (signals, command, device). Never throws on unexpected meta. */
export function eventDetail(e: Pick<DeviceEvent, 'type' | 'meta'>): string {
  const meta = e.meta ?? {};
  const parts: string[] = [];
  if (e.type === 'device_integrity_flagged' && Array.isArray(meta.signals)) {
    parts.push(meta.signals.filter((s): s is string => typeof s === 'string').join(', '));
  }
  if (typeof meta.command === 'string') parts.push(meta.command);
  const device = typeof meta.deviceId === 'string' ? meta.deviceId : null;
  if (device) parts.push(`#${shortId(device)}`);
  if (typeof meta.appVersion === 'string' && meta.appVersion) parts.push(`v${meta.appVersion}`);
  return parts.filter(Boolean).join(' · ');
}

/** First 8 characters of an installation id, for display. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/**
 * A wipe destroys unsynced records, so the operator must type the account's user code to confirm.
 * Comparison ignores case and surrounding whitespace.
 */
export function canConfirmWipe(typed: string, userCode: string): boolean {
  const expected = userCode.trim().toLowerCase();
  return expected.length > 0 && typed.trim().toLowerCase() === expected;
}

/** Whether the command form may be submitted. */
export function canSubmitCommand(opts: {
  command: 'lock' | 'wipe';
  typedConfirmation: string;
  userCode: string;
  busy: boolean;
}): boolean {
  if (opts.busy) return false;
  return opts.command === 'lock' ? true : canConfirmWipe(opts.typedConfirmation, opts.userCode);
}

/**
 * The `device_id` to send for the chosen target: undefined means "every device of the account".
 * Legacy devices (no installation id) can only be reached by an account-wide command.
 */
export function targetDeviceId(devices: AccountDevice[], selectedSessionDeviceId: string | 'all'): string | undefined {
  if (selectedSessionDeviceId === 'all') return undefined;
  return devices.find((d) => d.session_device_id === selectedSessionDeviceId)?.install_id ?? undefined;
}
