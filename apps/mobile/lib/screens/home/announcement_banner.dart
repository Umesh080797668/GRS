import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../providers/api_client_provider.dart';
import '../../providers/auth_provider.dart';
import '../../services/announcement_store.dart';

/// Latest corrections, falling back to the saved copy when offline.
final announcementsProvider =
    FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
      final profile = ref.watch(authProvider).profile;
      // Corrections are not addressed to DC accounts; the API would answer 403.
      if (profile == null || profile.role == 'dc') return [];
      final userId = profile.id;
      await AnnouncementStore.startChecks();
      return AnnouncementStore.load(ref.watch(apiClientProvider), userId);
    });

class AnnouncementBanner extends ConsumerWidget {
  const AnnouncementBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(announcementsProvider).valueOrNull ?? const [];
    if (items.isEmpty) return const SizedBox.shrink();
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 160),
      child: ListView(
        shrinkWrap: true,
        padding: EdgeInsets.zero,
        children: [
          for (final a in items)
            Card(
              child: ExpansionTile(
                onExpansionChanged: (open) {
                  final userId = ref.read(authProvider).profile?.id;
                  if (open && userId != null) {
                    AnnouncementStore.markRead(
                      ref.read(apiClientProvider),
                      userId,
                      a['id'] as String,
                    );
                  }
                },
                leading: const Icon(Icons.campaign_outlined),
                title: Text(a['title'] as String),
                childrenPadding: const EdgeInsets.all(12),
                children: [Text(a['body'] as String)],
              ),
            ),
        ],
      ),
    );
  }
}
