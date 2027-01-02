import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/auth_models.dart';
import '../models/config_models.dart';
import '../models/device_models.dart';
import '../models/lookup_models.dart';
import '../models/sync_models.dart';
import 'api_exception.dart';

/// Official GRS HTTP API Client.
/// Communicates with NestJS API endpoints under /v1 prefix.
class GrsApiClient {
  final String baseUrl;
  final http.Client _client;
  final String appVersion;
  String? _accessToken;
  String? _refreshToken;

  /// Descriptive User-Agent (app version, OS, device model) so the server can show
  /// this phone by name in the user's signed-in devices list.
  String? _userAgent;

  /// Random id of this app install (survives logout) so signing in again on the same
  /// phone replaces its entry in the signed-in devices list.
  String? _installId;
  final Future<void> Function(String newAccess, String newRefresh)?
  onTokenRefreshed;

  /// Called when the server DEFINITIVELY rejects the session during a token refresh
  /// (refresh token revoked/unknown, user logged out elsewhere, account deleted or
  /// deactivated, password changed, token reuse). The app must then end the session
  /// and show the sign-in screen. It is NOT called for network errors, timeouts or 5xx,
  /// so a flaky connection never signs the user out.
  final Future<void> Function(GrsApiException error)? onSessionInvalidated;

  /// Reads the latest persisted refresh token. The foreground app and the background
  /// sync worker share one stored token; reading it right before refreshing avoids
  /// presenting a stale (already rotated) token, which would look like token theft.
  final Future<String?> Function()? readStoredRefreshToken;

  Completer<LoginResponse>? _refreshCompleter;

  /// Receives the server's clock, from the Date header of each response.
  void Function(DateTime serverTime)? onServerTime;

  static final _httpDate = RegExp(
    r'^\w{3}, (\d{2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$',
  );
  static const _months = 'JanFebMarAprMayJunJulAugSepOctNovDec';

  void _noteServerTime(http.Response response) {
    final match = _httpDate.firstMatch(response.headers['date'] ?? '');
    if (match == null) return;
    final month = _months.indexOf(match[2]!) ~/ 3 + 1;
    onServerTime?.call(
      DateTime.utc(
        int.parse(match[3]!),
        month,
        int.parse(match[1]!),
        int.parse(match[4]!),
        int.parse(match[5]!),
        int.parse(match[6]!),
      ),
    );
  }

  /// Reads the server's clock. Failures are ignored.
  Future<void> pingServerTime() async {
    try {
      final uri = Uri.parse('$baseUrl/v1/health');
      _noteServerTime(
        await _client.get(uri).timeout(const Duration(seconds: 8)),
      );
    } catch (_) {}
  }

  /// Returns true if an auth token refresh is currently in flight.
  bool get isRefreshing => _refreshCompleter != null;

  GrsApiClient({
    required this.baseUrl,
    http.Client? client,
    String? accessToken,
    String? refreshToken,
    this.appVersion = '1.0.0',
    this.onTokenRefreshed,
    this.onSessionInvalidated,
    this.readStoredRefreshToken,
  }) : _client = _TimeoutClient(client ?? http.Client()),
       _accessToken = accessToken,
       _refreshToken = refreshToken;

  void setTokens({String? accessToken, String? refreshToken}) {
    _accessToken = accessToken;
    _refreshToken = refreshToken;
  }

  void setUserAgent(String? userAgent) {
    _userAgent = userAgent;
  }

  void setInstallId(String? installId) {
    _installId = installId;
  }

  void clearTokens() {
    _accessToken = null;
    _refreshToken = null;
  }

  String? get accessToken => _accessToken;
  String? get refreshToken => _refreshToken;

  /// The training environment signed in to, or null when live. The server marks
  /// those refresh tokens "trn.<environment>.".
  String? get trainingEnvironment {
    final token = _refreshToken;
    if (token == null || !token.startsWith('trn.')) return null;
    return token.split('.')[1];
  }

  Map<String, String> _headers({bool authenticated = true}) {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-App-Version': appVersion,
      'X-Client-Type': 'mobile',
      if (_userAgent != null && _userAgent!.isNotEmpty)
        'User-Agent': _userAgent!,
      if (_installId != null && _installId!.isNotEmpty)
        'X-Install-Id': _installId!,
    };
    if (authenticated && _accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    return headers;
  }

  Never _handleError(http.Response response) {
    int? retryAfter;
    final retryHeader = response.headers['retry-after'];
    if (retryHeader != null) {
      retryAfter = int.tryParse(retryHeader);
    }

    String code = 'UNKNOWN_ERROR';
    String messageKey = 'error.server';
    Map<String, dynamic> details = {};

    try {
      final body = jsonDecode(response.body);
      if (body is Map<String, dynamic>) {
        code = body['code'] as String? ?? body['error'] as String? ?? code;
        messageKey =
            body['message_key'] as String? ??
            body['message'] as String? ??
            messageKey;
        if (body['details'] is Map<String, dynamic>) {
          details = body['details'] as Map<String, dynamic>;
        } else {
          details = body;
        }
      }
    } catch (_) {
      // Body not JSON
    }

    throw GrsApiException(
      statusCode: response.statusCode,
      code: code,
      messageKey: messageKey,
      details: details,
      retryAfterSeconds: retryAfter,
    );
  }

  /// POST /v1/auth/login
  Future<LoginResponse> login(
    LoginRequest req, {
    String? trainingEnvironment,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/auth/login');
    final response = await _client.post(
      uri,
      headers: {
        ..._headers(authenticated: false),
        if (trainingEnvironment != null)
          'X-GRS-Mode': 'training:$trainingEnvironment',
      },
      body: jsonEncode(req.toJson()),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final challenge = MfaChallengeException.tryParse(json);
      if (challenge != null) throw challenge;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      return res;
    }

    _handleError(response);
  }

  /// POST /v1/auth/mfa/verify: completes sign-in with an authenticator or recovery code.
  Future<LoginResponse> mfaVerify(
    String mfaToken, {
    String? code,
    String? recoveryCode,
    String? deviceId,
  }) async {
    final response = await _client.post(
      Uri.parse('$baseUrl/v1/auth/mfa/verify'),
      headers: _headers(authenticated: false),
      body: jsonEncode({
        'mfaToken': mfaToken,
        'code': ?code,
        'recoveryCode': ?recoveryCode,
        'deviceId': ?deviceId,
      }),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final res = LoginResponse.fromJson(
        jsonDecode(response.body) as Map<String, dynamic>,
      );
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      return res;
    }
    _handleError(response);
  }

  /// POST /v1/auth/mfa/setup/start: returns the shared secret and otpauth URI.
  Future<({String secret, String otpauthUri})> mfaSetupStart(
    String mfaToken,
  ) async {
    final response = await _client.post(
      Uri.parse('$baseUrl/v1/auth/mfa/setup/start'),
      headers: _headers(authenticated: false),
      body: jsonEncode({'mfaToken': mfaToken}),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return (
        secret: json['secret'] as String,
        otpauthUri: json['otpauthUri'] as String,
      );
    }
    _handleError(response);
  }

  /// POST /v1/auth/mfa/setup/confirm: confirms enrolment, returns session + recovery codes.
  Future<MfaSetupResult> mfaSetupConfirm(
    String mfaToken,
    String code, {
    String? deviceId,
  }) async {
    final response = await _client.post(
      Uri.parse('$baseUrl/v1/auth/mfa/setup/confirm'),
      headers: _headers(authenticated: false),
      body: jsonEncode({
        'mfaToken': mfaToken,
        'code': code,
        'deviceId': ?deviceId,
      }),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      return MfaSetupResult(
        login: res,
        recoveryCodes: [
          for (final c in (json['recoveryCodes'] as List? ?? const [])) '$c',
        ],
      );
    }
    _handleError(response);
  }

  /// POST /v1/auth/mfa/replace/start: spends a recovery code (lost authenticator)
  /// and returns a new secret. The old one stays in force until confirmed.
  Future<({String secret, String otpauthUri, String replaceToken})>
  mfaReplaceStart(String mfaToken, String recoveryCode) async {
    final response = await _client.post(
      Uri.parse('$baseUrl/v1/auth/mfa/replace/start'),
      headers: _headers(authenticated: false),
      body: jsonEncode({'mfaToken': mfaToken, 'recoveryCode': recoveryCode}),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return (
        secret: json['secret'] as String,
        otpauthUri: json['otpauthUri'] as String,
        replaceToken: json['replaceToken'] as String,
      );
    }
    _handleError(response);
  }

  /// POST /v1/auth/mfa/replace/confirm: swaps in the new authenticator and
  /// returns the session with fresh recovery codes.
  Future<MfaSetupResult> mfaReplaceConfirm(
    String replaceToken,
    String code, {
    String? deviceId,
  }) async {
    final response = await _client.post(
      Uri.parse('$baseUrl/v1/auth/mfa/replace/confirm'),
      headers: _headers(authenticated: false),
      body: jsonEncode({
        'replaceToken': replaceToken,
        'code': code,
        'deviceId': ?deviceId,
      }),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      return MfaSetupResult(
        login: res,
        recoveryCodes: [
          for (final c in (json['recoveryCodes'] as List? ?? const [])) '$c',
        ],
      );
    }
    _handleError(response);
  }

  /// Helper to send an authenticated request and automatically retry once with refreshed token on 401
  Future<http.Response> _sendWithAuthRetry(
    Future<http.Response> Function() requestFn,
  ) async {
    // 1. Single-flight pre-flight gate: If a token refresh is currently in flight,
    // wait for it to complete before sending this request with the new access token.
    if (_refreshCompleter != null) {
      try {
        await _refreshCompleter!.future;
      } catch (_) {
        // If refresh failed, proceed and let requestFn fail with natural auth error
      }
    }

    final tokenBefore = _accessToken;
    final response = await requestFn();
    _noteServerTime(response);
    if (response.statusCode == 401 &&
        _refreshToken != null &&
        _refreshToken!.isNotEmpty) {
      // 2. If another concurrent request already refreshed the access token while
      // this request was in flight, retry without another refresh call
      if (_accessToken == null || _accessToken == tokenBefore) {
        try {
          // 3. Single-flight deduplication: all concurrent 401s join the same in-flight refresh
          await refreshSession();
        } catch (_) {
          return response;
        }
      }

      // 4. Retry with the fresh access token. A failure here is thrown as itself,
      // so a network error is not reported as a sign-in error.
      return await requestFn();
    }
    return response;
  }

  /// SDA data-entry endpoints (/v1/sda/*). [dsId] is required for DC accounts.
  Future<dynamic> sda(
    String method,
    String path, {
    Object? body,
    String? dsId,
    String? idempotencyKey,
  }) async {
    final response = await _sendWithAuthRetry(() async {
      final req = http.Request(method, Uri.parse('$baseUrl/v1/sda/$path'));
      req.headers.addAll(_headers());
      if (dsId != null) req.headers['X-Ds-Id'] = dsId;
      // Lets the server recognise a retry of the same write after a lost response.
      if (idempotencyKey != null && method != 'GET') {
        req.headers['Idempotency-Key'] = idempotencyKey;
      }
      if (body != null) req.body = jsonEncode(body);
      return http.Response.fromStream(await _client.send(req));
    });
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return response.body.isEmpty ? null : jsonDecode(response.body);
    }
    _handleError(response);
  }

  /// POST /v1/auth/change-password
  Future<LoginResponse> changePassword(ChangePasswordRequest req) async {
    final uri = Uri.parse('$baseUrl/v1/auth/change-password');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(req.toJson()),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final challenge = MfaChallengeException.tryParse(json);
      if (challenge != null) throw challenge;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      return res;
    }

    _handleError(response);
  }

  /// POST /v1/auth/refresh (Single-flight deduplicated)
  Future<LoginResponse> refreshSession() {
    // If a refresh is already in-flight, return the existing Completer future
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    if (_refreshToken == null || _refreshToken!.isEmpty) {
      throw const GrsApiException(
        statusCode: 401,
        code: 'UNAUTHORIZED',
        messageKey: 'auth.no_refresh_token',
      );
    }

    final completer = Completer<LoginResponse>();
    _refreshCompleter = completer;

    _doRefreshSession()
        .then((res) {
          if (!completer.isCompleted) {
            completer.complete(res);
          }
        })
        .catchError((Object error, StackTrace st) {
          if (!completer.isCompleted) {
            completer.completeError(error, st);
          }
        })
        .whenComplete(() {
          _refreshCompleter = null;
        });

    return completer.future;
  }

  Future<LoginResponse> _doRefreshSession() async {
    // Another isolate (background sync) may have rotated the token since we loaded it.
    final reader = readStoredRefreshToken;
    if (reader != null) {
      try {
        final stored = await reader();
        if (stored != null && stored.trim().isNotEmpty) {
          _refreshToken = stored;
        }
      } catch (_) {
        // Fall back to the in-memory token
      }
    }

    final uri = Uri.parse('$baseUrl/v1/auth/refresh');
    final response = await _client.post(
      uri,
      headers: _headers(authenticated: false),
      body: jsonEncode({'refreshToken': _refreshToken}),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      await _persistRefreshedTokens(res.accessToken, res.refreshToken);
      return res;
    }

    try {
      _handleError(response);
    } on GrsApiException catch (e) {
      if (_isSessionRejected(e)) {
        try {
          await onSessionInvalidated?.call(e);
        } catch (_) {
          // Never let a UI-side callback failure mask the original auth error
        }
      }
      rethrow;
    }
  }

  /// True only when the server itself said "this session is over" (not on
  /// connectivity problems, rate limits, version gates or server errors).
  bool _isSessionRejected(GrsApiException e) =>
      !e.isPlatformLocked &&
      e.statusCode != 423 &&
      (e.statusCode == 401 || e.isAccountDeactivated || e.isMobileRestricted);

  /// Persists rotated tokens. The server already rotated them, so a failed write must be
  /// retried instead of aborting the refresh and leaving a stale token on disk.
  Future<void> _persistRefreshedTokens(String access, String refresh) async {
    final callback = onTokenRefreshed;
    if (callback == null) return;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        await callback(access, refresh);
        return;
      } catch (_) {
        if (attempt == 2) return; // In-memory tokens stay valid for this run
        await Future<void>.delayed(Duration(milliseconds: 150 * (attempt + 1)));
      }
    }
  }

  /// POST /v1/auth/logout
  Future<void> logout({String? deviceId}) async {
    try {
      final uri = Uri.parse('$baseUrl/v1/auth/logout');
      // An expired access token is refreshed first, so the server session ends too.
      await _sendWithAuthRetry(
        () => _client.post(
          uri,
          headers: _headers(authenticated: true),
          body: jsonEncode(deviceId != null ? {'deviceId': deviceId} : {}),
        ),
      );
    } catch (_) {
      // Ignore network errors during logout so local session teardown can complete cleanly
    } finally {
      clearTokens();
    }
  }

  /// Headers for the signed-in-devices calls. The refresh token tells the server
  /// which entry is this device (the mobile app has no cookie).
  Map<String, String> _deviceHeaders() {
    final headers = _headers(authenticated: true);
    final refresh = _refreshToken;
    if (refresh != null && refresh.isNotEmpty) {
      headers['X-Refresh-Token'] = refresh;
    }
    return headers;
  }

  /// GET /v1/auth/sessions: devices where this account is signed in.
  Future<List<SignedInDevice>> listSignedInDevices() async {
    final uri = Uri.parse('$baseUrl/v1/auth/sessions');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _deviceHeaders()),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final body = jsonDecode(response.body) as Map<String, dynamic>;
      final list =
          (body['devices'] ?? body['sessions']) as List<dynamic>? ?? const [];
      return list
          .whereType<Map<String, dynamic>>()
          .map(SignedInDevice.fromJson)
          .toList();
    }
    _handleError(response);
  }

  /// DELETE /v1/auth/sessions/:id: signs one device out.
  Future<void> signOutDevice(String id) async {
    final uri = Uri.parse(
      '$baseUrl/v1/auth/sessions/${Uri.encodeComponent(id)}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.delete(uri, headers: _deviceHeaders()),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) return;
    _handleError(response);
  }

  /// POST /v1/auth/sessions/revoke-others: signs out every other device.
  Future<int> signOutOtherDevices() async {
    final uri = Uri.parse('$baseUrl/v1/auth/sessions/revoke-others');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _deviceHeaders(), body: jsonEncode({})),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final body = jsonDecode(response.body) as Map<String, dynamic>;
      return (body['revoked'] as num?)?.toInt() ?? 0;
    }
    _handleError(response);
  }

  /// POST /v1/auth/heartbeat
  /// [status] is the optional device fleet health fields.
  Future<void> sendHeartbeat({
    String? deviceId,
    Map<String, dynamic>? status,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/auth/heartbeat');
    Future<http.Response> post(Map<String, dynamic> extra) =>
        _sendWithAuthRetry(
          () => _client.post(
            uri,
            headers: _headers(authenticated: true),
            body: jsonEncode({'deviceId': ?deviceId, ...extra}),
          ),
        );

    var response = await post(status ?? const {});
    // A server older than this app rejects fields it does not know; the keep-alive must still get through.
    if (response.statusCode == 400 && status != null && status.isNotEmpty) {
      response = await post(const {});
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// GET /v1/device/commands — remote lock/wipe commands waiting for this device.
  Future<List<DeviceCommand>> getPendingDeviceCommands({
    String? deviceId,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/device/commands').replace(
      queryParameters: (deviceId != null && deviceId.isNotEmpty)
          ? {'device_id': deviceId}
          : null,
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final list = json['commands'] as List<dynamic>? ?? [];
      return list
          .map((e) => DeviceCommand.fromJson(e as Map<String, dynamic>))
          .toList();
    }

    _handleError(response);
  }

  /// POST /v1/device/commands/:id/ack — confirm a remote command was executed.
  Future<void> acknowledgeDeviceCommand(
    String commandId, {
    String? deviceId,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/device/commands/$commandId/ack').replace(
      queryParameters: (deviceId != null && deviceId.isNotEmpty)
          ? {'device_id': deviceId}
          : null,
    );
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// POST /v1/device/integrity — report root/tamper indicators (informational; never blocks the user).
  Future<void> reportDeviceIntegrity({
    required String deviceId,
    required List<String> signals,
    String? appVersion,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/device/integrity');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({
          'device_id': deviceId,
          'signals': signals,
          'app_version': ?appVersion,
        }),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// POST /v1/device/diagnostics — upload scrubbed crash / ANR / error reports (at most 20 per call).
  Future<void> uploadDiagnostics({
    required String deviceId,
    required List<Map<String, dynamic>> entries,
    String? appVersion,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/device/diagnostics');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({
          'device_id': deviceId,
          'app_version': ?appVersion,
          'entries': entries,
        }),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// POST /v1/auth/forgot
  Future<void> forgotPassword(String email) async {
    final uri = Uri.parse('$baseUrl/v1/auth/forgot');
    final response = await _client.post(
      uri,
      headers: _headers(authenticated: false),
      body: jsonEncode({'email': email.trim().toLowerCase()}),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// POST /v1/auth/reset
  Future<void> resetPassword({
    required String email,
    required String code,
    required String newPassword,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/auth/reset');
    final response = await _client.post(
      uri,
      headers: _headers(authenticated: false),
      body: jsonEncode({
        'email': email.trim().toLowerCase(),
        'code': code.trim(),
        'newPassword': newPassword,
      }),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// PATCH /v1/auth/profile
  Future<ProfileModel> updateProfile({String? preferredLanguage}) async {
    final uri = Uri.parse('$baseUrl/v1/auth/profile');
    final response = await _sendWithAuthRetry(
      () => _client.patch(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({'preferredLanguage': preferredLanguage}),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return ProfileModel.fromJson(json);
    }

    _handleError(response);
  }

  /// POST /v1/auth/switch-area
  Future<LoginResponse> switchArea(String gnId, {String? deviceId}) async {
    final uri = Uri.parse('$baseUrl/v1/auth/switch-area');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({'gnId': gnId, 'deviceId': ?deviceId}),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final res = LoginResponse.fromJson(json);
      _accessToken = res.accessToken;
      _refreshToken = res.refreshToken;
      if (onTokenRefreshed != null) {
        await onTokenRefreshed!(res.accessToken, res.refreshToken);
      }
      return res;
    }

    _handleError(response);
  }

  /// GET /v1/auth/assignments
  Future<List<ProfileAssignmentModel>> getAssignments() async {
    final uri = Uri.parse('$baseUrl/v1/auth/assignments');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      final list = json['assignments'] as List<dynamic>? ?? [];
      return list
          .map(
            (e) => ProfileAssignmentModel.fromJson(e as Map<String, dynamic>),
          )
          .toList();
    }

    _handleError(response);
  }

  /// POST /v1/auth/email/add
  Future<void> addEmail(String email, String currentPassword) async {
    final uri = Uri.parse('$baseUrl/v1/auth/email/add');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({
          'email': email.trim().toLowerCase(),
          'currentPassword': currentPassword,
        }),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// POST /v1/auth/email/verify
  Future<void> verifyEmail(String email, String code) async {
    final uri = Uri.parse('$baseUrl/v1/auth/email/verify');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({
          'email': email.trim().toLowerCase(),
          'code': code.trim(),
        }),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }

    _handleError(response);
  }

  /// GET /v1/config
  Future<AppConfigModel> getConfig() async {
    final uri = Uri.parse('$baseUrl/v1/config');
    final response = await _client.get(
      uri,
      headers: _headers(authenticated: false),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return AppConfigModel.fromJson(json);
    }

    _handleError(response);
  }

  /// GET /v1/releases/latest
  ///
  /// [flavor] selects which app's release to return (full, sda, dc, cdc, team).
  /// Omitted = the original all-in-one app.
  Future<AppReleaseModel> getLatestRelease({
    String? currentVersion,
    String? flavor,
  }) async {
    final params = <String, String>{
      'current_version': ?currentVersion,
      if (flavor != null && flavor.isNotEmpty) 'flavor': flavor,
    };
    final uri = Uri.parse(
      '$baseUrl/v1/releases/latest',
    ).replace(queryParameters: params.isEmpty ? null : params);
    final response = await _client.get(
      uri,
      headers: _headers(authenticated: false),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return AppReleaseModel.fromJson(json);
    }

    _handleError(response);
  }

  /// GET /v1/lookups
  Future<List<LookupValueModel>> getLookups({String? since}) async {
    final params = <String, String>{};
    if (since != null) params['since'] = since;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/lookups${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final list = jsonDecode(response.body) as List<dynamic>;
      return list
          .map((e) => LookupValueModel.fromJson(e as Map<String, dynamic>))
          .toList();
    }

    _handleError(response);
  }

  /// GET /v1/sync/area?cursor=&limit=
  Future<AreaDownloadResponse> downloadArea({
    String? cursor,
    int limit = 500,
  }) async {
    final params = <String, String>{'limit': limit.toString()};
    if (cursor != null) params['cursor'] = cursor;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse('$baseUrl/v1/sync/area?$query');

    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return AreaDownloadResponse.fromJson(json);
    }

    _handleError(response);
  }

  /// GET /v1/sync/area?cursor= (Raw Map accessor)
  Future<Map<String, dynamic>> getAreaSync({String? cursor}) async {
    final queryParams = cursor != null ? '?cursor=$cursor' : '';
    final uri = Uri.parse('$baseUrl/v1/sync/area$queryParams');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }

    _handleError(response);
  }

  /// Deterministic 64-bit content fingerprint (two FNV-1a 32-bit passes), as 16 hex digits.
  /// Not cryptographic: it only has to be identical for an identical request body.
  static String _contentKey(String text) {
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193 ^ 0x9e3779b9;
    for (final byte in utf8.encode(text)) {
      h1 = ((h1 ^ byte) * 0x01000193) & 0xffffffff;
      h2 = ((h2 ^ byte) * 0x85ebca6b) & 0xffffffff;
    }
    String hex(int v) => v.toRadixString(16).padLeft(8, '0');
    return '${hex(h1)}${hex(h2)}${text.length.toRadixString(16)}';
  }

  /// POST /v1/sync/push
  Future<SyncPushResponse> pushSync(SyncPushRequest req) async {
    final uri = Uri.parse('$baseUrl/v1/sync/push');
    final body = jsonEncode(req.toJson());
    // The same batch always gets the same key, so if the response is lost and the batch
    // is sent again the server replays its original answer instead of processing it twice.
    final idempotencyKey = 'push-${_contentKey(body)}';
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: {
          ..._headers(authenticated: true),
          'Idempotency-Key': idempotencyKey,
        },
        body: body,
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return SyncPushResponse.fromJson(json);
    }

    _handleError(response);
  }

  /// POST /v1/visits. Safe to retry: the server stores each visit id once.
  Future<List<Map<String, dynamic>>> getActiveForms() async {
    final uri = Uri.parse('$baseUrl/v1/forms/active');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );
    if (response.statusCode != 200) {
      throw Exception('Forms request failed: ${response.statusCode}');
    }
    final json = jsonDecode(response.body) as Map<String, dynamic>;
    return (json['versions'] as List).cast<Map<String, dynamic>>();
  }

  /// Saved extra answers of one record as {form, answers}, or null.
  Future<Map<String, dynamic>?> getFormAnswers(String target, String id) async {
    final uri = Uri.parse('$baseUrl/v1/forms/answers/$target/$id');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );
    if (response.statusCode != 200) {
      throw Exception('Answers request failed: ${response.statusCode}');
    }
    final json = jsonDecode(response.body) as Map<String, dynamic>;
    return json['saved'] as Map<String, dynamic>?;
  }

  /// Saved answers of up to 100 clients as {subjectId, form, answers}.
  Future<List<Map<String, dynamic>>> lookupFormAnswers(
    List<String> clientIds,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/forms/answers/lookup');
    final body = jsonEncode({'clientIds': clientIds});
    final response = await _sendWithAuthRetry(
      () =>
          _client.post(uri, headers: _headers(authenticated: true), body: body),
    );
    if (response.statusCode != 200) {
      throw Exception('Answers lookup failed: ${response.statusCode}');
    }
    final json = jsonDecode(response.body) as Map<String, dynamic>;
    return (json['items'] as List).cast<Map<String, dynamic>>();
  }

  Future<List<Map<String, dynamic>>> saveFormAnswers(
    List<Map<String, Object?>> items,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/forms/answers');
    final body = jsonEncode({'items': items});
    final response = await _sendWithAuthRetry(
      () =>
          _client.put(uri, headers: _headers(authenticated: true), body: body),
    );
    if (response.statusCode != 200) {
      throw Exception('Answer upload failed: ${response.statusCode}');
    }
    final json = jsonDecode(response.body) as Map<String, dynamic>;
    return (json['results'] as List).cast<Map<String, dynamic>>();
  }

  /// Raw JSON list of the corrections addressed to the signed-in user's area.
  Future<String> fetchAnnouncements() async {
    final uri = Uri.parse('$baseUrl/v1/announcements');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );
    if (response.statusCode != 200) {
      throw Exception('Announcements failed: ${response.statusCode}');
    }
    return utf8.decode(response.bodyBytes);
  }

  Future<void> markAnnouncementRead(String id) async {
    final uri = Uri.parse('$baseUrl/v1/announcements/$id/read');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );
    if (response.statusCode >= 300) {
      throw Exception('Read receipt failed: ${response.statusCode}');
    }
  }

  Future<List<Map<String, dynamic>>> recordVisits(
    List<Map<String, Object?>> visits,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/visits');
    final body = jsonEncode({'visits': visits});
    final response = await _sendWithAuthRetry(
      () =>
          _client.post(uri, headers: _headers(authenticated: true), body: body),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final json = jsonDecode(response.body) as Map<String, dynamic>;
      return (json['results'] as List).cast<Map<String, dynamic>>();
    }

    _handleError(response);
  }

  /// GET /v1/visits?after= : the latest visit of each house in the caller's area.
  Future<Map<String, dynamic>> getLatestVisits({String? after}) async {
    final uri = Uri.parse(
      '$baseUrl/v1/visits',
    ).replace(queryParameters: after == null ? null : {'after': after});
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }

    _handleError(response);
  }

  /// GET /v1/sync/changes?since=&cursor=&limit=
  Future<Map<String, dynamic>> getChanges({
    String? since,
    String? cursor,
    int? limit,
  }) async {
    final params = <String, String>{};
    if (since != null && since.isNotEmpty) {
      params['since'] = since;
    }
    if (cursor != null && cursor.isNotEmpty) {
      params['cursor'] = cursor;
    }
    if (limit != null && limit > 0) {
      params['limit'] = limit.toString();
    }

    final query = params.isNotEmpty
        ? '?${params.entries.map((e) => '${e.key}=${Uri.encodeComponent(e.value)}').join('&')}'
        : '';
    final uri = Uri.parse('$baseUrl/v1/sync/changes$query');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }

    _handleError(response);
  }

  // --- LEVEL 4 / MILESTONE 4 ENDPOINTS ---

  /// POST /v1/houses - Typed house entry (M4.1 / M4.4)
  Future<Map<String, dynamic>> createHousehold(
    Map<String, dynamic> data,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/houses');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/houses - List households with scope and filters
  Future<Map<String, dynamic>> getHouseholds({
    String? gnId,
    String? teamId,
    bool? unassignedOnly,
    String? search,
    int? limit,
    String? cursor,
  }) async {
    final params = <String, String>{};
    if (gnId != null) params['gnId'] = gnId;
    if (teamId != null) params['teamId'] = teamId;
    if (unassignedOnly != null) {
      params['unassignedOnly'] = unassignedOnly.toString();
    }
    if (search != null) params['search'] = search;
    if (limit != null) params['limit'] = limit.toString();
    if (cursor != null) params['cursor'] = cursor;

    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/houses${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/houses/:id
  Future<Map<String, dynamic>> getHousehold(String id) async {
    final uri = Uri.parse('$baseUrl/v1/houses/$id');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/houses/:id
  Future<Map<String, dynamic>> updateHousehold(
    String id,
    Map<String, dynamic> data,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/houses/$id');
    final response = await _sendWithAuthRetry(
      () => _client.patch(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/houses/:id/finish - Mark household visit as completed
  Future<Map<String, dynamic>> finishHousehold(
    String id, {
    int? ageSeconds,
  }) async {
    final query = ageSeconds == null ? '' : '?ageSeconds=$ageSeconds';
    final uri = Uri.parse('$baseUrl/v1/houses/$id/finish$query');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/houses/:id/reopen - Reopen completed household visit
  /// [ageSeconds] is how long ago the user asked, so the server can ignore a
  /// reopen that is older than the house's latest finish.
  Future<Map<String, dynamic>> reopenHousehold(
    String id, {
    int? ageSeconds,
  }) async {
    final query = ageSeconds == null ? '' : '?ageSeconds=$ageSeconds';
    final uri = Uri.parse('$baseUrl/v1/houses/$id/reopen$query');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// DELETE /v1/houses/:id
  Future<Map<String, dynamic>> deleteHousehold(
    String id, {
    String? reason,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/houses/$id');
    final response = await _sendWithAuthRetry(
      () => _client.delete(
        uri,
        headers: _headers(authenticated: true),
        body: reason != null ? jsonEncode({'reason': reason}) : null,
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/teams/:id/houses - Assign batch of houses to team (M4.2)
  Future<Map<String, dynamic>> assignHousesToTeam(
    String teamId,
    List<String> houseIds,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/teams/$teamId/houses');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({'houseIds': houseIds}),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// DELETE /v1/teams/:id/houses/:houseId - Unassign house from team (M4.2)
  Future<Map<String, dynamic>> unassignHouseFromTeam(
    String teamId,
    String houseId,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/teams/$teamId/houses/$houseId');
    final response = await _sendWithAuthRetry(
      () => _client.delete(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/areas/gn/:id - Get GN division setup details (M4.4)
  Future<Map<String, dynamic>> getGnDivision(String gnId) async {
    final uri = Uri.parse('$baseUrl/v1/areas/gn/$gnId');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/areas/gn/:id - Update GN division setup details (M4.4)
  Future<Map<String, dynamic>> updateGnDivision(
    String gnId,
    Map<String, dynamic> data,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/areas/gn/$gnId');
    final response = await _sendWithAuthRetry(
      () => _client.patch(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/accounts - Create single team member (M4.3)
  Future<Map<String, dynamic>> createAccount(Map<String, dynamic> data) async {
    final uri = Uri.parse('$baseUrl/v1/accounts');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/accounts/bulk - Create bulk team members (M4.3 / M5.2)
  Future<Map<String, dynamic>> createBulkAccounts(
    Map<String, dynamic> data,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/bulk');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/accounts - List team members (M5.2 / M5.5 keyset paged)
  Future<Map<String, dynamic>> getAccounts({
    String? teamId,
    String? gnId,
    String? role,
    String? search,
    int? limit,
    String? cursor,
  }) async {
    final params = <String, String>{};
    if (teamId != null) params['teamId'] = teamId;
    if (gnId != null) params['gnId'] = gnId;
    if (role != null) params['role'] = role;
    if (search != null) params['search'] = search;
    if (limit != null) params['limit'] = limit.toString();
    if (cursor != null) params['cursor'] = cursor;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/accounts${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/accounts/:id/deactivate - Deactivate an account
  Future<void> deactivateAccount(String targetId) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/$targetId/deactivate');
    final response = await _sendWithAuthRetry(
      () => _client.patch(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }
    _handleError(response);
  }

  /// GET /v1/clients - List team records (M4.4)
  Future<Map<String, dynamic>> getClients({
    String? teamId,
    String? gnId,
    String? householdId,
    String? search,
    int? limit,
    String? cursor,
  }) async {
    final params = <String, String>{};
    if (teamId != null) params['teamId'] = teamId;
    if (gnId != null) params['gnId'] = gnId;
    if (householdId != null) params['householdId'] = householdId;
    if (search != null) params['search'] = search;
    if (limit != null) params['limit'] = limit.toString();
    if (cursor != null) params['cursor'] = cursor;

    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/clients${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/clients/:id - Correct client record with audit trail (Decision C2 / C13)
  Future<Map<String, dynamic>> updateClient(
    String id,
    Map<String, dynamic> data,
  ) async {
    final uri = Uri.parse('$baseUrl/v1/clients/$id');
    final response = await _sendWithAuthRetry(
      () => _client.patch(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/clients - Direct data entry online (M5.8)
  Future<Map<String, dynamic>> createClient(Map<String, dynamic> data) async {
    final uri = Uri.parse('$baseUrl/v1/clients');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/accounts/:id/reactivate - Reactivate an account (M5.2)
  Future<void> reactivateAccount(String targetId) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/$targetId/reactivate');
    final response = await _sendWithAuthRetry(
      () => _client.patch(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return;
    }
    _handleError(response);
  }

  /// POST /v1/accounts/:id/reset-password - Reset password (M5.2)
  Future<Map<String, dynamic>> resetAccountPassword(String targetId) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/$targetId/reset-password');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/accounts/:id/reissue-password - Reissue password (M5.2)
  Future<Map<String, dynamic>> reissueAccountPassword(String targetId) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/$targetId/reissue-password');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/accounts/batches/:id/reissue - Reissue whole batch (M5.2)
  Future<Map<String, dynamic>> reissueBatch(String batchId) async {
    final uri = Uri.parse('$baseUrl/v1/accounts/batches/$batchId/reissue');
    final response = await _sendWithAuthRetry(
      () => _client.post(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/areas/districts - List all 25 districts (M5.3)
  Future<List<dynamic>> getDistricts() async {
    final uri = Uri.parse('$baseUrl/v1/areas/districts');
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as List<dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/areas/ds - List DS divisions (M5.3)
  Future<List<dynamic>> getDsDivisions({String? districtId}) async {
    final params = <String, String>{};
    if (districtId != null) params['districtId'] = districtId;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/areas/ds${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is List) return decoded;
      if (decoded is Map && decoded['items'] is List) {
        return decoded['items'] as List<dynamic>;
      }
      return [];
    }
    _handleError(response);
  }

  /// GET /v1/areas/gn - List GN divisions (M5.3)
  Future<List<dynamic>> getGnDivisions({String? dsId}) async {
    final params = <String, String>{};
    if (dsId != null) params['dsId'] = dsId;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/areas/gn${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is List) return decoded;
      if (decoded is Map && decoded['items'] is List) {
        return decoded['items'] as List<dynamic>;
      }
      return [];
    }
    _handleError(response);
  }

  /// GET /v1/areas/teams - List teams (M5.3)
  Future<List<dynamic>> getTeams({String? gnId}) async {
    final params = <String, String>{};
    if (gnId != null) params['gnId'] = gnId;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/areas/teams${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is List) return decoded;
      if (decoded is Map && decoded['items'] is List) {
        return decoded['items'] as List<dynamic>;
      }
      return [];
    }
    _handleError(response);
  }

  /// POST /v1/areas/teams - Create a team (M5.3)
  Future<Map<String, dynamic>> createTeam(Map<String, dynamic> data) async {
    final uri = Uri.parse('$baseUrl/v1/areas/teams');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(data),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// PATCH /v1/areas/teams/:id - Update team member limit or leader (M5.3)
  Future<Map<String, dynamic>> updateTeam(
    String teamId, {
    int? maxMembers,
    String? leaderId,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/areas/teams/$teamId');
    final payload = <String, dynamic>{};
    if (maxMembers != null) payload['maxMembers'] = maxMembers;
    if (leaderId != null) payload['leaderId'] = leaderId;

    final response = await _sendWithAuthRetry(
      () => _client.patch(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(payload),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/areas/import-csv - Import pilot area CSV (M5.3)
  Future<Map<String, dynamic>> importPilotAreaCsv(
    String csvContent, {
    bool dryRun = false,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/areas/import-csv');
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode({'csvContent': csvContent, 'dryRun': dryRun}),
      ),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/stats/progress - Get progress summary & area breakdown (M5.6 & M5.7)
  Future<Map<String, dynamic>> getProgressStats({
    String? areaType,
    String? areaId,
  }) async {
    final params = <String, String>{};
    if (areaType != null) params['areaType'] = areaType;
    if (areaId != null) params['areaId'] = areaId;
    final query = Uri(queryParameters: params).query;
    final uri = Uri.parse(
      '$baseUrl/v1/stats/progress${query.isNotEmpty ? '?$query' : ''}',
    );
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// GET /v1/duplicates - List flagged duplicate candidate pairs (M6.4)
  Future<Map<String, dynamic>> getDuplicates({
    String status = 'open',
    String? classification,
    int? minScore,
    String? cursor,
    int limit = 20,
  }) async {
    final query = <String, String>{
      'status': status,
      'limit': limit.toString(),
      if (classification != null && classification != 'all')
        'classification': classification,
      if (minScore != null) 'minScore': minScore.toString(),
      if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
    };
    final uri = Uri.parse(
      '$baseUrl/v1/duplicates',
    ).replace(queryParameters: query);
    final response = await _sendWithAuthRetry(
      () => _client.get(uri, headers: _headers(authenticated: true)),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/duplicates/:id/confirm - Confirm a duplicate pair (M6.4)
  Future<Map<String, dynamic>> confirmDuplicate(
    String id, {
    String? canonicalClientId,
    String? reason,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/duplicates/$id/confirm');
    final body = <String, dynamic>{
      if (canonicalClientId != null && canonicalClientId.isNotEmpty)
        'canonicalClientId': canonicalClientId,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    };
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(body),
      ),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }

  /// POST /v1/duplicates/:id/dismiss - Dismiss a false-positive pair (M6.4)
  Future<Map<String, dynamic>> dismissDuplicate(
    String id, {
    String? reason,
  }) async {
    final uri = Uri.parse('$baseUrl/v1/duplicates/$id/dismiss');
    final body = <String, dynamic>{
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    };
    final response = await _sendWithAuthRetry(
      () => _client.post(
        uri,
        headers: _headers(authenticated: true),
        body: jsonEncode(body),
      ),
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    _handleError(response);
  }
}

/// Fails a request whose connection stalls, the same way as a lost network.
class _TimeoutClient extends http.BaseClient {
  _TimeoutClient(this._inner);

  final http.Client _inner;
  static const _limit = Duration(seconds: 60);

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    http.ClientException timedOut() =>
        http.ClientException('Request timed out', request.url);
    final res = await _inner
        .send(request)
        .timeout(_limit, onTimeout: () => throw timedOut());
    return http.StreamedResponse(
      res.stream.timeout(
        _limit,
        onTimeout: (sink) {
          sink.addError(timedOut());
          sink.close();
        },
      ),
      res.statusCode,
      contentLength: res.contentLength,
      request: res.request,
      headers: res.headers,
      isRedirect: res.isRedirect,
      persistentConnection: res.persistentConnection,
      reasonPhrase: res.reasonPhrase,
    );
  }

  @override
  void close() => _inner.close();
}
