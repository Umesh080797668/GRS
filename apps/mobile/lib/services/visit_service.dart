import 'package:grs_core/grs_core.dart';

import '../data/local/database.dart';

const visitSlots = ['evening', 'weekend', 'weekday_day'];

/// Outcomes that mean someone in the house has not been reached yet.
const openVisitOutcomes = ['nobody_home', 'partly'];

/// Same rule as the server: weekends, or weekdays from 17:00.
String visitSlot(DateTime local) {
  if (local.weekday >= DateTime.saturday) return 'weekend';
  return local.hour >= 17 ? 'evening' : 'weekday_day';
}

/// Next time in [slot] after [now]: 18:00 on a weekday, or 10:00 on a weekend or weekday.
DateTime nextVisitTime(String slot, DateTime now) {
  final hour = slot == 'evening' ? 18 : 10;
  var day = 0;
  while (true) {
    final at = DateTime(now.year, now.month, now.day + day, hour);
    final isWeekend = at.weekday >= DateTime.saturday;
    if (at.isAfter(now) && isWeekend == (slot == 'weekend')) return at;
    day++;
  }
}

/// The first time of day not yet tried at this house, evenings and weekends first.
String suggestSlot(Iterable<DateTime> tried) {
  final used = tried.map((t) => visitSlot(t.toLocal())).toSet();
  return visitSlots.firstWhere(
    (s) => !used.contains(s),
    orElse: () => visitSlots.first,
  );
}

/// Sends visits saved on this phone. Anything that fails stays queued for the next try.
Future<void> flushVisits(AppDatabase db, GrsApiClient api) async {
  try {
    final rows = await db.getUnsentVisits();
    if (rows.isEmpty) return;
    final results = await api.recordVisits([
      for (final r in rows)
        {
          'id': r['id'],
          'householdId': r['household_id'],
          'outcome': r['outcome'],
          'visitedAt': r['visited_at'],
          if (r['missed_count'] != null) 'missedCount': r['missed_count'],
          if (r['missed_reason'] != null) 'missedReason': r['missed_reason'],
          if (r['revisit_at'] != null) 'revisitAt': r['revisit_at'],
        },
    ]);
    for (final result in results) {
      // A rejected house is no longer ours, so retrying cannot succeed.
      await db.settleVisit(
        result['id'] as String,
        accepted: result['status'] == 'ok',
      );
    }
  } catch (_) {
    // Offline or server unavailable.
  }
}

/// Fetches teammates' visits, so a house they completed stops showing a reminder.
Future<void> pullVisits(AppDatabase db, GrsApiClient api) async {
  try {
    String? after;
    do {
      final page = await api.getLatestVisits(after: after);
      for (final v in page['visits'] as List) {
        await db.addServerVisit(v as Map<String, dynamic>);
      }
      after = page['next'] as String?;
    } while (after != null);
  } catch (_) {
    // Offline or server unavailable: the next sync tries again.
  }
}
