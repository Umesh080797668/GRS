// Pure Dart (no Flutter imports) so it can be unit-tested anywhere.

/// Signal names understood by the server (`POST /v1/device/integrity`). Keep in sync with INTEGRITY_SIGNALS in the API.
class IntegritySignals {
  static const suBinary = 'su_binary';
  static const testKeys = 'test_keys';
  static const debuggableBuild = 'debuggable_build';
  static const emulator = 'emulator';
}

const List<String> _suPaths = [
  '/system/bin/su',
  '/system/xbin/su',
  '/sbin/su',
  '/system/su',
  '/su/bin/su',
  '/data/local/su',
  '/data/local/bin/su',
  '/data/local/xbin/su',
  '/system/sd/xbin/su',
  '/system/bin/failsafe/su',
  '/vendor/bin/su',
  '/system/app/Superuser.apk',
];

const List<String> _emulatorPaths = [
  '/dev/qemu_pipe',
  '/dev/socket/qemud',
  '/system/lib/libc_malloc_debug_qemu.so',
  '/sys/qemu_trace',
];

/// Looks for common root / tamper / emulator indicators.
///
/// Heuristic and easy to evade: the result is an informational signal for administrators, never an access decision.
/// File probing is injected so the logic is testable without a device.
Set<String> detectIntegritySignals({
  required bool Function(String path) fileExists,
  required String? Function(String path) readTextFile,
  bool isDebugBuild = false,
}) {
  final signals = <String>{};

  if (_suPaths.any(fileExists)) {
    signals.add(IntegritySignals.suBinary);
  }

  final buildProps = readTextFile('/system/build.prop');
  if (buildProps != null) {
    final tags = RegExp(
      r'^ro\.build\.tags=(.*)$',
      multiLine: true,
    ).firstMatch(buildProps)?.group(1);
    if (tags != null && tags.contains('test-keys')) {
      signals.add(IntegritySignals.testKeys);
    }
  }

  if (_emulatorPaths.any(fileExists)) {
    signals.add(IntegritySignals.emulator);
  }

  if (isDebugBuild) {
    signals.add(IntegritySignals.debuggableBuild);
  }
  return signals;
}
