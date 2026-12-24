// Pure Dart (no Flutter imports) so it can be unit-tested anywhere.

/// Removes personal and secret data from text before it is stored or shared in a diagnostic report.
///
/// Field staff handle names, NICs and phone numbers; none of it may leave the device inside a crash log.
String scrubDiagnosticText(String input) {
  // UUIDs identify rows (useful to support, not personal), so keep them out of the digit-run rule below.
  final uuids = <String>[];
  var s = input.replaceAllMapped(_uuid, (m) {
    uuids.add(m.group(0)!);
    return '\u0001${uuids.length - 1}\u0001';
  });
  // Tokens and credentials
  s = s.replaceAll(
    RegExp(r'eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]*'),
    '<jwt>',
  );
  s = s.replaceAll(
    RegExp(r'Bearer\s+[A-Za-z0-9._\-]+', caseSensitive: false),
    'Bearer <token>',
  );
  // Contact details and identifiers
  s = s.replaceAll(
    RegExp(r'[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}'),
    '<email>',
  );
  s = s.replaceAll(RegExp(r'\bGRS\d{10}\b'), '<user-code>');
  s = s.replaceAll(RegExp(r'\b\d{9}[vVxX]\b'), '<nic>');
  // Any run of 9+ digits (new-format NIC, phone numbers), allowing spaces/dashes/plus between digits
  s = s.replaceAll(RegExp(r'\+?\d(?:[\s\-]?\d){8,}'), '<number>');
  return s.replaceAllMapped(
    RegExp('\u0001(\\d+)\u0001'),
    (m) => uuids[int.parse(m.group(1)!)],
  );
}

final RegExp _uuid = RegExp(
  r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}',
);
