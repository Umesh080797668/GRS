import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/config/app_flavor.dart';
import 'package:mobile/providers/auth_provider.dart';

void main() {
  tearDown(() => AppFlavor.debugOverride(null));

  test('full flavor serves every mobile level', () {
    AppFlavor.debugOverride(AppFlavor.full);
    for (final r in ['sda', 'dc', 'cdc_secretary', 'team_member']) {
      expect(isMobileAllowedRole(r), isTrue, reason: r);
    }
    expect(isMobileAllowedRole('super_admin'), isFalse);
  });

  test('single-level flavors only serve their own role', () {
    const expected = {
      AppFlavor.sda: 'sda',
      AppFlavor.dc: 'dc',
      AppFlavor.cdc: 'cdc_secretary',
      AppFlavor.team: 'team_member',
    };
    expected.forEach((flavor, role) {
      AppFlavor.debugOverride(flavor);
      for (final r in ['sda', 'dc', 'cdc_secretary', 'team_member']) {
        expect(isMobileAllowedRole(r), r == role, reason: '${flavor.id}/$r');
      }
    });
  });

  test('fromId', () {
    expect(AppFlavor.fromId('sda'), AppFlavor.sda);
    expect(AppFlavor.fromId('nope'), isNull);
    expect(AppFlavor.fromId(null), isNull);
  });
}
