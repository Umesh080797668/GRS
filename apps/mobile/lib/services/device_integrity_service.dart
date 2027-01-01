import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:grs_core/grs_core.dart';

import '../data/local/secure_storage_service.dart';
import 'device_integrity_signals.dart';
import 'install_id_service.dart';

/// Reports root/tamper indicators to the server at most once a day.
///
/// The report is informational for administrators (device list / security events). It never blocks the user: field
/// staff use cheap, often old phones and the server stays the authority through JWT, scope and row-level security.
class DeviceIntegrityService {
  DeviceIntegrityService({
    required this.api,
    required this.storage,
    required this.installId,
    required this.appVersion,
  });

  final GrsApiClient api;
  final SecureStorageService storage;
  final InstallIdService installId;
  final String appVersion;

  static const Duration interval = Duration(hours: 24);

  Future<void> reportIfDue() async {
    if (kIsWeb || !Platform.isAndroid) return;
    try {
      final last = await storage.getLastIntegrityReport();
      final lastAt = last == null ? null : DateTime.tryParse(last);
      if (lastAt != null && DateTime.now().difference(lastAt) < interval) {
        return;
      }
      // Until this succeeds, try again in an hour rather than on every heartbeat.
      await storage.saveLastIntegrityReport(
        DateTime.now()
            .toUtc()
            .subtract(interval - const Duration(hours: 1))
            .toIso8601String(),
      );

      final signals = detectIntegritySignals(
        fileExists: (path) {
          try {
            return File(path).existsSync();
          } catch (_) {
            return false;
          }
        },
        readTextFile: (path) {
          try {
            final file = File(path);
            return file.existsSync() ? file.readAsStringSync() : null;
          } catch (_) {
            return null;
          }
        },
        isDebugBuild: kDebugMode,
      );
      if (signals.isNotEmpty) {
        await api.reportDeviceIntegrity(
          deviceId: await installId.get(),
          signals: signals.toList()..sort(),
          appVersion: appVersion,
        );
      }
      await storage.saveLastIntegrityReport(
        DateTime.now().toUtc().toIso8601String(),
      );
    } catch (_) {
      // Best effort only.
    }
  }
}
