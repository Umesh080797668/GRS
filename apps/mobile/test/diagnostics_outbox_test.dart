import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/diagnostics_outbox.dart';

void main() {
  final at = DateTime.utc(2026, 12, 19, 10);

  test('an entry survives a round trip through the outbox file format', () {
    final line = encodeOutboxLine(
      PendingDiagnostic(category: 'unhandled', message: 'boom', occurredAt: at),
    );
    final parsed = parseOutbox('$line\n');
    expect(parsed, hasLength(1));
    expect(parsed.first.category, 'unhandled');
    expect(parsed.first.message, 'boom');
    expect(parsed.first.occurredAt, at);
  });

  test('corrupt and blank lines are skipped instead of wedging uploads', () {
    final line = encodeOutboxLine(
      PendingDiagnostic(category: 'c', message: 'm', occurredAt: at),
    );
    expect(
      parseOutbox('{bad json\n\n$line\n{"category":1}\n[]\n'),
      hasLength(1),
    );
  });

  test('long messages are truncated before they are queued', () {
    final line = encodeOutboxLine(
      PendingDiagnostic(category: 'c', message: 'x' * 5000, occurredAt: at),
    );
    expect(parseOutbox(line).first.message.length, maxOutboxMessageChars);
  });

  test('only the newest entries are kept when the outbox is full', () {
    final lines = List.generate(130, (i) => '{"i":$i}');
    final kept = trimOutboxLines(lines);
    expect(kept, hasLength(maxOutboxEntries));
    expect(kept.first, '{"i":30}');
    expect(kept.last, '{"i":129}');
    expect(trimOutboxLines(['a', '', 'b']), hasLength(2));
  });

  test('the batch size matches the API limit of 20 entries per call', () {
    expect(maxUploadBatch, 20);
  });
}
