import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/services/install_id_service.dart';

class _MemoryStorage extends SecureStorageService {
  String? id;
  bool fail = false;
  int writes = 0;

  @override
  Future<String?> getInstallId() async {
    await Future<void>.delayed(const Duration(milliseconds: 5));
    if (fail) throw Exception('keystore down');
    return id;
  }

  @override
  Future<void> saveInstallId(String value) async {
    writes++;
    id = value;
  }
}

void main() {
  setUp(InstallIdService.forget);

  // The shared phone id (X-Install-Id) wins; secure storage is only a fallback.
  test(
    'uses the phone-wide install id that is also sent as X-Install-Id',
    () async {
      final storage = _MemoryStorage();
      final service = InstallIdService(
        storage,
        primaryId: () async => '0123456789abcdef-0123',
      );
      expect(await service.get(), '0123456789abcdef-0123');
      expect(await service.sessionDeviceId(), 'mobile-0123456789abcdef-0123');
      expect(storage.writes, 0, reason: 'no second id may be created');
    },
  );

  test(
    'falls back to secure storage when the id file cannot be written',
    () async {
      final storage = _MemoryStorage();
      final service = InstallIdService(storage, primaryId: () async => null);
      final id = await service.get();
      expect(id.length, greaterThanOrEqualTo(16));
      expect(storage.id, id);
    },
  );

  test('ignores an implausibly short primary id', () async {
    final service = InstallIdService(
      _MemoryStorage(),
      primaryId: () async => 'short',
    );
    expect((await service.get()).length, greaterThanOrEqualTo(16));
  });

  test('concurrent first launches share one id and write it once', () async {
    final storage = _MemoryStorage();
    final a = InstallIdService(storage, primaryId: () async => null);
    final b = InstallIdService(storage, primaryId: () async => null);
    final ids = await Future.wait([a.get(), b.get(), a.get()]);
    expect(ids.toSet().length, 1);
    expect(storage.writes, 1);
  });

  test(
    'the session device id keeps the "mobile" prefix the API relies on',
    () async {
      final service = InstallIdService(
        _MemoryStorage(),
        primaryId: () async => null,
      );
      final id = await service.get();
      expect(await service.sessionDeviceId(), 'mobile-$id');
    },
  );

  test(
    'a new id is created after forget() once the stored one is erased',
    () async {
      final storage = _MemoryStorage();
      final service = InstallIdService(storage, primaryId: () async => null);
      final first = await service.get();
      InstallIdService.forget();
      storage.id = null;
      expect(await service.get(), isNot(first));
    },
  );

  test('a storage failure never blocks sign-in and is not cached', () async {
    final storage = _MemoryStorage()..fail = true;
    final service = InstallIdService(storage, primaryId: () async => null);
    expect(
      await service.sessionDeviceId(),
      InstallIdService.legacySessionDeviceId,
    );
    storage.fail = false;
    expect((await service.sessionDeviceId()).startsWith('mobile-'), isTrue);
    expect(
      await service.sessionDeviceId(),
      isNot(InstallIdService.legacySessionDeviceId),
    );
  });
}
