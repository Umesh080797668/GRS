import 'package:flutter/material.dart';
import 'package:grs_ui/grs_ui.dart';

import '../l10n/app_translations.dart';

/// A label that is exactly as wide in English, Sinhala and Tamil: all three are
/// laid out on top of each other, so the widest sets the width, and only the
/// chosen one is shown.
class L10nText extends StatelessWidget {
  const L10nText(this.k, {super.key});

  final String k;

  static const _families = {
    'en': GrsTypography.fontLatin,
    'si': GrsTypography.fontSinhala,
    'ta': GrsTypography.fontTamil,
  };

  @override
  Widget build(BuildContext context) {
    final code = Localizations.localeOf(context).languageCode;
    final current = _families.containsKey(code) ? code : 'en';
    // The app already scales text per language (main.dart). Recover the phone's
    // own scale so each hidden label is measured as its language draws it.
    final phone =
        MediaQuery.textScalerOf(context).scale(1) /
        GrsTypography.scaleFor(current);
    return Stack(
      alignment: Alignment.center,
      children: [
        for (final lang in _families.keys)
          Visibility(
            visible: lang == current,
            maintainSize: true,
            maintainAnimation: true,
            maintainState: true,
            child: Text(
              AppTranslations.get(lang)[k] ?? AppTranslations.en[k] ?? k,
              textAlign: TextAlign.center,
              textScaler: TextScaler.linear(
                phone * GrsTypography.scaleFor(lang),
              ),
              style: TextStyle(
                fontFamily: _families[lang],
                fontFamilyFallback: _families.values.toList(),
              ),
            ),
          ),
      ],
    );
  }
}
