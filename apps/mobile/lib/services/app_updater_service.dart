import 'dart:async';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:grs_core/grs_core.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import '../config/app_flavor.dart';
import '../config/env.dart';

/// Progress callback for APK download:
/// [progress] is between 0.0 and 1.0 (or -1.0 if contentLength unknown).
/// [received] is bytes downloaded so far.
/// [total] is total bytes from Content-Length header.
typedef DownloadProgressCallback =
    void Function(double progress, int received, int total);

class AppUpdaterService {
  static const MethodChannel _channel = MethodChannel('lk.gov.grs/updater');
  final GrsApiClient _apiClient;
  final http.Client _httpClient;
  final Future<Directory> Function()? _tempDirProvider;

  AppUpdaterService({
    required GrsApiClient apiClient,
    http.Client? httpClient,
    Future<Directory> Function()? tempDirProvider,
  }) : _apiClient = apiClient,
       _httpClient = httpClient ?? http.Client(),
       _tempDirProvider = tempDirProvider;

  /// Compares [latestVersion] against [currentVersion] semantically.
  static bool isUpdateAvailable(String latestVersion, String currentVersion) {
    try {
      List<int> parse(String v) {
        final clean = v
            .split('+')
            .first
            .split('-')
            .first
            .replaceAll(RegExp(r'[^0-9.]'), '');
        return clean.split('.').map((e) => int.tryParse(e) ?? 0).toList();
      }

      final latestParts = parse(latestVersion);
      final currentParts = parse(currentVersion);
      final maxLen = latestParts.length > currentParts.length
          ? latestParts.length
          : currentParts.length;

      for (int i = 0; i < maxLen; i++) {
        final l = i < latestParts.length ? latestParts[i] : 0;
        final c = i < currentParts.length ? currentParts[i] : 0;
        if (l > c) return true;
        if (l < c) return false;
      }
      return false;
    } catch (_) {
      return latestVersion.trim() != currentVersion.trim();
    }
  }

  /// Checks if the update is mandatory (e.g. if mandatory flag is set, or current version < minSupportedVersion).
  static bool isMandatory(AppReleaseModel release, String currentVersion) {
    if (release.mandatory) return true;
    return isUpdateAvailable(release.minSupportedVersion, currentVersion);
  }

  AppReleaseModel? _cachedRelease;
  DateTime? _cacheExpiry;
  static const Duration _cacheDuration = Duration(minutes: 5);

  /// Fetches the latest published release from the authoritative GRS backend (/v1/releases/latest).
  /// Results are cached in-memory for 5 minutes to avoid redundant network queries on shared IPs.
  Future<AppReleaseModel> fetchLatestRelease({
    String? currentVersion,
    bool forceRefresh = false,
  }) async {
    final version = currentVersion ?? AppEnv.appVersion;

    if (!forceRefresh &&
        _cachedRelease != null &&
        _cacheExpiry != null &&
        DateTime.now().isBefore(_cacheExpiry!)) {
      return _cachedRelease!;
    }

    // Each flavor is a different Android package, so it must only ever be
    // offered (and install) its own APK.
    final release = await _apiClient.getLatestRelease(
      currentVersion: version,
      flavor: AppFlavor.current.id,
    );
    _cachedRelease = release;
    _cacheExpiry = DateTime.now().add(_cacheDuration);
    return release;
  }

  /// Checks if a newer release exists compared to current [AppEnv.appVersion].
  Future<AppReleaseModel?> checkForUpdate({String? currentVersion}) async {
    if (AppEnv.isTraining) return null;
    final version = currentVersion ?? AppEnv.appVersion;
    final release = await fetchLatestRelease(currentVersion: version);
    if (isUpdateAvailable(release.version, version)) {
      return release;
    }
    return null;
  }

  /// Downloads the release APK with real-time download progress.
  /// Follows 302 redirects (e.g. Vercel -> GitHub Releases) and validates SHA-256 checksum.
  Future<File> downloadApk(
    AppReleaseModel release, {
    DownloadProgressCallback? onProgress,
  }) async {
    final expectedChecksum = release.checksum.trim().toLowerCase();
    if (expectedChecksum.isEmpty) {
      throw Exception(
        'Update rejected: release checksum is required for mandatory security verification',
      );
    }

    // Resolve download URL (direct GitHub release asset or server endpoint)
    Uri downloadUri;
    if (release.apkUrl.startsWith('http://') ||
        release.apkUrl.startsWith('https://')) {
      downloadUri = Uri.parse(release.apkUrl);
    } else {
      final cleanBase = _apiClient.baseUrl.replaceAll(RegExp(r'/+$'), '');
      final cleanPath = release.apkUrl.startsWith('/')
          ? release.apkUrl
          : '/${release.apkUrl}';
      downloadUri = Uri.parse('$cleanBase$cleanPath');
    }

    // Host allowlist check: only official GitHub repository releases or the configured API host
    final baseUri = Uri.parse(_apiClient.baseUrl);
    final isAllowedGitHub =
        (downloadUri.host == 'github.com' &&
            downloadUri.path.startsWith(
              '/Umesh080797668/GRS/releases/download/',
            )) ||
        (downloadUri.host == 'objects.githubusercontent.com');
    final isAllowedApiHost = downloadUri.host == baseUri.host;

    if (!isAllowedGitHub && !isAllowedApiHost) {
      throw Exception(
        'Untrusted download host: ${downloadUri.host}. Releases can only be downloaded from official repository or API host.',
      );
    }

    final request = http.Request('GET', downloadUri);
    request.followRedirects = true;
    request.maxRedirects = 5;
    request.headers['Accept'] =
        'application/vnd.android.package-archive, application/octet-stream, */*';
    request.headers['X-App-Version'] = AppEnv.appVersion;

    final streamedResponse = await _httpClient.send(request);

    if (streamedResponse.statusCode < 200 ||
        streamedResponse.statusCode >= 300) {
      throw Exception(
        'Failed to download update: HTTP ${streamedResponse.statusCode}',
      );
    }

    final totalBytes = streamedResponse.contentLength ?? -1;
    final tempDir = await (_tempDirProvider?.call() ?? getTemporaryDirectory());
    final sanitizedVersion = release.version
        .replaceAll('..', '')
        .replaceAll('/', '_')
        .replaceAll(r'\', '_')
        .replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final fileName = 'grs-release-$sanitizedVersion.apk';
    final targetFile = File('${tempDir.path}/$fileName');
    if (!targetFile.path.startsWith(tempDir.path)) {
      throw FileSystemException(
        'Path traversal detected in update filename',
        targetFile.path,
      );
    }

    if (await targetFile.exists()) {
      await targetFile.delete();
    }

    final sink = targetFile.openWrite();
    int receivedBytes = 0;

    try {
      await for (final chunk in streamedResponse.stream) {
        sink.add(chunk);
        receivedBytes += chunk.length;
        if (onProgress != null) {
          final progress = totalBytes > 0 ? (receivedBytes / totalBytes) : -1.0;
          onProgress(progress, receivedBytes, totalBytes);
        }
      }
    } finally {
      await sink.flush();
      await sink.close();
    }

    // Verify SHA-256 mandatory checksum
    final digest = await sha256.bind(targetFile.openRead()).first;
    final fileChecksum = digest.toString().toLowerCase();
    if (fileChecksum != expectedChecksum) {
      await targetFile.delete();
      throw Exception(
        'Update checksum verification failed. Expected $expectedChecksum, got $fileChecksum',
      );
    }

    return targetFile;
  }

  /// Triggers the native Android package installer to install the downloaded APK.
  Future<bool> installApk(File apkFile) async {
    if (!Platform.isAndroid) {
      throw UnsupportedError(
        'APK installation is only supported on Android devices.',
      );
    }

    if (!await apkFile.exists()) {
      throw FileSystemException('APK file not found', apkFile.path);
    }

    try {
      final result = await _channel.invokeMethod<bool>('installApk', {
        'filePath': apkFile.path,
      });
      return result ?? true;
    } on PlatformException catch (e) {
      throw Exception('Failed to invoke package installer: ${e.message}');
    }
  }
}
