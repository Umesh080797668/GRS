import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../screens/sda/sda_offline.dart';
import '../services/device_command_service.dart';
import '../services/diagnostics_upload_service.dart';
import '../services/device_integrity_service.dart';
import '../services/install_id_service.dart';
import '../services/offline_expiry_service.dart';
import 'api_client_provider.dart';
import 'auth_provider.dart';
import 'database_provider.dart';

final Provider<InstallIdService> installIdServiceProvider =
    Provider<InstallIdService>((ref) {
      return InstallIdService(ref.watch(secureStorageProvider));
    });

final Provider<DeviceCommandService>
deviceCommandServiceProvider = Provider<DeviceCommandService>((ref) {
  final storage = ref.watch(secureStorageProvider);
  return DeviceCommandService(
    api: ref.watch(apiClientProvider),
    installId: ref.watch(installIdServiceProvider),
    eraseLocalData: () async {
      final userId =
          ref.read(authProvider).profile?.id ?? await storage.getLastUserId();
      await wipeUserDatabase(userId: userId, storage: storage);
      // SDA/DC cache and queued writes live outside the database.
      try {
        await SdaStore.eraseAll();
      } catch (_) {
        // Still sign out and clear keys if a file cannot be removed.
      }
    },
    endSession: ({required bool wiped}) async {
      if (wiped) {
        // Keys, tokens, profile, app PIN: everything in the platform keystore.
        await storage.wipeAll();
        InstallIdService.forget();
      }
      await ref
          .read(authProvider.notifier)
          .endSessionLocally(message: wiped ? 'deviceWiped' : 'deviceLocked');
    },
  );
});

final Provider<DeviceIntegrityService> deviceIntegrityServiceProvider =
    Provider<DeviceIntegrityService>((ref) {
      return DeviceIntegrityService(
        api: ref.watch(apiClientProvider),
        storage: ref.watch(secureStorageProvider),
        installId: ref.watch(installIdServiceProvider),
        appVersion: AppEnv.appVersion,
      );
    });

final Provider<OfflineExpiryService> offlineExpiryServiceProvider =
    Provider<OfflineExpiryService>((ref) {
      return OfflineExpiryService(ref.watch(secureStorageProvider));
    });

final Provider<DiagnosticsUploadService> diagnosticsUploadServiceProvider =
    Provider<DiagnosticsUploadService>((ref) {
      return DiagnosticsUploadService(
        api: ref.watch(apiClientProvider),
        installId: ref.watch(installIdServiceProvider),
        appVersion: AppEnv.appVersion,
      );
    });
