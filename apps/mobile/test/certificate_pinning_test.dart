import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/certificate_pinning.dart';

void main() {
  test('pinning is off by default (no build-time pin configured)', () {
    expect(buildPinnedHttpClient(pemBase64: ''), isNull);
    expect(buildPinnedHttpClient(pemBase64: '   '), isNull);
  });

  test(
    'a malformed pin fails loudly instead of silently disabling TLS pinning',
    () {
      expect(
        () => buildPinnedHttpClient(pemBase64: '%%%not-base64%%%'),
        throwsStateError,
      );
      // valid base64, but not a certificate
      expect(
        () => buildPinnedHttpClient(pemBase64: 'aGVsbG8gd29ybGQ='),
        throwsStateError,
      );
    },
  );
}
