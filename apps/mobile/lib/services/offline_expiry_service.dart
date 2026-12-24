import '../data/local/secure_storage_service.dart';
import 'offline_expiry.dart';

/// Remembers the last successful contact with the server and decides whether a long-offline device must sign in again.
///
/// Ending the session this way works like a *lock*: the encrypted local database and any unsynced records are kept, the
/// agent only has to reconnect once and sign in. It limits how long a lost phone that never reconnects stays readable
/// (see docs/security/mobile-hardening.md §3). Every method is fail-safe: a storage fault never locks anyone out.
class OfflineExpiryService {
  OfflineExpiryService(
    this._storage, {
    DateTime Function()? clock,
    int maxDays = offlineExpiryDays,
  }) : _clock = clock ?? DateTime.now,
       _maxDays = maxDays;

  final SecureStorageService _storage;
  final DateTime Function() _clock;
  final int _maxDays;

  Future<void> markContact() async {
    try {
      await _storage.saveLastServerContact(_clock().toUtc().toIso8601String());
    } catch (_) {}
  }

  Future<bool> isExpired() async {
    try {
      final raw = await _storage.getLastServerContact();
      final last = raw == null ? null : DateTime.tryParse(raw);
      if (last == null) {
        await markContact();
        return false;
      }
      return isOfflineExpired(
        lastContact: last,
        now: _clock().toUtc(),
        maxDays: _maxDays,
      );
    } catch (_) {
      return false;
    }
  }
}
