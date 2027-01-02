import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_ui/grs_ui.dart';
import 'package:path_provider/path_provider.dart';

import 'config/app_flavor.dart';
import 'data/local/secure_storage_service.dart';
import 'l10n/l10n.dart';
import 'providers/area_download_provider.dart';
import 'providers/database_provider.dart';
import 'providers/api_client_provider.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'router/app_router.dart';
import 'screens/guard/app_lock_gate.dart';
import 'services/background_sync_service.dart';
import 'services/device_status.dart';
import 'services/diagnostics_service.dart';
import 'widgets/training_banner.dart';
import 'providers/device_security_provider.dart';
import 'providers/sync_provider.dart';

/// Accepts self-signed certificates from local development servers in debug
/// builds only. Real servers always need a valid certificate.
class GrsHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) {
    final client = super.createHttpClient(context);
    client.badCertificateCallback =
        (X509Certificate cert, String host, int port) {
          if (kDebugMode) {
            if (host == 'localhost' ||
                host == '127.0.0.1' ||
                host.startsWith('192.168.') ||
                host.startsWith('10.')) {
              return true;
            }
          }
          return false;
        };
    return client;
  }
}

/// Marker file kept in the app's private storage. It is deleted together with the app,
/// whereas the iOS Keychain (flutter_secure_storage) SURVIVES uninstalling. Without this
/// check a reinstalled app would silently resume the previous session.
const String _installMarkerName = '.grs_install_marker';

Future<void> _resetSessionOnFreshInstall(SecureStorageService storage) async {
  if (kIsWeb) return;
  try {
    final supportDir = await getApplicationSupportDirectory();
    final marker = File('${supportDir.path}/$_installMarkerName');
    if (await marker.exists()) return;

    // Updating from a version that had no marker: the user's offline database is still on
    // disk, so this is an upgrade (keep the session), not a reinstall.
    final docsDir = await getApplicationDocumentsDirectory();
    var hasLocalData = false;
    if (await docsDir.exists()) {
      await for (final entity in docsDir.list()) {
        final name = entity.path.split(Platform.pathSeparator).last;
        if (entity is File && name.startsWith('grs_offline_')) {
          hasLocalData = true;
          break;
        }
      }
    }

    if (!hasLocalData) {
      // Fresh install: drop any session / keys left behind in the Keychain or Keystore
      await storage.wipeAll();
    }
    await marker.create(recursive: true);
  } catch (_) {
    // Never block app start-up on this check
  }
}

/// Keeps a scrubbed local log of unhandled errors for the "Report a problem" screen. Nothing is sent automatically.
void _installErrorLogging() {
  final previous = FlutterError.onError;
  FlutterError.onError = (details) {
    unawaited(
      DiagnosticsService.instance.record(
        'flutter_error',
        details.exception,
        details.stack,
      ),
    );
    if (previous != null) {
      previous(details);
    } else {
      FlutterError.presentError(details);
    }
  };
  PlatformDispatcher.instance.onError = (error, stack) {
    unawaited(DiagnosticsService.instance.record('unhandled', error, stack));
    return false; // keep the default behaviour (the error still surfaces in debug)
  };
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  _installErrorLogging();
  unawaited(DiagnosticsService.instance.importNativeExitReasons());
  HttpOverrides.global = GrsHttpOverrides();
  await BackgroundSyncService.initialize();

  // Restore saved API server URL before creating ProviderScope to eliminate post-startup rebuilds
  final storage = SecureStorageService();
  await _resetSessionOnFreshInstall(storage);
  final savedUrl = await storage.getApiBaseUrl();
  String initialUrl = ApiEndpointResolver.resolveDefault();
  if (savedUrl != null &&
      savedUrl.trim().isNotEmpty &&
      !ApiEndpointResolver.isBlockedLoopback(savedUrl)) {
    initialUrl = savedUrl.trim();
  } else if (savedUrl != null &&
      ApiEndpointResolver.isBlockedLoopback(savedUrl)) {
    await storage.saveApiBaseUrl('');
  }

  runApp(
    ProviderScope(
      overrides: [apiBaseUrlProvider.overrideWith((ref) => initialUrl)],
      child: const GrsMobileApp(),
    ),
  );
}

class GrsMobileApp extends ConsumerStatefulWidget {
  const GrsMobileApp({super.key});

  @override
  ConsumerState<GrsMobileApp> createState() => _GrsMobileAppState();
}

class _GrsMobileAppState extends ConsumerState<GrsMobileApp>
    with WidgetsBindingObserver {
  Timer? _heartbeatTimer;
  DateTime? _lastHeartbeatAt;
  DateTime? _lastStatusAt;

  bool get _isWidgetTest =>
      WidgetsBinding.instance.runtimeType.toString().contains('Test');

  void _sendActivityHeartbeat({bool force = false}) {
    if (_isWidgetTest || !mounted) return;
    final authState = ref.read(authProvider);
    if (authState.status != AuthStatus.authenticated ||
        (authState.profile?.mustChangePassword ?? false)) {
      return;
    }
    final now = DateTime.now();
    if (!force &&
        _lastHeartbeatAt != null &&
        now.difference(_lastHeartbeatAt!).inSeconds < 45) {
      return;
    }
    _lastHeartbeatAt = now;
    unawaited(
      () async {
        // Too long without reaching the server: require a fresh sign-in (keeps local data, like a lock).
        final expiry = ref.read(offlineExpiryServiceProvider);
        // Try the server first: a phone that is back online must not be signed out for having been away.
        try {
          final deviceId = await ref
              .read(installIdServiceProvider)
              .sessionDeviceId();
          final status = await _deviceStatusIfDue();
          await ref
              .read(apiClientProvider)
              .sendHeartbeat(deviceId: deviceId, status: status);
          if (status != null) _lastStatusAt = DateTime.now();
          await expiry.markContact(); // only reached when the server answered
        } catch (_) {
          if (await expiry.isExpired() &&
              mounted &&
              ref.read(authProvider).status == AuthStatus.authenticated) {
            await ref
                .read(authProvider.notifier)
                .endSessionLocally(message: 'offlineExpired');
          }
        }
      }().catchError((_) {}),
    );
    // Remote lock/wipe and the daily integrity report piggyback on the heartbeat (each rate-limits itself).
    unawaited(ref.read(deviceCommandServiceProvider).checkIfDue(force: force));
    unawaited(ref.read(deviceIntegrityServiceProvider).reportIfDue());
    unawaited(ref.read(diagnosticsUploadServiceProvider).uploadIfDue());
  }

  /// The device status goes with the first heartbeat after sign-in or app open, then every 15 minutes
  /// (each sync run also sends it).
  Future<Map<String, dynamic>?> _deviceStatusIfDue() async {
    final last = _lastStatusAt;
    if (last != null && DateTime.now().difference(last).inMinutes < 15) {
      return null;
    }
    try {
      final userId = ref.read(authProvider).profile?.id;
      final db = await ref
          .read(databaseProvider.future)
          .timeout(const Duration(seconds: 5));
      // Straight after an account switch the previous account's database can still be open.
      if (await ref.read(databaseOwnerProvider).userId != userId) return null;
      return await DeviceStatus.collect(db);
    } catch (_) {
      return null;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);

    // Cold Start session check kicks off immediately so Home screen opens instantly (M2.6)
    // Check for a remote lock/wipe as soon as a session is up, not only at the first timer tick.
    ref.listenManual(authProvider, (previous, next) {
      if (previous?.status != AuthStatus.authenticated &&
          next.status == AuthStatus.authenticated) {
        _lastStatusAt = null;
        Future.microtask(() => _sendActivityHeartbeat(force: true));
      }
    });
    // Each account has its own database file. Reopen it when someone else signs in, or the app keeps using the
    // previous account's database (closed or deleted by then) until it is restarted.
    ref.listenManual(authProvider, (previous, next) async {
      final userId = next.profile?.id;
      if (userId == null) return;
      final opened = await ref.read(databaseOwnerProvider).userId;
      if (!mounted || opened == null || opened == userId) return;
      ref.invalidate(databaseProvider);
      ref.invalidate(areaDownloadProgressProvider);
    });
    ref.read(authProvider.notifier).checkColdStart();

    // Trigger paced sync on app open (§8.5)
    Future.microtask(() {
      ref.read(syncProvider.notifier).triggerPacedSync();
    });

    if (!_isWidgetTest) {
      _heartbeatTimer = Timer.periodic(const Duration(seconds: 60), (_) {
        if (WidgetsBinding.instance.lifecycleState == null ||
            WidgetsBinding.instance.lifecycleState ==
                AppLifecycleState.resumed) {
          _sendActivityHeartbeat(force: true);
        }
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _sendActivityHeartbeat();
    }
  }

  @override
  void dispose() {
    _heartbeatTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);
    final currentLang = ref.watch(languageProvider);
    final themeMode = ref.watch(themeModeProvider);

    return MaterialApp.router(
      title: AppFlavor.current.appName,
      debugShowCheckedModeBanner: false,
      routerConfig: router,
      builder: (context, child) {
        // Keep English / Sinhala / Tamil visually the same size app-wide while
        // still honouring the phone's own accessibility font scale.
        final mq = MediaQuery.of(context);
        final Widget gate = AppLockGate(
          child: child ?? const SizedBox.shrink(),
        );
        return MediaQuery(
          data: mq.copyWith(
            textScaler: TextScaler.linear(
              mq.textScaler.scale(1.0) * GrsTypography.scaleFor(currentLang),
            ),
          ),
          // Rebuilds on sign-in and sign-out, when the mode can change.
          child: Consumer(
            builder: (context, ref, _) {
              ref.watch(authProvider.select((s) => s.status));
              final environment = ref
                  .read(apiClientProvider)
                  .trainingEnvironment;
              return environment == null ? gate : TrainingBanner(child: gate);
            },
          ),
        );
      },
      locale: Locale(currentLang),
      supportedLocales: const [Locale('en'), Locale('si'), Locale('ta')],
      localizationsDelegates: const [
        GrsLocalizationsDelegate(),
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: GrsTheme.lightTheme(languageCode: currentLang),
      darkTheme: GrsTheme.darkTheme(languageCode: currentLang),
      themeMode: themeMode,
    );
  }
}
