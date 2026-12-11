import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
import '../data/local/secure_storage_service.dart';

/// Result of checking an entered PIN.
enum PinCheck { ok, wrong, locked }

/// App PIN kept as a salted, stretched hash in hardware-backed secure storage.
/// After [maxAttempts] wrong entries the user has to sign in again.
class AppLockService {
  AppLockService(this._storage);

  static const int pinLength = 6;
  static const int maxAttempts = 5;
  static const int _rounds = 10000;

  final SecureStorageService _storage;

  Future<bool> hasPin() async => await _storage.getAppLock() != null;

  /// Stores a new PIN. [userId] ties it to the account that created it, so the
  /// PIN survives sign-out but is never reused for a different account.
  Future<void> setPin(String pin, {String? userId}) async {
    final random = Random.secure();
    final salt = List<int>.generate(16, (_) => random.nextInt(256));
    await _storage.saveAppLock(
      jsonEncode({
        'salt': base64Encode(salt),
        'hash': _hash(pin, salt),
        'failed': 0,
        'uid': ?userId,
      }),
    );
  }

  /// True when the stored PIN was created by [userId].
  Future<bool> belongsTo(String userId) async {
    final raw = await _storage.getAppLock();
    if (raw == null) return false;
    final data = jsonDecode(raw) as Map<String, dynamic>;
    return data['uid'] == userId;
  }

  /// Clears the wrong-entry counter, e.g. after the owner signed in with their password.
  Future<void> resetFailures() async {
    final raw = await _storage.getAppLock();
    if (raw == null) return;
    final data = jsonDecode(raw) as Map<String, dynamic>;
    if ((data['failed'] as int? ?? 0) == 0) return;
    await _storage.saveAppLock(jsonEncode({...data, 'failed': 0}));
  }

  Future<PinCheck> check(String pin) async {
    final raw = await _storage.getAppLock();
    if (raw == null) return PinCheck.locked;
    final data = jsonDecode(raw) as Map<String, dynamic>;
    var failed = data['failed'] as int? ?? 0;
    if (failed >= maxAttempts) return PinCheck.locked;

    final ok = _hash(pin, base64Decode(data['salt'] as String)) == data['hash'];
    failed = ok ? 0 : failed + 1;
    await _storage.saveAppLock(jsonEncode({...data, 'failed': failed}));
    if (ok) return PinCheck.ok;
    return failed >= maxAttempts ? PinCheck.locked : PinCheck.wrong;
  }

  Future<void> clear() => _storage.deleteAppLock();

  String _hash(String pin, List<int> salt) {
    final hmac = Hmac(sha256, utf8.encode(pin));
    var block = hmac.convert([...salt, 0, 0, 0, 1]).bytes;
    final out = List<int>.of(block);
    for (var i = 1; i < _rounds; i++) {
      block = hmac.convert(block).bytes;
      for (var j = 0; j < out.length; j++) {
        out[j] ^= block[j];
      }
    }
    return base64Encode(out);
  }
}
