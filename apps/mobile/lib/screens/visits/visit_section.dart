import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:uuid/uuid.dart';

import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/database_provider.dart';
import '../../providers/sync_provider.dart';
import '../../services/visit_service.dart';
import '../../widgets/l10n_text.dart';

String formatVisitTime(BuildContext context, String iso) {
  final at = DateTime.parse(iso).toLocal();
  final material = MaterialLocalizations.of(context);
  return '${material.formatMediumDate(at)}, '
      '${material.formatTimeOfDay(TimeOfDay.fromDateTime(at))}';
}

/// Visit history of one house, with the button that records a new visit.
class VisitSection extends ConsumerWidget {
  final String householdId;

  const VisitSection({super.key, required this.householdId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = GrsL10n.of(context);
    final revision = ref.watch(recordsRevisionProvider);
    final db = ref.watch(databaseProvider).value;
    if (db == null) return const SizedBox.shrink();

    return FutureBuilder<List<Map<String, dynamic>>>(
      key: ValueKey('v_${householdId}_$revision'),
      future: db.getVisits(householdId),
      builder: (context, snapshot) {
        final visits = snapshot.data ?? [];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            OutlinedButton.icon(
              icon: const Icon(Icons.door_front_door_outlined),
              label: L10nText('visitRecord'),
              onPressed: () async {
                final visit = await showModalBottomSheet<Map<String, Object?>>(
                  context: context,
                  isScrollControlled: true,
                  useSafeArea: true,
                  builder: (_) => _VisitSheet(
                    tried: [
                      DateTime.now(),
                      for (final v in visits)
                        DateTime.parse(v['visited_at'] as String),
                    ],
                  ),
                );
                if (visit == null) return;
                if (visit['revisit_at'] != null) {
                  try {
                    await Permission.notification.request();
                  } catch (_) {}
                }
                await db.addVisit({
                  ...visit,
                  'id': const Uuid().v4(),
                  'household_id': householdId,
                });
                ref.read(recordsRevisionProvider.notifier).increment();
                unawaited(flushVisits(db, ref.read(apiClientProvider)));
              },
            ),
            for (final v in visits.take(3))
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.get('visit_${v['outcome']}')),
                subtitle: Text(
                  formatVisitTime(context, v['visited_at'] as String),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _VisitSheet extends StatefulWidget {
  final List<DateTime> tried;

  const _VisitSheet({required this.tried});

  @override
  State<_VisitSheet> createState() => _VisitSheetState();
}

class _VisitSheetState extends State<_VisitSheet> {
  String? _outcome;
  int _missed = 1;
  String _reason = 'at_work';
  late String _slot = suggestSlot(widget.tried);

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final now = DateTime.now();
    final open = openVisitOutcomes.contains(_outcome);

    Widget choices(
      List<String> values,
      String? selected,
      String Function(String) label,
      void Function(String) onPick,
    ) => Wrap(
      spacing: 8,
      runSpacing: 4,
      children: [
        for (final v in values)
          ChoiceChip(
            label: Text(label(v)),
            selected: v == selected,
            onSelected: (_) => setState(() => onPick(v)),
          ),
      ],
    );

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.get('visitOutcome')),
          const SizedBox(height: 8),
          choices(
            const ['interviewed', 'partly', 'nobody_home', 'refused', 'vacant'],
            _outcome,
            (v) => l10n.get('visit_$v'),
            (v) => _outcome = v,
          ),
          if (_outcome == 'partly') ...[
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(child: L10nText('visitMissedCount')),
                IconButton(
                  tooltip: l10n.get('visitMissedFewer'),
                  icon: const Icon(Icons.remove),
                  onPressed: _missed > 1
                      ? () => setState(() => _missed--)
                      : null,
                ),
                Text('$_missed'),
                IconButton(
                  tooltip: l10n.get('visitMissedMore'),
                  icon: const Icon(Icons.add),
                  onPressed: _missed < 30
                      ? () => setState(() => _missed++)
                      : null,
                ),
              ],
            ),
            Text(l10n.get('visitMissedReason')),
            const SizedBox(height: 8),
            choices(
              const ['at_work', 'studying', 'away', 'other'],
              _reason,
              (v) => l10n.get('missed_$v'),
              (v) => _reason = v,
            ),
          ],
          if (open) ...[
            const SizedBox(height: 16),
            Text(l10n.get('visitRevisitWhen')),
            const SizedBox(height: 8),
            choices(
              visitSlots,
              _slot,
              (v) => formatVisitTime(
                context,
                nextVisitTime(v, now).toIso8601String(),
              ),
              (v) => _slot = v,
            ),
          ],
          const SizedBox(height: 20),
          FilledButton(
            onPressed: _outcome == null
                ? null
                : () => Navigator.pop<Map<String, Object?>>(context, {
                    'outcome': _outcome,
                    'visited_at': now.toUtc().toIso8601String(),
                    'missed_count': _outcome == 'partly' ? _missed : null,
                    'missed_reason': _outcome == 'partly' ? _reason : null,
                    'revisit_at': open
                        ? nextVisitTime(_slot, now).toUtc().toIso8601String()
                        : null,
                  }),
            child: L10nText('visitSave'),
          ),
        ],
      ),
    );
  }
}
