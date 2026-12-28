import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:grs_core/grs_core.dart';
import '../config/api_endpoint_resolver.dart';
import '../config/env.dart';
import 'auth_provider.dart';
import '../services/certificate_pinning.dart';
import 'database_provider.dart';
import '../services/device_descriptor.dart';
import '../services/tap_clock.dart';

export '../config/api_endpoint_resolver.dart';
export '../config/env.dart';

final StateProvider<String> apiBaseUrlProvider = StateProvider<String>((ref) {
  return ApiEndpointResolver.resolveDefault();
});

/// TLS client pinned to the configured CA(s), or null when `PINNED_CA_PEM_B64` is not set (see certificate_pinning.dart).
final http.Client? _pinnedHttpClient = buildPinnedHttpClient();

final Provider<GrsApiClient> apiClientProvider = Provider<GrsApiClient>((ref) {
  final rawUrl = ref.watch(apiBaseUrlProvider);
  final baseUrl = ApiEndpointResolver.sanitize(rawUrl);
  final storage = ref.watch(secureStorageProvider);

  final client = GrsApiClient(
    baseUrl: baseUrl,
    client: _pinnedHttpClient,
    appVersion: AppEnv.appVersion,
    onTokenRefreshed: (newAccess, newRefresh) async {
      await storage.saveTokens(
        accessToken: newAccess,
        refreshToken: newRefresh,
      );
    },
    // Always refresh with the newest persisted token (background sync may have rotated it)
    readStoredRefreshToken: storage.getRefreshToken,
    // Server said the session is over (logout elsewhere, deleted, password changed, ...)
    onSessionInvalidated: (error) async {
      await ref.read(authProvider.notifier).handleSessionInvalidated(error);
    },
  );

  client.onServerTime = TapClock.observe;

  // Describe this phone to the server (shown in Settings > Signed-in devices)
  DeviceDescriptor.userAgent(
    AppEnv.appVersion,
  ).then(client.setUserAgent).catchError((_) {});
  DeviceDescriptor.installId().then(client.setInstallId).catchError((_) {});

  // Restore tokens from storage immediately to prevent unauthenticated requests
  storage
      .getAccessToken()
      .then((access) {
        if (access != null && access.isNotEmpty) {
          storage
              .getRefreshToken()
              .then((refresh) {
                client.setTokens(accessToken: access, refreshToken: refresh);
              })
              .catchError((_) {});
        }
      })
      .catchError((_) {});

  return client;
});
