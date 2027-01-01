import 'dart:convert';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:grs_core/grs_core.dart';
import 'package:workmanager/workmanager.dart';

const kAnnouncementTask = 'grs.announcements';

/// Saved corrections are kept per user and removed when the session ends.
class AnnouncementStore {
  static const _storage = FlutterSecureStorage();
  static const _prefix = 'announcements';

  static Future<List<String>> _ids(String key) async =>
      (jsonDecode(await _storage.read(key: key) ?? '[]') as List)
          .cast<String>();

  static Future<void> markRead(
    GrsApiClient api,
    String userId,
    String id,
  ) async {
    final key = '$_prefix.pending.$userId';
    await _storage.write(
      key: key,
      value: jsonEncode({...await _ids(key), id}.toList()),
    );
    // Mark the saved copy too, so it stays read when reopened offline.
    final cache = '$_prefix.cache.$userId';
    final raw = await _storage.read(key: cache);
    if (raw != null) {
      final items = (jsonDecode(raw) as List).cast<Map<String, dynamic>>();
      for (final a in items) {
        if (a['id'] == id) a['read'] = true;
      }
      await _storage.write(key: cache, value: jsonEncode(items));
    }
    await _flush(api, userId);
  }

  /// Read receipts made offline stay queued until the server accepts them.
  static Future<void> _flush(GrsApiClient api, String userId) async {
    final key = '$_prefix.pending.$userId';
    final left = <String>[];
    for (final id in await _ids(key)) {
      try {
        await api.markAnnouncementRead(id);
      } catch (_) {
        left.add(id);
      }
    }
    await _storage.write(key: key, value: jsonEncode(left));
  }

  static Future<List<Map<String, dynamic>>> load(
    GrsApiClient api,
    String userId,
  ) async {
    final cache = '$_prefix.cache.$userId';
    String? raw;
    try {
      await _flush(api, userId);
      raw = await api.fetchAnnouncements();
      await _storage.write(key: cache, value: raw);
      await _notify(
        (jsonDecode(raw) as List).cast<Map<String, dynamic>>(),
        userId,
      );
    } catch (_) {
      raw ??= await _storage.read(key: cache);
    }
    if (raw == null) return [];
    return (jsonDecode(raw) as List).cast<Map<String, dynamic>>();
  }

  static Future<void> _notify(
    List<Map<String, dynamic>> items,
    String userId,
  ) async {
    final key = '$_prefix.notified.$userId';
    final done = await _ids(key);
    final fresh = items
        .where((a) => a['read'] != true && !done.contains(a['id']))
        .toList();
    if (fresh.isEmpty) return;
    final plugin = FlutterLocalNotificationsPlugin();
    await plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      ),
    );
    for (final a in fresh) {
      await plugin.show(
        id: (a['id'] as String).hashCode,
        title: a['title'] as String,
        body: a['body'] as String,
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails('announcements', 'Announcements'),
        ),
      );
    }
    await _storage.write(
      key: key,
      value: jsonEncode([...done, for (final a in fresh) a['id']]),
    );
  }

  /// Checks about every 15 minutes while the phone is online (Android may delay it).
  static Future<void> startChecks() async {
    try {
      await Workmanager().registerPeriodicTask(
        kAnnouncementTask,
        kAnnouncementTask,
        frequency: const Duration(minutes: 15),
        constraints: Constraints(networkType: NetworkType.connected),
      );
    } catch (_) {}
  }

  static Future<void> clear() async {
    try {
      await Workmanager().cancelByUniqueName(kAnnouncementTask);
    } catch (_) {}
    try {
      await FlutterLocalNotificationsPlugin().cancelAll();
    } catch (_) {}
    try {
      for (final key in (await _storage.readAll()).keys) {
        if (key.startsWith(_prefix)) await _storage.delete(key: key);
      }
    } catch (_) {}
  }
}
