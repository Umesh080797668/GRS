import 'package:flutter/material.dart';
import '../../widgets/voice_input.dart';

/// Renders the extra questions of one form version and writes into [answers].
class PilotQuestions extends StatelessWidget {
  const PilotQuestions({
    super.key,
    required this.form,
    required this.answers,
    required this.lang,
    required this.enabled,
    required this.onChanged,
  });

  final Map<String, dynamic> form;
  final Map<String, dynamic> answers;
  final String lang;
  final bool enabled;
  final VoidCallback onChanged;

  static String label(Map item, String lang) {
    final l = item['label'] as Map;
    final text = l[lang] as String?;
    return text == null || text.isEmpty ? l['en'] as String : text;
  }

  /// The first required question without an answer, or null.
  static Map? missing(
    Map<String, dynamic>? form,
    Map<String, dynamic> answers,
  ) {
    for (final q in ((form?['questions'] ?? []) as List).cast<Map>()) {
      if (q['required'] == true && !answers.containsKey(q['key'])) return q;
    }
    return null;
  }

  void _set(String key, Object? value) {
    if (value == null || value == '' || (value is List && value.isEmpty)) {
      answers.remove(key);
    } else {
      answers[key] = value;
    }
    onChanged();
  }

  Widget _input(Map q) {
    final key = q['key'] as String;
    final type = q['type'] as String;
    if (type == 'text' || type == 'number') {
      final number = type == 'number';
      void changed(String v) => _set(key, number ? num.tryParse(v) : v);
      return VoiceField(
        key: ValueKey('${form['id']}-$key'),
        initialValue: answers[key]?.toString(),
        enabled: enabled,
        kind: number ? VoiceKind.number : VoiceKind.text,
        maxLength: number ? null : 500,
        onChanged: changed,
        builder: (controller, mic) => TextFormField(
          controller: controller,
          enabled: enabled,
          maxLength: number ? null : 500,
          keyboardType: number ? TextInputType.number : TextInputType.text,
          decoration: InputDecoration(suffixIcon: mic),
          onChanged: changed,
        ),
      );
    }
    final choices = <Object, String>{
      if (type == 'yesno') ...{
        true: {'si': 'ඔව්', 'ta': 'ஆம்'}[lang] ?? 'Yes',
        false: {'si': 'නැත', 'ta': 'இல்லை'}[lang] ?? 'No',
      } else
        for (final o in q['options'] as List)
          (o as Map)['code'] as String: label(o, lang),
    };
    final picked = type == 'multi'
        ? List<String>.from(answers[key] as List? ?? [])
        : <String>[];
    return Wrap(
      spacing: 8,
      children: [
        for (final c in choices.entries)
          FilterChip(
            label: Text(c.value),
            selected: type == 'multi'
                ? picked.contains(c.key)
                : answers[key] == c.key,
            onSelected: !enabled
                ? null
                : (on) {
                    if (type != 'multi') return _set(key, on ? c.key : null);
                    on ? picked.add(c.key as String) : picked.remove(c.key);
                    _set(key, picked);
                  },
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        '${form['title']} (v${form['version']})',
        style: Theme.of(context).textTheme.titleMedium,
      ),
      for (final q in (form['questions'] as List).cast<Map>()) ...[
        const SizedBox(height: 12),
        Text('${label(q, lang)}${q['required'] == true ? ' *' : ''}'),
        _input(q),
      ],
    ],
  );
}
