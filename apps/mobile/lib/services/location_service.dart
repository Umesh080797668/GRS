import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:permission_handler/permission_handler.dart';

/// Takes one GPS fix for a new record (Decision D15). No tracking, no background use, and no failure
/// here may block saving. Returns null where GPS is not supported.
class LocationService {
  const LocationService();

  static const _channel = MethodChannel('grs/location');

  Future<Map<String, dynamic>?> currentFix() async {
    final isTest = WidgetsBinding.instance.runtimeType.toString().contains('Test');
    if (isTest || kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      return null;
    }
    final capturedAt = DateTime.now().toUtc().toIso8601String();
    Map<String, dynamic> without(String status) => {'status': status, 'captured_at': capturedAt};
    try {
      // Asks only while the permission is undecided; Android stops prompting after repeated refusals.
      var permission = await Permission.locationWhenInUse.status;
      if (permission.isDenied) {
        permission = await Permission.locationWhenInUse.request();
      }
      if (!permission.isGranted && !permission.isLimited) return without('denied');

      final fix = await _channel.invokeMapMethod<String, dynamic>('currentFix');
      if (fix == null) return without('unavailable');
      return {...fix, 'status': 'ok', 'captured_at': capturedAt};
    } catch (_) {
      return without('unavailable');
    }
  }
}
