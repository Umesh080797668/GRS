import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/l10n/app_translations.dart';

/// Guards against the "raw key shown on screen" bug: every translation key used
/// in the app must exist in English, Sinhala and Tamil, in the runtime maps
/// (AppTranslations) as well as in the ARB files.
void main() {
  final keyPattern = RegExp(
    r"""\.(?:get|translate|hasKey)\(\s*['"]([A-Za-z0-9_.]+)['"]""",
  );
  final placeholderPattern = RegExp(r'\{(\w+)\}');

  Set<String> realKeys(Iterable<String> keys) =>
      keys.where((k) => !k.startsWith('@')).toSet();

  Set<String> arbKeys(String lang) {
    final json =
        jsonDecode(File('lib/l10n/app_$lang.arb').readAsStringSync())
            as Map<String, dynamic>;
    return realKeys(json.keys);
  }

  group('Translation coverage', () {
    test('runtime maps and ARB files define the same keys', () {
      for (final lang in ['en', 'si', 'ta']) {
        final runtime = realKeys(AppTranslations.get(lang).keys);
        final arb = arbKeys(lang);
        expect(
          runtime.difference(arb),
          isEmpty,
          reason: 'Keys only in AppTranslations.$lang (missing in ARB)',
        );
        expect(
          arb.difference(runtime),
          isEmpty,
          reason: 'Keys only in app_$lang.arb (missing in AppTranslations)',
        );
      }
    });

    test('every key used in lib/ exists in en, si and ta', () {
      final used = <String, String>{};
      for (final entity in Directory('lib').listSync(recursive: true)) {
        if (entity is! File || !entity.path.endsWith('.dart')) continue;
        if (entity.path.contains(
          '${Platform.pathSeparator}l10n${Platform.pathSeparator}',
        )) {
          continue;
        }
        final text = entity.readAsStringSync();
        for (final match in keyPattern.allMatches(text)) {
          used.putIfAbsent(match.group(1)!, () => entity.path);
        }
      }
      expect(used, isNotEmpty);

      for (final lang in ['en', 'si', 'ta']) {
        final map = AppTranslations.get(lang);
        final missing = used.keys.where((k) => !map.containsKey(k)).toList()
          ..sort();
        expect(
          missing,
          isEmpty,
          reason:
              'Translation keys used in code but missing for "$lang": '
              '${missing.map((k) => '$k (${used[k]})').join(', ')}',
        );
      }
    });

    test('Sinhala and Tamil keep the same {placeholders} as English', () {
      final en = AppTranslations.en;
      for (final lang in ['si', 'ta']) {
        final map = AppTranslations.get(lang);
        for (final entry in en.entries) {
          if (entry.key.startsWith('@')) continue;
          final expected = placeholderPattern
              .allMatches(entry.value)
              .map((m) => m.group(1)!)
              .toSet();
          final actual = placeholderPattern
              .allMatches(map[entry.key] ?? '')
              .map((m) => m.group(1)!)
              .toSet();
          expect(
            actual,
            expected,
            reason: 'Placeholders differ for "${entry.key}" in $lang',
          );
        }
      }
    });

    test('no translation value is empty', () {
      for (final lang in ['en', 'si', 'ta']) {
        for (final entry in AppTranslations.get(lang).entries) {
          if (entry.key.startsWith('@')) continue;
          expect(
            entry.value.trim(),
            isNotEmpty,
            reason: 'Empty translation for "${entry.key}" in $lang',
          );
        }
      }
    });
  });
}
