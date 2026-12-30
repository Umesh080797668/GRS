/**
 * A duplicate pair is visible when either side is in the caller's area, so the other side may
 * belong to someone else's area. That side keeps only what is needed to judge the match
 * (initials, age, gender, last 3 phone digits); names, numbers and addresses are hidden.
 */
export function maskName(name?: string | null): string {
  if (!name) return '';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => `${[...new Intl.Segmenter().segment(part)][0]?.segment ?? ''}.`)
    .join(' ');
}

export function maskPhone(phone?: string | null): string | null {
  return phone ? `••••••${phone.slice(-3)}` : null;
}

export function maskDuplicateClient<T extends Record<string, any>>(record: T): T {
  const masked: Record<string, any> = { ...record, outOfScope: true };
  if ('name' in masked) masked.name = maskName(masked.name);
  if ('nameNorm' in masked) masked.nameNorm = maskName(masked.nameNorm);
  for (const key of ['phoneRaw', 'phoneE164', 'whatsappRaw', 'whatsappE164']) {
    if (key in masked) masked[key] = maskPhone(masked[key]);
  }
  if ('address' in masked) masked.address = null;
  if (masked.household) masked.household = { ...masked.household, houseNo: null, serialNo: null };
  return masked as T;
}
