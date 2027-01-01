import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:grs_ui/grs_ui.dart';

import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../client/pilot_questions.dart';
import 'sda_offline.dart';
import '../../l10n/app_translations.dart';
import '../../providers/auth_provider.dart';
import '../../providers/connectivity_provider.dart';
import '../../widgets/voice_input.dart';

String lang = 'en';

/// Looks up 'pk.title' as sdaPkTitle in the app translations; names pass through.
String t(String key) {
  final l10n = GrsL10n(Locale(lang), AppTranslations.get(lang));
  return key
      .split('|')
      .map((k) {
        final id =
            'sda${k.replaceFirst('nav.sda_', 'nav.').split(RegExp('[._]')).where((p) => p.isNotEmpty).map((p) => p[0].toUpperCase() + p.substring(1)).join()}';
        return l10n.hasKey(id) ? l10n.translate(id) : k;
      })
      .join(' ');
}

String nameOf(Map x) =>
    '${(lang == 'si'
            ? x['nameSi']
            : lang == 'ta'
            ? x['nameTa']
            : null) ?? x['nameEn']}';

typedef Json = Map<String, dynamic>;
typedef Call =
    Future<dynamic> Function(String method, String path, [Object? body]);

class F {
  const F(
    this.key,
    this.label, [
    this.type = 'text',
    this.options,
    this.when,
    this.sub,
  ]);
  final String key, label, type;
  final Map<String, String>? options;
  final bool Function(Json)? when;
  final List<F>? sub;
}

/// The extra questions of one SDA form. [active] is the live version for this DS.
class ExtraF extends F {
  const ExtraF(this.active) : super('extra', '', 'extra');
  final Map? active;

  /// A saved record keeps the version it answered.
  Json? form(Json v) {
    final saved = v['extra']?['form'] ?? active;
    return saved == null ? null : Json.from(saved as Map);
  }

  static Json answers(Json v) =>
      Json.from(v['extra']?['answers'] as Map? ?? {});
}

Map<String, String> opts(String prefix, String csv) => {
  for (final v in csv.split(',')) v: '$prefix.$v',
};
final mediums = opts(
  'medium',
  'sinhala,tamil,english,sinhala_tamil,tamil_english,sinhala_english,trilingual',
);

final profileFields = [
  const F('dataUpdatedOn', 'pk.date_of_update', 'date'),
  const F('noVocationalInstitute', 'pk.no_institute', 'bool'),
  F(
    'industriesLt50',
    'pk.ind_lt50',
    'int',
    null,
    (v) => v['noIndustries'] != true,
  ),
  F(
    'industries50100',
    'pk.ind_50_100',
    'int',
    null,
    (v) => v['noIndustries'] != true,
  ),
  F(
    'industries100500',
    'pk.ind_100_500',
    'int',
    null,
    (v) => v['noIndustries'] != true,
  ),
  F(
    'industriesGt500',
    'pk.ind_gt500',
    'int',
    null,
    (v) => v['noIndustries'] != true,
  ),
  const F('noIndustries', 'pk.ind_none', 'bool'),
  const F('selfEmploymentOpportunities', 'pk.sec_self'),
  const F('totalPopulation', 'pk.sec_population', 'int'),
  const F('gnDivisionCount', 'pk.sec_gn', 'int'),
];
final schoolFields = [
  F(
    'schoolType',
    'pk.school_type',
    'choice',
    opts('type', 'government,private,semi_government'),
  ),
  const F('name', 'pk.school_name'),
  F('medium', 'pk.medium', 'choice', mediums),
  const F('upToOl', 'pk.up_to_ol', 'bool'),
  const F('upToAl', 'pk.up_to_al', 'bool'),
  F(
    'alStreams',
    'pk.al_streams',
    'multi',
    opts('stream', 'art,mathematics,bio_science,commerce,et,bst,vocational'),
  ),
  F(
    'alArtSubjects',
    'pk.art_subjects',
    'text',
    null,
    (v) => (v['alStreams'] ?? []).contains('art'),
  ),
  F(
    'alVocationalSubjects',
    'pk.vocational_subjects',
    'text',
    null,
    (v) => (v['alStreams'] ?? []).contains('vocational'),
  ),
  for (var g = 9; g <= 13; g++)
    F(
      'studentsGrade$g',
      'pk.grade|$g',
      'int',
      null,
      (v) => g < 12 || v['upToAl'] == true,
    ),
];
final courseFields = [
  const F('name', 'pk.course_name'),
  F('qualification', 'pk.qualification', 'choice', opts('pk', 'nvq,non_nvq')),
  F(
    'language',
    'pk.language',
    'choice',
    opts('medium', 'sinhala,tamil,english'),
  ),
  const F('duration', 'pk.duration'),
  const F('startDate', 'pk.start_date', 'date'),
  const F('endDate', 'pk.end_date', 'date'),
];
final instituteFields = [
  F(
    'instituteType',
    'pk.school_type',
    'choice',
    opts('type', 'government,private,semi_government,ngo'),
  ),
  const F('name', 'pk.institute_name'),
  const F('tvecRegNo', 'pk.tvec_reg_no'),
  F('medium', 'pk.medium', 'choice', mediums),
  const F('dropoutsLastYear', 'pk.dropouts', 'int'),
  F('courses', 'pk.courses', 'list', null, null, courseFields),
];

/// Stored values the phone has no input for. The server replaces the whole
/// course list on save, so they must be sent back unchanged.
Json hiddenValues(Json row) => {
  if (row['vocationalStream'] != null)
    'vocationalStream': row['vocationalStream'],
};

Json pick(Json row, List<F> fields) => {
  for (final f in fields) f.key: row[f.key],
};

/// Translates a plain app key (e.g. `settings`) that is not part of the SDA
/// namespace handled by [t].
String tr(String key) =>
    GrsL10n(Locale(lang), AppTranslations.get(lang)).translate(key);

String _dayStr(DateTime d) =>
    '${d.year}-${'${d.month}'.padLeft(2, '0')}-${'${d.day}'.padLeft(2, '0')}';

String _shiftDay(String s, int by) {
  final d = DateTime.tryParse(s) ?? DateTime.now();
  return _dayStr(DateTime(d.year, d.month, d.day + by));
}

int _n(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;

void toast(BuildContext c, Object e) => ScaffoldMessenger.of(c)
  ..hideCurrentSnackBar()
  ..showSnackBar(
    SnackBar(content: Text('$e'), behavior: SnackBarBehavior.floating),
  );

// ─────────────────────────────────────────────────────────────────────────────
// Presentation helpers (GRS design tokens)
// ─────────────────────────────────────────────────────────────────────────────

extension _Look on BuildContext {
  bool get isDark => Theme.of(this).brightness == Brightness.dark;
  Color get ink =>
      isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
  Color get muted =>
      isDark ? GrsColors.textSecondaryDark : GrsColors.textSecondaryLight;
  Color get line => isDark ? GrsColors.outlineDark : GrsColors.outlineLight;
  Color get surface => isDark ? GrsColors.surfaceDark : GrsColors.surfaceLight;
  Color get tint =>
      isDark ? GrsColors.surfaceVariantDark : GrsColors.surfaceVariantLight;
  Color get brand => isDark ? GrsColors.primaryDark : GrsColors.primaryLight;
  Color get brandSoft =>
      isDark ? GrsColors.primaryContainerDark : GrsColors.primaryContainerLight;
  Color get onBrandSoft => isDark
      ? GrsColors.onPrimaryContainerDark
      : GrsColors.onPrimaryContainerLight;
  Color get dangerBg =>
      isDark ? GrsColors.syncRejectedBgDark : GrsColors.syncRejectedBg;
}

TextStyle _title(BuildContext c, {double size = 15}) =>
    GrsTypography.titleMedium(
      color: c.ink,
      languageCode: lang,
    ).copyWith(fontSize: size, fontWeight: FontWeight.w700);

TextStyle _body(BuildContext c, {double size = 13, Color? color}) =>
    GrsTypography.bodyMedium(
      color: color ?? c.muted,
      languageCode: lang,
    ).copyWith(fontSize: size);

class _IconTile extends StatelessWidget {
  const _IconTile(this.icon, {this.size = 44});
  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      color: context.brandSoft,
      borderRadius: BorderRadius.circular(12),
    ),
    child: Icon(icon, size: size * 0.5, color: context.onBrandSoft),
  );
}

class _Pill extends StatelessWidget {
  const _Pill(this.label, {this.icon, this.fg, this.bg});
  final String label;
  final IconData? icon;
  final Color? fg, bg;

  @override
  Widget build(BuildContext context) {
    final color = fg ?? context.onBrandSoft;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: bg ?? context.brandSoft,
        borderRadius: GrsRadii.chip,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 13, color: color),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              style: GrsTypography.labelSmall(color: color, languageCode: lang),
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.label, {this.count, this.action});
  final String label;
  final int? count;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 12, bottom: 8),
    child: Row(
      children: [
        Expanded(
          child: Text(
            label,
            style: _title(context, size: 16),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        if (count != null) ...[const SizedBox(width: 8), _Pill('$count')],
        if (action != null) ...[const SizedBox(width: 4), action!],
      ],
    ),
  );
}

class _EmptyState extends StatelessWidget {
  const _EmptyState(this.icon, this.message);
  final IconData icon;
  final String message;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 24),
    child: Column(
      children: [
        _IconTile(icon, size: 56),
        const SizedBox(height: 14),
        Text(
          message,
          textAlign: TextAlign.center,
          style: _body(context, size: 14),
        ),
      ],
    ),
  );
}

class _ErrorState extends StatelessWidget {
  const _ErrorState(this.message, this.onRetry);
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 56,
            height: 56,
            decoration: BoxDecoration(
              color: context.dangerBg,
              borderRadius: BorderRadius.circular(16),
            ),
            child: const Icon(
              Icons.cloud_off_rounded,
              color: GrsColors.syncRejected,
              size: 28,
            ),
          ),
          const SizedBox(height: 14),
          Text(
            message,
            textAlign: TextAlign.center,
            style: _body(context, size: 14),
          ),
          const SizedBox(height: 16),
          GrsButton(
            label: t('x.retry'),
            icon: Icons.refresh_rounded,
            variant: GrsButtonVariant.outline,
            size: GrsButtonSize.small,
            onPressed: onRetry,
          ),
        ],
      ),
    ),
  );
}

/// A bordered group that holds a label and one or more controls.
class _FieldGroup extends StatelessWidget {
  const _FieldGroup({required this.label, required this.child});
  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: context.surface,
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: context.line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: _title(context, size: 14)),
        const SizedBox(height: 12),
        child,
      ],
    ),
  );
}

class _Stat extends StatelessWidget {
  const _Stat(this.icon, this.label, this.value);
  final IconData icon;
  final String label;
  final int value;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: context.surface,
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: context.line),
    ),
    child: Row(
      children: [
        _IconTile(icon, size: 36),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '$value',
                style: _title(
                  context,
                  size: 20,
                ).copyWith(fontWeight: FontWeight.w800, height: 1.2),
              ),
              Text(
                label,
                style: _body(context, size: 12),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

/// Record card used by every list in the SDA / DC module.
class _RecordCard extends StatelessWidget {
  const _RecordCard({
    required this.title,
    required this.onTap,
    this.subtitle = '',
    this.leading,
    this.badge,
    this.footer,
    this.onDelete,
  });
  final String title, subtitle;
  final VoidCallback onTap;
  final Widget? leading, badge, footer;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: GrsCard(
      onTap: onTap,
      padding: EdgeInsets.fromLTRB(14, 12, onDelete == null ? 12 : 4, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (leading != null) ...[leading!, const SizedBox(width: 12)],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: _title(context),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (subtitle.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Text(
                          subtitle,
                          style: _body(context),
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                ),
              ),
              if (badge != null) ...[const SizedBox(width: 8), badge!],
              if (onDelete != null)
                IconButton(
                  tooltip: t('delete'),
                  icon: Icon(
                    Icons.delete_outline_rounded,
                    color: context.muted,
                  ),
                  onPressed: onDelete,
                )
              else
                Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: Icon(
                    Icons.chevron_right_rounded,
                    color: context.muted,
                  ),
                ),
            ],
          ),
          if (footer != null)
            Padding(
              padding: EdgeInsets.only(
                top: 10,
                right: onDelete == null ? 0 : 10,
              ),
              child: footer!,
            ),
        ],
      ),
    ),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Generic form page
// ─────────────────────────────────────────────────────────────────────────────

class FormPage extends StatefulWidget {
  const FormPage(
    this.title,
    this.fields,
    this.initial,
    this.onSave, {
    this.nextDayKey,
    super.key,
  });
  final String title;
  final List<F> fields;
  final Json initial;
  final Future<void> Function(Json) onSave;

  /// Key of a `day` field. When set, a "Save & next day" button is offered.
  final String? nextDayKey;
  @override
  State<FormPage> createState() => _FormPageState();
}

class _FormPageState extends State<FormPage> {
  late final Json v = {...widget.initial};
  late String _baseline = jsonEncode(widget.initial);
  final _scroll = ScrollController();
  int _gen = 0;
  bool busy = false;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  bool get _capped => widget.fields
      .where((f) => f.key == widget.nextDayKey)
      .any((f) => f.options?['max'] == 'today');

  bool get _canNext {
    final k = widget.nextDayKey;
    if (k == null) return false;
    if (!_capped) return true;
    final d = DateTime.tryParse('${v[k]}');
    final n = DateTime.now();
    return d != null && d.isBefore(DateTime(n.year, n.month, n.day));
  }

  Future<void> save({bool next = false}) async {
    final out = <String, dynamic>{};
    for (final f in widget.fields.whereType<ExtraF>()) {
      final form = f.form(v);
      if (form == null) continue;
      final answers = ExtraF.answers(v);
      final missing = PilotQuestions.missing(form, answers);
      if (missing != null) {
        return toast(context, '${PilotQuestions.label(missing, lang)} *');
      }
      out['extra'] = {
        'formVersionId': form['id'],
        'answers': answers,
        'form': form,
      };
    }
    for (final f in widget.fields.where(
      (f) => f.type != 'info' && f.type != 'extra' && (f.when?.call(v) ?? true),
    )) {
      var x = v[f.key];
      if (f.type == 'bool') x = x == true;
      if (f.type == 'multi') x = x ?? [];
      if (f.type == 'list') {
        x = [
          for (final r in (x ?? []) as List)
            {...pick(Json.from(r), f.sub!), ...hiddenValues(Json.from(r))},
        ];
      }
      if (f.type == 'int') {
        final text = '${x ?? ''}'.trim();
        x = int.tryParse(text);
        // "1,000" must not be silently saved as blank.
        if (text.isNotEmpty && x == null) {
          return toast(context, '${t(f.label)} ✗ $text');
        }
      }
      if (x == '') x = null;
      out[f.key] = x;
    }
    const needed = [
      'name',
      'schoolType',
      'instituteType',
      'medium',
      'qualification',
      'language',
      'entryDate',
      'programmeCode',
      'cancellationReason',
    ];
    if (out.keys.any((k) => needed.contains(k) && out[k] == null)) {
      return toast(context, t('entry.required'));
    }
    setState(() => busy = true);
    try {
      await widget.onSave(out);
      if (!mounted) return;
      if (next) {
        final k = widget.nextDayKey!;
        setState(() {
          v
            ..clear()
            ..addAll({...widget.initial, k: _shiftDay('${out[k]}', 1)});
          _baseline = jsonEncode(v);
          _gen++;
          busy = false;
        });
        if (_scroll.hasClients) _scroll.jumpTo(0);
        toast(context, t('saved'));
      } else {
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) {
        toast(context, e);
        setState(() => busy = false);
      }
    }
  }

  static const _longText = {
    'remarks',
    'activityText',
    'cancellationReason',
    'alArtSubjects',
    'alVocationalSubjects',
    'selfEmploymentOpportunities',
  };

  Widget field(F f) {
    final x = v[f.key];
    switch (f.type) {
      case 'extra':
        final extra = f as ExtraF;
        final form = extra.form(v);
        if (form == null) return const SizedBox.shrink();
        final answers = ExtraF.answers(v);
        return PilotQuestions(
          form: form,
          answers: answers,
          lang: lang,
          enabled: true,
          onChanged: () => setState(
            () => v['extra'] = {
              'formVersionId': form['id'],
              'answers': answers,
              'form': form,
            },
          ),
        );
      case 'info':
        return Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: context.brandSoft,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Row(
            children: [
              Icon(Icons.info_outline_rounded, color: context.onBrandSoft),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  t(f.label),
                  style: _body(context, size: 14, color: context.onBrandSoft),
                ),
              ),
            ],
          ),
        );
      case 'bool':
        return Container(
          decoration: BoxDecoration(
            color: context.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: x == true ? context.brand : context.line,
              width: x == true ? 1.5 : 1,
            ),
          ),
          child: SwitchListTile(
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 2,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
            title: Text(
              t(f.label),
              style: _body(context, size: 14, color: context.ink),
            ),
            value: x == true,
            onChanged: (b) => setState(() => v[f.key] = b),
          ),
        );
      case 'choice':
        return DropdownButtonFormField<String>(
          isExpanded: true,
          initialValue: f.options!.containsKey(x) ? x as String : null,
          icon: const Icon(Icons.keyboard_arrow_down_rounded),
          decoration: InputDecoration(labelText: t(f.label)),
          items: [
            for (final o in f.options!.entries)
              DropdownMenuItem(
                value: o.key,
                child: Text(t(o.value), overflow: TextOverflow.ellipsis),
              ),
          ],
          onChanged: (s) => setState(() => v[f.key] = s),
        );
      case 'multi':
        final sel = List<String>.from(x ?? []);
        return _FieldGroup(
          label: t(f.label),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final o in f.options!.entries)
                FilterChip(
                  label: Text(t(o.value)),
                  selected: sel.contains(o.key),
                  showCheckmark: true,
                  onSelected: (on) => setState(() {
                    on ? sel.add(o.key) : sel.remove(o.key);
                    v[f.key] = sel;
                  }),
                ),
            ],
          ),
        );
      case 'day':
        {
          final cur = DateTime.tryParse('$x') ?? DateTime.now();
          final now = DateTime.now();
          final today = DateTime(now.year, now.month, now.day);
          final capped = f.options?['max'] == 'today';
          final day = DateTime(cur.year, cur.month, cur.day);
          final atMax = capped && !day.isBefore(today);
          void go(DateTime d) => setState(() => v[f.key] = _dayStr(d));
          return Container(
            decoration: BoxDecoration(
              color: context.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: context.line),
            ),
            child: Row(
              children: [
                IconButton(
                  tooltip: t('prev_day'),
                  icon: const Icon(Icons.chevron_left_rounded),
                  onPressed: () =>
                      go(DateTime(day.year, day.month, day.day - 1)),
                ),
                Expanded(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () async {
                      final last = capped ? today : DateTime(2100);
                      final d = await showDatePicker(
                        context: context,
                        initialDate: day.isAfter(last) ? last : day,
                        firstDate: DateTime(2020),
                        lastDate: last,
                      );
                      if (d != null && mounted) go(d);
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Column(
                        children: [
                          Text(t(f.label), style: _body(context, size: 12)),
                          const SizedBox(height: 2),
                          Text(
                            MaterialLocalizations.of(
                              context,
                            ).formatFullDate(day),
                            textAlign: TextAlign.center,
                            style: _title(context, size: 15),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                IconButton(
                  tooltip: t('next_day'),
                  icon: const Icon(Icons.chevron_right_rounded),
                  onPressed: atMax
                      ? null
                      : () => go(DateTime(day.year, day.month, day.day + 1)),
                ),
              ],
            ),
          );
        }
      case 'programme':
        {
          final name = x == null ? null : f.options!['$x'];
          return InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () async {
              final c = await _pickProgramme(f, '$x');
              if (c != null && mounted) setState(() => v[f.key] = c);
            },
            child: InputDecorator(
              isEmpty: false,
              decoration: InputDecoration(
                labelText: t(f.label),
                suffixIcon: const Icon(Icons.keyboard_arrow_down_rounded),
              ),
              child: Text(
                name == null ? t('entry.select_programme') : '$x  $name',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: _body(
                  context,
                  size: 16,
                  color: name == null ? context.muted : context.ink,
                ),
              ),
            ),
          );
        }
      case 'date':
      case 'time':
        return InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () async {
            String? s;
            if (f.type == 'date') {
              final d = await showDatePicker(
                context: context,
                initialDate: DateTime.tryParse('$x') ?? DateTime.now(),
                firstDate: DateTime(2020),
                lastDate: DateTime(2100),
              );
              s = d?.toIso8601String().substring(0, 10);
            } else {
              final picked = await showTimePicker(
                context: context,
                initialTime: TimeOfDay.now(),
              );
              if (picked != null) {
                s = '${'${picked.hour}'.padLeft(2, '0')}:${'${picked.minute}'.padLeft(2, '0')}';
              }
            }
            if (s != null && mounted) setState(() => v[f.key] = s);
          },
          child: InputDecorator(
            isEmpty: false,
            decoration: InputDecoration(
              labelText: t(f.label),
              suffixIcon: x == null
                  ? Icon(
                      f.type == 'date'
                          ? Icons.calendar_today_outlined
                          : Icons.schedule_rounded,
                      size: 20,
                    )
                  : IconButton(
                      tooltip: t('delete'),
                      icon: const Icon(Icons.close_rounded, size: 20),
                      onPressed: () => setState(() => v[f.key] = null),
                    ),
            ),
            child: Text(
              x?.toString() ?? t('select'),
              style: _body(
                context,
                size: 16,
                color: x == null ? context.muted : context.ink,
              ),
            ),
          ),
        );
      case 'list':
        {
          final rows = List.from(x ?? []);
          void edit(int? i) => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => FormPage(
                t(f.label),
                f.sub!,
                i == null ? {} : Json.from(rows[i]),
                (r) async {
                  setState(() {
                    i == null
                        ? rows.add(r)
                        : rows[i] = {...r, ...hiddenValues(Json.from(rows[i]))};
                    v[f.key] = rows;
                  });
                },
              ),
            ),
          );
          return _FieldGroup(
            label: t(f.label),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var i = 0; i < rows.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Material(
                      color: context.tint,
                      borderRadius: BorderRadius.circular(10),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () => edit(i),
                        child: Padding(
                          padding: const EdgeInsets.only(left: 12),
                          child: Row(
                            children: [
                              Icon(
                                Icons.menu_book_outlined,
                                size: 20,
                                color: context.brand,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  '${rows[i]['name']}',
                                  style: _body(
                                    context,
                                    size: 14,
                                    color: context.ink,
                                  ),
                                ),
                              ),
                              IconButton(
                                tooltip: t('delete'),
                                icon: const Icon(Icons.close_rounded),
                                onPressed: () => setState(
                                  () => v[f.key] = rows..removeAt(i),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                GrsButton(
                  label: '${t('add')}: ${t(f.label)}',
                  icon: Icons.add_rounded,
                  variant: GrsButtonVariant.outline,
                  size: GrsButtonSize.small,
                  isFullWidth: true,
                  onPressed: () => edit(null),
                ),
              ],
            ),
          );
        }
      default:
        final long = f.type == 'text' && _longText.contains(f.key);
        return VoiceField(
          key: ValueKey('voice-${f.key}'),
          initialValue: x?.toString(),
          kind: f.type == 'int' ? VoiceKind.number : VoiceKind.text,
          onChanged: (s) => setState(() => v[f.key] = s),
          builder: (controller, mic) => TextFormField(
            controller: controller,
            decoration: InputDecoration(labelText: t(f.label), suffixIcon: mic),
            keyboardType: f.type == 'int'
                ? TextInputType.number
                : long
                ? TextInputType.multiline
                : null,
            minLines: long ? 2 : 1,
            maxLines: long ? 4 : 1,
            textCapitalization: f.type == 'text'
                ? TextCapitalization.sentences
                : TextCapitalization.none,
            onChanged: (s) => setState(() => v[f.key] = s),
          ),
        );
    }
  }

  /// Two-level picker: main topic (1, 2, ...) expands to its programmes (1.1, 1.2, ...).
  Future<String?> _pickProgramme(F f, String current) {
    final opts = f.options!;
    final groups = [
      for (final e in opts.entries)
        if (e.key.startsWith('#')) MapEntry(e.key.substring(1), e.value),
    ];
    return showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (c) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        maxChildSize: 0.95,
        builder: (c, scroll) => ListView(
          controller: scroll,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          children: [
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(t(f.label), style: _title(c, size: 18)),
            ),
            for (final g in groups)
              if (opts.keys.any((k) => k.startsWith('${g.key}.')))
                Theme(
                  data: Theme.of(c).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    key: PageStorageKey('grp-${g.key}'),
                    initiallyExpanded: current.startsWith('${g.key}.'),
                    tilePadding: const EdgeInsets.symmetric(horizontal: 4),
                    leading: _IconTile(Icons.folder_open_rounded, size: 36),
                    title: Text(
                      '${g.key}. ${g.value}',
                      style: _title(c),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                    children: [
                      for (final p in opts.entries)
                        if (!p.key.startsWith('#') &&
                            p.key.startsWith('${g.key}.'))
                          ListTile(
                            contentPadding: const EdgeInsets.only(
                              left: 32,
                              right: 8,
                            ),
                            selected: p.key == current,
                            title: Text(
                              '${p.key}  ${p.value}',
                              style: _body(c, size: 14, color: c.ink),
                            ),
                            trailing: p.key == current
                                ? Icon(
                                    Icons.check_circle_rounded,
                                    color: c.brand,
                                  )
                                : null,
                            onTap: () => Navigator.pop(c, p.key),
                          ),
                    ],
                  ),
                )
              else if (opts.containsKey(g.key))
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                  selected: g.key == current,
                  leading: _IconTile(Icons.folder_open_rounded, size: 36),
                  title: Text(
                    '${g.key}. ${g.value}',
                    style: _title(c),
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                  ),
                  trailing: g.key == current
                      ? Icon(Icons.check_circle_rounded, color: c.brand)
                      : null,
                  onTap: () => Navigator.pop(c, g.key),
                ),
          ],
        ),
      ),
    );
  }

  /// Monthly plan: show "programmes" and "beneficiaries" side by side per month.
  Widget? monthRow(F f) {
    final m = RegExp(r'^n(\d+)$').firstMatch(f.key)?.group(1);
    if (m == null || f.type != 'int') return null;
    // Programmes without a target have no beneficiaries field.
    if (!widget.fields.any((x) => x.key == 'b$m')) return null;
    return _FieldGroup(
      label: t('m.$m'),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: field(F('n$m', 'plan.programmes', 'int'))),
          const SizedBox(width: 12),
          Expanded(child: field(F('b$m', 'plan.beneficiaries', 'int'))),
        ],
      ),
    );
  }

  Future<void> confirmLeave() async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        icon: const Icon(Icons.edit_note_rounded, size: 32),
        title: Text(t('plan.unsaved'), textAlign: TextAlign.center),
        actionsAlignment: MainAxisAlignment.spaceEvenly,
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: Text(t('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text(t('confirm')),
          ),
        ],
      ),
    );
    if (leave == true && mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final visible = widget.fields.where((f) => f.when?.call(v) ?? true);
    return PopScope(
      canPop: jsonEncode(v) == _baseline || busy,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) confirmLeave();
      },
      child: Scaffold(
        appBar: AppBar(title: Text(widget.title)),
        body: ListView(
          controller: _scroll,
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          children: [
            for (final f in visible)
              if (!RegExp(r'^b\d+$').hasMatch(f.key) || f.type != 'int')
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: KeyedSubtree(
                    key: ValueKey('${f.key}#$_gen'),
                    child: monthRow(f) ?? field(f),
                  ),
                ),
          ],
        ),
        bottomNavigationBar: SafeArea(
          child: Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            decoration: BoxDecoration(
              color: context.surface,
              border: Border(top: BorderSide(color: context.line)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                GrsButton(
                  label: t('save'),
                  icon: Icons.check_rounded,
                  size: GrsButtonSize.large,
                  isFullWidth: true,
                  isLoading: busy,
                  onPressed: busy ? null : save,
                ),
                if (_canNext) ...[
                  const SizedBox(height: 8),
                  GrsButton(
                    label: t('save_next_day'),
                    icon: Icons.skip_next_rounded,
                    variant: GrsButtonVariant.outline,
                    isFullWidth: true,
                    onPressed: busy ? null : () => save(next: true),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Home (SDA / DC)
// ─────────────────────────────────────────────────────────────────────────────

class SdaHomeScreen extends ConsumerStatefulWidget {
  const SdaHomeScreen({super.key});
  @override
  ConsumerState<SdaHomeScreen> createState() => _SdaHomeState();
}

class _SdaHomeState extends ConsumerState<SdaHomeScreen> {
  List ds = [];
  String? dsId, error;
  bool get isDc => ref.read(authProvider).profile?.role == 'dc';

  late final store = SdaStore(
    ref.read(authProvider).profile!.id,
    (m, p, body, d, [key]) => ref
        .read(apiClientProvider)
        .sda(m, p, body: body, dsId: d, idempotencyKey: key),
  );
  late final net = Connectivity().onConnectivityChanged.listen((_) => sync());

  Future<dynamic> call(String m, String p, [Object? body]) =>
      store.call(m, p, body, isDc ? dsId : null);

  Future<void> sync() async {
    await store.flush();
    if (mounted) setState(() {});
  }

  /// Downloads everything the four forms need, so they open offline.
  Future<void> prefetch() async {
    final now = DateTime.now().toIso8601String();
    for (final p in [
      'forms',
      'pethikada',
      'context',
      'programmes',
      'plan?year=${now.substring(0, 4)}',
      'activities?month=${now.substring(0, 7)}',
      'upcoming?month=${now.substring(0, 7)}',
    ]) {
      try {
        await call('GET', p);
      } catch (_) {}
    }
    if (mounted) setState(() {});
  }

  @override
  void initState() {
    super.initState();
    net;
    load();
  }

  @override
  void dispose() {
    net.cancel();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final list = await call('GET', 'ds-divisions') as List;
      if (mounted) {
        setState(() {
          ds = list;
          error = null;
          if (list.length == 1) dsId = list.first['id'];
        });
      }
      if (dsId != null) prefetch();
    } catch (e) {
      if (mounted) setState(() => error = '$e');
    }
  }

  static const _icons = [
    Icons.domain_outlined,
    Icons.calendar_month_outlined,
    Icons.task_alt_outlined,
    Icons.pending_actions_outlined,
  ];

  Widget hero(BuildContext context) {
    final p = ref.watch(authProvider).profile;
    final isOnline = ref.watch(connectivityProvider);
    final pending = store.queue.length;
    const onHero = Colors.white;
    final onHeroSoft = Colors.white.withValues(alpha: 0.78);
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: context.isDark
            ? GrsColors.heroBannerBgDark
            : GrsColors.heroBannerBg,
        borderRadius: GrsRadii.card,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.16),
                  borderRadius: GrsRadii.chip,
                ),
                child: Text(
                  isDc ? 'DC' : 'SDA',
                  style: GrsTypography.labelMedium(
                    color: onHero,
                    languageCode: lang,
                  ).copyWith(fontWeight: FontWeight.w700, letterSpacing: 0.6),
                ),
              ),
              const Spacer(),
              // Online / offline indicator (same as Level 4 / team member home)
              Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(
                  color: isOnline
                      ? GrsColors.syncSynced
                      : const Color(0xFFF59E0B),
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              if (!isOnline) ...[
                const Icon(
                  Icons.airplanemode_active_rounded,
                  size: 12,
                  color: Colors.white70,
                ),
                const SizedBox(width: 4),
              ],
              Text(
                isOnline ? tr('online') : tr('offline'),
                style: GrsTypography.labelSmall(
                  color: Colors.white.withValues(alpha: 0.90),
                  languageCode: lang,
                ).copyWith(fontWeight: FontWeight.w600),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            p?.fullName ?? '',
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: GrsTypography.headlineMedium(
              color: onHero,
              languageCode: lang,
            ),
          ),
          if (p != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                p.dsName ?? p.userCode,
                style: _body(context, size: 14, color: onHeroSoft),
              ),
            ),
          const SizedBox(height: 16),
          Row(
            children: [
              if (pending > 0)
                Flexible(
                  child: GrsSyncBadge(
                    status: GrsSyncStatus.pending,
                    label: '${t('x.pending')}: $pending',
                    languageCode: lang,
                  ),
                )
              else
                const Spacer(),
              if (pending > 0) const Spacer(),
              Material(
                color: Colors.white.withValues(alpha: 0.16),
                borderRadius: BorderRadius.circular(10),
                child: InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: sync,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 44),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.sync_rounded,
                            size: 18,
                            color: onHero,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            t('x.sync'),
                            style: GrsTypography.labelMedium(
                              color: onHero,
                              languageCode: lang,
                            ).copyWith(fontWeight: FontWeight.w600),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    lang = ref.watch(languageProvider);
    final forms = [
      t('nav.sda_pethikada'),
      t('nav.sda_plan'),
      t('nav.sda_activities'),
      t('nav.sda_upcoming'),
    ];
    final blurbs = [
      t('pk.subtitle'),
      t('plan.subtitle'),
      t('act.subtitle'),
      t('up.subtitle'),
    ];
    final failed = store.queue.where((o) => o['error'] != null).toList();
    final division = ds.where((d) => d['id'] == dsId).firstOrNull;

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 20,
        title: Text(
          tr('appTitle'),
          style: TextStyle(
            fontSize: 20,
            fontWeight: FontWeight.w700,
            letterSpacing: -0.5,
            color: context.ink,
          ),
        ),
        actions: [
          const LanguagePickerWidget(),
          IconButton(
            tooltip: tr('settings'),
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => context.push('/settings'),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          await sync();
          await load();
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            hero(context),
            if (!ref.watch(connectivityProvider)) ...[
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: const BorderRadius.all(Radius.circular(10)),
                child: GrsOfflineBanner(message: tr('offlineBannerMessage')),
              ),
            ],
            const SizedBox(height: 16),
            if (error != null)
              Container(
                margin: const EdgeInsets.only(bottom: 16),
                padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                decoration: BoxDecoration(
                  color: context.dangerBg,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.error_outline_rounded,
                      color: GrsColors.syncRejected,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        error!,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: _body(
                          context,
                          size: 13,
                          color: GrsColors.syncRejected,
                        ),
                      ),
                    ),
                    TextButton(onPressed: load, child: Text(t('x.retry'))),
                  ],
                ),
              ),
            if (isDc)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: dsId,
                  icon: const Icon(Icons.keyboard_arrow_down_rounded),
                  decoration: InputDecoration(
                    labelText: t('ds_division'),
                    prefixIcon: const Icon(Icons.location_city_outlined),
                  ),
                  items: [
                    for (final d in ds)
                      DropdownMenuItem(
                        value: d['id'] as String,
                        child: Text(nameOf(d), overflow: TextOverflow.ellipsis),
                      ),
                  ],
                  onChanged: (s) {
                    setState(() => dsId = s);
                    prefetch();
                  },
                ),
              )
            else if (division != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: GrsReadOnlyBadge(
                  label: t('ds_division'),
                  value: nameOf(division),
                  languageCode: lang,
                ),
              ),
            _SectionHeader(t('nav.sda_records')),
            for (final i in const [1, 2, 3, 0])
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Opacity(
                  opacity: dsId == null ? 0.5 : 1,
                  child: GrsCard(
                    onTap: dsId == null
                        ? null
                        : () async {
                            await Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => ModulePage(i, forms[i], call),
                              ),
                            );
                            if (mounted) setState(() {});
                          },
                    child: Row(
                      children: [
                        _IconTile(_icons[i]),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                forms[i],
                                style: _title(context, size: 16),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const SizedBox(height: 2),
                              Text(
                                blurbs[i],
                                style: _body(context),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        Icon(Icons.chevron_right_rounded, color: context.muted),
                      ],
                    ),
                  ),
                ),
              ),
            if (failed.isNotEmpty) ...[
              _SectionHeader(t('x.pending'), count: failed.length),
              for (final op in failed)
                Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.fromLTRB(14, 8, 4, 8),
                  decoration: BoxDecoration(
                    color: context.dangerBg,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.error_rounded,
                        color: GrsColors.syncRejected,
                        size: 20,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${op['p']}',
                              style: _title(context, size: 14),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            Text(
                              '${op['error']}',
                              style: _body(context, size: 12),
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: t('delete'),
                        icon: const Icon(Icons.delete_outline_rounded),
                        onPressed: () async {
                          final ok = await showDialog<bool>(
                            context: context,
                            builder: (c) => AlertDialog(
                              title: Text(t('confirm_delete')),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(c, false),
                                  child: Text(t('cancel')),
                                ),
                                TextButton(
                                  onPressed: () => Navigator.pop(c, true),
                                  child: Text(t('delete')),
                                ),
                              ],
                            ),
                          );
                          if (ok != true || !mounted) return;
                          store.queue.remove(op);
                          await store.save();
                          setState(() {});
                        },
                      ),
                    ],
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Module page (Pethikada / Plan / Activities / Upcoming)
// ─────────────────────────────────────────────────────────────────────────────

class ModulePage extends StatefulWidget {
  const ModulePage(this.index, this.title, this.call, {super.key});
  final int index;
  final String title;
  final Call call;
  @override
  State<ModulePage> createState() => _ModuleState();
}

class _ModuleState extends State<ModulePage> {
  DateTime month = DateTime(DateTime.now().year, DateTime.now().month);
  Json? data;
  String? error;
  String get ym => month.toIso8601String().substring(0, 7);
  String get kind => widget.index == 2 ? 'activities' : 'upcoming';

  @override
  void initState() {
    super.initState();
    load();
  }

  int _latestLoad = 0;

  Future<void> load() async {
    // A slower, older load must not replace the period now on screen.
    final request = ++_latestLoad;
    final year = month.year;
    final period = ym;
    setState(() {
      data = null;
      error = null;
    });
    try {
      final c = widget.call;
      final Json d = {};
      try {
        d['forms'] = await c('GET', 'forms');
      } catch (_) {
        // Never downloaded: the forms open without extra questions.
        d['forms'] = <String, dynamic>{};
      }
      if (widget.index == 0) {
        d.addAll(Json.from(await c('GET', 'pethikada')));
      } else {
        d.addAll(Json.from(await c('GET', 'programmes')));
        if (widget.index == 1) {
          final plan = await c('GET', 'plan?year=$year');
          d['cells'] = plan['cells'];
          d['extra'] = plan['extra'];
        } else {
          d.addAll(Json.from(await c('GET', 'context')));
          final res = await c('GET', '$kind?month=$period');
          d['rows'] = res['items']
            ..sort(
              (a, b) => '${a['entryDate']}'.compareTo('${b['entryDate']}'),
            );
          d['cells'] = widget.index == 3
              ? (await c('GET', 'plan?year=$year'))['cells']
              : [];
        }
      }
      if (mounted && request == _latestLoad) setState(() => data = d);
    } catch (e) {
      if (mounted && request == _latestLoad) {
        setState(
          () => error = e is SocketException || '$e'.contains('ClientException')
              ? t('x.offline')
              : '$e',
        );
      }
    }
  }

  Future<void> open(
    String title,
    List<F> fields,
    Json initial,
    Future<void> Function(Json) onSave, {
    String? nextDayKey,
  }) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) =>
            FormPage(title, fields, initial, onSave, nextDayKey: nextDayKey),
      ),
    );
    load();
  }

  Future<void> confirmDelete(String path) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        icon: const Icon(
          Icons.delete_outline_rounded,
          size: 32,
          color: GrsColors.syncRejected,
        ),
        title: Text(t('confirm_delete'), textAlign: TextAlign.center),
        actionsAlignment: MainAxisAlignment.spaceEvenly,
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: Text(t('cancel')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: GrsColors.syncRejected,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(c, true),
            child: Text(t('delete')),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.call('DELETE', path);
      load();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Widget row(
    String title,
    String subtitle,
    VoidCallback onTap, {
    String? deletePath,
    Widget? leading,
    Widget? badge,
    Widget? footer,
  }) => _RecordCard(
    title: title,
    subtitle: subtitle,
    onTap: onTap,
    leading: leading,
    badge: badge,
    footer: footer,
    onDelete: deletePath == null ? null : () => confirmDelete(deletePath),
  );

  List<Widget> pethikada(Json d) {
    List<Widget> section(
      String label,
      String path,
      List<F> base,
      String emptyKey,
    ) {
      final items = d[path] as List;
      final fields = [
        ...base,
        ExtraF(
          d['forms'][path == 'schools' ? 'sda_school' : 'sda_institute']
              as Map?,
        ),
      ];
      return [
        _SectionHeader(
          label,
          count: items.length,
          action: IconButton.filledTonal(
            tooltip: t('add'),
            icon: const Icon(Icons.add_rounded),
            onPressed: () =>
                path == 'institutes' &&
                    d['profile']?['noVocationalInstitute'] == true
                ? toast(context, t('pk.no_institute_blocked'))
                : open(
                    label,
                    fields,
                    {},
                    (b) async => widget.call('POST', 'pethikada/$path', b),
                  ),
          ),
        ),
        if (items.isEmpty) _EmptyState(Icons.inbox_outlined, t(emptyKey)),
        for (final r in items)
          row(
            '${r['name']}',
            t(
              'medium.${r['medium']}|type.${r['schoolType'] ?? r['instituteType']}',
            ),
            () => open(
              label,
              fields,
              Json.from(r),
              (b) async =>
                  widget.call('PATCH', 'pethikada/$path/${r['id']}', b),
            ),
            deletePath: 'pethikada/$path/${r['id']}',
            leading: _IconTile(
              path == 'schools' ? Icons.school_outlined : Icons.build_outlined,
              size: 40,
            ),
          ),
      ];
    }

    return [
      row(
        t('pk.title'),
        '${t('pk.system_gn_count')}: ${d['suggestedGnDivisionCount'] ?? '-'}',
        () => open(
          t('pk.title'),
          [...profileFields, ExtraF(d['forms']['sda_profile'] as Map?)],
          Json.from(
            d['profile'] ?? {'gnDivisionCount': d['suggestedGnDivisionCount']},
          ),
          (b) async => widget.call('PUT', 'pethikada/profile', b),
        ),
        leading: const _IconTile(Icons.apartment_outlined),
      ),
      ...section(
        t('pk.sec_schools'),
        'schools',
        schoolFields,
        'pk.empty_schools',
      ),
      ...section(
        t('pk.sec_institutes'),
        'institutes',
        instituteFields,
        'pk.empty_institutes',
      ),
    ];
  }

  int total(Iterable cells, String key) =>
      cells.fold<int>(0, (n, c) => n + _n(c[key]));

  List<Widget> plan(Json d) {
    final cells = d['cells'] as List;
    Widget programme(Map p) {
      final mine = cells.where((c) => c['programmeCode'] == p['code']);
      return row(
        '${p['code']}. ${nameOf(p)}',
        '',
        () => open(
          '${nameOf(p)} (${month.year})',
          [
            for (var m = 1; m <= 12; m++) ...[
              F('n$m', 'm.$m|plan.programmes', 'int'),
              if (p['hasTarget'] != false)
                F('b$m', 'm.$m|plan.beneficiaries', 'int'),
            ],
          ],
          {
            for (final c in mine) ...{
              'n${c['month']}': c['programmesCount'],
              'b${c['month']}': c['beneficiaries'],
            },
          },
          (v) async {
            // Send only edited months, with the values they were edited from,
            // so the server can refuse to overwrite someone else's change.
            final before = {for (final c in mine) c['month']: c};
            final changed = <Map<String, dynamic>>[];
            for (var m = 1; m <= 12; m++) {
              final previousCount = _n(before[m]?['programmesCount']);
              final previousBeneficiaries = _n(before[m]?['beneficiaries']);
              final count = _n(v['n$m']);
              if (count == previousCount &&
                  _n(v['b$m']) == previousBeneficiaries) {
                continue;
              }
              changed.add({
                'programmeCode': p['code'],
                'month': m,
                'programmesCount': count,
                'beneficiaries': v['b$m'],
                'previousCount': previousCount,
                'previousBeneficiaries': previousBeneficiaries,
              });
            }
            await widget.call('PUT', 'plan', {
              'year': month.year,
              'cells': changed,
            });
          },
        ),
        footer: Wrap(
          spacing: 8,
          runSpacing: 6,
          children: [
            _Pill(
              '${t('plan.programmes')}: ${total(mine, 'programmesCount')}',
              icon: Icons.event_note_outlined,
            ),
            _Pill(
              '${t('plan.beneficiaries')}: ${total(mine, 'beneficiaries')}',
              icon: Icons.groups_outlined,
            ),
          ],
        ),
      );
    }

    final extra = ExtraF(d['forms']['sda_plan'] as Map?);
    final extraForm = extra.form({'extra': d['extra']});

    return [
      // Extra questions are answered once per plan year.
      if (extraForm != null)
        row(
          '${extraForm['title']} (${month.year})',
          '',
          () => open(
            '${extraForm['title']}',
            [extra],
            {'extra': d['extra']},
            (v) async => widget.call('PUT', 'plan', {
              'year': month.year,
              'cells': [],
              'extra': v['extra'],
            }),
          ),
        ),
      for (final g in d['groups'] as List)
        if ((d['programmes'] as List).any(
          (p) => p['inPlan'] == true && p['group'] == g['group'],
        )) ...[
          _SectionHeader(nameOf(g)),
          for (final p in d['programmes'] as List)
            if (p['inPlan'] == true && p['group'] == g['group']) programme(p),
        ],
    ];
  }

  String get defaultDate {
    final n = DateTime.now();
    return month.year == n.year && month.month == n.month
        ? _dayStr(n)
        : '$ym-01';
  }

  void entry(Json d, Json? r, {String? date}) {
    final byCode = {
      for (final p in d['programmes'] as List) p['code'] as String: p,
    };
    dynamic p(Json v) => byCode[v['programmeCode']];
    bool place(Json v, List<String> types) =>
        types.contains(p(v)?['placeType']);
    final fields = [
      F(
        'entryDate',
        'date',
        'day',
        kind == 'activities' ? const {'max': 'today'} : null,
      ),
      F('programmeCode', 'entry.programme', 'programme', {
        for (final g in d['groups'] as List) '#${g['group']}': nameOf(g),
        for (final e in byCode.entries) e.key: nameOf(e.value),
      }),
      F(
        'activityText',
        'entry.activity_text',
        'text',
        null,
        (v) => p(v)?['requiresText'] == true,
      ),
      F('gnId', 'entry.gn_division', 'choice', {
        for (final g in d['gnDivisions'] as List)
          g['id']: '${g['gnNumber']} ${g['gnName']}',
      }, (v) => place(v, ['gn', 'school_gn'])),
      F('schoolId', 'entry.school', 'choice', {
        for (final s in d['schools'] as List) s['id']: s['name'],
      }, (v) => place(v, ['school', 'school_gn'])),
      F(
        'placeText',
        'entry.exact_place',
        'text',
        null,
        (v) => place(v, ['gn', 'school_gn', 'free_text']),
      ),
      F(
        'beneficiariesCount',
        'entry.beneficiaries',
        'int',
        null,
        (v) => p(v)?['hasBeneficiaries'] != false,
      ),
      F(
        '_office',
        'entry.ds_office',
        'info',
        null,
        (v) => place(v, ['ds_office']),
      ),
      F(
        '_district',
        'entry.district_secretariat',
        'info',
        null,
        (v) => place(v, ['district_secretariat']),
      ),
      const F('remarks', 'entry.remarks'),
      ExtraF(
        d['forms'][kind == 'activities' ? 'sda_activity' : 'sda_upcoming']
            as Map?,
      ),
      if (kind == 'upcoming' && r != null) ...[
        F('status', 'up.status', 'choice', opts('up', 'planned,cancelled')),
        F(
          'cancellationReason',
          'up.cancel_reason',
          'text',
          null,
          (v) => v['status'] == 'cancelled',
        ),
      ],
    ];
    open(
      t('${kind == 'upcoming' ? 'up' : 'act'}.${r == null ? 'add' : 'edit'}'),
      fields,
      r ?? {'entryDate': date ?? defaultDate},
      (b) async => widget.call(
        r == null ? 'POST' : 'PATCH',
        r == null ? kind : '$kind/${r['id']}',
        b,
      ),
      nextDayKey: r == null ? 'entryDate' : null,
    );
  }

  Widget entryCard(Json d, Json r) {
    final i = widget.index;
    final programmes = d['programmes'] as List;
    final prog = programmes.firstWhere(
      (p) => p['code'] == r['programmeCode'],
      orElse: () => <String, dynamic>{'nameEn': '${r['programmeCode']}'},
    );
    final cancelled = r['status'] == 'cancelled';
    final planRef =
        (d['cells'] as List)
            .where(
              (c) =>
                  c['programmeCode'] == r['programmeCode'] &&
                  c['month'] == month.month,
            )
            .firstOrNull?['programmesCount'] ??
        '-';

    final details = [
      r['activityText'],
      r['placeText'],
      r['school']?['name'],
      r['gn']?['gnName'],
      if (r['beneficiariesCount'] != null)
        '${t('plan.beneficiaries')}: ${r['beneficiariesCount']}',
      r['remarks'],
      r['cancellationReason'],
    ].where((x) => x != null && x != '').join(' · ');

    return row(
      '${r['programmeCode']}  ${nameOf(prog)}',
      details,
      () => entry(d, Json.from(r)),
      deletePath: '$kind/${r['id']}',
      badge: i == 3
          ? _Pill(
              t('up.${r['status']}'),
              icon: cancelled ? Icons.cancel_outlined : Icons.schedule_rounded,
              fg: cancelled ? GrsColors.syncRejected : null,
              bg: cancelled ? context.dangerBg : null,
            )
          : null,
      footer: i == 3
          ? Row(
              children: [
                _Pill('${t('entry.plan_ref')}: $planRef'),
                const Spacer(),
                TextButton(
                  style: TextButton.styleFrom(
                    minimumSize: const Size(48, 40),
                    foregroundColor: cancelled
                        ? context.brand
                        : GrsColors.syncRejected,
                  ),
                  onPressed: () async {
                    if (!cancelled) {
                      return open(
                        t('up.cancel_programme'),
                        const [F('cancellationReason', 'up.cancel_reason')],
                        {},
                        (b) async => widget.call('PATCH', '$kind/${r['id']}', {
                          ...b,
                          'status': 'cancelled',
                        }),
                      );
                    }
                    try {
                      await widget.call('PATCH', '$kind/${r['id']}', {
                        'status': 'planned',
                      });
                      load();
                    } catch (e) {
                      if (mounted) toast(context, e);
                    }
                  },
                  child: Text(
                    t(cancelled ? 'up.reinstate' : 'up.cancel_programme'),
                  ),
                ),
              ],
            )
          : null,
    );
  }

  Widget daySection(Json d, DateTime date, List items, DateTime today) {
    final isToday = date == today;
    final canAdd = widget.index == 3 || !date.isAfter(today);
    final key = _dayStr(date);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: isToday ? context.brand : context.brandSoft,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    '${date.day}',
                    style: _title(context, size: 16).copyWith(
                      color: isToday ? Colors.white : context.onBrandSoft,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    MaterialLocalizations.of(context).formatMediumDate(date),
                    style: _title(context, size: 14),
                  ),
                ),
                if (items.isNotEmpty) _Pill('${items.length}'),
                if (canAdd)
                  IconButton(
                    tooltip: t('entry.add_for_day'),
                    icon: Icon(
                      Icons.add_circle_outline_rounded,
                      color: context.brand,
                    ),
                    onPressed: () => entry(d, null, date: key),
                  )
                else
                  const SizedBox(width: 8),
              ],
            ),
          ),
          if (items.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: context.tint,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(t('entry.no_programmes'), style: _body(context)),
            )
          else
            for (final r in items) entryCard(d, Json.from(r)),
        ],
      ),
    );
  }

  List<Widget> days(Json d) {
    final byDay = <String, List>{};
    for (final r in d['rows'] as List) {
      final k = '${r['entryDate']}'.substring(0, 10);
      (byDay[k] ??= []).add(r);
    }
    final n = DateTime.now();
    final today = DateTime(n.year, n.month, n.day);
    final count = DateTime(month.year, month.month + 1, 0).day;
    return [
      for (var day = 1; day <= count; day++)
        daySection(
          d,
          DateTime(month.year, month.month, day),
          byDay[_dayStr(DateTime(month.year, month.month, day))] ?? const [],
          today,
        ),
    ];
  }

  Widget periodBar() {
    final i = widget.index;
    void shift(int dir) {
      month = DateTime(
        month.year + (i == 1 ? dir : 0),
        month.month + (i == 1 ? 0 : dir),
      );
      load();
    }

    return Container(
      margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      decoration: BoxDecoration(
        color: context.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.line),
      ),
      child: Row(
        children: [
          IconButton(
            tooltip: MaterialLocalizations.of(context).previousMonthTooltip,
            icon: const Icon(Icons.chevron_left_rounded),
            onPressed: () => shift(-1),
          ),
          Expanded(
            child: Text(
              i == 1
                  ? '${month.year}'
                  : '${t('m.${month.month}')} ${month.year}',
              textAlign: TextAlign.center,
              style: _title(context, size: 16),
            ),
          ),
          IconButton(
            tooltip: MaterialLocalizations.of(context).nextMonthTooltip,
            icon: const Icon(Icons.chevron_right_rounded),
            onPressed: () => shift(1),
          ),
        ],
      ),
    );
  }

  Widget summary(Json d) {
    final i = widget.index;
    final int programmes;
    final int beneficiaries;
    if (i == 1) {
      final cells = d['cells'] as List;
      programmes = total(cells, 'programmesCount');
      beneficiaries = total(cells, 'beneficiaries');
    } else {
      final rows = (d['rows'] as List)
          .where((r) => i != 3 || r['status'] != 'cancelled')
          // Codes 11-14 are leave and holidays, not programmes.
          .where(
            (r) => !const {'11', '12', '13', '14'}.contains(r['programmeCode']),
          )
          .toList();
      programmes = rows.length;
      beneficiaries = total(rows, 'beneficiariesCount');
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: [
          Expanded(
            child: _Stat(
              Icons.event_note_outlined,
              t('plan.programmes'),
              programmes,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: _Stat(
              Icons.groups_outlined,
              t('plan.beneficiaries'),
              beneficiaries,
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final i = widget.index;
    const blurbs = [
      'pk.subtitle',
      'plan.subtitle',
      'act.subtitle',
      'up.subtitle',
    ];

    Widget body() {
      if (error != null) return _ErrorState(error!, load);
      if (d == null) return const Center(child: CircularProgressIndicator());
      return RefreshIndicator(
        onRefresh: load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
          children: [
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(t(blurbs[i]), style: _body(context, size: 14)),
            ),
            if (i > 0) summary(d),
            ...switch (i) {
              0 => pethikada(d),
              1 => plan(d),
              _ => days(d),
            },
          ],
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      floatingActionButton: i > 1 && d != null
          ? FloatingActionButton.extended(
              onPressed: () => entry(d, null),
              icon: const Icon(Icons.add_rounded),
              label: Text(t(i == 2 ? 'act.add' : 'up.add')),
            )
          : null,
      body: Column(
        children: [
          if (i > 0) periodBar(),
          Expanded(child: body()),
        ],
      ),
    );
  }
}
