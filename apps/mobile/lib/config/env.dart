/// Authoritative client environment and bundled configuration for GRS Mobile.
///
/// NOTE (Security Invariant 5): Only public, client-safe configurations (such
/// as Supabase anon key, Sentry DSN, and API base URL) are bundled here.
/// Server service role keys are strictly server-side and MUST NEVER be added here.
class AppEnv {
  /// True in the Training (sandbox) build: `--dart-define=APP_ENV=training`.
  /// See docs/runbooks/training-mode.md.
  static const bool isTraining =
      String.fromEnvironment('APP_ENV') == 'training';

  /// Default backend API URL.
  /// Can be overridden at build-time using:
  /// `--dart-define=API_BASE_URL=https://api.yourdomain.gov.lk`
  /// or dynamically at runtime via secure storage.
  static const String defaultApiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  /// Supabase Tokyo project URL.
  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: '',
  );

  /// Supabase public anonymous key (safe for client bundling per Invariant 5).
  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue: '',
  );

  /// Sentry error reporting DSN (PII scrubbed).
  static const String sentryDsn = String.fromEnvironment(
    'SENTRY_DSN',
    defaultValue: '',
  );

  /// Client semantic application version sent in X-App-Version header
  static const String appVersion = String.fromEnvironment(
    'APP_VERSION',
    defaultValue: '2.0.2',
  );
}
