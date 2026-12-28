import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test(
    'replacement sends the recovery code and reads the new secret',
    () async {
      late http.Request sent;
      final api = GrsApiClient(
        baseUrl: 'http://api.test',
        client: MockClient((request) async {
          sent = request;
          return http.Response(
            jsonEncode({
              'secret': 'ABC',
              'otpauthUri': 'otpauth://totp/GRS:u?secret=ABC',
              'replaceToken': 'next',
            }),
            200,
          );
        }),
      );

      final result = await api.mfaReplaceStart('token', 'aaaaa-bbbbb');

      expect(sent.url.path, '/v1/auth/mfa/replace/start');
      expect(jsonDecode(sent.body), {
        'mfaToken': 'token',
        'recoveryCode': 'aaaaa-bbbbb',
      });
      expect(result.replaceToken, 'next');
    },
  );
}
