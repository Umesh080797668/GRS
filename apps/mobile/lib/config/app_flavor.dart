import 'package:flutter/services.dart' show appFlavor;

/// Build flavors of the GRS mobile app.
///
/// [full] is the original single app that serves every mobile level. The other
/// flavors are stand-alone apps, each serving exactly one level.
///
/// Selected at build time:
///   flutter run --flavor sda            (Flutter sets [appFlavor] itself)
/// or, as a fallback where native flavors are not set up (tests, web):
///   flutter run --dart-define=FLAVOR=sda
enum AppFlavor {
  full(
    id: 'full',
    appName: 'GRS Mobile',
    roles: {'cdc_secretary', 'team_member', 'sda', 'dc'},
  ),
  sda(id: 'sda', appName: 'GRS SDA', roles: {'sda'}),
  dc(id: 'dc', appName: 'GRS DC', roles: {'dc'}),
  cdc(id: 'cdc', appName: 'GRS CDC', roles: {'cdc_secretary'}),
  team(id: 'team', appName: 'GRS Team', roles: {'team_member'});

  const AppFlavor({
    required this.id,
    required this.appName,
    required this.roles,
  });

  final String id;

  /// Name shown to the user (the launcher label is set per flavor in Gradle).
  final String appName;

  /// Server roles that may sign in to this app.
  final Set<String> roles;

  bool get isFull => this == AppFlavor.full;

  bool allowsRole(String? role) => role != null && roles.contains(role);

  static const String _dartDefine = String.fromEnvironment('FLAVOR');

  // ---- Compile-time screen selection ---------------------------------------
  // These are true compile-time constants (from --dart-define=FLAVOR=...), so
  // Dart's tree shaker removes the screens a flavor never shows from that APK.
  // Always build flavors with the dart-define (scripts/build_flavors.sh and CI
  // do); without it the build simply keeps every screen (the "full" behaviour).
  static const bool _isSdaOrDcBuild =
      _dartDefine == 'sda' || _dartDefine == 'dc';

  /// SDA / DC data-entry screens (/sda).
  static const bool includesSdaScreens =
      _dartDefine != 'cdc' && _dartDefine != 'team';

  /// House list, house detail, client form, consent and my-records
  /// (CDC secretary and team member work).
  static const bool includesFieldScreens = !_isSdaOrDcBuild;

  /// CDC secretary only: add house, GN setup, team management screens.
  static const bool includesCdcScreens =
      !_isSdaOrDcBuild && _dartDefine != 'team';

  /// Where a signed-in user lands.
  static const String homeRoute = includesFieldScreens ? '/home' : '/sda';

  static AppFlavor? _override;

  /// Tests can force a flavor; pass null to reset.
  static void debugOverride(AppFlavor? flavor) => _override = flavor;

  static AppFlavor get current {
    final override = _override;
    if (override != null) return override;
    return fromId(appFlavor) ?? fromId(_dartDefine) ?? AppFlavor.full;
  }

  static AppFlavor? fromId(String? id) {
    if (id == null || id.isEmpty) return null;
    for (final f in AppFlavor.values) {
      if (f.id == id) return f;
    }
    return null;
  }
}
