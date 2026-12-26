import 'package:flutter/material.dart';
import 'package:grs_core/grs_core.dart';

import '../../services/form_service.dart';
import 'pilot_questions.dart';

/// Lets a supervisor correct a synced client's extra answers. Needs a connection.
/// Does nothing when the record has no extra questions.
Future<void> editExtraAnswers(
  BuildContext context,
  GrsApiClient api, {
  required String clientId,
  required String? gnId,
}) async {
  try {
    final saved = await api.getFormAnswers('client', clientId);
    final form =
        (saved?['form'] as Map<String, dynamic>?) ??
        pickForm(await api.getActiveForms(), gnId);
    if (form == null || !context.mounted) return;
    final answers = Map<String, dynamic>.from(saved?['answers'] as Map? ?? {});
    final lang = Localizations.localeOf(context).languageCode;
    final material = MaterialLocalizations.of(context);
    final save = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: PilotQuestions(
                form: form,
                answers: answers,
                lang: lang,
                enabled: true,
                onChanged: () => setState(() {}),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(material.cancelButtonLabel),
            ),
            FilledButton(
              onPressed: PilotQuestions.missing(form, answers) != null
                  ? null
                  : () => Navigator.pop(context, true),
              child: Text(material.okButtonLabel),
            ),
          ],
        ),
      ),
    );
    if (save != true) return;
    await api.saveFormAnswers([
      {
        'target': 'client',
        'subjectId': clientId,
        'formVersionId': form['id'],
        'answers': answers,
      },
    ]);
  } catch (_) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Extra answers were not saved. Check the connection.'),
        ),
      );
    }
  }
}
