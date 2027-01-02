import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test(
    'heartbeat falls back to a plain keep-alive for an older server',
    () async {
      final bodies = <Map<String, dynamic>>[];
      final api = GrsApiClient(
        baseUrl: 'http://server',
        appVersion: '2.0.2',
        client: MockClient((request) async {
          bodies.add(jsonDecode(request.body) as Map<String, dynamic>);
          return http.Response('{}', bodies.length == 1 ? 400 : 200);
        }),
      );

      await api.sendHeartbeat(deviceId: 'mobile-x', status: {'queueCount': 2});

      expect(bodies, [
        {'deviceId': 'mobile-x', 'queueCount': 2},
        {'deviceId': 'mobile-x'},
      ]);
    },
  );
}
