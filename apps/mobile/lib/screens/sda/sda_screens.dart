import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:connectivity_plus/connectivity_plus.dart';

import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import 'sda_offline.dart';
import '../../l10n/app_translations.dart';
import '../../providers/auth_provider.dart';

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

Json pick(Json row, List<F> fields) => {
  for (final f in fields) f.key: row[f.key],
};

void toast(BuildContext c, Object e) =>
    ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text('$e')));

class FormPage extends StatefulWidget {
  const FormPage(
    this.title,
    this.fields,
    this.initial,
    this.onSave, {
    super.key,
  });
  final String title;
  final List<F> fields;
  final Json initial;
  final Future<void> Function(Json) onSave;
  @override
  State<FormPage> createState() => _FormPageState();
}

class _FormPageState extends State<FormPage> {
  late final Json v = {...widget.initial};
  bool busy = false;

  Future<void> save() async {
    final out = <String, dynamic>{};
    for (final f in widget.fields.where(
      (f) => f.type != 'info' && (f.when?.call(v) ?? true),
    )) {
      var x = v[f.key];
      if (f.type == 'bool') x = x == true;
      if (f.type == 'multi') x = x ?? [];
      if (f.type == 'list') {
        x = [for (final r in (x ?? []) as List) pick(Json.from(r), f.sub!)];
      }
      if (f.type == 'int') x = int.tryParse('${x ?? ''}');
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
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        toast(context, e);
        setState(() => busy = false);
      }
    }
  }

  Widget field(F f) {
    final x = v[f.key];
    switch (f.type) {
      case 'info':
        return ListTile(title: Text(t(f.label)));
      case 'bool':
        return SwitchListTile(
          title: Text(t(f.label)),
          value: x == true,
          onChanged: (b) => setState(() => v[f.key] = b),
        );
      case 'choice':
        return DropdownButtonFormField<String>(
          isExpanded: true,
          initialValue: f.options!.containsKey(x) ? x as String : null,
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
        return Wrap(
          spacing: 8,
          children: [
            for (final o in f.options!.entries)
              FilterChip(
                label: Text(t(o.value)),
                selected: sel.contains(o.key),
                onSelected: (on) => setState(() {
                  on ? sel.add(o.key) : sel.remove(o.key);
                  v[f.key] = sel;
                }),
              ),
          ],
        );
      case 'date':
      case 'time':
        return ListTile(
          title: Text(t(f.label)),
          subtitle: Text(x?.toString() ?? t('select')),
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
              final t = await showTimePicker(
                context: context,
                initialTime: TimeOfDay.now(),
              );
              if (t != null) {
                s = '${'${t.hour}'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')}';
              }
            }
            if (s != null && mounted) setState(() => v[f.key] = s);
          },
        );
      case 'list':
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
                  i == null ? rows.add(r) : rows[i] = r;
                  v[f.key] = rows;
                });
              },
            ),
          ),
        );
        return Column(
          children: [
            for (var i = 0; i < rows.length; i++)
              ListTile(
                title: Text('${rows[i]['name']}'),
                onTap: () => edit(i),
                trailing: IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: () => setState(() => v[f.key] = rows..removeAt(i)),
                ),
              ),
            TextButton(
              onPressed: () => edit(null),
              child: Text('${t('add')}: ${t(f.label)}'),
            ),
          ],
        );
      default:
        return TextFormField(
          initialValue: x?.toString(),
          decoration: InputDecoration(labelText: t(f.label)),
          keyboardType: f.type == 'int' ? TextInputType.number : null,
          onChanged: (s) => setState(() => v[f.key] = s),
        );
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: jsonEncode(v) == jsonEncode(widget.initial) || busy,
    onPopInvokedWithResult: (didPop, _) async {
      if (didPop) return;
      final leave = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(t('plan.unsaved')),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c, false),
              child: Text(t('cancel')),
            ),
            TextButton(
              onPressed: () => Navigator.pop(c, true),
              child: Text(t('confirm')),
            ),
          ],
        ),
      );
      if (leave == true && context.mounted) Navigator.pop(context);
    },
    child: Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final f in widget.fields.where((f) => f.when?.call(v) ?? true))
              KeyedSubtree(key: ValueKey(f.key), child: field(f)),
            const SizedBox(height: 16),
            FilledButton(onPressed: busy ? null : save, child: Text(t('save'))),
          ],
        ),
      ),
    ),
  );
}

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
    (m, p, body, d) =>
        ref.read(apiClientProvider).sda(m, p, body: body, dsId: d),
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

  @override
  Widget build(BuildContext context) {
    lang = ref.watch(languageProvider);
    final forms = [
      t('nav.sda_pethikada'),
      t('nav.sda_plan'),
      t('nav.sda_activities'),
      t('nav.sda_upcoming'),
    ];
    return Scaffold(
      appBar: AppBar(
        actions: [
          const LanguagePickerWidget(),
          IconButton(
            tooltip: t('x.sync'),
            icon: const Icon(Icons.sync),
            onPressed: sync,
          ),
          IconButton(
            icon: const Icon(Icons.settings),
            onPressed: () => context.push('/settings'),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (error != null)
            ListTile(
              title: Text(error!),
              trailing: TextButton(onPressed: load, child: Text(t('x.retry'))),
            ),
          if (isDc)
            DropdownButtonFormField<String>(
              decoration: InputDecoration(labelText: t('ds_division')),
              items: [
                for (final d in ds)
                  DropdownMenuItem(
                    value: d['id'] as String,
                    child: Text(nameOf(d)),
                  ),
              ],
              onChanged: (s) {
                setState(() => dsId = s);
                prefetch();
              },
            ),
          for (var i = 0; i < forms.length; i++)
            Card(
              child: ListTile(
                title: Text(forms[i]),
                enabled: dsId != null,
                trailing: const Icon(Icons.chevron_right),
                onTap: () async {
                  await Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => ModulePage(i, forms[i], call),
                    ),
                  );
                  if (mounted) setState(() {});
                },
              ),
            ),
          if (store.queue.isNotEmpty)
            ListTile(title: Text('${t('x.pending')}: ${store.queue.length}')),
          for (final op in store.queue.where((o) => o['error'] != null))
            ListTile(
              title: Text('${op['p']}'),
              subtitle: Text('${op['error']}'),
              trailing: IconButton(
                icon: const Icon(Icons.delete_outline),
                onPressed: () async {
                  store.queue.remove(op);
                  await store.save();
                  setState(() {});
                },
              ),
            ),
        ],
      ),
    );
  }
}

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

  Future<void> load() async {
    setState(() {
      data = null;
      error = null;
    });
    try {
      final c = widget.call;
      final Json d = {};
      if (widget.index == 0) {
        d.addAll(Json.from(await c('GET', 'pethikada')));
      } else {
        d.addAll(Json.from(await c('GET', 'programmes')));
        if (widget.index == 1) {
          d['cells'] = (await c('GET', 'plan?year=${month.year}'))['cells'];
        } else {
          d.addAll(Json.from(await c('GET', 'context')));
          final res = await c('GET', '$kind?month=$ym');
          d['rows'] = res['items']
            ..sort(
              (a, b) => '${a['entryDate']}${a['entryTime']}'.compareTo(
                '${b['entryDate']}${b['entryTime']}',
              ),
            );
          d['cells'] = widget.index == 3
              ? (await c('GET', 'plan?year=${month.year}'))['cells']
              : [];
        }
      }
      if (mounted) setState(() => data = d);
    } catch (e) {
      if (mounted) {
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
    Future<void> Function(Json) onSave,
  ) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => FormPage(title, fields, initial, onSave),
      ),
    );
    load();
  }

  Widget row(
    String title,
    String subtitle,
    VoidCallback onTap, [
    String? deletePath,
  ]) => ListTile(
    title: Text(title),
    subtitle: Text(subtitle),
    onTap: onTap,
    trailing: deletePath == null
        ? null
        : IconButton(
            icon: const Icon(Icons.delete_outline),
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
              if (ok != true) return;
              try {
                await widget.call('DELETE', deletePath);
                load();
              } catch (e) {
                if (mounted) toast(context, e);
              }
            },
          ),
  );

  List<Widget> pethikada(Json d) {
    List<Widget> section(String label, String path, List<F> fields) => [
      ListTile(
        title: Text(label, style: Theme.of(context).textTheme.titleMedium),
        trailing: IconButton(
          icon: const Icon(Icons.add),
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
      for (final r in d[path] as List)
        row(
          '${r['name']}',
          t(
            'medium.${r['medium']}|type.${r['schoolType'] ?? r['instituteType']}',
          ),
          () => open(
            label,
            fields,
            Json.from(r),
            (b) async => widget.call('PATCH', 'pethikada/$path/${r['id']}', b),
          ),
          'pethikada/$path/${r['id']}',
        ),
    ];
    return [
      row(
        t('pk.title'),
        '${t('pk.system_gn_count')}: ${d['suggestedGnDivisionCount'] ?? '-'}',
        () => open(
          t('pk.title'),
          profileFields,
          Json.from(
            d['profile'] ?? {'gnDivisionCount': d['suggestedGnDivisionCount']},
          ),
          (b) async => widget.call('PUT', 'pethikada/profile', b),
        ),
      ),
      ...section(t('pk.sec_schools'), 'schools', schoolFields),
      ...section(t('pk.sec_institutes'), 'institutes', instituteFields),
    ];
  }

  String sum(Iterable cells) =>
      '${t('plan.programmes')}: ${cells.fold<int>(0, (n, c) => n + (c['programmesCount'] as int? ?? 0))}, ${t('plan.beneficiaries')}: ${cells.fold<int>(0, (n, c) => n + (c['beneficiaries'] as int? ?? 0))}';

  List<Widget> plan(Json d) {
    final cells = d['cells'] as List;
    Widget programme(Map p) {
      final mine = cells.where((c) => c['programmeCode'] == p['code']);
      return row(
        '${p['code']}. ${nameOf(p)}',
        sum(mine),
        () => open(
          '${nameOf(p)} (${month.year})',
          [
            for (var m = 1; m <= 12; m++) ...[
              F('n$m', 'm.$m|plan.programmes', 'int'),
              F('b$m', 'm.$m|plan.beneficiaries', 'int'),
            ],
          ],
          {
            for (final c in mine) ...{
              'n${c['month']}': c['programmesCount'],
              'b${c['month']}': c['beneficiaries'],
            },
          },
          (v) async => widget.call('PUT', 'plan', {
            'year': month.year,
            'cells': [
              for (var m = 1; m <= 12; m++)
                {
                  'programmeCode': p['code'],
                  'month': m,
                  'programmesCount': v['n$m'] ?? 0,
                  'beneficiaries': v['b$m'],
                },
            ],
          }),
        ),
      );
    }

    return [
      for (final g in d['groups'] as List)
        if ((d['programmes'] as List).any(
          (p) => p['inPlan'] == true && p['group'] == g['group'],
        )) ...[
          ListTile(
            title: Text(
              nameOf(g),
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
          for (final p in d['programmes'] as List)
            if (p['inPlan'] == true && p['group'] == g['group']) programme(p),
        ],
      ListTile(title: Text(t('total')), subtitle: Text(sum(cells))),
    ];
  }

  void entry(Json d, Json? r) {
    final byCode = {
      for (final p in d['programmes'] as List) p['code'] as String: p,
    };
    dynamic p(Json v) => byCode[v['programmeCode']];
    bool place(Json v, List<String> types) =>
        types.contains(p(v)?['placeType']);
    final fields = [
      const F('entryDate', 'date', 'date'),
      const F('entryTime', 'time', 'time'),
      F('programmeCode', 'entry.programme', 'choice', {
        for (final e in byCode.entries) e.key: '${e.key}. ${nameOf(e.value)}',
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
      r ?? {'entryDate': '$ym-01'},
      (b) async => widget.call(
        r == null ? 'POST' : 'PATCH',
        r == null ? kind : '$kind/${r['id']}',
        b,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final i = widget.index;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      floatingActionButton: i > 1 && d != null
          ? FloatingActionButton(
              onPressed: () => entry(d, null),
              child: const Icon(Icons.add),
            )
          : null,
      body: Column(
        children: [
          if (i > 0)
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  icon: const Icon(Icons.chevron_left),
                  onPressed: () {
                    month = DateTime(
                      month.year - (i == 1 ? 1 : 0),
                      month.month - (i == 1 ? 0 : 1),
                    );
                    load();
                  },
                ),
                Text(i == 1 ? '${month.year}' : ym),
                IconButton(
                  icon: const Icon(Icons.chevron_right),
                  onPressed: () {
                    month = DateTime(
                      month.year + (i == 1 ? 1 : 0),
                      month.month + (i == 1 ? 0 : 1),
                    );
                    load();
                  },
                ),
              ],
            ),
          Expanded(
            child: error != null
                ? Center(
                    child: TextButton(
                      onPressed: load,
                      child: Text('$error\n${t('x.retry')}'),
                    ),
                  )
                : d == null
                ? const Center(child: CircularProgressIndicator())
                : ListView(
                    padding: const EdgeInsets.only(bottom: 80),
                    children: i == 0
                        ? pethikada(d)
                        : i == 1
                        ? plan(d)
                        : [
                            if ((d['rows'] as List).isEmpty)
                              ListTile(title: Text(t('entry.empty'))),
                            for (final (n, r)
                                in (d['rows'] as List).indexed) ...[
                              row(
                                '${n + 1}. ${r['entryDate']} ${r['entryTime'] ?? ''}  ${nameOf((d['programmes'] as List).firstWhere((p) => p['code'] == r['programmeCode']))}',
                                [
                                  r['activityText'],
                                  r['placeText'],
                                  r['school']?['name'],
                                  r['gn']?['gnName'],
                                  r['beneficiariesCount'],
                                  r['remarks'],
                                  if (i == 3) t('up.${r['status']}'),
                                  r['cancellationReason'],
                                  if (i == 3)
                                    '${t('entry.plan_ref')}: ${(d['cells'] as List).where((c) => c['programmeCode'] == r['programmeCode'] && c['month'] == month.month).firstOrNull?['programmesCount'] ?? '-'}',
                                ].where((x) => x != null && x != '').join(' · '),
                                () => entry(d, Json.from(r)),
                                '$kind/${r['id']}',
                              ),
                              if (i == 3)
                                TextButton(
                                  onPressed: () async {
                                    if (r['status'] != 'cancelled') {
                                      return open(
                                        t('up.cancel_programme'),
                                        const [
                                          F(
                                            'cancellationReason',
                                            'up.cancel_reason',
                                          ),
                                        ],
                                        {},
                                        (b) async => widget.call(
                                          'PATCH',
                                          '$kind/${r['id']}',
                                          {...b, 'status': 'cancelled'},
                                        ),
                                      );
                                    }
                                    try {
                                      await widget.call(
                                        'PATCH',
                                        '$kind/${r['id']}',
                                        {'status': 'planned'},
                                      );
                                      load();
                                    } catch (e) {
                                      if (context.mounted) toast(context, e);
                                    }
                                  },
                                  child: Text(
                                    t(
                                      r['status'] == 'cancelled'
                                          ? 'up.reinstate'
                                          : 'up.cancel_programme',
                                    ),
                                  ),
                                ),
                            ],
                          ],
                  ),
          ),
        ],
      ),
    );
  }
}
