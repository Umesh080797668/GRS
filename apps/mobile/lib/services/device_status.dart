import 'package:flutter/services.dart';
import 'package:grs_core/grs_core.dart';

import '../config/app_flavor.dart';
import '../config/env.dart';
import '../data/local/database.dart';
import 'device_descriptor.dart';

/// What this phone tells the server about itself so support can spot a silent, stuck or outdated one.
/// Counts and codes only: no citizen data. Every part is best effort and nothing here throws.
class DeviceStatus {
  static const _channel = MethodChannel('grs/device');
  static const _lastSyncKey = 'last_successful_sync';
  static const _errorKey = 'last_sync_error';
  static final _code = RegExp(r'^[A-Z][A-Z0-9_]{0,63}$');

  /// Remembers how a sync run ended. An empty [errorCode] means it ended without errors.
  static Future<void> saveOutcome(
    AppDatabase db, {
    required String errorCode,
    required bool synced,
  }) async {
    try {
      final safe = errorCode.isEmpty || _code.hasMatch(errorCode)
          ? errorCode
          : 'SYNC_ERROR';
      await db.setMeta(_errorKey, safe);
      if (synced) {
        await db.setMeta(
          _lastSyncKey,
          DateTime.now().toUtc().toIso8601String(),
        );
      }
    } catch (_) {}
  }

  static Future<Map<String, dynamic>> collect(AppDatabase db) async {
    final status = <String, dynamic>{
      'appVersion': AppEnv.appVersion,
      'flavor': AppFlavor.current.id,
    };
    try {
      status['queueCount'] =
          (await db.getPendingClientsBatch(limit: 1000)).length +
          (await db.getPendingFinishedHouseholdIds()).length +
          (await db.getPendingReopenedHouseholdIds()).length +
          (await db.getUnsentVisits()).length +
          await db.countUnsentExtra();
      final last = DateTime.tryParse(await db.getMeta(_lastSyncKey) ?? '');
      if (last != null) {
        final age = DateTime.now().toUtc().difference(last).inSeconds;
        status['lastSyncAgeSeconds'] = age < 0 ? 0 : age;
      }
      final error = await db.getMeta(_errorKey);
      if (error != null) status['lastErrorCode'] = error;
    } catch (_) {}
    try {
      // Android only, and not available in the background sync isolate.
      final hardware = await _channel.invokeMapMethod<String, dynamic>(
        'status',
      );
      for (final key in ['freeStorageMb', 'batteryPercent']) {
        if (hardware?[key] is int) status[key] = hardware![key];
      }
    } catch (_) {}
    return status;
  }

  /// Sends the status straight after a sync run.
  static Future<void> send(AppDatabase db, GrsApiClient api) async {
    try {
      final installId = await DeviceDescriptor.installId();
      if (installId == null) return;
      await api
          .sendHeartbeat(
            deviceId: 'mobile-$installId',
            status: await collect(db),
          )
          .timeout(const Duration(seconds: 8));
    } catch (_) {}
  }
}
