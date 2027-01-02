import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:grs_core/grs_core.dart';
import 'package:mobile/config/api_endpoint_resolver.dart';
import 'package:mobile/config/env.dart';
import 'package:path_provider/path_provider.dart';
import 'package:workmanager/workmanager.dart';

import '../data/local/database.dart';
import '../data/local/secure_storage_service.dart';
import 'sync_engine.dart';
import 'announcement_store.dart';
import 'tap_clock.dart';

const String kBackgroundSyncTask = 'lk.gov.grs.sync_pending_task';

/// Background isolate callback dispatcher per Build Plan §8.2 #3 & §8.5.
@pragma('vm:entry-point')
void callbackDispatcher() {
  Workmanager().executeTask((taskName, inputData) async {
    if (taskName == kBackgroundSyncTask || taskName == kAnnouncementTask) {
      try {
        final storage = SecureStorageService();
        final profile = await storage.getActiveProfile();
        if (profile == null) return true;

        if (taskName == kAnnouncementTask) {
          final api = GrsApiClient(
            baseUrl: ApiEndpointResolver.sanitize(
              await storage.getApiBaseUrl(),
            ),
            appVersion: AppEnv.appVersion,
            accessToken: await storage.getAccessToken(),
            refreshToken: await storage.getRefreshToken(),
            onTokenRefreshed: (access, refresh) async {
              await storage.saveTokens(
                accessToken: access,
                refreshToken: refresh,
              );
            },
            readStoredRefreshToken: storage.getRefreshToken,
          );
          await AnnouncementStore.load(api, profile.id);
          return true;
        }

        final cipherKey = await storage.getDatabaseKey(userId: profile.id);
        if (cipherKey == null) return true;

        final appDocDir = await getApplicationDocumentsDirectory();
        final dbFile = File('${appDocDir.path}/grs_offline_${profile.id}.db');
        if (!await dbFile.exists()) return true;

        final db = await AppDatabase.open(file: dbFile, cipherKey: cipherKey);

        // Single-flight lock (Rule 8.2 #3 & §8.5)
        final lockAcquired = await db.acquireSyncLock();
        if (!lockAcquired) {
          await db.close();
          return true; // Already syncing in foreground
        }

        try {
          final token = await storage.getAccessToken();
          final refreshToken = await storage.getRefreshToken();
          final baseUrl = ApiEndpointResolver.sanitize(
            await storage.getApiBaseUrl(),
          );
          final apiClient = GrsApiClient(
            baseUrl: baseUrl,
            appVersion: AppEnv.appVersion,
            accessToken: token,
            refreshToken: refreshToken,
            onTokenRefreshed: (newAccess, newRefresh) async {
              await storage.saveTokens(
                accessToken: newAccess,
                refreshToken: newRefresh,
              );
            },
            // The foreground app may have rotated the token while this worker was queued
            readStoredRefreshToken: storage.getRefreshToken,
          );

          apiClient.onServerTime = TapClock.observe;

          final result = await SyncEngine.executePushLoop(
            db: db,
            apiClient: apiClient,
            reportDeviceStatus: true,
            deviceId: 'mobile-${profile.id}',
          );

          final otherPending =
              (await db.getUnsentVisits()).length + await db.countUnsentExtra();

          if (result.remainingPendingCount > 0) {
            // Records are still unsent: ask WorkManager to retry.
            if (taskName == kBackgroundSyncTask) return false;
          } else {
            if (result.pendingHouseCount == 0 && otherPending == 0) {
              await BackgroundSyncService.cancel();
            } else if (taskName == kBackgroundSyncTask) {
              return false; // Ask WorkManager to retry the remaining work.
            }
          }
        } finally {
          await db.releaseSyncLock();
          await db.close();
        }
      } catch (e) {
        debugPrint('Background sync task failed: $e');
        // false asks WorkManager to retry; true would drop the pending upload.
        if (taskName == kBackgroundSyncTask) return false;
      }
    }
    return Future.value(true);
  });
}

/// Service managing background WorkManager tasks per §8.5:
/// - One-off task only while pending > 0
/// - Cancelled when pending reaches 0
/// - Random jitter delay (0...sync_jitter_max_s)
class BackgroundSyncService {
  static bool _initialized = false;

  /// Initializes the WorkManager plugin on mobile platforms.
  static Future<void> initialize() async {
    if (_initialized) return;
    if (kIsWeb || (!Platform.isAndroid && !Platform.isIOS)) {
      return;
    }
    try {
      await Workmanager().initialize(callbackDispatcher);
      _initialized = true;
    } catch (e) {
      debugPrint('Workmanager initialize failed (ignorable in tests): $e');
    }
  }

  /// Schedules a one-off background sync task ONLY when pending > 0 (§8.5).
  static Future<void> scheduleSyncIfPending({
    required int pendingCount,
    int jitterMaxSeconds = 120,
    Random? random,
  }) async {
    if (pendingCount <= 0) {
      await cancel();
      return;
    }
    if (kIsWeb || (!Platform.isAndroid && !Platform.isIOS)) {
      return;
    }

    try {
      final rnd = random ?? Random();
      final jitterSec = jitterMaxSeconds > 0
          ? rnd.nextInt(jitterMaxSeconds + 1)
          : 0;

      await Workmanager().registerOneOffTask(
        kBackgroundSyncTask,
        kBackgroundSyncTask,
        initialDelay: Duration(seconds: jitterSec),
        constraints: Constraints(networkType: NetworkType.connected),
        existingWorkPolicy: ExistingWorkPolicy.replace,
      );
    } catch (e) {
      debugPrint('Schedule background sync failed: $e');
    }
  }

  /// Cancels any scheduled background sync task when pending count reaches 0 (§8.5).
  static Future<void> cancel() async {
    if (kIsWeb || (!Platform.isAndroid && !Platform.isIOS)) {
      return;
    }
    try {
      await Workmanager().cancelByUniqueName(kBackgroundSyncTask);
    } catch (e) {
      debugPrint('Cancel background sync failed: $e');
    }
  }
}
