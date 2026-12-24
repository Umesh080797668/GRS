import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/services/offline_expiry.dart';
import 'package:mobile/services/offline_expiry_service.dart';

class _MemoryStorage extends SecureStorageService {
  String? contact;
  bool fail = false;

  @override
  Future<String?> getLastServerContact() async {
    if (fail) throw Exception('keystore down');
    return contact;
  }

  @override
  Future<void> saveLastServerContact(String isoTimestamp) async {
    if (fail) throw Exception('keystore down');
    contact = isoTimestamp;
  }
}

void main() {
  final now = DateTime.utc(2026, 12, 19);

  group('isOfflineExpired', () {
    test('expires only after more than the allowed days', () {
      expect(
        isOfflineExpired(
          lastContact: now.subtract(const Duration(days: 29)),
          now: now,
        ),
        isFalse,
      );
      expect(
        isOfflineExpired(
          lastContact: now.subtract(const Duration(days: 30)),
          now: now,
        ),
        isFalse,
      );
      expect(
        isOfflineExpired(
          lastContact: now.subtract(const Duration(days: 30, minutes: 1)),
          now: now,
        ),
        isTrue,
      );
    });

    test(
      'never expires without a recorded contact, when disabled, or with the clock moved back',
      () {
        expect(isOfflineExpired(lastContact: null, now: now), isFalse);
        expect(
          isOfflineExpired(
            lastContact: now.subtract(const Duration(days: 999)),
            now: now,
            maxDays: 0,
          ),
          isFalse,
        );
        expect(
          isOfflineExpired(
            lastContact: now.add(const Duration(days: 400)),
            now: now,
          ),
          isFalse,
        );
      },
    );
  });

  group('OfflineExpiryService', () {
    test(
      'first run records now and is not expired (an app update must not lock everyone out)',
      () async {
        final storage = _MemoryStorage();
        final service = OfflineExpiryService(storage, clock: () => now);
        expect(await service.isExpired(), isFalse);
        expect(storage.contact, now.toIso8601String());
      },
    );

    test('expires after a long silence and recovers after contact', () async {
      var clock = now;
      final storage = _MemoryStorage();
      final service = OfflineExpiryService(storage, clock: () => clock);
      expect(await service.isExpired(), isFalse);
      clock = now.add(const Duration(days: 31));
      expect(await service.isExpired(), isTrue);
      await service.markContact();
      expect(await service.isExpired(), isFalse);
    });

    test('a storage fault never locks the user out', () async {
      final storage = _MemoryStorage()..fail = true;
      final service = OfflineExpiryService(storage, clock: () => now);
      expect(await service.isExpired(), isFalse);
      await service.markContact(); // must not throw
    });
  });
}
