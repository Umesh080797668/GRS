import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../l10n/l10n.dart';
import '../../providers/database_provider.dart';
import '../../providers/sync_provider.dart';
import 'visit_section.dart';
import '../../widgets/l10n_text.dart';

/// Houses still to reach, earliest planned revisit first.
class RevisitsScreen extends ConsumerWidget {
  const RevisitsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = GrsL10n.of(context);
    final revision = ref.watch(recordsRevisionProvider);
    final db = ref.watch(databaseProvider).value;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.get('revisitsTitle'))),
      body: db == null
          ? const Center(child: CircularProgressIndicator())
          : FutureBuilder<List<Map<String, dynamic>>>(
              key: ValueKey('r_$revision'),
              future: db.getRevisits(),
              builder: (context, snapshot) {
                final rows = snapshot.data;
                if (rows == null) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (rows.isEmpty) {
                  return Center(child: L10nText('revisitsEmpty'));
                }
                return ListView.builder(
                  itemCount: rows.length,
                  itemBuilder: (context, i) {
                    final r = rows[i];
                    return ListTile(
                      title: Text(
                        '${r['house_no']} · ${r['house_leader_name']}',
                      ),
                      subtitle: Text(
                        '${l10n.get('visit_${r['outcome']}')} · '
                        '${formatVisitTime(context, r['revisit_at'] as String)}',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => context.push('/houses/${r['household_id']}'),
                    );
                  },
                );
              },
            ),
    );
  }
}
