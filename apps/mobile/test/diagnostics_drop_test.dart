import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/diagnostics_outbox.dart';

void main() {
  test('dropping uploaded entries is not thrown off by a corrupt line', () {
    String line(String m) => encodeOutboxLine(
      PendingDiagnostic(
        category: 'c',
        message: m,
        occurredAt: DateTime.utc(2026),
      ),
    );
    final lines = [line('a'), 'corrupt{', line('b'), line('c')];
    expect(dropOutboxEntries(lines, 2), [line('c')]);
  });
}
