import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/diagnostics_scrub.dart';

void main() {
  group('scrubDiagnosticText', () {
    test('removes e-mail addresses and user codes', () {
      expect(
        scrubDiagnosticText('failed for nimal.perera@example.com now'),
        'failed for <email> now',
      );
      expect(
        scrubDiagnosticText('user GRS0123456789 failed'),
        'user <user-code> failed',
      );
    });

    test('removes NICs and phone numbers in common formats', () {
      expect(scrubDiagnosticText('nic 901234567V ok'), 'nic <nic> ok');
      expect(scrubDiagnosticText('nic 199012345678 ok'), 'nic <number> ok');
      expect(
        scrubDiagnosticText('call +94 77 123 4567 now'),
        'call <number> now',
      );
      expect(scrubDiagnosticText('0771234567'), '<number>');
      expect(scrubDiagnosticText('077-123-4567'), '<number>');
    });

    test('removes tokens', () {
      expect(
        scrubDiagnosticText('tok eyJhbGciOi.eyJzdWIiOiIx.sig_-x end'),
        'tok <jwt> end',
      );
      expect(
        scrubDiagnosticText('Authorization: Bearer abc.DEF-123'),
        'Authorization: Bearer <token>',
      );
    });

    test('keeps harmless numbers, stack frames and UUIDs', () {
      expect(
        scrubDiagnosticText('line 123 col 45 http 500'),
        'line 123 col 45 http 500',
      );
      expect(
        scrubDiagnosticText('#0 main (package:mobile/main.dart:120:15)'),
        '#0 main (package:mobile/main.dart:120:15)',
      );
      expect(
        scrubDiagnosticText(
          'house 11111111-1111-4111-8111-111111111111 nic 199012345678',
        ),
        'house 11111111-1111-4111-8111-111111111111 nic <number>',
      );
    });
  });
}
