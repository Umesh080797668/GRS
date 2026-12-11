import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/services/app_lock_service.dart';

class _MemoryStorage extends Fake implements SecureStorageService {
  String? value;

  @override
  Future<String?> getAppLock() async => value;

  @override
  Future<void> saveAppLock(String data) async => value = data;

  @override
  Future<void> deleteAppLock() async => value = null;
}

void main() {
  test('accepts the right PIN and never stores it in clear text', () async {
    final storage = _MemoryStorage();
    final lock = AppLockService(storage);
    await lock.setPin('481516');

    expect(storage.value, isNot(contains('481516')));
    expect(await lock.check('000000'), PinCheck.wrong);
    expect(await lock.check('481516'), PinCheck.ok);
  });

  test('locks after five wrong entries, even for the right PIN', () async {
    final lock = AppLockService(_MemoryStorage());
    await lock.setPin('481516');

    for (var i = 1; i < AppLockService.maxAttempts; i++) {
      expect(await lock.check('000000'), PinCheck.wrong);
    }
    expect(await lock.check('000000'), PinCheck.locked);
    expect(await lock.check('481516'), PinCheck.locked);
  });

  test('PIN is tied to the user who created it', () async {
    final lock = AppLockService(_MemoryStorage());
    await lock.setPin('481516', userId: 'user-a');

    expect(await lock.belongsTo('user-a'), isTrue);
    expect(await lock.belongsTo('user-b'), isFalse);
    expect(await lock.check('481516'), PinCheck.ok);
  });

  test('resetFailures clears the wrong-entry counter', () async {
    final lock = AppLockService(_MemoryStorage());
    await lock.setPin('481516', userId: 'user-a');
    await lock.check('000000');
    await lock.check('000000');
    await lock.resetFailures();

    for (var i = 1; i < AppLockService.maxAttempts; i++) {
      expect(await lock.check('000000'), PinCheck.wrong);
    }
  });
}
