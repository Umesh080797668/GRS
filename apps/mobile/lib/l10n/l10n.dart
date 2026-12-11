import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart' show GrsApiException;
import 'package:mobile/providers/api_client_provider.dart';
import 'package:mobile/providers/auth_provider.dart';
import 'package:mobile/providers/database_provider.dart';
import 'app_translations.dart';

/// State provider for active UI language (en, si, ta)
final languageProvider = StateProvider<String>((ref) => 'en');

/// Typed localization accessor backed by the loaded ARB translations.
class GrsL10n {
  final Locale locale;
  final Map<String, String> _localizedStrings;

  GrsL10n(this.locale, this._localizedStrings);

  static final Map<String, Map<String, String>> _cache = {};

  static void setCache(String lang, Map<String, String> strings) {
    _cache[lang] = strings;
  }

  static Future<GrsL10n> load(Locale locale) async {
    final lang = ['en', 'si', 'ta'].contains(locale.languageCode)
        ? locale.languageCode
        : 'en';

    if (_cache.containsKey(lang)) {
      return GrsL10n(locale, _cache[lang]!);
    }

    final strings = AppTranslations.get(lang);
    _cache[lang] = strings;
    return GrsL10n(locale, strings);
  }

  String translate(String key, [Map<String, String>? params]) {
    var str =
        _localizedStrings[key] ??
        AppTranslations.get(locale.languageCode)[key] ??
        AppTranslations.en[key] ??
        key;
    if (params != null) {
      params.forEach((paramKey, paramVal) {
        str = str.replaceAll('{$paramKey}', paramVal);
      });
    }
    return str;
  }

  String get(String key) => translate(key);

  /// True when [key] has a translation (in the loaded language or English).
  bool hasKey(String key) =>
      _localizedStrings.containsKey(key) ||
      AppTranslations.get(locale.languageCode).containsKey(key) ||
      AppTranslations.en.containsKey(key);

  static Map<String, String>? _englishToKeyCache;
  static List<_MessageTemplate>? _templateCache;

  static final RegExp _syncedPattern = RegExp(
    r'^Synced (\d+) records?(?: \((\d+) rejected\))?(?: \((\d+) failed\))?\.$',
  );
  static final RegExp _failedRetryPattern = RegExp(
    r'^(\d+) records? failed\. Will retry\.$',
  );
  static final RegExp _keyLike = RegExp(r'^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$');

  static Map<String, String> get _englishToKey =>
      _englishToKeyCache ??= _buildEnglishToKey();

  static Map<String, String> _buildEnglishToKey() {
    final map = <String, String>{};
    AppTranslations.en.forEach((key, value) {
      if (key.startsWith('@')) return;
      map.putIfAbsent(value, () => key);
    });
    return map;
  }

  static List<_MessageTemplate> get _templates =>
      _templateCache ??= _buildTemplates();

  /// Turns English strings that contain {placeholders} into matchers so that
  /// messages built at runtime (e.g. "...Try again in 15 minutes.") can be
  /// translated back to the right key.
  static List<_MessageTemplate> _buildTemplates() {
    final placeholder = RegExp(r'\{(\w+)\}');
    final result = <_MessageTemplate>[];
    AppTranslations.en.forEach((key, value) {
      if (key.startsWith('@') || !placeholder.hasMatch(value)) return;
      final params = <String>[];
      final pattern = StringBuffer('^');
      var literalLength = 0;
      var last = 0;
      for (final m in placeholder.allMatches(value)) {
        final literal = value.substring(last, m.start);
        literalLength += literal.length;
        pattern.write(RegExp.escape(literal));
        pattern.write('(.+?)');
        params.add(m.group(1)!);
        last = m.end;
      }
      final tail = value.substring(last);
      literalLength += tail.length;
      pattern.write(RegExp.escape(tail));
      pattern.write(r'$');
      // Skip templates that are almost only placeholders: they would match anything.
      if (literalLength < 8) return;
      result.add(
        _MessageTemplate(key, RegExp(pattern.toString(), dotAll: true), params),
      );
    });
    return result;
  }

  /// Translates a message that may be a translation key ("accountLockedError",
  /// "errors_auth_deactivated") or an English message produced by the app
  /// (e.g. "Device is offline."). Unknown text is returned unchanged.
  String translateMessage(String message) {
    final text = message.trim();
    if (text.isEmpty) return message;
    if (_localizedStrings.containsKey(text) ||
        AppTranslations.en.containsKey(text)) {
      return translate(text);
    }
    final knownKey = _englishToKey[text];
    if (knownKey != null) return translate(knownKey);

    final synced = _syncedPattern.firstMatch(text);
    if (synced != null) {
      final count = int.parse(synced.group(1)!);
      final buffer = StringBuffer(
        count == 1
            ? translate('syncedRecordOne')
            : translate('syncedRecordMany', {'count': '$count'}),
      );
      if (synced.group(2) != null) {
        buffer.write(
          translate('syncRejectedSuffix', {'count': synced.group(2)!}),
        );
      }
      if (synced.group(3) != null) {
        buffer.write(
          translate('syncFailedSuffix', {'count': synced.group(3)!}),
        );
      }
      buffer.write('.');
      return buffer.toString();
    }
    final failedRetry = _failedRetryPattern.firstMatch(text);
    if (failedRetry != null) {
      return translate('syncRecordsFailedRetry', {
        'count': failedRetry.group(1)!,
      });
    }

    for (final template in _templates) {
      final match = template.regex.firstMatch(text);
      if (match == null) continue;
      final values = <String, String>{};
      for (var i = 0; i < template.params.length; i++) {
        values[template.params[i]] = match.group(i + 1) ?? '';
      }
      return translate(template.key, values);
    }
    return message;
  }

  /// Translates stored error text such as "INVALID_AGE" or
  // ignore: unintended_html_in_doc_comment
  /// "RECORD_LOCKED: <server message>" using the API error-code table.
  String errorCodeText(String text) {
    final code = text.split(':').first.trim();
    final byCode = 'apiError.$code';
    if (hasKey(byCode)) return translate(byCode);
    return translateMessage(text);
  }

  /// Translates a validator error code (e.g. "too_short") into a readable message.
  String validationMessage(String? code) {
    final key = 'validation.${code ?? ''}';
    return hasKey(key) ? translate(key) : translate('validation_invalid');
  }

  /// Human-readable, translated text for an error thrown by an API call.
  /// Never returns a raw translation key or a stack-trace style exception text.
  String describeError(Object error) {
    if (error is GrsApiException) {
      final byCode = 'apiError.${error.code}';
      if (hasKey(byCode)) return translate(byCode);
      final fromMessage = translateMessage(error.messageKey);
      if (fromMessage != error.messageKey) return fromMessage;
      final raw = error.messageKey.trim();
      if (locale.languageCode == 'en' &&
          raw.isNotEmpty &&
          raw != 'null' &&
          !_keyLike.hasMatch(raw)) {
        return raw;
      }
    }
    return translate('genericErrorTryAgain');
  }

  static GrsL10n of(BuildContext context) {
    return Localizations.of<GrsL10n>(context, GrsL10n) ??
        GrsL10n(const Locale('en'), AppTranslations.en);
  }
}

class _MessageTemplate {
  final String key;
  final RegExp regex;
  final List<String> params;

  _MessageTemplate(this.key, this.regex, this.params);
}

class GrsLocalizationsDelegate extends LocalizationsDelegate<GrsL10n> {
  const GrsLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      ['en', 'si', 'ta'].contains(locale.languageCode);

  @override
  Future<GrsL10n> load(Locale locale) => GrsL10n.load(locale);

  @override
  bool shouldReload(GrsLocalizationsDelegate old) => false;
}

/// Trilingual language switcher button or dropdown
class LanguagePickerWidget extends ConsumerWidget {
  const LanguagePickerWidget({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currentLang = ref.watch(languageProvider);

    return PopupMenuButton<String>(
      initialValue: currentLang,
      icon: const Icon(Icons.language_rounded),
      tooltip: 'Select Language / භාෂාව / மொழி',
      onSelected: (String lang) async {
        ref.read(languageProvider.notifier).state = lang;
        try {
          final storage = ref.read(secureStorageProvider);
          await storage.savePreferredLanguage(lang);

          final authState = ref.read(authProvider);
          if (authState.status == AuthStatus.authenticated) {
            await ref
                .read(apiClientProvider)
                .updateProfile(preferredLanguage: lang);
          }
        } catch (_) {}
      },
      itemBuilder: (BuildContext context) => <PopupMenuEntry<String>>[
        const PopupMenuItem<String>(value: 'en', child: Text('English')),
        const PopupMenuItem<String>(
          value: 'si',
          child: Text('සිංහල (Sinhala)'),
        ),
        const PopupMenuItem<String>(value: 'ta', child: Text('தமிழ் (Tamil)')),
      ],
    );
  }
}
