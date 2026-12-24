import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/providers/auth_provider.dart';

// Test double for SecureStorageService using in-memory map
class FakeSecureStorageService extends SecureStorageService {
  final Map<String, String> _data = {};

  @override
  Future<String?> getLastServerContact() async =>
      _data['grs_last_server_contact'];

  @override
  Future<void> saveLastServerContact(String v) async =>
      _data['grs_last_server_contact'] = v;

  @override
  Future<String?> getInstallId() async => _data['grs_install_id'];

  @override
  Future<void> saveInstallId(String id) async => _data['grs_install_id'] = id;

  @override
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    _data['grs_access_token'] = accessToken;
    _data['grs_refresh_token'] = refreshToken;
  }

  @override
  Future<String?> getAccessToken() async => _data['grs_access_token'];

  @override
  Future<String?> getRefreshToken() async => _data['grs_refresh_token'];

  @override
  Future<void> saveActiveProfile(ProfileModel profile) async {
    _data['grs_active_profile'] = jsonEncode(profile.toJson());
  }

  @override
  Future<ProfileModel?> getActiveProfile() async {
    final str = _data['grs_active_profile'];
    if (str == null) return null;
    return ProfileModel.fromJson(jsonDecode(str) as Map<String, dynamic>);
  }

  @override
  Future<void> clearTokens() async {
    _data.remove('grs_access_token');
    _data.remove('grs_refresh_token');
  }

  @override
  Future<void> clearActiveProfile() async {
    _data.remove('grs_active_profile');
  }

  @override
  Future<String?> getLastUserId() async => _data['grs_last_user_id'];

  @override
  Future<void> saveLastUserId(String userId) async {
    _data['grs_last_user_id'] = userId;
  }
}

void main() {
  group('Session Handling & Cold Start Tests (M2.6)', () {
    const activeProfile = ProfileModel(
      id: 'agent-001',
      userCode: 'GRS0123456789',
      role: 'team_member',
      fullName: 'Sunil Silva',
      preferredLanguage: 'si',
      teamId: 'team-01',
      isActive: true,
      mustChangePassword: false,
    );

    test(
      'Airplane-mode cold start opens the app with local profile (M2.6 Done When)',
      () async {
        // Network throws SocketException / offline simulation
        final mockClient = MockClient((request) async {
          throw http.ClientException('Network unreachable (Airplane Mode)');
        });

        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockClient,
        );
        final fakeStorage = FakeSecureStorageService();

        // Pre-condition: User previously logged in and profile saved
        await fakeStorage.saveActiveProfile(activeProfile);
        await fakeStorage.saveTokens(
          accessToken: 'expired-access-token',
          refreshToken: 'valid-refresh-token',
        );

        final notifier = AuthNotifier(
          apiClient: apiClient,
          storage: fakeStorage,
        );

        // Perform cold start
        await notifier.checkColdStart();

        // Non-negotiable Invariant 1 & M2.6: App MUST open to authenticated home screen in offline mode
        expect(notifier.state.status, equals(AuthStatus.authenticated));
        expect(notifier.state.isOffline, isTrue);
        expect(notifier.state.profile?.userCode, equals('GRS0123456789'));
        expect(notifier.state.profile?.fullName, equals('Sunil Silva'));
      },
    );

    test(
      'HTTP 426 triggers version gate screen and blocks usage (Invariant 8.2 #10)',
      () async {
        final mockClient = MockClient((request) async {
          return http.Response(
            jsonEncode({
              'code': 'UPGRADE_REQUIRED',
              'message_key': 'error_upgrade_required',
              'details': {'min_version': '1.3.0'},
            }),
            426,
            headers: {'content-type': 'application/json'},
          );
        });

        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockClient,
        );
        final fakeStorage = FakeSecureStorageService();
        await fakeStorage.saveActiveProfile(activeProfile);
        await fakeStorage.saveTokens(
          accessToken: 'some-token',
          refreshToken: 'some-refresh-token',
        );

        final notifier = AuthNotifier(
          apiClient: apiClient,
          storage: fakeStorage,
        );
        await notifier.checkColdStart();

        expect(notifier.state.status, equals(AuthStatus.versionGate));
        expect(notifier.state.minVersionRequired, equals('1.3.0'));
      },
    );

    test(
      'Deactivated profile triggers deactivation guard screen (Invariant 8.2 #11)',
      () async {
        const deactivatedProfile = ProfileModel(
          id: 'agent-001',
          userCode: 'GRS0123456789',
          role: 'team_member',
          fullName: 'Sunil Silva',
          preferredLanguage: 'si',
          isActive: false, // Inactive
          mustChangePassword: false,
        );

        final mockClient = MockClient(
          (request) async => http.Response('{}', 200),
        );
        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockClient,
        );
        final fakeStorage = FakeSecureStorageService();
        await fakeStorage.saveActiveProfile(deactivatedProfile);

        final notifier = AuthNotifier(
          apiClient: apiClient,
          storage: fakeStorage,
        );
        await notifier.checkColdStart();

        expect(notifier.state.status, equals(AuthStatus.deactivated));
      },
    );

    test(
      'Session handles expired access token by automatically refreshing and retrying (M2.6 Done When)',
      () async {
        int requestCount = 0;
        final fakeStorage = FakeSecureStorageService();
        await fakeStorage.saveTokens(
          accessToken: 'expired-access-token',
          refreshToken: 'valid-refresh-token',
        );

        final mockHttpClient = MockClient((request) async {
          if (request.url.path == '/v1/auth/refresh') {
            return http.Response(
              jsonEncode({
                'accessToken': 'fresh-new-access-token',
                'refreshToken': 'fresh-new-refresh-token',
                'profile': activeProfile.toJson(),
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          }

          if (request.url.path == '/v1/sync/area') {
            requestCount++;
            if (request.headers['authorization'] ==
                'Bearer expired-access-token') {
              // First attempt with expired token fails with HTTP 401
              return http.Response(
                jsonEncode({
                  'code': 'TOKEN_EXPIRED',
                  'message_key': 'error.token_expired',
                }),
                401,
                headers: {'content-type': 'application/json'},
              );
            } else if (request.headers['authorization'] ==
                'Bearer fresh-new-access-token') {
              // Retried attempt with refreshed token succeeds
              return http.Response(
                jsonEncode({
                  'items': [],
                  'nextCursor': null,
                  'hasMore': false,
                  'total': 0,
                }),
                200,
                headers: {'content-type': 'application/json'},
              );
            }
          }
          return http.Response('Not Found', 404);
        });

        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockHttpClient,
          onTokenRefreshed: (newAccess, newRefresh) async {
            await fakeStorage.saveTokens(
              accessToken: newAccess,
              refreshToken: newRefresh,
            );
          },
        );
        apiClient.setTokens(
          accessToken: await fakeStorage.getAccessToken(),
          refreshToken: await fakeStorage.getRefreshToken(),
        );

        // Make an authenticated call with the expired token
        final result = await apiClient.downloadArea();

        // Verify request was retried and succeeded
        expect(result.items, isEmpty);
        expect(requestCount, equals(2)); // Attempt 1 (401) + Attempt 2 (200)

        // Verify storage received the updated tokens
        expect(
          await fakeStorage.getAccessToken(),
          equals('fresh-new-access-token'),
        );
        expect(
          await fakeStorage.getRefreshToken(),
          equals('fresh-new-refresh-token'),
        );
      },
    );

    test(
      'Blocks web-only role (cg) on cold start and clears cached session',
      () async {
        const sdoProfile = ProfileModel(
          id: 'sdo-001',
          userCode: 'GRS0000000300',
          role: 'cg',
          fullName: 'Nimal Perera',
          preferredLanguage: 'en',
          isActive: true,
          mustChangePassword: false,
        );

        final mockClient = MockClient(
          (request) async => http.Response('{}', 200),
        );
        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockClient,
        );
        final fakeStorage = FakeSecureStorageService();
        await fakeStorage.saveActiveProfile(sdoProfile);
        await fakeStorage.saveTokens(
          accessToken: 'stale-sdo-token',
          refreshToken: 'stale-sdo-refresh',
        );

        final notifier = AuthNotifier(
          apiClient: apiClient,
          storage: fakeStorage,
        );
        await notifier.checkColdStart();

        expect(notifier.state.status, equals(AuthStatus.unauthenticated));
        expect(
          notifier.state.errorMessage,
          equals('This role is web-only and does not have mobile app access.'),
        );
        expect(await fakeStorage.getAccessToken(), isNull);
        expect(await fakeStorage.getActiveProfile(), isNull);
      },
    );

    test(
      'Blocks web-only role (cg / super_admin) on login both for 403 MOBILE_ACCESS_RESTRICTED and role guard',
      () async {
        final mockForbiddenClient = MockClient((request) async {
          if (request.url.path == '/v1/auth/login') {
            return http.Response(
              jsonEncode({
                'code': 'MOBILE_ACCESS_RESTRICTED',
                'message_key': 'errors_auth_mobile_restricted',
                'message': 'Web-only role',
              }),
              403,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response('Not found', 404);
        });

        final apiClient1 = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockForbiddenClient,
        );
        final fakeStorage = FakeSecureStorageService();
        final notifier1 = AuthNotifier(
          apiClient: apiClient1,
          storage: fakeStorage,
        );
        await notifier1.login('GRS0000000300', 'Password@123');

        expect(notifier1.state.status, equals(AuthStatus.unauthenticated));
        expect(
          notifier1.state.errorMessage,
          equals('This role is web-only and does not have mobile app access.'),
        );

        // Even if server returned 200 with a web-only role, mobile client rejects it cleanly
        final mockRoleClient = MockClient((request) async {
          if (request.url.path == '/v1/auth/login') {
            return http.Response(
              jsonEncode({
                'mustChangePassword': false,
                'accessToken': 'jwt-sdo',
                'refreshToken': 'rt-sdo',
                'profile': {
                  'id': 'sdo-001',
                  'userCode': 'GRS0000000300',
                  'role': 'cg',
                  'fullName': 'SDO User',
                  'preferredLanguage': 'en',
                  'isActive': true,
                  'mustChangePassword': false,
                },
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response('Not found', 404);
        });
        final apiClient2 = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockRoleClient,
        );
        final notifier2 = AuthNotifier(
          apiClient: apiClient2,
          storage: fakeStorage,
        );
        await notifier2.login('GRS0000000300', 'Password@123');

        expect(notifier2.state.status, equals(AuthStatus.unauthenticated));
        expect(
          notifier2.state.errorMessage,
          equals('This role is web-only and does not have mobile app access.'),
        );
        expect(await fakeStorage.getAccessToken(), isNull);

        // Also ensure dc (Level 2 DC Officer) is rejected by mobile role guard
        final mockDcClient = MockClient((request) async {
          if (request.url.path == '/v1/auth/login') {
            return http.Response(
              jsonEncode({
                'mustChangePassword': false,
                'accessToken': 'jwt-dc',
                'refreshToken': 'rt-dc',
                'profile': {
                  'id': 'dc-001',
                  'userCode': 'GRS0000000200',
                  'role': 'admin',
                  'fullName': 'DC Officer',
                  'preferredLanguage': 'en',
                  'isActive': true,
                  'mustChangePassword': false,
                },
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response('Not found', 404);
        });
        final apiClient3 = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockDcClient,
        );
        final notifier3 = AuthNotifier(
          apiClient: apiClient3,
          storage: fakeStorage,
        );
        await notifier3.login('GRS0000000200', 'Password@123');

        expect(notifier3.state.status, equals(AuthStatus.unauthenticated));
        expect(
          notifier3.state.errorMessage,
          equals('This role is web-only and does not have mobile app access.'),
        );
        expect(await fakeStorage.getAccessToken(), isNull);
      },
    );

    group('Mobile sessions never time out; they end only for real reasons', () {
      Future<(AuthNotifier, FakeSecureStorageService)> coldStartWith(
        MockClient mockClient, {
        bool withTokens = true,
      }) async {
        final apiClient = GrsApiClient(
          baseUrl: 'http://localhost:3000',
          client: mockClient,
        );
        final fakeStorage = FakeSecureStorageService();
        await fakeStorage.saveActiveProfile(activeProfile);
        if (withTokens) {
          await fakeStorage.saveTokens(
            accessToken: 'old-access',
            refreshToken: 'old-refresh',
          );
        }
        final notifier = AuthNotifier(
          apiClient: apiClient,
          storage: fakeStorage,
        );
        await notifier.checkColdStart();
        return (notifier, fakeStorage);
      }

      test(
        'server rejects refresh token (logged out / user deleted / revoked) -> session ends, sign-in shown',
        () async {
          final (notifier, storage) = await coldStartWith(
            MockClient(
              (request) async => http.Response(
                jsonEncode({
                  'code': 'AUTH_INVALID',
                  'message_key': 'errors.auth.invalid_refresh_token',
                }),
                401,
                headers: {'content-type': 'application/json'},
              ),
            ),
          );

          expect(notifier.state.status, equals(AuthStatus.unauthenticated));
          expect(notifier.state.errorMessage, equals('sessionEnded'));
          expect(await storage.getAccessToken(), isNull);
          expect(await storage.getRefreshToken(), isNull);
          expect(await storage.getActiveProfile(), isNull);
        },
      );

      test(
        'server error (5xx) or network failure NEVER signs the user out',
        () async {
          final (notifier, storage) = await coldStartWith(
            MockClient((request) async => http.Response('Bad gateway', 502)),
          );

          expect(notifier.state.status, equals(AuthStatus.authenticated));
          expect(notifier.state.isOffline, isTrue);
          expect(await storage.getRefreshToken(), equals('old-refresh'));
        },
      );

      test(
        'profile left behind without any tokens (reinstall leftovers) -> fresh sign-in, not a dead offline state',
        () async {
          final (notifier, storage) = await coldStartWith(
            MockClient((request) async => http.Response('{}', 200)),
            withTokens: false,
          );

          expect(notifier.state.status, equals(AuthStatus.unauthenticated));
          expect(notifier.state.errorMessage, equals('sessionEnded'));
          expect(await storage.getActiveProfile(), isNull);
        },
      );

      test(
        'mid-session refresh rejection ends the session via onSessionInvalidated',
        () async {
          final fakeStorage = FakeSecureStorageService();
          await fakeStorage.saveActiveProfile(activeProfile);
          await fakeStorage.saveTokens(
            accessToken: 'expired-access',
            refreshToken: 'revoked-refresh',
          );

          late final AuthNotifier notifier;
          final apiClient = GrsApiClient(
            baseUrl: 'http://localhost:3000',
            client: MockClient((request) async {
              return http.Response(
                jsonEncode({
                  'code': 'AUTH_INVALID',
                  'message_key': 'errors.auth.token_reuse_detected',
                }),
                401,
                headers: {'content-type': 'application/json'},
              );
            }),
            onSessionInvalidated: (error) =>
                notifier.handleSessionInvalidated(error),
          );
          apiClient.setTokens(
            accessToken: 'expired-access',
            refreshToken: 'revoked-refresh',
          );
          notifier = AuthNotifier(
            apiClient: apiClient,
            storage: fakeStorage,
            initialState: const AuthState(
              status: AuthStatus.authenticated,
              profile: activeProfile,
            ),
          );

          await expectLater(
            apiClient.refreshSession(),
            throwsA(isA<GrsApiException>()),
          );

          expect(notifier.state.status, equals(AuthStatus.unauthenticated));
          expect(await fakeStorage.getRefreshToken(), isNull);
          expect(apiClient.refreshToken, isNull);
        },
      );

      test(
        'a network failure during mid-session refresh does NOT invalidate the session',
        () async {
          var invalidated = false;
          final apiClient = GrsApiClient(
            baseUrl: 'http://localhost:3000',
            client: MockClient((request) async {
              throw http.ClientException('Network unreachable');
            }),
            onSessionInvalidated: (error) async => invalidated = true,
          );
          apiClient.setTokens(accessToken: 'a', refreshToken: 'r');

          await expectLater(apiClient.refreshSession(), throwsA(anything));
          expect(invalidated, isFalse);
          expect(apiClient.refreshToken, equals('r'));
        },
      );

      test(
        'refresh always uses the newest persisted token (background sync may have rotated it)',
        () async {
          String? sentToken;
          final apiClient = GrsApiClient(
            baseUrl: 'http://localhost:3000',
            client: MockClient((request) async {
              sentToken =
                  (jsonDecode(request.body)
                          as Map<String, dynamic>)['refreshToken']
                      as String?;
              return http.Response(
                jsonEncode({
                  'accessToken': 'new-access',
                  'refreshToken': 'new-refresh',
                  'profile': activeProfile.toJson(),
                }),
                200,
                headers: {'content-type': 'application/json'},
              );
            }),
            readStoredRefreshToken: () async => 'rotated-by-background',
          );
          apiClient.setTokens(
            accessToken: 'a',
            refreshToken: 'stale-in-memory',
          );

          await apiClient.refreshSession();

          expect(sentToken, equals('rotated-by-background'));
          expect(apiClient.refreshToken, equals('new-refresh'));
        },
      );

      test(
        'failing token persistence is retried and never aborts a refresh the server already rotated',
        () async {
          var writes = 0;
          final apiClient = GrsApiClient(
            baseUrl: 'http://localhost:3000',
            client: MockClient(
              (request) async => http.Response(
                jsonEncode({
                  'accessToken': 'new-access',
                  'refreshToken': 'new-refresh',
                  'profile': activeProfile.toJson(),
                }),
                200,
                headers: {'content-type': 'application/json'},
              ),
            ),
            onTokenRefreshed: (a, r) async {
              writes++;
              if (writes < 3) throw Exception('keystore busy');
            },
          );
          apiClient.setTokens(accessToken: 'a', refreshToken: 'r');

          final res = await apiClient.refreshSession();

          expect(res.refreshToken, equals('new-refresh'));
          expect(writes, equals(3));
        },
      );
    });
  });
}
