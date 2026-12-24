import 'package:grs_core/grs_core.dart';

import 'install_id_service.dart';

/// Executes remote lock / wipe commands queued by an administrator for a lost or compromised device.
///
/// Delivery model: the command waits on the server until this device next contacts it. [checkIfDue] is called on
/// start-up, on resume and from the activity heartbeat. A wipe therefore cannot reach a phone that never goes online
/// again (see docs/security/mobile-hardening.md).
///
/// Ordering matters:
///  * wipe: erase the data first, then try to acknowledge while the session is still valid, then end the session.
///    The data is erased even if the acknowledgement cannot be sent.
///  * lock: acknowledge, then end the session. Encrypted local data is kept so unsynced records are not destroyed;
///    the legitimate user simply signs in again.
class DeviceCommandService {
  DeviceCommandService({
    required this.api,
    required this.installId,
    required this.eraseLocalData,
    required this.endSession,
  });

  final GrsApiClient api;
  final InstallIdService installId;

  /// Deletes the local database and its key (not the session tokens).
  final Future<void> Function() eraseLocalData;

  /// Ends the local session and clears every stored secret. `wiped` is true after a wipe.
  final Future<void> Function({required bool wiped}) endSession;

  static const Duration minInterval = Duration(minutes: 2);

  DateTime? _lastCheck;
  bool _running = false;

  Future<void> checkIfDue({bool force = false}) async {
    if (_running) return;
    final now = DateTime.now();
    final last = _lastCheck;
    if (!force && last != null && now.difference(last) < minInterval) return;

    _running = true;
    _lastCheck = now;
    try {
      final id = await installId.get();
      final commands = await api.getPendingDeviceCommands(deviceId: id);
      if (commands.isEmpty) return;

      // A wipe outranks a lock and makes everything else moot.
      final wipe = commands.where((c) => c.isWipe).toList();
      if (wipe.isNotEmpty) {
        await _runWipe(wipe.first, id);
        return;
      }
      final lock = commands.where((c) => c.isLock).toList();
      if (lock.isNotEmpty) {
        await _runLock(lock.first, id);
      }
    } catch (_) {
      // Offline or server error: try again at the next check.
    } finally {
      _running = false;
    }
  }

  Future<void> _runWipe(DeviceCommand command, String id) async {
    await eraseLocalData();
    try {
      await api.acknowledgeDeviceCommand(command.id, deviceId: id);
    } catch (_) {
      // The data is already gone; the server will re-deliver after the next sign-in and the ack will succeed then.
    }
    await endSession(wiped: true);
  }

  Future<void> _runLock(DeviceCommand command, String id) async {
    try {
      await api.acknowledgeDeviceCommand(command.id, deviceId: id);
    } catch (_) {
      // Lock anyway; the command is re-delivered until acknowledged.
    }
    await endSession(wiped: false);
  }
}
