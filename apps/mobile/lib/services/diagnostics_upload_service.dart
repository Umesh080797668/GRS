import 'package:flutter/foundation.dart';
import 'package:grs_core/grs_core.dart';

import 'diagnostics_outbox.dart';
import 'diagnostics_service.dart';
import 'install_id_service.dart';

/// Build-time switch: `--dart-define=DIAGNOSTICS_UPLOAD=false` turns automatic upload off (the local log and the
/// "Report a problem" screen keep working).
const bool diagnosticsUploadEnabled = bool.fromEnvironment(
  'DIAGNOSTICS_UPLOAD',
  defaultValue: true,
);

/// Sends the scrubbed crash / ANR / error outbox to the server in the background.
///
/// Called from the activity heartbeat, so it only runs while signed in and online. Entries leave the phone only after
/// the app-side scrubber has removed personal data (the API scrubs again). A failed upload keeps the entries for the
/// next attempt; the API rate-limits each account, and the outbox is bounded on the phone.
class DiagnosticsUploadService {
  DiagnosticsUploadService({
    required this.api,
    required this.installId,
    required this.appVersion,
    DiagnosticsOutbox? diagnostics,
    this.enabled = diagnosticsUploadEnabled,
  }) : _diagnostics = diagnostics ?? DiagnosticsService.instance;

  final GrsApiClient api;
  final InstallIdService installId;
  final String appVersion;
  final bool enabled;
  final DiagnosticsOutbox _diagnostics;

  static const Duration minInterval = Duration(minutes: 10);

  DateTime? _lastAttempt;
  bool _running = false;

  Future<void> uploadIfDue({bool force = false}) async {
    if (!enabled || kIsWeb || _running) return;
    final now = DateTime.now();
    final last = _lastAttempt;
    if (!force && last != null && now.difference(last) < minInterval) return;

    _running = true;
    _lastAttempt = now;
    try {
      // A backlog is drained in batches within one run; stop at the first failure.
      for (var i = 0; i < 5; i++) {
        final batch = await _diagnostics.readPending();
        if (batch.isEmpty) return;
        await api.uploadDiagnostics(
          deviceId: await installId.get(),
          appVersion: appVersion,
          entries: batch.map((e) => e.toJson()).toList(),
        );
        await _diagnostics.dropPending(batch.length);
        if (batch.length < maxUploadBatch) return;
      }
    } catch (_) {
      // Offline, rate limited or server error: keep the entries and try again later.
    } finally {
      _running = false;
    }
  }
}
