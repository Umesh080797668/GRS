import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/device_integrity_signals.dart';

void main() {
  bool noFiles(String _) => false;
  String? noText(String _) => null;

  test('a clean device reports nothing', () {
    expect(
      detectIntegritySignals(fileExists: noFiles, readTextFile: noText),
      isEmpty,
    );
  });

  test('detects an su binary', () {
    final s = detectIntegritySignals(
      fileExists: (p) => p == '/system/xbin/su',
      readTextFile: noText,
    );
    expect(s, contains(IntegritySignals.suBinary));
  });

  test('detects test-keys builds but not release-keys', () {
    expect(
      detectIntegritySignals(
        fileExists: noFiles,
        readTextFile: (_) =>
            'ro.build.type=user\nro.build.tags=release-keys,test-keys\n',
      ),
      contains(IntegritySignals.testKeys),
    );
    expect(
      detectIntegritySignals(
        fileExists: noFiles,
        readTextFile: (_) => 'ro.build.tags=release-keys\n',
      ),
      isNot(contains(IntegritySignals.testKeys)),
    );
  });

  test('detects emulators and debug builds', () {
    expect(
      detectIntegritySignals(
        fileExists: (p) => p == '/dev/qemu_pipe',
        readTextFile: noText,
      ),
      contains(IntegritySignals.emulator),
    );
    expect(
      detectIntegritySignals(
        fileExists: noFiles,
        readTextFile: noText,
        isDebugBuild: true,
      ),
      contains(IntegritySignals.debuggableBuild),
    );
  });

  test('signal names match the API allow-list', () {
    // Keep in sync with INTEGRITY_SIGNALS in apps/api/src/auth/dto/device-command.dto.ts
    const apiAllowList = {
      'su_binary',
      'root_manager_app',
      'test_keys',
      'debuggable_build',
      'emulator',
      'hooking_framework',
      'writable_system',
    };
    for (final name in [
      IntegritySignals.suBinary,
      IntegritySignals.testKeys,
      IntegritySignals.debuggableBuild,
      IntegritySignals.emulator,
    ]) {
      expect(apiAllowList, contains(name));
    }
  });
}
