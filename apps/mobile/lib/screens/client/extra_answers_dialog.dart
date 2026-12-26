import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:grs_core/grs_core.dart';

import '../../data/local/database.dart';
import '../../services/form_service.dart';
import 'pilot_questions.dart';
import '../../widgets/voice_input.dart';

const _words = {
  'button': {
    'en': 'Correct extra questions',
    'si': 'අමතර ප්‍රශ්න නිවැරදි කරන්න',
    'ta': 'மேலதிக கேள்விகளைத் திருத்து',
  },
  'reason': {
    'en': 'Reason for correction (at least 5 characters)',
    'si': 'නිවැරදි කිරීමට හේතුව (අවම අක්ෂර 5)',
    'ta': 'திருத்தத்திற்கான காரணம் (குறைந்தது 5 எழுத்துகள்)',
  },
  'saved': {
    'en': 'Extra answers saved',
    'si': 'අමතර පිළිතුරු සුරැකිණි',
    'ta': 'மேலதிக பதில்கள் சேமிக்கப்பட்டன',
  },
  'queued': {
    'en': 'Saved on this phone. It will be sent when online.',
    'si': 'මෙම දුරකථනයේ සුරැකිණි. සම්බන්ධ වූ විට යවනු ලැබේ.',
    'ta':
        'இந்தத் தொலைபேசியில் சேமிக்கப்பட்டது. இணைப்பு கிடைத்ததும் அனுப்பப்படும்.',
  },
  'refused': {
    'en':
        'Your earlier correction was not applied because the record changed or is no longer available. Check the answers and save again.',
    'si':
        'වාර්තාව වෙනස් වූ නිසා ඔබේ පෙර නිවැරදි කිරීම යෙදුණේ නැත. පිළිතුරු පරීක්ෂා කර නැවත සුරකින්න.',
    'ta':
        'பதிவு மாறியதால் உங்கள் முந்தைய திருத்தம் ஏற்கப்படவில்லை. பதில்களைச் சரிபார்த்து மீண்டும் சேமிக்கவும்.',
  },
  'needsOnline': {
    'en': 'Go online to load the current answers before correcting them.',
    'si':
        'නිවැරදි කිරීමට පෙර වත්මන් පිළිතුරු ලබා ගැනීමට අන්තර්ජාලයට සම්බන්ධ වන්න.',
    'ta': 'திருத்துவதற்கு முன் தற்போதைய பதில்களைப் பெற இணையத்துடன் இணைக்கவும்.',
  },
  'review': {
    'en': 'Extra-answer corrections to review',
    'si': 'සමාලෝචනය කළ යුතු අමතර පිළිතුරු නිවැරදි කිරීම්',
    'ta': 'மீளாய்வு செய்ய வேண்டிய மேலதிக பதில் திருத்தங்கள்',
  },
};

String extraText(String key, String lang) =>
    _words[key]![lang] ?? _words[key]!['en']!;

Map<String, dynamic> _map(Object? json) =>
    json == null ? {} : jsonDecode(json as String) as Map<String, dynamic>;

/// Lets a supervisor correct a synced client's extra answers, online or not.
/// Does nothing when the record has no extra questions.
Future<void> editExtraAnswers(
  BuildContext context,
  GrsApiClient api,
  AppDatabase db, {
  required String clientId,
  required String? gnId,
  required bool online,
  String? reason,
}) async {
  final lang = Localizations.localeOf(context).languageCode;
  final material = MaterialLocalizations.of(context);
  final messenger = ScaffoldMessenger.of(context);
  var row = await db.getClientExtra(clientId);
  final queued = row?['pending'] == 1;
  // A queued correction is newer than anything on the server.
  Map<String, dynamic>? server;
  if (online && !queued) {
    try {
      server = await api.getFormAnswers('client', clientId) ?? {};
    } catch (_) {
      // Fall back to the cached copy.
    }
  }
  final form =
      server?['form'] as Map<String, dynamic>? ??
      (row?['form'] != null ? _map(row!['form']) : null) ??
      pickForm(await db.getActiveForms(), gnId);
  if (form == null || !context.mounted) return;

  // What the server held when last seen; the server refuses a stale edit.
  final Map<String, dynamic>? base = queued
      ? (row!['base'] == null ? null : _map(row['base']))
      : server != null
      ? Map<String, dynamic>.from(server['answers'] as Map? ?? {})
      : row != null && row['error'] == null
      ? _map(row['answers'])
      : null;
  // Without the current answers, saving could blank what the server holds.
  if (base == null && !queued) {
    messenger.showSnackBar(
      SnackBar(content: Text(extraText('needsOnline', lang))),
    );
    return;
  }
  final refused = row?['error'] != null;
  final answers = Map<String, dynamic>.from(
    queued || refused ? _map(row!['answers']) : base ?? {},
  );
  var why = reason ?? (queued ? row!['reason'] as String? ?? '' : '');

  final save = await showDialog<bool>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setState) => AlertDialog(
        content: SizedBox(
          width: double.maxFinite,
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (refused) Text(extraText('refused', lang)),
                PilotQuestions(
                  form: form,
                  answers: answers,
                  lang: lang,
                  enabled: true,
                  onChanged: () => setState(() {}),
                ),
                if (reason == null)
                  VoiceField(
                    initialValue: why,
                    maxLength: 255,
                    onChanged: (v) => setState(() => why = v),
                    builder: (controller, mic) => TextFormField(
                      controller: controller,
                      maxLength: 255,
                      decoration: InputDecoration(
                        labelText: extraText('reason', lang),
                        suffixIcon: mic,
                      ),
                      onChanged: (v) => setState(() => why = v),
                    ),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(material.cancelButtonLabel),
          ),
          FilledButton(
            onPressed:
                PilotQuestions.missing(form, answers) != null ||
                    why.trim().length < 5
                ? null
                : () => Navigator.pop(context, true),
            child: Text(material.okButtonLabel),
          ),
        ],
      ),
    ),
  );
  if (save != true) return;
  // Queued first, so nothing is lost if the connection drops here.
  await db.queueCorrection(
    clientId,
    form: form,
    answers: answers,
    base: base,
    reason: why.trim(),
  );
  if (online) await flushCorrections(db, api);
  row = await db.getClientExtra(clientId);
  messenger.showSnackBar(
    SnackBar(
      content: Text(
        extraText(
          row?['error'] != null
              ? 'refused'
              : row?['pending'] == 1
              ? 'queued'
              : 'saved',
          lang,
        ),
      ),
    ),
  );
}
