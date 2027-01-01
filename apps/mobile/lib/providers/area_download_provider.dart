import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart';
import '../data/sync/area_download_service.dart';
import 'api_client_provider.dart';
import 'auth_provider.dart';
import 'database_provider.dart';
import 'sync_provider.dart';

final areaDownloadServiceProvider = Provider<AreaDownloadService?>((ref) {
  final dbAsync = ref.watch(databaseProvider);
  final apiClient = ref.watch(apiClientProvider);

  return dbAsync.when(
    data: (db) => AreaDownloadService(apiClient: apiClient, db: db),
    loading: () => null,
    error: (_, _) => null,
  );
});

final areaDownloadProgressProvider =
    StateNotifierProvider<AreaDownloadNotifier, AreaDownloadProgress>((ref) {
      return AreaDownloadNotifier(ref);
    });

class AreaDownloadNotifier extends StateNotifier<AreaDownloadProgress> {
  final Ref _ref;

  AreaDownloadNotifier(this._ref) : super(const AreaDownloadProgress());

  Future<void> startDownload() async {
    final service = _ref.read(areaDownloadServiceProvider);
    if (service == null) return;

    state = const AreaDownloadProgress(isDownloading: true);

    try {
      final profile = _ref.read(authProvider).profile;
      await service.downloadArea(
        areaId: profile?.gnId,
        otherAreaIds: {
          for (final a in profile?.assignments ?? const [])
            if (a.gnId != profile?.gnId) a.gnId,
        },
        onProgress: (downloaded, total) {
          state = AreaDownloadProgress(
            downloaded: downloaded,
            total: total,
            isDownloading: true,
          );
        },
      );

      // Also pull latest client records for the downloaded area
      try {
        await _ref.read(syncProvider.notifier).pullChanges();
      } catch (_) {}

      state = AreaDownloadProgress(
        downloaded: state.downloaded,
        total: state.total,
        isDownloading: false,
        isCompleted: true,
      );
    } catch (e) {
      final String errorMsg;
      if (e is GrsApiException) {
        errorMsg = e.messageKey.isNotEmpty
            ? e.messageKey
            : 'errors_sync_download_failed';
      } else {
        errorMsg = 'downloadFailed';
      }
      state = AreaDownloadProgress(
        downloaded: state.downloaded,
        total: state.total,
        isDownloading: false,
        error: errorMsg,
      );
    }
  }
}
