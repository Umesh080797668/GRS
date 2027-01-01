import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_ui/grs_ui.dart';
import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/connectivity_provider.dart';
import '../../providers/database_provider.dart';

/// Screen for Level 4 (CDC Secretary) to view team progress metrics (M4.4).
///
/// Displays household completion rates, client/beneficiary demographics,
/// vulnerability flags, and member contributions.
/// Resilient to offline mode: displays local cached counts with clear banner.
class TeamProgressScreen extends ConsumerStatefulWidget {
  const TeamProgressScreen({super.key});

  @override
  ConsumerState<TeamProgressScreen> createState() => _TeamProgressScreenState();
}

class _TeamProgressScreenState extends ConsumerState<TeamProgressScreen> {
  bool _isLoading = true;
  String? _errorMessage;

  // Household stats
  int _totalHouses = 0;
  int _completedHouses = 0;
  int _inProgressHouses = 0;
  int _notStartedHouses = 0;

  // Beneficiary stats
  int _totalClients = 0;
  int _maleClients = 0;
  int _femaleClients = 0;
  int _specialNeedsClients = 0;
  int _samurdhiClients = 0;
  int _aswesumaClients = 0;
  int _youthClients = 0; // 18 - 35

  // Member stats
  List<Map<String, dynamic>> _memberStats = [];

  @override
  void initState() {
    super.initState();
    _loadProgress();
  }

  Future<void> _loadProgress() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    final isOnline = ref.read(connectivityProvider);
    final auth = ref.read(authProvider);
    final teamId = auth.user?.teamId;
    final gnId = auth.user?.gnId;

    try {
      // 1. First load local database records as fast baseline
      final db = await ref.read(databaseProvider.future);
      final localHouses = await db.getHouseholds(
        gnId: (teamId == null || teamId.isEmpty) ? gnId : null,
      );
      final localClients = await db.getAllClients();

      // Filter by team if teamId is available
      final teamHouses = teamId != null && teamId.isNotEmpty
          ? localHouses.where((h) => h['team_id'] == teamId).toList()
          : localHouses;

      int totalH = teamHouses.length;
      int compH = teamHouses.where((h) {
        final s = (h['status'] ?? h['visit_status'] ?? h['visitStatus'])
            ?.toString();
        return s == 'completed';
      }).length;
      int inProgH = teamHouses.where((h) {
        final s = (h['status'] ?? h['visit_status'] ?? h['visitStatus'])
            ?.toString();
        return s == 'in_progress';
      }).length;
      int notStH = (totalH - compH - inProgH).clamp(0, totalH);

      int totalC = localClients.length;
      int maleC = localClients.where((c) {
        final g = (c['gender'] ?? '').toString().trim().toLowerCase();
        return g == 'm' || g == 'male';
      }).length;
      int femaleC = localClients.where((c) {
        final g = (c['gender'] ?? '').toString().trim().toLowerCase();
        return g == 'f' || g == 'female';
      }).length;
      int specialC = localClients
          .where((c) => c['has_special_needs'] == 1)
          .length;
      int samurdhiC = localClients.where((c) => c['is_samurdhi'] == 1).length;
      int aswesumaC = localClients.where((c) => c['is_aswesuma'] == 1).length;
      int youthC = localClients.where((c) {
        final age = (c['age'] as int?) ?? 0;
        return age >= 18 && age <= 35;
      }).length;

      // 2. If online, fetch from backend for global team or GN view
      if (isOnline &&
          ((teamId != null && teamId.isNotEmpty) ||
              (gnId != null && gnId.isNotEmpty))) {
        try {
          final apiClient = ref.read(apiClientProvider);

          // 2a. Attempt fast pre-aggregated progress stats
          try {
            final statsRes = await apiClient.getProgressStats(
              areaType: (teamId != null && teamId.isNotEmpty) ? 'team' : 'gn',
              areaId: (teamId != null && teamId.isNotEmpty) ? teamId : gnId,
            );
            final summary = statsRes['summary'] as Map<String, dynamic>?;
            if (summary != null) {
              final assigned =
                  (summary['housesAssigned'] as num?)?.toInt() ?? 0;
              final done = (summary['housesDone'] as num?)?.toInt() ?? 0;
              final started = (summary['housesStarted'] as num?)?.toInt() ?? 0;
              if (assigned > 0 || done > 0 || started > 0) {
                totalH = assigned;
                compH = done;
                inProgH = started > done ? (started - done) : 0;
                notStH = (totalH - compH - inProgH).clamp(0, totalH);
              }
            }
          } catch (_) {}

          // Fetch team/GN households
          try {
            final housesRes = await apiClient.getHouseholds(
              teamId: teamId,
              gnId: teamId == null || teamId.isEmpty ? gnId : null,
              limit: 500,
            );
            final serverHouses = (housesRes['households'] as List? ?? [])
                .whereType<Map<String, dynamic>>()
                .toList();
            // A full page may be cut short, so it must not replace the totals.
            if (serverHouses.isNotEmpty && serverHouses.length < 500) {
              totalH = serverHouses.length;
              compH = serverHouses.where((h) {
                final s = (h['visitStatus'] ?? h['status'] ?? h['visit_status'])
                    ?.toString();
                return s == 'completed';
              }).length;
              inProgH = serverHouses.where((h) {
                final s = (h['visitStatus'] ?? h['status'] ?? h['visit_status'])
                    ?.toString();
                return s == 'in_progress';
              }).length;
              notStH = (totalH - compH - inProgH).clamp(0, totalH);
            }
          } catch (_) {}

          // Fetch team/GN clients
          final clientsRes = await apiClient.getClients(
            teamId: teamId,
            gnId: teamId == null || teamId.isEmpty ? gnId : null,
            limit: 500,
          );
          final serverClients =
              (clientsRes['clients'] as List? ??
                      clientsRes['data'] as List? ??
                      [])
                  .whereType<Map<String, dynamic>>()
                  .toList();

          if (serverClients.isNotEmpty && serverClients.length < 500) {
            totalC = serverClients.length;
            maleC = serverClients.where((c) {
              final g = (c['gender'] ?? '').toString().trim().toLowerCase();
              return g == 'm' || g == 'male';
            }).length;
            femaleC = serverClients.where((c) {
              final g = (c['gender'] ?? '').toString().trim().toLowerCase();
              return g == 'f' || g == 'female';
            }).length;
            specialC = serverClients
                .where(
                  (c) =>
                      c['hasSpecialNeeds'] == true || c['hasSpecialNeeds'] == 1,
                )
                .length;
            samurdhiC = serverClients
                .where((c) => c['isSamurdhi'] == true || c['isSamurdhi'] == 1)
                .length;
            aswesumaC = serverClients
                .where((c) => c['isAswesuma'] == true || c['isAswesuma'] == 1)
                .length;
            youthC = serverClients.where((c) {
              final age = c['age'] is int
                  ? c['age'] as int
                  : int.tryParse('${c['age']}') ?? 0;
              return age >= 18 && age <= 35;
            }).length;
          }

          // Fetch team/GN members
          final membersRes = await apiClient.getAccounts(
            teamId: teamId,
            gnId: teamId == null || teamId.isEmpty ? gnId : null,
          );
          final serverMembers =
              (membersRes['items'] as List? ??
                      membersRes['accounts'] as List? ??
                      membersRes['data'] as List? ??
                      [])
                  .whereType<Map<String, dynamic>>()
                  .toList();

          final Map<String, int> collectorCounts = {};
          for (final c in serverClients) {
            final collectorId = c['collectedBy'] ?? c['collectorId'] ?? '';
            if (collectorId.isNotEmpty) {
              collectorCounts[collectorId] =
                  (collectorCounts[collectorId] ?? 0) + 1;
            }
          }

          _memberStats = serverMembers.map((m) {
            final id = m['id'] ?? '';
            final count = collectorCounts[id] ?? 0;
            return {
              'fullName': m['fullName'] ?? 'Unnamed',
              'userCode': m['userCode'] ?? '',
              'role': m['role'] ?? 'team_member',
              'count': count,
              'isActive': m['isActive'] != false,
            };
          }).toList();
        } catch (_) {
          // Fallback to local counts if network call fails
        }
      }

      if (mounted) {
        setState(() {
          _totalHouses = totalH;
          _completedHouses = compH;
          _inProgressHouses = inProgH;
          _notStartedHouses = notStH < 0 ? 0 : notStH;

          _totalClients = totalC;
          _maleClients = maleC;
          _femaleClients = femaleC;
          _specialNeedsClients = specialC;
          _samurdhiClients = samurdhiC;
          _aswesumaClients = aswesumaC;
          _youthClients = youthC;

          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          final l10n = GrsL10n.of(context);
          _errorMessage = l10n.translate('failedToCalculateProgress', {
            'error': l10n.describeError(e),
          });
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final isOnline = ref.watch(connectivityProvider);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final secondary = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;
    final outline = isDark ? GrsColors.outlineDark : GrsColors.outlineLight;
    final primaryColor = isDark
        ? GrsColors.primaryDark
        : GrsColors.primaryLight;
    final double completionRate = _totalHouses > 0
        ? (_completedHouses / _totalHouses).clamp(0.0, 1.0)
        : 0.0;

    return GrsScaffold(
      title: l10n.get('teamProgress'),
      showBackButton: true,
      isOffline: !isOnline,
      offlineMessage: l10n.get('offlineMetricsNotice'),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator())
          : _errorMessage != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(GrsSpacing.lg),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.error_outline,
                      color: GrsColors.syncRejected,
                      size: 48,
                    ),
                    const SizedBox(height: GrsSpacing.sm),
                    Text(
                      _errorMessage!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 14),
                    ),
                    const SizedBox(height: GrsSpacing.md),
                    ElevatedButton(
                      onPressed: _loadProgress,
                      child: Text(l10n.get('retry')),
                    ),
                  ],
                ),
              ),
            )
          : RefreshIndicator(
              onRefresh: _loadProgress,
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(GrsSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Household Survey Completion Card
                    GrsCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                l10n.get('householdsSurveyed'),
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                  color: ink,
                                ),
                              ),
                              Text(
                                '${(completionRate * 100).toStringAsFixed(1)}%',
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                  color: primaryColor,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: GrsSpacing.sm),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(4),
                            child: LinearProgressIndicator(
                              value: completionRate,
                              minHeight: 10,
                              backgroundColor: outline,
                              valueColor: const AlwaysStoppedAnimation<Color>(
                                GrsColors.syncSynced,
                              ),
                            ),
                          ),
                          const SizedBox(height: GrsSpacing.md),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceAround,
                            children: [
                              _buildMetricItem(
                                l10n.get('totalHouseholds'),
                                '$_totalHouses',
                                ink,
                                secondary,
                              ),
                              _buildMetricItem(
                                l10n.get('completed'),
                                '$_completedHouses',
                                GrsColors.syncSynced,
                                secondary,
                              ),
                              _buildMetricItem(
                                l10n.get('inProgress'),
                                '$_inProgressHouses',
                                GrsColors.syncPending,
                                secondary,
                              ),
                              _buildMetricItem(
                                l10n.get('pending'),
                                '$_notStartedHouses',
                                secondary,
                                secondary,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // Beneficiaries Summary Card
                    GrsCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(
                                Icons.people_outline,
                                color: GrsColors.primaryLight,
                              ),
                              const SizedBox(width: GrsSpacing.sm),
                              Text(
                                l10n.get('beneficiariesRegistered'),
                                style: const TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const Spacer(),
                              Text(
                                '$_totalClients ${l10n.get('totalBeneficiaries')}',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.bold,
                                  color: primaryColor,
                                ),
                              ),
                            ],
                          ),
                          const Divider(height: GrsSpacing.lg),
                          Row(
                            children: [
                              Expanded(
                                child: _buildDetailTile(
                                  icon: Icons.man,
                                  label: l10n.get('male'),
                                  value: '$_maleClients',
                                  iconColor: secondary,
                                  labelColor: secondary,
                                  valueColor: ink,
                                ),
                              ),
                              Expanded(
                                child: _buildDetailTile(
                                  icon: Icons.woman,
                                  label: l10n.get('female'),
                                  value: '$_femaleClients',
                                  iconColor: secondary,
                                  labelColor: secondary,
                                  valueColor: ink,
                                ),
                              ),
                              Expanded(
                                child: _buildDetailTile(
                                  icon: Icons.school_outlined,
                                  label: l10n.get('youth'),
                                  value: '$_youthClients',
                                  iconColor: secondary,
                                  labelColor: secondary,
                                  valueColor: ink,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // Vulnerability & Welfare Programs
                    GrsCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(
                                Icons.health_and_safety_outlined,
                                color: GrsColors.syncPending,
                              ),
                              const SizedBox(width: GrsSpacing.sm),
                              Text(
                                l10n.get('vulnerabilityFlags'),
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                  color: ink,
                                ),
                              ),
                            ],
                          ),
                          const Divider(height: GrsSpacing.lg),
                          _buildVulnerabilityRow(
                            l10n.get('specialNeeds'),
                            _specialNeedsClients,
                            _totalClients,
                            GrsColors.syncPending,
                            outline,
                            ink,
                          ),
                          const SizedBox(height: GrsSpacing.sm),
                          _buildVulnerabilityRow(
                            l10n.get('samurdhiBeneficiary'),
                            _samurdhiClients,
                            _totalClients,
                            GrsColors.primaryMid,
                            outline,
                            ink,
                          ),
                          const SizedBox(height: GrsSpacing.sm),
                          _buildVulnerabilityRow(
                            l10n.get('aswesumaBeneficiary'),
                            _aswesumaClients,
                            _totalClients,
                            GrsColors.syncSynced,
                            outline,
                            ink,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // Team Member Contributions
                    if (_memberStats.isNotEmpty) ...[
                      Text(
                        l10n.get('teamPerformance'),
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: GrsSpacing.sm),
                      ..._memberStats.map((m) {
                        final name = m['fullName'] ?? 'Member';
                        final userCode = m['userCode'] ?? '';
                        final count = m['count'] ?? 0;
                        return GrsCard(
                          margin: const EdgeInsets.only(bottom: GrsSpacing.xs),
                          child: ListTile(
                            leading: CircleAvatar(
                              backgroundColor: GrsColors.primaryLight
                                  .withValues(alpha: 0.15),
                              child: Text(
                                name.isNotEmpty ? name[0].toUpperCase() : 'M',
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                            title: Text(
                              name,
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            subtitle: Text(
                              l10n.translate('idLine', {
                                'userCode': '$userCode',
                              }),
                            ),
                            trailing: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: GrsColors.primaryMid.withValues(
                                  alpha: 0.12,
                                ),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                l10n.translate('recordsCount', {
                                  'count': '$count',
                                }),
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: GrsColors.primaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ),
                        );
                      }),
                    ],
                  ],
                ),
              ),
            ),
    );
  }

  Widget _buildMetricItem(
    String label,
    String value,
    Color color, [
    Color? labelColor,
  ]) {
    return Column(
      children: [
        Text(
          value,
          style: TextStyle(
            fontSize: 20,
            fontWeight: FontWeight.bold,
            color: color,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: TextStyle(
            fontSize: 11,
            color: labelColor ?? GrsColors.textSecondaryLight,
          ),
        ),
      ],
    );
  }

  Widget _buildDetailTile({
    required IconData icon,
    required String label,
    required String value,
    Color? iconColor,
    Color? labelColor,
    Color? valueColor,
  }) {
    return Row(
      children: [
        Icon(icon, size: 20, color: iconColor ?? GrsColors.textSecondaryLight),
        const SizedBox(width: 8),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: TextStyle(
                fontSize: 11,
                color: labelColor ?? GrsColors.textSecondaryLight,
              ),
            ),
            Text(
              value,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.bold,
                color: valueColor,
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildVulnerabilityRow(
    String title,
    int count,
    int total,
    Color color, [
    Color? outlineColor,
    Color? textColor,
  ]) {
    final double pct = total > 0 ? (count / total).clamp(0.0, 1.0) : 0.0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(title, style: TextStyle(fontSize: 13, color: textColor)),
            Text(
              '$count (${(pct * 100).toStringAsFixed(1)}%)',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: color,
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        ClipRRect(
          borderRadius: BorderRadius.circular(2),
          child: LinearProgressIndicator(
            value: pct,
            minHeight: 6,
            backgroundColor: outlineColor ?? GrsColors.outlineLight,
            valueColor: AlwaysStoppedAnimation<Color>(color),
          ),
        ),
      ],
    );
  }
}
