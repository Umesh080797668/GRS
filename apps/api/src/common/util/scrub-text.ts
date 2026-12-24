/**
 * Removes personal and secret data from free text before it is stored (server-side twin of the mobile app's
 * `scrubDiagnosticText`; both are tested against the same cases). Field staff handle names, NICs and phone numbers, and
 * none of it may end up in a crash report, even if an older app version forgot to scrub it.
 */
const UUID =
  /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

export function scrubText(input: string): string {
  // UUIDs identify rows (useful to support, not personal): keep them out of the digit-run rule below.
  const uuids: string[] = [];
  let s = input.replace(UUID, (m) => {
    uuids.push(m);
    return `\u0001${uuids.length - 1}\u0001`;
  });

  // Tokens and credentials
  s = s.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '<jwt>');
  s = s.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer <token>');
  // Contact details and identifiers
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>');
  s = s.replace(/\bGRS\d{10}\b/g, '<user-code>');
  s = s.replace(/\b\d{9}[vVxX]\b/g, '<nic>');
  // Any run of 9+ digits (new-format NIC, phone numbers), allowing spaces/dashes/plus between digits
  s = s.replace(/\+?\d(?:[\s-]?\d){8,}/g, '<number>');

  return s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => uuids[Number(i)]);
}
