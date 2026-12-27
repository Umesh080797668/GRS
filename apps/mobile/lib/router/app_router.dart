import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../config/app_flavor.dart';
import '../providers/auth_provider.dart';
import '../providers/permission_provider.dart';
import '../providers/config_provider.dart';
import '../screens/auth/add_email_screen.dart';
import '../screens/auth/change_password_screen.dart';
import '../screens/auth/forgot_password_screen.dart';
import '../screens/auth/login_screen.dart';
import '../screens/client/client_form_screen.dart';
import '../screens/client/consent_screen.dart';
import '../screens/guard/deactivated_screen.dart';
import '../screens/guard/permission_gate_screen.dart';
import '../screens/guard/platform_locked_screen.dart';
import '../screens/guard/splash_screen.dart';
import '../screens/guard/version_gate_screen.dart';
import '../screens/home/home_screen.dart';
import '../screens/house/house_detail_screen.dart';
import '../screens/records/my_records_screen.dart';
import '../screens/settings/report_problem_screen.dart';
import '../screens/settings/settings_screen.dart';
import '../screens/settings/signed_in_devices_screen.dart';
import '../screens/sda/sda_screens.dart';
import '../screens/level4/gn_setup_screen.dart';
import '../screens/level4/add_house_screen.dart';
import '../screens/level4/choose_houses_screen.dart';
import '../screens/level4/team_members_screen.dart';
import '../screens/level4/team_progress_screen.dart';
import '../screens/level4/team_records_screen.dart';
import '../screens/level4/team_duplicates_screen.dart';
import '../screens/visits/revisits_screen.dart';

class AppRouterNotifier extends ChangeNotifier {
  final Ref _ref;

  AppRouterNotifier(this._ref) {
    _ref.listen<AuthState>(authProvider, (prev, next) {
      if (prev?.status != next.status) {
        notifyListeners();
      }
    });
    _ref.listen<PermissionGateState>(permissionGateProvider, (prev, next) {
      if (prev?.isGranted != next.isGranted) {
        notifyListeners();
      }
    });
    _ref.listen<({bool locked, String? reason})>(userLockedProvider, (
      prev,
      next,
    ) {
      if (prev?.locked != next.locked) {
        if (next.locked) {
          _ref.read(authProvider.notifier).setPlatformLocked(next.reason);
        }
        notifyListeners();
      }
    });
  }

  AuthStatus get status => _ref.read(authProvider).status;
  bool get isPermissionGranted => _ref.read(permissionGateProvider).isGranted;
  String? get role => _ref.read(authProvider).profile?.role;
}

final appRouterNotifierProvider = Provider<AppRouterNotifier>((ref) {
  final notifier = AppRouterNotifier(ref);
  ref.onDispose(notifier.dispose);
  return notifier;
});

final routerProvider = Provider<GoRouter>((ref) {
  final notifier = ref.watch(appRouterNotifierProvider);

  return GoRouter(
    initialLocation: '/splash',
    refreshListenable: notifier,
    redirect: (context, state) {
      final status = notifier.status;
      final location = state.matchedLocation;
      final isPermGranted = notifier.isPermissionGranted;

      // Mandatory permission gate: If permissions are not granted, direct to /permission-gate
      if (!isPermGranted) {
        return location == '/permission-gate' ? null : '/permission-gate';
      }

      // If permissions are granted and user is on /permission-gate, return to /splash
      if (location == '/permission-gate') {
        return '/splash';
      }

      if (status == AuthStatus.initial) {
        return location == '/splash' ? null : '/splash';
      }

      if (status == AuthStatus.versionGate) {
        return location == '/version-gate' ? null : '/version-gate';
      }

      if (status == AuthStatus.deactivated) {
        return location == '/deactivated' ? null : '/deactivated';
      }

      if (status == AuthStatus.platformLocked) {
        return location == '/platform-locked' ? null : '/platform-locked';
      }

      if (status == AuthStatus.mustChangePassword) {
        return location == '/change-password' ? null : '/change-password';
      }

      if (status == AuthStatus.addEmailOptional) {
        return location == '/add-email' ? null : '/add-email';
      }

      final isAuthRoute =
          location == '/login' ||
          location == '/forgot-password' ||
          location == '/splash';

      if (status == AuthStatus.unauthenticated) {
        return (location == '/login' || location == '/forgot-password')
            ? null
            : '/login';
      }

      if (status == AuthStatus.authenticated && isAuthRoute) {
        return AppFlavor.homeRoute;
      }

      // SDA and DC accounts only get the four data-entry forms.
      if (status == AuthStatus.authenticated &&
          (notifier.role == 'sda' || notifier.role == 'dc')) {
        const allowed = {
          '/sda',
          '/settings',
          '/settings/report-problem',
          '/add-email',
          '/change-password',
          '/signed-in-devices',
        };
        return allowed.contains(location) ? null : '/sda';
      }

      // Role check on Level 4 routes: only cdc_secretary and super_admin may access
      const level4Routes = {
        '/houses/new',
        '/gn-setup',
        '/choose-houses',
        '/team-members',
        '/team-progress',
        '/team-records',
        '/team-duplicates',
      };

      if (level4Routes.contains(location)) {
        final role = notifier.role;
        final isAllowed = role == 'cdc_secretary' || role == 'super_admin';
        if (!isAllowed) {
          return '/home';
        }
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/permission-gate',
        builder: (context, state) => const PermissionGateScreen(),
      ),
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(path: '/login', builder: (context, state) => const LoginScreen()),
      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: '/change-password',
        builder: (context, state) => const ChangePasswordScreen(),
      ),
      GoRoute(
        path: '/add-email',
        builder: (context, state) => const AddEmailScreen(),
      ),
      GoRoute(
        path: '/deactivated',
        builder: (context, state) => const DeactivatedScreen(),
      ),
      GoRoute(
        path: '/platform-locked',
        builder: (context, state) => const PlatformLockedScreen(),
      ),
      GoRoute(
        path: '/version-gate',
        builder: (context, state) => const VersionGateScreen(),
      ),
      // Screens a flavor never shows are excluded at compile time (see
      // AppFlavor.includes*), so they are also dropped from that flavor's APK.
      if (AppFlavor.includesSdaScreens)
        GoRoute(
          path: '/sda',
          builder: (context, state) => const SdaHomeScreen(),
        ),
      if (AppFlavor.includesFieldScreens) ...[
        GoRoute(path: '/home', builder: (context, state) => const HomeScreen()),
        GoRoute(
          path: '/house/:id',
          pageBuilder: (context, state) => CustomTransitionPage(
            key: state.pageKey,
            child: HouseDetailScreen(houseId: state.pathParameters['id']!),
            transitionsBuilder:
                (context, animation, secondaryAnimation, child) {
                  return FadeTransition(
                    opacity: CurvedAnimation(
                      parent: animation,
                      curve: Curves.easeOutCubic,
                    ),
                    child: SlideTransition(
                      position:
                          Tween<Offset>(
                            begin: const Offset(0.04, 0),
                            end: Offset.zero,
                          ).animate(
                            CurvedAnimation(
                              parent: animation,
                              curve: Curves.easeOutCubic,
                            ),
                          ),
                      child: child,
                    ),
                  );
                },
          ),
        ),
      ],
      if (AppFlavor.includesCdcScreens) ...[
        GoRoute(
          path: '/houses/new',
          builder: (context, state) => const AddHouseScreen(),
        ),
        GoRoute(
          path: '/gn-setup',
          builder: (context, state) => const GnSetupScreen(),
        ),
        GoRoute(
          path: '/choose-houses',
          builder: (context, state) => const ChooseHousesScreen(),
        ),
        GoRoute(
          path: '/team-members',
          builder: (context, state) => const TeamMembersScreen(),
        ),
        GoRoute(
          path: '/team-progress',
          builder: (context, state) => const TeamProgressScreen(),
        ),
        GoRoute(
          path: '/team-records',
          builder: (context, state) => const TeamRecordsScreen(),
        ),
        GoRoute(
          path: '/team-duplicates',
          builder: (context, state) => const TeamDuplicatesScreen(),
        ),
      ],
      if (AppFlavor.includesFieldScreens) ...[
        GoRoute(
          path: '/revisits',
          builder: (context, state) => const RevisitsScreen(),
        ),
        GoRoute(
          path: '/houses/:id',
          builder: (context, state) {
            final houseId = state.pathParameters['id']!;
            return HouseDetailScreen(houseId: houseId);
          },
        ),
        GoRoute(
          path: '/client/consent',
          builder: (context, state) => const ConsentScreen(houseId: 'house_0'),
        ),
        GoRoute(
          path: '/houses/:id/consent',
          builder: (context, state) {
            final houseId = state.pathParameters['id']!;
            return ConsentScreen(houseId: houseId);
          },
        ),
        GoRoute(
          path: '/houses/:id/client/new',
          builder: (context, state) {
            final houseId = state.pathParameters['id']!;
            final consent = state.uri.queryParameters['consent'] == 'true';
            return ClientFormScreen(houseId: houseId, consentGiven: consent);
          },
        ),
        GoRoute(
          path: '/houses/:id/client/:clientId',
          builder: (context, state) {
            final houseId = state.pathParameters['id']!;
            final clientId = state.pathParameters['clientId']!;
            return ClientFormScreen(houseId: houseId, clientId: clientId);
          },
        ),
        GoRoute(
          path: '/my-records',
          builder: (context, state) => const MyRecordsScreen(),
        ),
      ],
      GoRoute(
        path: '/settings',
        builder: (context, state) => const SettingsScreen(),
      ),
      GoRoute(
        path: '/settings/report-problem',
        builder: (context, state) => const ReportProblemScreen(),
      ),
      GoRoute(
        path: '/signed-in-devices',
        builder: (context, state) => const SignedInDevicesScreen(),
      ),
    ],
  );
});
