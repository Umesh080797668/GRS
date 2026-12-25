import 'package:flutter/services.dart';

import '../data/local/database.dart';

/// A local notification 30 minutes before each planned revisit (see RevisitReminders.kt). Works offline.
class VisitReminders {
  static const _channel = MethodChannel('grs/reminders');
  static const lead = Duration(minutes: 30);

  /// Only the house number goes in the text: notifications can show on a locked screen.
  static List<Map<String, Object>> build(
    List<Map<String, dynamic>> revisits,
    DateTime now, {
    required String title,
    required String house,
  }) => [
    for (final r in revisits)
      if (DateTime.parse(r['revisit_at'] as String).subtract(lead).isAfter(now))
        {
          'id': r['household_id'] as String,
          'at': DateTime.parse(
            r['revisit_at'] as String,
          ).subtract(lead).millisecondsSinceEpoch,
          'title': title,
          'body': '$house: ${r['house_no']}',
        },
  ];

  /// Replaces every scheduled reminder with the ones for the current revisit list.
  static Future<void> refresh(
    AppDatabase db, {
    required String title,
    required String house,
  }) async {
    try {
      await _set(
        build(
          await db.getRevisits(),
          DateTime.now(),
          title: title,
          house: house,
        ),
      );
    } catch (_) {
      // Reminders are a convenience; the Revisits list is still there.
    }
  }

  /// Called when the session ends.
  static Future<void> clear() async {
    try {
      await _set(const []);
    } catch (_) {}
  }

  static Future<void> _set(List<Map<String, Object>> reminders) =>
      _channel.invokeMethod('set', {'reminders': reminders});
}
