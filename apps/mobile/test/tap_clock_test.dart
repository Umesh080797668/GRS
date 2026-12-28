import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/tap_clock.dart';

void main() {
  final wall = DateTime.utc(2026, 12, 28, 10);
  TapStamp at(Duration clock, int upSeconds, [String boot = 'a']) =>
      TapStamp(wall.add(clock), sinceBootMs: upSeconds * 1000, bootId: boot);
  final tap = at(Duration.zero, 500);

  test('changing the clock does not change the age', () {
    expect(tap.ageSeconds(at(const Duration(days: 3), 560)), 60);
    expect(tap.ageSeconds(at(const Duration(days: -3), 560)), 60);
  });

  test('after a restart the phone clock is used', () {
    expect(tap.ageSeconds(at(const Duration(hours: 2), 30, 'b')), 7200);
  });

  test('after a restart the age is never less than the uptime', () {
    expect(tap.ageSeconds(at(const Duration(days: -1), 900, 'b')), 900);
  });

  test('server time covers a restart together with a clock change', () {
    final server = DateTime.utc(2026, 12, 28, 4);
    final tapped = TapStamp(
      wall,
      sinceBootMs: 500000,
      bootId: 'a',
      serverTime: server,
    );
    final later = TapStamp(
      wall.add(const Duration(days: -5)),
      sinceBootMs: 30000,
      bootId: 'b',
      serverTime: server.add(const Duration(hours: 2)),
    );
    expect(TapStamp.parse(tapped.encode()).ageSeconds(later), 7200);
    expect(tapped.needsServerTime(at(Duration.zero, 30, 'b')), true);
    expect(tapped.needsServerTime(later), false);
  });

  test('survives storage, including entries without boot details', () {
    expect(TapStamp.parse(tap.encode()).ageSeconds(at(Duration.zero, 510)), 10);
    final old = TapStamp.parse(wall.toIso8601String());
    expect(old.ageSeconds(at(const Duration(seconds: 20), 9)), 20);
  });
}
