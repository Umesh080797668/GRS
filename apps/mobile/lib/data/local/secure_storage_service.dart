import 'dart:convert';
import 'dart:math';
import 'package:flutter/material.dart' show ThemeMode;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:grs_core/grs_core.dart';

/// Service managing hardware-backed encryption keys and sensitive session tokens
/// via Android Keystore / iOS Keychain.
class SecureStorageService {
  final FlutterSecureStorage _storage;

  static const String _keyDbCipher = 'grs_db_cipher_key_v1';
  static const String _keyAccessToken = 'grs_access_token';
  static const String _keyRefreshToken = 'grs_refresh_token';
  static const String _keyActiveProfile = 'grs_active_profile';
  static const String _keyAppLock = 'grs_app_lock_v1';
  static const String _keyPreferredLanguage = 'grs_pref_lang';
  static const String _keyApiBaseUrl = 'grs_api_base_url';
  static const String _keyThemeMode = 'grs_theme_mode';
  static const String _keyLastUserId = 'grs_last_user_id';
  static const String _keyInstallId = 'grs_install_id';
  static const String _keyLastIntegrityReport = 'grs_last_integrity_report';
  static const String _keyLastServerContact = 'grs_last_server_contact';

  SecureStorageService({FlutterSecureStorage? storage})
    : _storage = storage ?? const FlutterSecureStorage();

  /// Retrieves the existing encryption key for a user without generating a new one.
  Future<String?> getDatabaseKey({String? userId}) async {
    final storageKey = userId != null && userId.isNotEmpty
        ? 'grs_db_cipher_key_$userId'
        : _keyDbCipher;
    return await _storage.read(key: storageKey);
  }

  Future<void> saveLastUserId(String userId) async {
    await _storage.write(key: _keyLastUserId, value: userId);
  }

  Future<String?> getLastUserId() async {
    return await _storage.read(key: _keyLastUserId);
  }

  /// Retrieves or generates a cryptographically random 32-byte hex encryption key, isolated per user.
  Future<String> getOrCreateDatabaseKey({String? userId}) async {
    final storageKey = userId != null && userId.isNotEmpty
        ? 'grs_db_cipher_key_$userId'
        : _keyDbCipher;
    final existing = await _storage.read(key: storageKey);
    if (existing != null && existing.length == 64) {
      return existing;
    }

    final random = Random.secure();
    final bytes = List<int>.generate(32, (_) => random.nextInt(256));
    final hexKey = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();

    await _storage.write(key: storageKey, value: hexKey);
    return hexKey;
  }

  Future<void> clearDatabaseKey({String? userId}) async {
    final storageKey = userId != null && userId.isNotEmpty
        ? 'grs_db_cipher_key_$userId'
        : _keyDbCipher;
    await _storage.delete(key: storageKey);
  }

  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    await _storage.write(key: _keyAccessToken, value: accessToken);
    await _storage.write(key: _keyRefreshToken, value: refreshToken);
  }

  Future<String?> getAccessToken() async =>
      await _storage.read(key: _keyAccessToken);
  Future<String?> getRefreshToken() async =>
      await _storage.read(key: _keyRefreshToken);

  Future<void> clearTokens() async {
    await _storage.delete(key: _keyAccessToken);
    await _storage.delete(key: _keyRefreshToken);
  }

  Future<void> saveActiveProfile(ProfileModel profile) async {
    final jsonStr = jsonEncode(profile.toJson());
    await _storage.write(key: _keyActiveProfile, value: jsonStr);
  }

  Future<ProfileModel?> getActiveProfile() async {
    final jsonStr = await _storage.read(key: _keyActiveProfile);
    if (jsonStr == null) return null;
    try {
      final map = jsonDecode(jsonStr) as Map<String, dynamic>;
      return ProfileModel.fromJson(map);
    } catch (_) {
      return null;
    }
  }

  Future<void> clearActiveProfile() async {
    await _storage.delete(key: _keyActiveProfile);
  }

  Future<void> savePreferredLanguage(String lang) async {
    await _storage.write(key: _keyPreferredLanguage, value: lang);
  }

  Future<String> getPreferredLanguage() async {
    final lang = await _storage.read(key: _keyPreferredLanguage);
    return (lang == 'si' || lang == 'ta' || lang == 'en') ? lang! : 'en';
  }

  Future<void> saveApiBaseUrl(String url) async {
    await _storage.write(key: _keyApiBaseUrl, value: url);
  }

  Future<String?> getApiBaseUrl() async {
    return await _storage.read(key: _keyApiBaseUrl);
  }

  Future<void> saveThemeMode(ThemeMode mode) async {
    await _storage.write(key: _keyThemeMode, value: mode.name);
  }

  Future<ThemeMode> getThemeMode() async {
    final val = await _storage.read(key: _keyThemeMode);
    return switch (val) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
  }

  // --- Installation identity & integrity-report throttle ---
  Future<String?> getInstallId() => _storage.read(key: _keyInstallId);

  Future<void> saveInstallId(String id) =>
      _storage.write(key: _keyInstallId, value: id);

  Future<String?> getLastServerContact() =>
      _storage.read(key: _keyLastServerContact);

  Future<void> saveLastServerContact(String isoTimestamp) =>
      _storage.write(key: _keyLastServerContact, value: isoTimestamp);

  Future<String?> getLastIntegrityReport() =>
      _storage.read(key: _keyLastIntegrityReport);

  Future<void> saveLastIntegrityReport(String isoTimestamp) =>
      _storage.write(key: _keyLastIntegrityReport, value: isoTimestamp);

  /// Wipes all sensitive keys on user switch (Invariant 8.2 #7)
  Future<void> wipeAll() async {
    await _storage.deleteAll();
  }

  // --- App PIN lock ---
  Future<String?> getAppLock() => _storage.read(key: _keyAppLock);

  Future<void> saveAppLock(String data) =>
      _storage.write(key: _keyAppLock, value: data);

  Future<void> deleteAppLock() => _storage.delete(key: _keyAppLock);
}
