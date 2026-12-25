/** Validates the optional `data.gps` object of a sync record. Bad input is dropped, never rejected. */
export interface GpsFix {
  status: 'ok' | 'denied' | 'unavailable';
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  isMock: boolean;
  capturedAt: Date | null;
}

const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
    ? v
    : null;

export function parseGpsFix(raw: unknown): GpsFix | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  if (g.status !== 'ok' && g.status !== 'denied' && g.status !== 'unavailable')
    return null;
  const at = typeof g.captured_at === 'string' ? new Date(g.captured_at) : null;
  const capturedAt = at && !Number.isNaN(at.getTime()) ? at : null;
  const none = {
    latitude: null,
    longitude: null,
    accuracyM: null,
    isMock: false,
    capturedAt,
  };
  if (g.status !== 'ok') return { status: g.status, ...none };
  const latitude = num(g.latitude, -90, 90);
  const longitude = num(g.longitude, -180, 180);
  if (latitude === null || longitude === null) return null;
  return {
    status: 'ok',
    latitude,
    longitude,
    accuracyM: num(g.accuracy_m, 0, 100_000),
    isMock: g.is_mock === true,
    capturedAt,
  };
}
