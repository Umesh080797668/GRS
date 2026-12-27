import 'dart:convert';
import 'dart:math' as math;

import 'package:grs_core/grs_core.dart';

import '../data/local/database.dart';

/// The version a record uses: the one it already answered, otherwise the pilot
/// for its GN area, otherwise the national version.
Map<String, dynamic>? pickForm(
  List<Map<String, dynamic>> versions,
  String? gnId, {
  String target = 'client',
  Map<String, dynamic>? answered,
}) {
  if (answered != null) return answered;
  for (final v in versions) {
    if (v['target'] == target &&
        v['status'] == 'pilot' &&
        (v['pilotGnIds'] as List).contains(gnId)) {
      return v;
    }
  }
  for (final v in versions) {
    if (v['target'] == target && v['status'] == 'national') return v;
  }
  return null;
}

/// Caches the live versions for offline use.
Future<void> refreshForms(AppDatabase db, GrsApiClient api) async {
  try {
    await db.saveActiveForms(jsonEncode(await api.getActiveForms()));
  } catch (_) {
    // Offline: keep the cached copy.
  }
}

/// Sends answers for records the server already has. Failures stay queued.
Future<void> flushFormAnswers(AppDatabase db, GrsApiClient api) async {
  await flushCorrections(db, api);
  try {
    final rows = await db.getUnsentFormAnswers();
    if (rows.isEmpty) return;
    final results = await api.saveFormAnswers([
      for (final r in rows)
        {
          'target': r['target'],
          'subjectId': r['client_id'],
          'formVersionId': (jsonDecode(r['form'] as String) as Map)['id'],
          'answers': jsonDecode(r['answers'] as String),
        },
    ]);
    for (final result in results) {
      final status = result['status'];
      if (status != 'ok' && status != 'rejected') continue;
      final row = rows.firstWhere((r) => r['client_id'] == result['subjectId']);
      await db.markFormAnswerSent(
        row['client_id'] as String,
        row['answers'] as String,
        refused: status == 'rejected',
      );
    }
  } catch (_) {
    // Offline or server unavailable.
  }
}

/// Sends supervisor corrections. A refused one is kept and shown for review.
Future<void> flushCorrections(AppDatabase db, GrsApiClient api) async {
  try {
    final rows = await db.getPendingCorrections();
    if (rows.isEmpty) return;
    final results = await api.saveFormAnswers([
      for (final r in rows)
        {
          'target': 'client',
          'subjectId': r['client_id'],
          'formVersionId': (jsonDecode(r['form'] as String) as Map)['id'],
          'answers': jsonDecode(r['answers'] as String),
          'reason': r['reason'],
          if (r['base'] != null) 'base': jsonDecode(r['base'] as String),
        },
    ]);
    for (final result in results) {
      final status = result['status'] as String;
      if (status == 'retry') continue;
      final row = rows.firstWhere((r) => r['client_id'] == result['subjectId']);
      await db.finishCorrection(
        row['client_id'] as String,
        row['answers'] as String,
        error: status == 'ok' ? null : status,
      );
    }
  } catch (_) {
    // Offline or server unavailable: they stay queued.
  }
}

/// Keeps the extra answers of the listed records for offline correction.
Future<void> cacheTeamExtras(
  AppDatabase db,
  GrsApiClient api,
  List<String> clientIds,
) async {
  for (var i = 0; i < clientIds.length; i += 100) {
    final ids = clientIds.sublist(i, math.min(i + 100, clientIds.length));
    final saved = {
      for (final item in await api.lookupFormAnswers(ids))
        item['subjectId'] as String: item,
    };
    for (final id in ids) {
      await db.cacheClientExtra(
        id,
        saved[id]?['form'] as Map<String, dynamic>?,
        Map<String, dynamic>.from(saved[id]?['answers'] as Map? ?? {}),
      );
    }
  }
}
