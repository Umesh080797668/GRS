import 'dart:convert';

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
      if (result['status'] == 'ok') {
        await db.markFormAnswerSent(result['subjectId'] as String);
      }
    }
  } catch (_) {
    // Offline or server unavailable.
  }
}
