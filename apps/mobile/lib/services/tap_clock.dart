import 'dart:ffi';
import 'dart:io';
import 'dart:math' as math;

/// When the user tapped something, recorded so that its age can still be worked
/// out after someone changes the phone's clock.
class TapStamp {
  const TapStamp(this.wall, {this.sinceBootMs, this.bootId, this.serverTime});

  /// Phone clock, in UTC. Only trusted when nothing better is available.
  final DateTime wall;

  /// Milliseconds since boot, including sleep. Clock changes do not affect it.
  final int? sinceBootMs;

  /// Changes on every restart, so [sinceBootMs] is only compared within a boot.
  final String? bootId;

  /// The server's time at this moment, if it was reached since the last restart.
  /// Stays valid through later restarts and clock changes.
  final DateTime? serverTime;

  factory TapStamp.now() {
    final up = _sinceBootMs();
    final boot = _readBootId();
    return TapStamp(
      DateTime.now().toUtc(),
      sinceBootMs: up,
      bootId: boot,
      serverTime: TapClock.serverTimeAt(up, boot),
    );
  }

  bool _restartedBefore(TapStamp current) {
    final then = sinceBootMs;
    final up = current.sinceBootMs;
    if (then == null || up == null) return false;
    return up < then ||
        (bootId != null && current.bootId != null && bootId != current.bootId);
  }

  /// True when only the server's time can date this tap reliably, and it has
  /// not been read since the restart.
  bool needsServerTime([TapStamp? now]) {
    final current = now ?? TapStamp.now();
    return serverTime != null &&
        current.serverTime == null &&
        _restartedBefore(current);
  }

  String encode() => [
    wall.toUtc().toIso8601String(),
    sinceBootMs ?? '',
    bootId ?? '',
    serverTime?.toUtc().toIso8601String() ?? '',
  ].join('|');

  static TapStamp parse(String raw) {
    final parts = raw.split('|');
    return TapStamp(
      DateTime.parse(parts[0]),
      sinceBootMs: parts.length > 1 ? int.tryParse(parts[1]) : null,
      bootId: parts.length > 2 && parts[2].isNotEmpty ? parts[2] : null,
      serverTime: parts.length > 3 ? DateTime.tryParse(parts[3]) : null,
    );
  }

  /// Seconds from this tap until [now].
  int ageSeconds([TapStamp? now]) {
    final current = now ?? TapStamp.now();
    final wallAge = current.wall.difference(wall).inSeconds;
    final then = sinceBootMs;
    final up = current.sinceBootMs;

    if (then == null || up == null) return math.max(0, wallAge);

    if (!_restartedBefore(current)) return math.max(0, (up - then) ~/ 1000);

    final tapped = serverTime;
    final serverNow = current.serverTime;
    if (tapped != null && serverNow != null) {
      return math.max(0, serverNow.difference(tapped).inSeconds);
    }

    // The tap was before this boot, so it is at least as old as the uptime.
    return math.max(wallAge, up ~/ 1000);
  }
}

/// Remembers the server's time against the time-since-boot counter.
class TapClock {
  static TapStamp? _anchor;

  /// Call with the time on a response that has just arrived.
  static void observe(DateTime serverTime) {
    _anchor = TapStamp(
      DateTime.now().toUtc(),
      sinceBootMs: _sinceBootMs(),
      bootId: _readBootId(),
      serverTime: serverTime,
    );
  }

  /// The reading to store, so that it outlives the app process.
  static String? get saved => _anchor?.encode();

  /// Loads a stored reading unless a newer one is already held.
  static void restore(String? raw) {
    if (_anchor != null || raw == null || raw.isEmpty) return;
    try {
      final stored = TapStamp.parse(raw);
      if (stored.bootId == _readBootId()) _anchor = stored;
    } catch (_) {}
  }

  static void reset() => _anchor = null;

  /// Null unless the held reading was taken during this same boot.
  static DateTime? serverTimeAt(int? sinceBootMs, String? bootId) {
    final anchor = _anchor;
    final server = anchor?.serverTime;
    final then = anchor?.sinceBootMs;
    if (server == null || then == null || sinceBootMs == null) return null;
    if (bootId == null || anchor?.bootId != bootId || sinceBootMs < then) {
      return null;
    }
    return server.add(Duration(milliseconds: sinceBootMs - then));
  }
}

final class _Timespec extends Struct {
  @Long()
  external int seconds;

  @Long()
  external int nanoseconds;
}

/// CLOCK_BOOTTIME on Linux and Android. Null elsewhere or if the call fails.
int? _sinceBootMs() {
  if (!Platform.isAndroid && !Platform.isLinux) return null;
  try {
    final libc = DynamicLibrary.process();
    final malloc = libc
        .lookupFunction<
          Pointer<Void> Function(Size),
          Pointer<Void> Function(int)
        >('malloc');
    final free = libc
        .lookupFunction<
          Void Function(Pointer<Void>),
          void Function(Pointer<Void>)
        >('free');
    final clockGettime = libc
        .lookupFunction<
          Int Function(Int, Pointer<_Timespec>),
          int Function(int, Pointer<_Timespec>)
        >('clock_gettime');

    final memory = malloc(sizeOf<_Timespec>());
    if (memory == nullptr) return null;
    try {
      final spec = memory.cast<_Timespec>();
      if (clockGettime(7, spec) != 0) return null;
      return spec.ref.seconds * 1000 + spec.ref.nanoseconds ~/ 1000000;
    } finally {
      free(memory);
    }
  } catch (_) {
    return null;
  }
}

String? _readBootId() {
  try {
    final id = File(
      '/proc/sys/kernel/random/boot_id',
    ).readAsStringSync().trim();
    return id.isEmpty ? null : id;
  } catch (_) {
    return null;
  }
}
