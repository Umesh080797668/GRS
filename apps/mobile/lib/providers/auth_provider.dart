import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart';

import '../services/sync_engine.dart';
import '../services/announcement_store.dart';
import '../services/visit_reminders.dart';
import '../config/app_flavor.dart';
import '../data/local/secure_storage_service.dart';
import '../services/install_id_service.dart';
import '../services/offline_expiry_service.dart';
import 'api_client_provider.dart';
import 'database_provider.dart';

const Set<String> _mobileAllowedRoles = {
  'cdc_secretary',
  'team_member',
  'sda',
  'dc',
};
const String _mobileRestrictedMessage =
    'This role is web-only and does not have mobile app access.';
const String _wrongAppMessage =
    'This account belongs to a different GRS app. Please install the app for your level.';

/// True when [role] may use mobile at all AND is served by this build flavor.
bool isMobileAllowedRole(String? role) =>
    role != null &&
    _mobileAllowedRoles.contains(role) &&
    AppFlavor.current.allowsRole(role);

enum AuthStatus {
  initial,
  unauthenticated,
  authenticating,
  mustChangePassword,
  addEmailOptional,
  authenticated,
  deactivated,
  versionGate,
  platformLocked,
}

class AuthState {
  final AuthStatus status;
  final ProfileModel? profile;
  final String? errorMessage;
  final bool isOffline;
  final String? minVersionRequired;
  final bool isSessionExpiredOffline;
  final String? lockReason;

  /// Set while sign-in waits for a second factor (status stays unauthenticated).
  final PendingMfa? pendingMfa;
  final bool mfaBusy;

  const AuthState({
    required this.status,
    this.profile,
    this.errorMessage,
    this.isOffline = false,
    this.minVersionRequired,
    this.isSessionExpiredOffline = false,
    this.lockReason,
    this.pendingMfa,
    this.mfaBusy = false,
  });

  ProfileModel? get user => profile;

  factory AuthState.initial() => const AuthState(status: AuthStatus.initial);

  AuthState copyWith({
    AuthStatus? status,
    ProfileModel? profile,
    String? errorMessage,
    bool? isOffline,
    String? minVersionRequired,
    bool? isSessionExpiredOffline,
    String? lockReason,
    PendingMfa? pendingMfa,
    bool? mfaBusy,
  }) {
    return AuthState(
      status: status ?? this.status,
      profile: profile ?? this.profile,
      errorMessage: errorMessage,
      isOffline: isOffline ?? this.isOffline,
      minVersionRequired: minVersionRequired ?? this.minVersionRequired,
      isSessionExpiredOffline:
          isSessionExpiredOffline ?? this.isSessionExpiredOffline,
      lockReason: lockReason ?? this.lockReason,
      pendingMfa: pendingMfa ?? this.pendingMfa,
      mfaBusy: mfaBusy ?? false,
    );
  }
}

/// A half-finished sign-in that needs an authenticator code (or enrolment).
class PendingMfa {
  final String mfaToken;
  final bool setupRequired;
  final String? secret;
  final String? otpauthUri;
  final List<String>? recoveryCodes;

  /// Set once a recovery code was accepted and a new authenticator is being set up.
  final String? replaceToken;

  const PendingMfa({
    required this.mfaToken,
    required this.setupRequired,
    this.secret,
    this.otpauthUri,
    this.recoveryCodes,
    this.replaceToken,
  });

  bool get isReplacing => replaceToken != null;
  bool get isEnrolling => setupRequired || isReplacing;

  PendingMfa copyWith({
    String? secret,
    String? otpauthUri,
    List<String>? recoveryCodes,
    String? replaceToken,
  }) => PendingMfa(
    mfaToken: mfaToken,
    setupRequired: setupRequired,
    secret: secret ?? this.secret,
    otpauthUri: otpauthUri ?? this.otpauthUri,
    recoveryCodes: recoveryCodes ?? this.recoveryCodes,
    replaceToken: replaceToken ?? this.replaceToken,
  );
}

class AuthNotifier extends StateNotifier<AuthState> {
  final GrsApiClient _apiClient;
  final SecureStorageService _storage;
  final Ref? _ref;

  AuthNotifier({
    required GrsApiClient apiClient,
    required SecureStorageService storage,
    Ref? ref,
    AuthState? initialState,
  }) : _apiClient = apiClient,
       _storage = storage,
       _ref = ref,
       super(initialState ?? AuthState.initial());

  bool _isJwtExpired(String? token) {
    if (token == null || token.trim().isEmpty) return true;
    try {
      final parts = token.split('.');
      if (parts.length != 3) return true;
      final normalized = base64Url.normalize(parts[1]);
      final payloadString = utf8.decode(base64Url.decode(normalized));
      final map = jsonDecode(payloadString) as Map<String, dynamic>;
      final exp = map['exp'];
      if (exp is int) {
        final expiry = DateTime.fromMillisecondsSinceEpoch(
          exp * 1000,
          isUtc: true,
        );
        return DateTime.now().toUtc().isAfter(expiry);
      }
    } catch (_) {
      return true;
    }
    return false;
  }

  /// Checks saved session on app launch (Cold Start per M2.6)
  Future<void> checkColdStart() async {
    final List<Object?> results;
    try {
      results = await Future.wait<Object?>([
        _storage.getActiveProfile(),
        _storage.getAccessToken(),
        _storage.getRefreshToken(),
      ]);
    } catch (_) {
      // Secure storage unreadable (e.g. Android Keystore key lost after a restore or
      // reinstall). The session cannot be recovered: start clean at the sign-in screen
      // instead of hanging on the splash screen.
      try {
        await _storage.wipeAll();
      } catch (_) {}
      _apiClient.clearTokens();
      state = const AuthState(status: AuthStatus.unauthenticated);
      return;
    }
    final profile = results[0] as ProfileModel?;
    final accessToken = results[1] as String?;
    final refreshToken = results[2] as String?;

    if (profile == null) {
      state = const AuthState(status: AuthStatus.unauthenticated);
      return;
    }

    if (!profile.isActive) {
      state = AuthState(status: AuthStatus.deactivated, profile: profile);
      return;
    }

    // Profile exists but the session tokens are gone (cleared, reinstall leftovers):
    // there is nothing to refresh, so give the user a fresh sign-in instead of a
    // permanent "offline" state that can never recover.
    if ((refreshToken == null || refreshToken.trim().isEmpty) &&
        (accessToken == null || accessToken.trim().isEmpty) &&
        !profile.mustChangePassword) {
      await _endSession(errorMessage: 'sessionEnded');
      return;
    }

    if (!isMobileAllowedRole(profile.role)) {
      await _rejectRole(profile.role);
      return;
    }

    // Forced password change cannot be bypassed via app restart (Invariant 8.2)
    if (profile.mustChangePassword) {
      _apiClient.setTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );
      state = AuthState(
        status: AuthStatus.mustChangePassword,
        profile: profile,
      );
      return;
    }

    _apiClient.setTokens(accessToken: accessToken, refreshToken: refreshToken);

    final isExpired = _isJwtExpired(accessToken);

    // Try refreshing or verifying online status in the background (timeout: 8s for cellular/2G)
    try {
      if (refreshToken != null && refreshToken.trim().isNotEmpty) {
        final res = await _apiClient.refreshSession().timeout(
          const Duration(milliseconds: 8000),
        );
        if (!isMobileAllowedRole(res.profile.role)) {
          await _rejectRole(res.profile.role);
          return;
        }

        await _storage.saveTokens(
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
        );
        // An offline start later must see the new role, area and password flag.
        await _storage.saveActiveProfile(res.profile);
        if (!res.profile.isActive) {
          state = AuthState(
            status: AuthStatus.deactivated,
            profile: res.profile,
          );
          return;
        }
        if (res.platformLocked) {
          state = AuthState(
            status: AuthStatus.platformLocked,
            profile: res.profile,
            lockReason: res.lockReason,
          );
          return;
        }
        if (res.profile.mustChangePassword) {
          state = AuthState(
            status: AuthStatus.mustChangePassword,
            profile: res.profile,
          );
          return;
        }
        await _offlineExpiry.markContact();
        state = AuthState(
          status: AuthStatus.authenticated,
          profile: res.profile,
          isOffline: false,
          isSessionExpiredOffline: false,
        );
        return;
      }
    } catch (e) {
      if (e is GrsApiException && e.isVersionGate) {
        state = AuthState(
          status: AuthStatus.versionGate,
          minVersionRequired: e.details['min_version'] as String? ?? '1.0.0',
        );
        return;
      }
      if (e is GrsApiException && e.isPlatformLocked) {
        state = AuthState(
          status: AuthStatus.platformLocked,
          profile: profile,
          lockReason: e.details['reason'] as String?,
        );
        return;
      }
      if (e is GrsApiException && e.isAccountDeactivated) {
        await _storage.clearTokens();
        state = AuthState(status: AuthStatus.deactivated, profile: profile);
        return;
      }
      if (e is GrsApiException && e.isMobileRestricted) {
        await _rejectMobileRestricted();
        return;
      }
      // The server explicitly rejected the refresh token (logged out elsewhere, user
      // deleted, password changed, token revoked): the session is over. Local unsynced
      // records stay on the device; the user simply signs in again.
      if (e is GrsApiException && e.isUnauthorized) {
        await _endSession(errorMessage: 'sessionEnded');
        return;
      }
      // Network errors, timeouts and 5xx: stay signed in and continue in offline mode.
    }

    // Airplane-mode / Offline cold start (per Blueprint §7.6)
    // Reject cached web-only roles even offline
    if (!isMobileAllowedRole(profile.role)) {
      await _rejectRole(profile.role);
      return;
    }

    // Offline for too long: ask for a fresh sign-in. Works like a lock: the encrypted local data and any unsynced
    // records are kept (docs/security/mobile-hardening.md §3).
    if (await _offlineExpiry.isExpired()) {
      await _endSession(errorMessage: 'offlineExpired');
      return;
    }

    // If the token has expired and there is no internet, the app shows a clear message
    // and still lets the agent keep recording data.
    final hasNoValidToken =
        accessToken == null || accessToken.trim().isEmpty || isExpired;

    state = AuthState(
      status: AuthStatus.authenticated,
      profile: profile,
      isOffline: true,
      isSessionExpiredOffline: hasNoValidToken,
    );
  }

  /// Sign in flow (M2.5) with uniform failure response (Invariant 14)
  Future<void> login(
    String identifier,
    String password, {
    String? deviceId,
    String? trainingEnvironment,
  }) async {
    state = state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
    );

    try {
      deviceId ??= await _installIds.sessionDeviceId();
      _loginDeviceId = deviceId;
      final res = await _apiClient.login(
        LoginRequest(
          identifier: identifier,
          password: password,
          deviceId: deviceId,
        ),
        trainingEnvironment: trainingEnvironment,
      );
      await _finishLogin(res);
    } catch (e, st) {
      await _applyLoginError(e, st);
    }
  }

  late final InstallIdService _installIds = InstallIdService(_storage);
  late final OfflineExpiryService _offlineExpiry = OfflineExpiryService(
    _storage,
  );

  /// Device id of the current sign-in; null until a sign-in happens in this process (then the installation id is used).
  String? _loginDeviceId;

  Future<String> _currentDeviceId() async =>
      _loginDeviceId ?? await _installIds.sessionDeviceId();
  LoginResponse? _mfaSessionAwaitingAck;

  /// Everything that happens once the server has issued a session.
  Future<void> _finishLogin(LoginResponse res) async {
    await _offlineExpiry.markContact();
    if (!isMobileAllowedRole(res.profile.role)) {
      await _rejectRole(res.profile.role);
      return;
    }

    if (!res.profile.isActive) {
      state = AuthState(status: AuthStatus.deactivated, profile: res.profile);
      return;
    }

    // User switch check (Build Plan §8.2 #7 & §12.4 #10)
    final lastUserId = await _storage.getLastUserId();
    if (lastUserId != null &&
        lastUserId.isNotEmpty &&
        lastUserId != res.profile.id) {
      final hasUnsynced = await hasUnsyncedRecordsForUser(
        userId: lastUserId,
        storage: _storage,
      );
      if (hasUnsynced == true) {
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: 'userSwitchBlockedUnsynced',
        );
        return;
      }
      // Wipe only when it is certain nothing is waiting to be sent. Each user has
      // a separate database, so an unreadable one can safely stay.
      if (hasUnsynced == false) {
        await wipeUserDatabase(userId: lastUserId, storage: _storage);
      }
    }
    await _storage.saveLastUserId(res.profile.id);

    await _storage.saveTokens(
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
    );
    await _storage.saveActiveProfile(res.profile);

    if (res.platformLocked) {
      state = AuthState(
        status: AuthStatus.platformLocked,
        profile: res.profile,
        lockReason: res.lockReason,
      );
      return;
    }

    if (res.mustChangePassword) {
      state = AuthState(
        status: AuthStatus.mustChangePassword,
        profile: res.profile,
      );
    } else {
      state = AuthState(
        status: AuthStatus.authenticated,
        profile: res.profile,
        isOffline: false,
      );
    }
  }

  /// Maps a sign-in failure (including the second-factor challenge) to UI state.
  Future<void> _applyLoginError(Object e, StackTrace st) async {
    if (e is MfaChallengeException) {
      state = AuthState(
        status: AuthStatus.unauthenticated,
        pendingMfa: PendingMfa(
          mfaToken: e.mfaToken,
          setupRequired: e.setupRequired,
        ),
      );
      if (e.setupRequired) await startMfaSetup();
      return;
    }
    if (e is GrsApiException) {
      if (e.isVersionGate) {
        state = AuthState(
          status: AuthStatus.versionGate,
          minVersionRequired: e.details['min_version'] as String? ?? '1.0.0',
        );
      } else if (e.isPlatformLocked) {
        state = AuthState(
          status: AuthStatus.platformLocked,
          lockReason: e.details['reason'] as String?,
        );
      } else if (e.isAccountDeactivated) {
        state = const AuthState(
          status: AuthStatus.deactivated,
          errorMessage:
              'Your account has been deactivated. Contact your administrator.',
        );
      } else if (e.isMobileRestricted) {
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: _mobileRestrictedMessage,
        );
      } else if (e.isPasswordExpired) {
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage:
              'Initial password has expired. Please contact your administrator to reset.',
        );
      } else if (e.isAccountLocked) {
        final retrySecs = e.retryAfterSeconds ?? 900;
        final mins = (retrySecs / 60).ceil();
        state = AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage:
              'Account temporarily locked due to failed attempts. Try again in $mins minutes.',
        );
      } else if (e.isUnauthorized || e.isNotFound) {
        // Invariant 14: Uniform error message
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: 'Invalid user code, email, or password',
        );
      } else {
        state = AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: e.messageKey,
        );
      }
      return;
    }
    {
      // ignore: avoid_print
      print('AuthNotifier.login unexpected error: $e\n$st');
      state = const AuthState(
        status: AuthStatus.unauthenticated,
        errorMessage: 'Connection failed. Please check network.',
      );
    }
  }

  // --- Two-step verification -------------------------------------------------

  /// Completes sign-in with an authenticator code or a recovery code.
  Future<void> submitMfa({String? code, String? recoveryCode}) async {
    final pending = state.pendingMfa;
    if (pending == null) return;
    state = state.copyWith(errorMessage: null, mfaBusy: true);
    try {
      final res = await _apiClient.mfaVerify(
        pending.mfaToken,
        code: code,
        recoveryCode: recoveryCode,
        deviceId: await _currentDeviceId(),
      );
      await _finishLogin(res);
    } on GrsApiException catch (e) {
      // Wrong code keeps the challenge open; an expired challenge restarts sign-in.
      if (e.isUnauthorized && e.code == 'MFA_TOKEN_INVALID') {
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: 'mfaExpired',
        );
      } else {
        state = state.copyWith(
          errorMessage: e.isUnauthorized ? 'mfaInvalidCode' : e.messageKey,
          mfaBusy: false,
        );
      }
    } catch (e, st) {
      await _applyLoginError(e, st);
    }
  }

  /// Fetches the authenticator secret for mandatory enrolment.
  Future<void> startMfaSetup() async {
    final pending = state.pendingMfa;
    if (pending == null) return;
    state = state.copyWith(errorMessage: null);
    try {
      final s = await _apiClient.mfaSetupStart(pending.mfaToken);
      state = AuthState(
        status: AuthStatus.unauthenticated,
        pendingMfa: pending.copyWith(
          secret: s.secret,
          otpauthUri: s.otpauthUri,
        ),
      );
    } catch (e) {
      _applyMfaError(e);
    }
  }

  /// Lost authenticator: spends a recovery code and starts setting up a new one.
  /// Returns true when the new secret is ready to be shown.
  Future<bool> startMfaReplacement(String recoveryCode) async {
    final pending = state.pendingMfa;
    if (pending == null) return false;
    state = state.copyWith(errorMessage: null, mfaBusy: true);
    try {
      final s = await _apiClient.mfaReplaceStart(
        pending.mfaToken,
        recoveryCode,
      );
      state = AuthState(
        status: AuthStatus.unauthenticated,
        pendingMfa: pending.copyWith(
          secret: s.secret,
          otpauthUri: s.otpauthUri,
          replaceToken: s.replaceToken,
        ),
      );
      return true;
    } catch (e) {
      _applyMfaError(e, invalidKey: 'mfaInvalidRecovery');
      return false;
    }
  }

  /// Confirms enrolment (first-time or replacement) with the first code and
  /// reveals the recovery codes.
  Future<void> confirmMfaSetup(String code) async {
    final pending = state.pendingMfa;
    if (pending == null) return;
    state = state.copyWith(errorMessage: null, mfaBusy: true);
    try {
      final deviceId = await _currentDeviceId();
      final replaceToken = pending.replaceToken;
      final result = replaceToken != null
          ? await _apiClient.mfaReplaceConfirm(
              replaceToken,
              code,
              deviceId: deviceId,
            )
          : await _apiClient.mfaSetupConfirm(
              pending.mfaToken,
              code,
              deviceId: deviceId,
            );
      _mfaSessionAwaitingAck = result.login;
      state = AuthState(
        status: AuthStatus.unauthenticated,
        pendingMfa: pending.copyWith(recoveryCodes: result.recoveryCodes),
      );
    } catch (e) {
      _applyMfaError(e);
    }
  }

  /// A failed enrolment step keeps the screen open so it can be retried; only an
  /// expired token sends the user back to sign in.
  void _applyMfaError(Object e, {String invalidKey = 'mfaInvalidCode'}) {
    if (e is GrsApiException && e.code == 'MFA_TOKEN_INVALID') {
      state = const AuthState(
        status: AuthStatus.unauthenticated,
        errorMessage: 'mfaExpired',
      );
      return;
    }
    state = state.copyWith(
      errorMessage: e is GrsApiException
          ? (e.code == 'MFA_INVALID_CODE' ? invalidKey : e.messageKey)
          : 'Connection failed. Please check network.',
      mfaBusy: false,
    );
  }

  /// The user has stored their recovery codes: finish signing in.
  Future<void> acknowledgeRecoveryCodes() async {
    final res = _mfaSessionAwaitingAck;
    if (res == null) return;
    _mfaSessionAwaitingAck = null;
    await _finishLogin(res);
  }

  void cancelMfa() {
    _mfaSessionAwaitingAck = null;
    state = const AuthState(status: AuthStatus.unauthenticated);
  }

  /// Forced password change (M2.5)
  ///
  /// Returns true only for a voluntary change made from Settings, where the user
  /// stays signed in and the screen should close itself.
  Future<bool> changePassword(
    String currentPassword,
    String newPassword,
  ) async {
    final voluntary = state.status == AuthStatus.authenticated;
    if (voluntary) {
      state = state.copyWith(errorMessage: null);
    } else {
      state = state.copyWith(
        status: AuthStatus.authenticating,
        errorMessage: null,
      );
    }

    try {
      final res = await _apiClient.changePassword(
        ChangePasswordRequest(
          currentPassword: currentPassword,
          newPassword: newPassword,
        ),
      );

      if (!isMobileAllowedRole(res.profile.role)) {
        await _rejectRole(res.profile.role);
        return false;
      }

      await _storage.saveTokens(
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      );
      await _storage.saveActiveProfile(res.profile);

      if (voluntary) {
        state = AuthState(
          status: AuthStatus.authenticated,
          profile: res.profile,
        );
        return true;
      }

      // Successfully updated password -> transition to optional Add Email screen
      state = AuthState(
        status: AuthStatus.addEmailOptional,
        profile: res.profile,
      );
      return false;
    } on MfaChallengeException catch (e) {
      // Password changed on a restricted token: the second factor is still owed.
      state = AuthState(
        status: AuthStatus.unauthenticated,
        pendingMfa: PendingMfa(
          mfaToken: e.mfaToken,
          setupRequired: e.setupRequired,
        ),
      );
      if (e.setupRequired) await startMfaSetup();
      return false;
    } on GrsApiException catch (e) {
      state = state.copyWith(
        status: voluntary
            ? AuthStatus.authenticated
            : AuthStatus.mustChangePassword,
        errorMessage: e.messageKey,
      );
    } catch (_) {
      state = state.copyWith(
        status: voluntary
            ? AuthStatus.authenticated
            : AuthStatus.mustChangePassword,
        errorMessage: 'Failed to update password. Try again.',
      );
    }
    return false;
  }

  /// Optional Add Email (M2.5)
  Future<void> addEmail(String email, String currentPassword) async {
    try {
      await _apiClient.addEmail(email, currentPassword);
    } on GrsApiException catch (e) {
      state = state.copyWith(errorMessage: e.messageKey);
      rethrow;
    }
  }

  /// Optional Verify Email code (M2.5)
  Future<void> verifyEmail(String email, String code) async {
    try {
      await _apiClient.verifyEmail(email, code);
      if (state.profile != null) {
        final updated = ProfileModel(
          id: state.profile!.id,
          userCode: state.profile!.userCode,
          email: email.trim().toLowerCase(),
          role: state.profile!.role,
          fullName: state.profile!.fullName,
          phoneE164: state.profile!.phoneE164,
          preferredLanguage: state.profile!.preferredLanguage,
          districtId: state.profile!.districtId,
          dsId: state.profile!.dsId,
          gnId: state.profile!.gnId,
          teamId: state.profile!.teamId,
          isActive: state.profile!.isActive,
          mustChangePassword: false,
        );
        await _storage.saveActiveProfile(updated);
        state = AuthState(status: AuthStatus.authenticated, profile: updated);
      } else {
        state = state.copyWith(status: AuthStatus.authenticated);
      }
    } on GrsApiException catch (e) {
      state = state.copyWith(errorMessage: e.messageKey);
      rethrow;
    }
  }

  Future<void> switchArea(String gnId, {String? deviceId}) async {
    try {
      final res = await _apiClient.switchArea(
        gnId,
        deviceId: deviceId ?? await _currentDeviceId(),
      );
      if (!isMobileAllowedRole(res.profile.role)) {
        await _rejectRole(res.profile.role);
        return;
      }

      await _storage.saveTokens(
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      );
      await _storage.saveActiveProfile(res.profile);
      state = state.copyWith(
        status: AuthStatus.authenticated,
        profile: res.profile,
      );
    } catch (e) {
      rethrow;
    }
  }

  void skipAddEmail() {
    state = AuthState(status: AuthStatus.authenticated, profile: state.profile);
  }

  void setDeactivatedState() {
    state = AuthState(
      status: AuthStatus.deactivated,
      profile: state.profile,
      errorMessage:
          'Your account has been deactivated. Contact your administrator.',
    );
  }

  /// Clears the stored session (tokens + active profile) and returns to sign-in.
  /// Local records are intentionally kept so unsynced work is never lost.
  Future<void> _endSession({String? errorMessage}) async {
    await VisitReminders.clear();
    await AnnouncementStore.clear();
    try {
      await _storage.clearTokens();
      await _storage.clearActiveProfile();
    } catch (_) {}
    _apiClient.clearTokens();
    state = AuthState(
      status: AuthStatus.unauthenticated,
      errorMessage: errorMessage,
    );
  }

  /// Ends the local session without contacting the server or touching local data. Used by remote lock/wipe, where the
  /// data has already been handled and the tokens must not be used again.
  Future<void> endSessionLocally({String? message}) =>
      _endSession(errorMessage: message);

  /// Called by the API client when the server definitively rejects the session during a
  /// token refresh. This happens after 30 days without a sync, or when the session is
  /// logged out, the account deleted/deactivated, the password reset or a token stolen.
  Future<void> handleSessionInvalidated(GrsApiException error) async {
    // Cold start and login handle their own rejections
    if (state.status == AuthStatus.initial ||
        state.status == AuthStatus.unauthenticated ||
        state.status == AuthStatus.authenticating ||
        state.status == AuthStatus.versionGate) {
      return;
    }

    if (error.isAccountDeactivated) {
      await VisitReminders.clear();
      await AnnouncementStore.clear();
      try {
        await _storage.clearTokens();
      } catch (_) {}
      _apiClient.clearTokens();
      state = AuthState(
        status: AuthStatus.deactivated,
        profile: state.profile,
        errorMessage:
            'Your account has been deactivated. Contact your administrator.',
      );
      return;
    }
    if (error.isMobileRestricted) {
      await _rejectMobileRestricted();
      return;
    }
    if (error.isPlatformLocked) {
      state = AuthState(
        status: AuthStatus.platformLocked,
        profile: state.profile,
        lockReason: error.details['reason'] as String?,
      );
      return;
    }
    await _endSession(errorMessage: 'sessionEnded');
  }

  Future<void> _rejectRole(String? role) => _mobileAllowedRoles.contains(role)
      ? _rejectWrongApp()
      : _rejectMobileRestricted();

  Future<void> _rejectMobileRestricted() async {
    await _storage.clearTokens();
    await _storage.clearActiveProfile();
    _apiClient.clearTokens();
    state = const AuthState(
      status: AuthStatus.unauthenticated,
      errorMessage: _mobileRestrictedMessage,
    );
  }

  /// Role is valid on mobile but belongs to another flavor (e.g. a DC account
  /// signing in to the SDA app).
  Future<void> _rejectWrongApp() async {
    await _storage.clearTokens();
    await _storage.clearActiveProfile();
    _apiClient.clearTokens();
    state = const AuthState(
      status: AuthStatus.unauthenticated,
      errorMessage: _wrongAppMessage,
    );
  }

  void setPlatformLocked(String? reason) {
    if (state.profile?.role == 'super_admin') return;
    state = state.copyWith(
      status: AuthStatus.platformLocked,
      lockReason: reason,
    );
  }

  /// Pushes houses finished on this phone before the session ends, so a finish
  /// that has not reached the server yet is not lost across sign-out / sign-in.
  Future<void> _pushPendingFinishedHouses() async {
    try {
      final db = await _ref?.read(databaseProvider.future);
      if (db == null) return;
      await SyncEngine.flushHouseReopens(db, _apiClient);
      for (final id in await db.getPendingFinishedHouseholdIds()) {
        try {
          await SyncEngine.sendFinish(db, _apiClient, id);
        } catch (_) {}
      }
    } catch (_) {}
  }

  Future<void> logout({String? deviceId}) async {
    await VisitReminders.clear();
    await AnnouncementStore.clear();
    await _pushPendingFinishedHouses();
    try {
      await _apiClient.logout(deviceId: deviceId ?? await _currentDeviceId());
    } catch (_) {}
    await _storage.clearTokens();
    await _storage.clearActiveProfile();
    _apiClient.clearTokens();
    state = const AuthState(status: AuthStatus.unauthenticated);
  }
}

final StateNotifierProvider<AuthNotifier, AuthState> authProvider =
    StateNotifierProvider<AuthNotifier, AuthState>((ref) {
      final apiClient = ref.watch(apiClientProvider);
      final storage = ref.watch(secureStorageProvider);
      return AuthNotifier(apiClient: apiClient, storage: storage, ref: ref);
    });
