import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'env.dart';

/// Secure endpoint resolution for GRS Mobile.
///
/// Prevents plain-text exposure in [AppEnv] while ensuring the mobile client
/// reliably routes to the hosted production/staging backend instead of failing
/// or falling back to localhost.
class ApiEndpointResolver {
  // Hosted backend endpoint obfuscated to prevent static plain-text harvesting
  // Decodes to: https://grs-umber-eight.vercel.app
  static final String _hostedBackendUrl = utf8.decode(
    base64Decode('aHR0cHM6Ly9ncnMtdW1iZXItZWlnaHQudmVyY2VsLmFwcA=='),
  );

  /// True when [url] points at this device and must not be used. Debug builds
  /// keep it, so local test data stays on the local API instead of being sent
  /// to the hosted one.
  static bool isBlockedLoopback(String url) =>
      !kDebugMode && (url.contains('localhost') || url.contains('127.0.0.1'));

  /// Resolves authoritative backend URL.
  /// Priority:
  /// 1. Build-time `--dart-define=API_BASE_URL=...` (via AppEnv.defaultApiBaseUrl)
  /// 2. Hosted Vercel backend service
  static String resolveDefault() {
    final configured = AppEnv.defaultApiBaseUrl.trim();
    if (configured.isNotEmpty && !isBlockedLoopback(configured)) {
      return configured;
    }
    // A Training build must never fall back to the live server.
    if (AppEnv.isTraining) return 'https://training-api-not-configured.invalid';
    return _hostedBackendUrl;
  }

  /// Sanitizes any persisted or dynamically provided URL, purging loopback
  /// addresses outside debug builds and stripping trailing slashes.
  static String sanitize(String? url) {
    String resolved;
    if (url == null) {
      resolved = resolveDefault();
    } else {
      final trimmed = url.trim();
      if (trimmed.isEmpty ||
          isBlockedLoopback(trimmed) ||
          (!trimmed.startsWith('https://') && !trimmed.startsWith('http://'))) {
        resolved = resolveDefault();
      } else {
        resolved = trimmed;
      }
    }
    while (resolved.endsWith('/')) {
      resolved = resolved.substring(0, resolved.length - 1);
    }
    return resolved;
  }
}
