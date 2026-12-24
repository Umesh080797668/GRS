import 'package:uuid/uuid.dart';
import '../data/local/secure_storage_service.dart';
import 'device_descriptor.dart';

/// The id that identifies this installation to the server.
///
/// There is ONE installation id per phone: the random id [DeviceDescriptor.installId] keeps in a plain file in the app's
/// support folder (so it survives sign-out and user switches) and sends as `X-Install-Id` with every API call. This
/// service reuses it, so the session list, remote lock/wipe, integrity reports and crash reports all talk about the same
/// phone. Only if that file cannot be written does it fall back to an id kept in secure storage. It carries no personal
/// data and changes only on reinstall.
class InstallIdService {
  InstallIdService(this._storage, {Future<String?> Function()? primaryId})
    : _primaryId = primaryId ?? DeviceDescriptor.installId;

  final SecureStorageService _storage;
  final Future<String?> Function() _primaryId;

  /// Shared by every instance so two callers racing on first launch cannot create two different ids.
  static Future<String>? _pending;

  /// The id used for session / heartbeat / login calls. The `mobile` prefix is how the API classifies the client.
  static const String legacySessionDeviceId = 'mobile-device';

  Future<String> get() async {
    final inFlight = _pending ??= _load();
    try {
      return await inFlight;
    } catch (_) {
      if (identical(_pending, inFlight)) _pending = null;
      rethrow;
    }
  }

  /// `mobile-<installation id>`. Falls back to the old constant if secure storage is unavailable: a storage fault must
  /// never stop someone signing in.
  Future<String> sessionDeviceId() async {
    try {
      return 'mobile-${await get()}';
    } catch (_) {
      return legacySessionDeviceId;
    }
  }

  Future<String> _load() async {
    final primary = await _primaryId();
    if (primary != null && primary.length >= 16) return primary;

    // Fallback: an id in secure storage (survives only until the next wipe).
    var id = await _storage.getInstallId();
    if (id == null || id.isEmpty) {
      id = const Uuid().v4();
      await _storage.saveInstallId(id);
    }
    return id;
  }

  /// Drops the in-memory copy (tests, or after the stored fallback id has been erased).
  static void forget() => _pending = null;
}
