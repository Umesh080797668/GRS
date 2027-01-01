import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart';
import 'package:grs_ui/grs_ui.dart';
import '../../data/local/canonical_lookups.dart';
import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/connectivity_provider.dart';
import '../../providers/database_provider.dart';
import '../../services/form_service.dart';
import '../client/extra_answers_dialog.dart';
import '../../widgets/voice_input.dart';

/// Screen for Level 4 (CDC Secretary) to view and correct team client records (M4.4, Decision C2/C13).
///
/// Offline resilient: displays locally saved records when disconnected.
/// When online, allows supervisor corrections with mandatory audit trail reason.
class TeamRecordsScreen extends ConsumerStatefulWidget {
  const TeamRecordsScreen({super.key});

  @override
  ConsumerState<TeamRecordsScreen> createState() => _TeamRecordsScreenState();
}

class _TeamRecordsScreenState extends ConsumerState<TeamRecordsScreen> {
  final _searchCtrl = TextEditingController();
  String _selectedFilter =
      'all'; // 'all', 'special_needs', 'samurdhi', 'aswesuma'

  bool _isLoading = true;
  String? _errorMessage;
  List<Map<String, dynamic>> _records = [];

  @override
  void initState() {
    super.initState();
    _fetchRecords();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchRecords() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    final isOnline = ref.read(connectivityProvider);
    final auth = ref.read(authProvider);
    final teamId = auth.user?.teamId;
    final gnId = auth.user?.gnId;
    final hasRemoteScope =
        (teamId != null && teamId.isNotEmpty) ||
        (gnId != null && gnId.isNotEmpty);

    String? serverWarning;

    if (isOnline && hasRemoteScope) {
      try {
        final apiClient = ref.read(apiClientProvider);
        // Send queued corrections before reading the list back.
        try {
          final db = await ref.read(databaseProvider.future);
          await refreshForms(db, apiClient);
          await flushCorrections(db, apiClient);
        } catch (_) {}
        final response = await apiClient.getClients(
          gnId: (gnId != null && gnId.isNotEmpty) ? gnId : null,
          teamId: (gnId == null || gnId.isEmpty) ? teamId : null,
          search: _searchCtrl.text.trim().isNotEmpty
              ? _searchCtrl.text.trim()
              : null,
          limit: 100,
        );

        final clientList =
            (response['clients'] as List? ?? response['data'] as List? ?? [])
                .whereType<Map<String, dynamic>>()
                .toList();

        final visitedCursors = <String>{};
        String? cursor = response['nextCursor'] as String?;
        int pageCount = 0;
        while (cursor != null &&
            cursor.isNotEmpty &&
            !visitedCursors.contains(cursor) &&
            pageCount < 50) {
          pageCount++;
          visitedCursors.add(cursor);
          final nextRes = await apiClient.getClients(
            gnId: (gnId != null && gnId.isNotEmpty) ? gnId : null,
            teamId: (gnId == null || gnId.isEmpty) ? teamId : null,
            search: _searchCtrl.text.trim().isNotEmpty
                ? _searchCtrl.text.trim()
                : null,
            cursor: cursor,
            limit: 100,
          );
          final nextList =
              (nextRes['clients'] as List? ?? nextRes['data'] as List? ?? [])
                  .whereType<Map<String, dynamic>>()
                  .toList();
          clientList.addAll(nextList);
          cursor = nextRes['nextCursor'] as String?;
        }

        // Merge local unsynced records (drafts, pending, rejected) so they remain visible online
        List<Map<String, dynamic>> localClients = [];
        try {
          final db = await ref.read(databaseProvider.future);
          localClients = await db.getAllClientsWithHouseInfo();
        } catch (_) {}

        final serverIds = clientList.map((c) => c['id']?.toString()).toSet();
        final localUnsynced = localClients
            .where((c) {
              final status = c['sync_status']?.toString();
              final id = c['id']?.toString();
              final isUnsynced =
                  status == 'draft' ||
                  status == 'pending' ||
                  status == 'rejected';
              return isUnsynced || (id != null && !serverIds.contains(id));
            })
            .map((c) {
              return {
                'id': c['id'],
                'householdId': c['household_id'],
                'houseNo': c['house_no'],
                'houseLeaderName': c['house_leader_name'],
                'name': c['name'],
                'age': c['age'],
                'gender': c['gender'],
                'address': c['address'],
                'phoneRaw': c['phone_raw'],
                'phoneE164': c['phone_e164'],
                'whatsappRaw': c['whatsapp_raw'],
                'whatsappE164': c['whatsapp_e164'],
                'highestEducation': c['highest_education'],
                'highestVocational': c['highest_vocational'],
                'interestedVocationalStream': c['interested_vocational_stream'],
                'interestedJob': c['interested_job'],
                'futureHopes': c['future_hopes'] != null
                    ? (c['future_hopes'] is String
                          ? jsonDecode(c['future_hopes'] as String)
                          : c['future_hopes'])
                    : [],
                'isSamurdhi': c['is_samurdhi'] == 1,
                'isAswesuma': c['is_aswesuma'] == 1,
                'hasSpecialNeeds': c['has_special_needs'] == 1,
                'isEpf': c['is_epf'] == 1,
                'isEtf': c['is_etf'] == 1,
                'infoProvidedBy': c['info_provided_by'],
                'infoProvidedByOther': c['info_provided_by_other'],
                'syncStatus': c['sync_status'],
                'lastErrorCode': c['last_error_code'],
              };
            })
            .toList();

        // Keep a copy for offline correction, only while client forms are live.
        // A search returns part of the list, so it never replaces the copy.
        try {
          final db = await ref.read(databaseProvider.future);
          if (_searchCtrl.text.trim().isEmpty) {
            final wanted = (await db.getActiveForms()).any(
              (f) => f['target'] == 'client',
            );
            await db.saveTeamRecords(wanted ? clientList : []);
            if (wanted) {
              await cacheTeamExtras(db, apiClient, [
                for (final c in clientList) c['id'] as String,
              ]);
            }
          }
        } catch (_) {}

        // A record with unsent edits is shown once, as the local copy.
        final localIds = localUnsynced.map((c) => c['id']?.toString()).toSet();
        final mergedRecords = [
          ...localUnsynced,
          ...clientList.where((c) => !localIds.contains(c['id']?.toString())),
        ];

        if (mounted) {
          setState(() {
            _records = mergedRecords;
            _isLoading = false;
          });
          await _flagRefused();
        }
        return;
      } catch (e) {
        // Fall back to local DB if remote request failed, notifying user
        serverWarning = mounted
            ? GrsL10n.of(context).get('serverUnreachableCached')
            : 'serverUnreachableCached';
      }
    }

    // Load from local DB
    try {
      final db = await ref.read(databaseProvider.future);
      final localClients = await db.getAllClientsWithHouseInfo();

      final mapped = localClients.map((c) {
        return {
          'id': c['id'],
          'householdId': c['household_id'],
          'houseNo': c['house_no'],
          'houseLeaderName': c['house_leader_name'],
          'name': c['name'],
          'age': c['age'],
          'gender': c['gender'],
          'address': c['address'],
          'phoneRaw': c['phone_raw'],
          'phoneE164': c['phone_e164'],
          'whatsappRaw': c['whatsapp_raw'],
          'whatsappE164': c['whatsapp_e164'],
          'highestEducation': c['highest_education'],
          'highestVocational': c['highest_vocational'],
          'interestedVocationalStream': c['interested_vocational_stream'],
          'interestedJob': c['interested_job'],
          'futureHopes': c['future_hopes'] != null
              ? (c['future_hopes'] is String
                    ? jsonDecode(c['future_hopes'] as String)
                    : c['future_hopes'])
              : [],
          'isSamurdhi': c['is_samurdhi'] == 1,
          'isAswesuma': c['is_aswesuma'] == 1,
          'hasSpecialNeeds': c['has_special_needs'] == 1,
          'isEpf': c['is_epf'] == 1,
          'isEtf': c['is_etf'] == 1,
          'infoProvidedBy': c['info_provided_by'],
          'infoProvidedByOther': c['info_provided_by_other'],
          'syncStatus': c['sync_status'],
          'lastErrorCode': c['last_error_code'],
        };
      }).toList();

      // Team members' records cached from the last online visit.
      final cached = await db.getTeamRecords();
      final cachedIds = cached.map((c) => c['id']).toSet();
      mapped.removeWhere(
        (c) => c['syncStatus'] == 'synced' && cachedIds.contains(c['id']),
      );
      final ownIds = mapped.map((c) => c['id']).toSet();
      mapped.addAll(cached.where((c) => !ownIds.contains(c['id'])));

      if (mounted) {
        setState(() {
          _records = mapped;
          _isLoading = false;
          _errorMessage = serverWarning;
        });
        await _flagRefused();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          final l10n = GrsL10n.of(context);
          _errorMessage = l10n.translate('failedToLoadRecords', {
            'error': l10n.describeError(e),
          });
        });
      }
    }
  }

  Future<void> _flagRefused() async {
    final db = await ref.read(databaseProvider.future);
    final ids = (await db.getRefusedCorrectionIds()).toSet();
    if (ids.isEmpty || !mounted) return;
    final names = _records
        .where((r) => ids.contains(r['id']))
        .map((r) => r['name'])
        .join(', ');
    final lang = GrsL10n.of(context).locale.languageCode;
    setState(
      () =>
          _errorMessage = '${extraText('review', lang)}: ${ids.length} $names',
    );
  }

  List<Map<String, dynamic>> get _filteredRecords {
    final query = _searchCtrl.text.trim().toLowerCase();
    return _records.where((r) {
      final name = (r['name'] ?? '').toString().toLowerCase();
      final phone = (r['phoneRaw'] ?? r['phoneE164'] ?? '').toString();
      final houseId = (r['householdId'] ?? '').toString().toLowerCase();
      final houseNo =
          (r['household'] is Map
                  ? r['household']['houseNo']
                  : r['houseNo'] ?? '')
              .toString()
              .toLowerCase();
      final houseLeader =
          (r['household'] is Map
                  ? r['household']['houseLeaderName']
                  : r['houseLeaderName'] ?? '')
              .toString()
              .toLowerCase();

      final matchesSearch =
          query.isEmpty ||
          name.contains(query) ||
          phone.contains(query) ||
          houseNo.contains(query) ||
          houseLeader.contains(query) ||
          houseId.contains(query);

      if (!matchesSearch) return false;

      switch (_selectedFilter) {
        case 'special_needs':
          return r['hasSpecialNeeds'] == true || r['hasSpecialNeeds'] == 1;
        case 'samurdhi':
          return r['isSamurdhi'] == true || r['isSamurdhi'] == 1;
        case 'aswesuma':
          return r['isAswesuma'] == true || r['isAswesuma'] == 1;
        case 'all':
        default:
          return true;
      }
    }).toList();
  }

  /// Loads the lookup tables (education, vocational, stream, job, hopes, ...) so
  /// the details sheet can show the real labels instead of stored codes.
  Future<Map<String, Map<String, LookupValueModel>>> _loadLookupLabels() async {
    const categories = [
      'education',
      'vocational_qualification',
      'vocational_stream',
      'job',
      'future_hope',
      'info_provided_by',
    ];
    final result = <String, Map<String, LookupValueModel>>{};
    try {
      final db = await ref.read(databaseProvider.future);
      for (final category in categories) {
        final items = await db.getLookupsByCategory(category);
        result[category] = {for (final item in items) item.code: item};
      }
    } catch (_) {
      // If lookups cannot be read the sheet falls back to the stored code.
    }
    return result;
  }

  String _lookupLabel(
    Map<String, Map<String, LookupValueModel>> lookups,
    String category,
    dynamic code,
    String lang,
  ) {
    if (code == null) return '—';
    final text = code.toString();
    if (text.isEmpty) return '—';
    final item = lookups[category]?[text];
    return item != null ? item.getLabel(lang) : text;
  }

  String _genderText(GrsL10n l10n, dynamic gender) {
    final raw = (gender ?? '').toString();
    switch (raw.toUpperCase()) {
      case 'F':
      case 'FEMALE':
        return l10n.get('female');
      case 'M':
      case 'MALE':
        return l10n.get('male');
      default:
        return raw.isEmpty ? '—' : raw;
    }
  }

  Future<void> _showRecordDetails(Map<String, dynamic> record) async {
    final lookupLabels = await _loadLookupLabels();
    // Extra questions apply to records the server already has.
    final db = await ref.read(databaseProvider.future);
    final status = (record['syncStatus'] ?? 'synced').toString();
    final hasExtra =
        status == 'synced' &&
        ((await db.getClientExtra(record['id'] as String))?['form'] != null ||
            pickForm(await db.getActiveForms(), record['gnId'] as String?) !=
                null);
    if (!mounted) return;
    final action = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (sheetCtx) {
        final isOnline = ref.read(connectivityProvider);
        final lang = GrsL10n.of(sheetCtx).locale.languageCode;
        final name =
            record['name'] ?? GrsL10n.of(sheetCtx).get('unnamedClient');
        final age = record['age'] ?? '—';
        final gender = record['gender'] ?? '—';
        final phone = record['phoneRaw'] ?? record['phoneE164'] ?? '—';
        final address = record['address'] ?? '—';
        final education = _lookupLabel(
          lookupLabels,
          'education',
          record['highestEducation'],
          lang,
        );
        final specialNeeds =
            record['hasSpecialNeeds'] == true || record['hasSpecialNeeds'] == 1;
        final samurdhi =
            record['isSamurdhi'] == true || record['isSamurdhi'] == 1;
        final aswesuma =
            record['isAswesuma'] == true || record['isAswesuma'] == 1;
        final lastError = record['lastErrorCode'];

        return DraggableScrollableSheet(
          initialChildSize: 0.7,
          minChildSize: 0.4,
          maxChildSize: 0.95,
          expand: false,
          builder: (ctx, scrollCtrl) {
            final l10n = GrsL10n.of(ctx);
            final isDark = Theme.of(ctx).brightness == Brightness.dark;
            final ink = isDark
                ? GrsColors.textPrimaryDark
                : GrsColors.textPrimaryLight;
            final secondary = isDark
                ? GrsColors.textSecondaryDark
                : GrsColors.textSecondaryLight;
            final outline = isDark
                ? GrsColors.outlineDark
                : GrsColors.outlineLight;
            final primaryColor = isDark
                ? GrsColors.primaryDark
                : GrsColors.primaryLight;

            return SingleChildScrollView(
              controller: scrollCtrl,
              padding: const EdgeInsets.all(GrsSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: GrsSpacing.md),
                      decoration: BoxDecoration(
                        color: outline,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),

                  // Header with name & avatar
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 28,
                        backgroundColor: primaryColor.withValues(alpha: 0.15),
                        child: Text(
                          name.isNotEmpty ? name[0].toUpperCase() : 'B',
                          style: TextStyle(
                            fontSize: 22,
                            color: primaryColor,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      const SizedBox(width: GrsSpacing.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              name,
                              style: TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                                color: ink,
                              ),
                            ),
                            Text(
                              l10n.translate('ageYearsGender', {
                                'age': '$age',
                                'gender': _genderText(l10n, gender),
                              }),
                              style: TextStyle(fontSize: 13, color: secondary),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),

                  const SizedBox(height: GrsSpacing.md),

                  // Decision C2/C13: Level 4 correction button
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: GrsColors.primaryMid,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                      ),
                      icon: const Icon(Icons.edit_note, size: 22),
                      label: Text(
                        l10n.get('correctClientRecord'),
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      onPressed: isOnline
                          ? () => Navigator.of(sheetCtx).pop('edit')
                          : () {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    l10n.get('onlineRequiredForCorrection'),
                                  ),
                                  backgroundColor: GrsColors.syncPending,
                                ),
                              );
                            },
                    ),
                  ),

                  if (hasExtra)
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.playlist_add_check, size: 22),
                        label: Text(
                          extraText('button', l10n.locale.languageCode),
                        ),
                        onPressed: () => Navigator.of(sheetCtx).pop('extra'),
                      ),
                    ),

                  if (lastError != null && lastError.isNotEmpty) ...[
                    const SizedBox(height: GrsSpacing.md),
                    Container(
                      padding: const EdgeInsets.all(GrsSpacing.sm),
                      decoration: BoxDecoration(
                        color: isDark
                            ? GrsColors.syncRejectedBgDark
                            : GrsColors.syncRejectedBg,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.warning_amber_rounded,
                            color: GrsColors.syncRejected,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              lastError == 'HOUSE_DELETED'
                                  ? l10n.get('householdRemovedClientRetained')
                                  : l10n.translate('noticeWithCode', {
                                      'code': '$lastError',
                                    }),
                              style: const TextStyle(
                                fontSize: 12,
                                color: GrsColors.syncRejected,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  const Divider(height: GrsSpacing.xl),

                  _buildDetailRow(
                    l10n.get('householdIdLabel'),
                    '${record['householdId'] ?? '—'}',
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('phoneNumber'),
                    '$phone',
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('whatsappNumber'),
                    '${record['whatsappRaw'] ?? record['whatsappE164'] ?? '—'}',
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('address'),
                    '$address',
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('highestEducation'),
                    education,
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('highestVocational'),
                    _lookupLabel(
                      lookupLabels,
                      'vocational_qualification',
                      record['highestVocational'],
                      lang,
                    ),
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('interestedStream'),
                    _lookupLabel(
                      lookupLabels,
                      'vocational_stream',
                      record['interestedVocationalStream'],
                      lang,
                    ),
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('interestedJob'),
                    _lookupLabel(
                      lookupLabels,
                      'job',
                      record['interestedJob'],
                      lang,
                    ),
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('futureHopes'),
                    record['futureHopes'] is List &&
                            (record['futureHopes'] as List).isNotEmpty
                        ? (record['futureHopes'] as List)
                              .map(
                                (h) => _lookupLabel(
                                  lookupLabels,
                                  'future_hope',
                                  h,
                                  lang,
                                ),
                              )
                              .join(', ')
                        : '—',
                    secondary,
                    ink,
                  ),
                  _buildDetailRow(
                    l10n.get('infoProvidedByLabel'),
                    '${_lookupLabel(lookupLabels, 'info_provided_by', record['infoProvidedBy'], lang)}${record['infoProvidedByOther'] != null && record['infoProvidedByOther'].toString().isNotEmpty ? ' (${record['infoProvidedByOther']})' : ''}',
                    secondary,
                    ink,
                  ),

                  const SizedBox(height: GrsSpacing.md),
                  Text(
                    l10n.get('welfareAndSpecialStatus'),
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                      color: ink,
                    ),
                  ),
                  const SizedBox(height: GrsSpacing.xs),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      if (record['isEpf'] == true || record['isEpf'] == 1)
                        _buildStatusBadge('EPF', GrsColors.primaryLight),
                      if (record['isEtf'] == true || record['isEtf'] == 1)
                        _buildStatusBadge('ETF', GrsColors.primaryLight),
                      if (specialNeeds)
                        _buildStatusBadge(
                          l10n.get('specialNeedsTag'),
                          GrsColors.syncPending,
                        ),
                      if (samurdhi)
                        _buildStatusBadge(
                          l10n.get('samurdhiTag'),
                          GrsColors.primaryMid,
                        ),
                      if (aswesuma)
                        _buildStatusBadge(
                          l10n.get('aswesumaTag'),
                          GrsColors.syncSynced,
                        ),
                      if (!specialNeeds &&
                          !samurdhi &&
                          !aswesuma &&
                          record['isEpf'] != true &&
                          record['isEpf'] != 1 &&
                          record['isEtf'] != true &&
                          record['isEtf'] != 1)
                        Text(l10n.get('noWelfareFlags')),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );

    if (action == 'extra' && mounted) {
      await editExtraAnswers(
        context,
        ref.read(apiClientProvider),
        db,
        clientId: record['id'] as String,
        gnId: record['gnId'] as String?,
        online: ref.read(connectivityProvider),
      );
      return;
    }

    if (action == 'edit' && mounted) {
      final updatedPayload = await _showCorrectionDialog(record);
      if (updatedPayload != null && mounted) {
        try {
          final apiClient = ref.read(apiClientProvider);
          final clientId = record['id'] as String;

          await apiClient.updateClient(clientId, updatedPayload);
          if (mounted) {
            await editExtraAnswers(
              context,
              apiClient,
              db,
              clientId: clientId,
              gnId: record['gnId'] as String?,
              online: true,
              reason: updatedPayload['correctionReason'] as String?,
            );
          }

          try {
            final db = await ref.read(databaseProvider.future);
            String? changed(String key) => updatedPayload.containsKey(key)
                ? (updatedPayload[key] as String?) ?? ''
                : null;
            await db.updateClientFields(
              clientId,
              name: updatedPayload['name'] as String?,
              age: updatedPayload['age'] as int?,
              gender: updatedPayload['gender'] as String?,
              // An empty string clears the local value; null leaves it alone.
              address: updatedPayload['address'] as String?,
              phoneRaw: updatedPayload['phoneRaw'] as String?,
              phoneE164: updatedPayload['phoneE164'] as String?,
              whatsappRaw: updatedPayload['whatsappRaw'] as String?,
              whatsappE164: updatedPayload['whatsappE164'] as String?,
              highestEducation: changed('highestEducation'),
              highestVocational: changed('highestVocational'),
              interestedVocationalStream: changed('interestedVocationalStream'),
              interestedJob: changed('interestedJob'),
              futureHopes: (updatedPayload['futureHopes'] as List?)
                  ?.map((e) => e.toString())
                  .toList(),
              isEpf: updatedPayload['isEpf'] as bool?,
              isEtf: updatedPayload['isEtf'] as bool?,
              hasSpecialNeeds: updatedPayload['hasSpecialNeeds'] as bool?,
              isSamurdhi: updatedPayload['isSamurdhi'] as bool?,
              isAswesuma: updatedPayload['isAswesuma'] as bool?,
              infoProvidedBy: updatedPayload['infoProvidedBy'] as String?,
              infoProvidedByOther: changed('infoProvidedByOther'),
            );
          } catch (_) {}

          if (mounted) {
            final l10n = GrsL10n.of(context);
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(l10n.get('clientRecordUpdatedSuccess')),
                backgroundColor: GrsColors.syncSynced,
              ),
            );
            _fetchRecords();
          }
        } catch (e) {
          if (mounted) {
            final l10n = GrsL10n.of(context);
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  l10n.translate('failedWithError', {
                    'error': l10n.describeError(e),
                  }),
                ),
                backgroundColor: GrsColors.syncRejected,
              ),
            );
          }
        }
      }
    }
  }

  /// Decision C2 / C13: Correction of client record by Level 4.
  /// Requires mandatory audit trail reason (persisted in client_audit).
  Future<Map<String, dynamic>?> _showCorrectionDialog(
    Map<String, dynamic> record,
  ) {
    return showDialog<Map<String, dynamic>>(
      context: context,
      barrierDismissible: false,
      builder: (dialogCtx) => _CorrectionDialog(record: record),
    );
  }

  Widget _buildDetailRow(
    String label,
    String value, [
    Color? labelColor,
    Color? valueColor,
  ]) {
    return Padding(
      padding: const EdgeInsets.only(bottom: GrsSpacing.sm),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 120,
            child: Text(
              label,
              style: TextStyle(
                fontSize: 13,
                color: labelColor ?? GrsColors.textSecondaryLight,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: valueColor,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStatusBadge(String text, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final isOnline = ref.watch(connectivityProvider);
    ref.listen<bool>(connectivityProvider, (previous, current) {
      if (previous == false && current) _fetchRecords();
    });
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final secondary = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;
    final primaryColor = isDark
        ? GrsColors.primaryDark
        : GrsColors.primaryLight;
    final filtered = _filteredRecords;

    return GrsScaffold(
      title: l10n.get('teamRecords'),
      showBackButton: true,
      isOffline: !isOnline,
      offlineMessage: l10n.get('onlineOnlyNotice'),
      body: Column(
        children: [
          // Search and Filters
          Padding(
            padding: const EdgeInsets.all(GrsSpacing.md),
            child: Column(
              children: [
                GrsTextField(
                  controller: _searchCtrl,
                  suffixIcon: VoiceInputButton(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                  ),
                  label: l10n.get('searchRecordsHint'),
                  hint: l10n.get('searchRecordsHint'),
                  prefixIcon: const Icon(Icons.search),
                  onChanged: (_) => setState(() {}),
                ),
                const SizedBox(height: GrsSpacing.sm),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildFilterChip(
                        'all',
                        '${l10n.get('allTab')} (${_records.length})',
                        isDark,
                      ),
                      const SizedBox(width: GrsSpacing.xs),
                      _buildFilterChip(
                        'special_needs',
                        l10n.get('specialNeeds'),
                        isDark,
                      ),
                      const SizedBox(width: GrsSpacing.xs),
                      _buildFilterChip(
                        'samurdhi',
                        l10n.get('samurdhi'),
                        isDark,
                      ),
                      const SizedBox(width: GrsSpacing.xs),
                      _buildFilterChip(
                        'aswesuma',
                        l10n.get('aswesuma'),
                        isDark,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          if (_errorMessage != null && _records.isNotEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(
                horizontal: GrsSpacing.md,
                vertical: GrsSpacing.xs,
              ),
              color: Colors.amber.shade100,
              child: Row(
                children: [
                  Icon(
                    Icons.info_outline,
                    size: 16,
                    color: Colors.amber.shade900,
                  ),
                  const SizedBox(width: GrsSpacing.xs),
                  Expanded(
                    child: Text(
                      _errorMessage!,
                      style: TextStyle(
                        fontSize: 12,
                        color: Colors.amber.shade900,
                      ),
                    ),
                  ),
                ],
              ),
            ),

          // Records List
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _errorMessage != null && _records.isEmpty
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
                            onPressed: _fetchRecords,
                            child: Text(l10n.get('retry')),
                          ),
                        ],
                      ),
                    ),
                  )
                : filtered.isEmpty
                ? Center(
                    child: Text(
                      l10n.get('noRecordsFound'),
                      style: const TextStyle(
                        fontSize: 14,
                        color: GrsColors.textSecondaryLight,
                      ),
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: _fetchRecords,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(
                        horizontal: GrsSpacing.md,
                        vertical: GrsSpacing.xs,
                      ),
                      itemCount: filtered.length,
                      separatorBuilder: (ctx, idx) =>
                          const SizedBox(height: GrsSpacing.xs),
                      itemBuilder: (ctx, idx) {
                        final record = filtered[idx];
                        final name =
                            record['name'] ?? l10n.get('unnamedClient');
                        final age = record['age'] ?? '—';
                        final gender = record['gender'] ?? '—';
                        final phone =
                            record['phoneRaw'] ?? record['phoneE164'] ?? '';
                        final specialNeeds =
                            record['hasSpecialNeeds'] == true ||
                            record['hasSpecialNeeds'] == 1;
                        final samurdhi =
                            record['isSamurdhi'] == true ||
                            record['isSamurdhi'] == 1;
                        final aswesuma =
                            record['isAswesuma'] == true ||
                            record['isAswesuma'] == 1;

                        final houseNo =
                            (record['household'] is Map
                                    ? record['household']['houseNo']
                                    : record['houseNo'] ?? '')
                                .toString();

                        return GrsCard(
                          child: ListTile(
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: GrsSpacing.sm,
                              vertical: 2,
                            ),
                            leading: CircleAvatar(
                              backgroundColor: primaryColor.withValues(
                                alpha: 0.15,
                              ),
                              child: Text(
                                name.isNotEmpty ? name[0].toUpperCase() : 'C',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  color: primaryColor,
                                ),
                              ),
                            ),
                            title: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    name,
                                    style: TextStyle(
                                      fontSize: 14,
                                      fontWeight: FontWeight.bold,
                                      color: ink,
                                    ),
                                  ),
                                ),
                                if (specialNeeds)
                                  const Padding(
                                    padding: EdgeInsets.only(left: 4),
                                    child: Icon(
                                      Icons.accessible,
                                      size: 16,
                                      color: GrsColors.syncPending,
                                    ),
                                  ),
                                if (samurdhi || aswesuma)
                                  const Padding(
                                    padding: EdgeInsets.only(left: 4),
                                    child: Icon(
                                      Icons.verified,
                                      size: 16,
                                      color: GrsColors.syncSynced,
                                    ),
                                  ),
                              ],
                            ),
                            subtitle: Text(
                              '${l10n.translate('ageYearsGender', {'age': '$age', 'gender': _genderText(l10n, gender)})} ${phone.isNotEmpty ? '• $phone' : ''}${houseNo.isNotEmpty ? ' • ${l10n.translate('houseNoLabel', {'houseNo': houseNo})}' : ''}',
                              style: TextStyle(fontSize: 12, color: secondary),
                            ),
                            trailing: Icon(
                              Icons.chevron_right,
                              color: secondary,
                            ),
                            onTap: () => _showRecordDetails(record),
                          ),
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildFilterChip(String value, String label, bool isDark) {
    final isSelected = _selectedFilter == value;
    final primaryColor = isDark
        ? GrsColors.primaryDark
        : GrsColors.primaryLight;
    final secondary = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;
    return ChoiceChip(
      label: Text(label),
      selected: isSelected,
      onSelected: (_) => setState(() => _selectedFilter = value),
      selectedColor: GrsColors.primaryMid.withValues(
        alpha: isDark ? 0.25 : 0.15,
      ),
      labelStyle: TextStyle(
        color: isSelected ? primaryColor : secondary,
        fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
      ),
    );
  }
}

class _CorrectionDialog extends StatefulWidget {
  final Map<String, dynamic> record;

  const _CorrectionDialog({required this.record});

  @override
  State<_CorrectionDialog> createState() => _CorrectionDialogState();
}

class _CorrectionDialogState extends State<_CorrectionDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameCtrl;
  late final TextEditingController _ageCtrl;
  late final TextEditingController _phoneCtrl;
  late final TextEditingController _whatsappCtrl;
  late final TextEditingController _addressCtrl;
  late final TextEditingController _infoOtherCtrl;
  late final TextEditingController _reasonCtrl;

  late String _selectedGender;
  String? _highestEducation;
  String? _highestVocational;
  String? _interestedVocationalStream;
  String? _interestedJob;
  late final Set<String> _futureHopes;
  String? _infoProvidedBy;

  late bool _isEpf;
  late bool _isEtf;
  late bool _specialNeeds;
  late bool _samurdhi;
  late bool _aswesuma;

  late final List<LookupValueModel> _eduLookups;
  late final List<LookupValueModel> _vocLookups;
  late final List<LookupValueModel> _streamLookups;
  late final List<LookupValueModel> _jobLookups;
  late final List<LookupValueModel> _hopeLookups;
  late final List<LookupValueModel> _infoLookups;

  @override
  void initState() {
    super.initState();
    final r = widget.record;
    _nameCtrl = TextEditingController(text: r['name'] ?? '');
    _ageCtrl = TextEditingController(text: r['age']?.toString() ?? '');
    _phoneCtrl = TextEditingController(
      text: r['phoneRaw'] ?? r['phoneE164'] ?? '',
    );
    _whatsappCtrl = TextEditingController(
      text: r['whatsappRaw'] ?? r['whatsappE164'] ?? '',
    );
    _addressCtrl = TextEditingController(text: r['address'] ?? '');
    _infoOtherCtrl = TextEditingController(
      text: r['infoProvidedByOther'] ?? '',
    );
    _reasonCtrl = TextEditingController();

    final rawGender = (r['gender'] ?? 'M').toString().toUpperCase();
    _selectedGender = (rawGender == 'F' || rawGender == 'FEMALE') ? 'F' : 'M';

    _highestEducation = r['highestEducation'] as String?;
    _highestVocational = r['highestVocational'] as String?;
    _interestedVocationalStream = r['interestedVocationalStream'] as String?;
    _interestedJob = r['interestedJob'] as String?;

    _futureHopes = <String>{};
    if (r['futureHopes'] != null) {
      if (r['futureHopes'] is List) {
        _futureHopes.addAll(
          (r['futureHopes'] as List).map((e) => e.toString()),
        );
      } else if (r['futureHopes'] is String) {
        try {
          final parsed = jsonDecode(r['futureHopes'] as String);
          if (parsed is List) {
            _futureHopes.addAll(parsed.map((e) => e.toString()));
          }
        } catch (_) {}
      }
    }

    // A blank stays blank: never record "Self" unless someone chose it.
    final infoBy = (r['infoProvidedBy'] as String?)?.toLowerCase();
    _infoProvidedBy = (infoBy == null || infoBy.isEmpty) ? null : infoBy;

    _isEpf = r['isEpf'] == true || r['isEpf'] == 1;
    _isEtf = r['isEtf'] == true || r['isEtf'] == 1;
    _specialNeeds = r['hasSpecialNeeds'] == true || r['hasSpecialNeeds'] == 1;
    _samurdhi = r['isSamurdhi'] == true || r['isSamurdhi'] == 1;
    _aswesuma = r['isAswesuma'] == true || r['isAswesuma'] == 1;

    _eduLookups = CanonicalLookups.byCategory('education');
    _vocLookups = CanonicalLookups.byCategory('vocational_qualification');
    _streamLookups = CanonicalLookups.byCategory('vocational_stream');
    _jobLookups = CanonicalLookups.byCategory('job');
    _hopeLookups = CanonicalLookups.byCategory('future_hope');
    _infoLookups = CanonicalLookups.byCategory('info_provided_by');

    // Keep saved codes this app build does not know; only blanks become null.
    String? orNull(String? v) => (v == null || v.isEmpty) ? null : v;
    _highestEducation = orNull(_highestEducation);
    _highestVocational = orNull(_highestVocational);
    _interestedVocationalStream = orNull(_interestedVocationalStream);
    _interestedJob = orNull(_interestedJob);
  }

  /// An extra dropdown entry for a saved code missing from the built-in list.
  List<DropdownMenuItem<String?>> _savedCodeItem(
    String field,
    List<LookupValueModel> lookups,
  ) {
    final saved = widget.record[field] as String?;
    final code = field == 'infoProvidedBy' ? saved?.toLowerCase() : saved;
    if (code == null || code.isEmpty || lookups.any((l) => l.code == code)) {
      return const [];
    }
    return [
      DropdownMenuItem<String?>(
        value: code,
        child: Text(code, overflow: TextOverflow.ellipsis),
      ),
    ];
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _ageCtrl.dispose();
    _phoneCtrl.dispose();
    _whatsappCtrl.dispose();
    _addressCtrl.dispose();
    _infoOtherCtrl.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final lang = l10n.locale.languageCode;

    return AlertDialog(
      title: Text(l10n.get('supervisorCorrection')),
      content: SizedBox(
        width: double.maxFinite,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                GrsTextField(
                  controller: _nameCtrl,
                  suffixIcon: VoiceInputButton(controller: _nameCtrl),
                  label: '${l10n.get('fullName')} *',
                  prefixIcon: const Icon(Icons.person_outline),
                  validator: (val) {
                    if (val == null || val.trim().isEmpty) {
                      return l10n.get('nameRequired');
                    }
                    return null;
                  },
                ),
                const SizedBox(height: GrsSpacing.md),
                GrsTextField(
                  controller: _ageCtrl,
                  suffixIcon: VoiceInputButton(
                    controller: _ageCtrl,
                    kind: VoiceKind.number,
                  ),
                  label: '${l10n.get('ageLabel')} *',
                  hint: l10n.get('ageHint'),
                  prefixIcon: const Icon(Icons.cake_outlined),
                  keyboardType: TextInputType.number,
                  validator: (val) {
                    final n = int.tryParse(val?.trim() ?? '');
                    final unchanged =
                        (val?.trim() ?? '') ==
                        (widget.record['age']?.toString() ?? '');
                    if (!unchanged && (n == null || n < 18 || n > 35)) {
                      return l10n.get('ageOutOfRange');
                    }
                    return null;
                  },
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: _selectedGender,
                  decoration: InputDecoration(
                    labelText: l10n.get('gender') == 'gender'
                        ? 'Gender'
                        : l10n.get('gender'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem(
                      value: 'M',
                      child: Text(
                        l10n.get('male'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    DropdownMenuItem(
                      value: 'F',
                      child: Text(
                        l10n.get('female'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                  onChanged: (val) {
                    if (val != null) {
                      setState(() => _selectedGender = val);
                    }
                  },
                ),
                const SizedBox(height: GrsSpacing.md),
                GrsTextField(
                  controller: _phoneCtrl,
                  suffixIcon: VoiceInputButton(
                    controller: _phoneCtrl,
                    kind: VoiceKind.phone,
                  ),
                  label: l10n.get('phoneNumber'),
                  prefixIcon: const Icon(Icons.phone_outlined),
                  keyboardType: TextInputType.phone,
                ),
                const SizedBox(height: GrsSpacing.md),
                GrsTextField(
                  controller: _whatsappCtrl,
                  suffixIcon: VoiceInputButton(
                    controller: _whatsappCtrl,
                    kind: VoiceKind.phone,
                  ),
                  label: l10n.get('whatsappNumber'),
                  prefixIcon: const Icon(Icons.chat_outlined),
                  keyboardType: TextInputType.phone,
                ),
                const SizedBox(height: GrsSpacing.md),
                GrsTextField(
                  controller: _addressCtrl,
                  suffixIcon: VoiceInputButton(controller: _addressCtrl),
                  label: l10n.get('address'),
                  prefixIcon: const Icon(Icons.home_outlined),
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: _highestEducation,
                  decoration: InputDecoration(
                    labelText: l10n.get('highestEducation'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem<String?>(
                      value: null,
                      child: Text(
                        l10n.get('selectEducation'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    ..._savedCodeItem('highestEducation', _eduLookups),
                    ..._eduLookups.map(
                      (l) => DropdownMenuItem<String?>(
                        value: l.code,
                        child: Text(
                          l.getLabel(lang),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (val) => setState(() => _highestEducation = val),
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: _highestVocational,
                  decoration: InputDecoration(
                    labelText: l10n.get('highestVocational'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem<String?>(
                      value: null,
                      child: Text(
                        l10n.get('selectVocational'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    ..._savedCodeItem('highestVocational', _vocLookups),
                    ..._vocLookups.map(
                      (l) => DropdownMenuItem<String?>(
                        value: l.code,
                        child: Text(
                          l.getLabel(lang),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (val) => setState(() => _highestVocational = val),
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: _interestedVocationalStream,
                  decoration: InputDecoration(
                    labelText: l10n.get('interestedStream'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem<String?>(
                      value: null,
                      child: Text(
                        l10n.get('selectStream'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    ..._savedCodeItem(
                      'interestedVocationalStream',
                      _streamLookups,
                    ),
                    ..._streamLookups.map(
                      (l) => DropdownMenuItem<String?>(
                        value: l.code,
                        child: Text(
                          l.getLabel(lang),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (val) =>
                      setState(() => _interestedVocationalStream = val),
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: _interestedJob,
                  decoration: InputDecoration(
                    labelText: l10n.get('interestedJob'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem<String?>(
                      value: null,
                      child: Text(
                        l10n.get('selectJob'),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    ..._savedCodeItem('interestedJob', _jobLookups),
                    ..._jobLookups.map(
                      (l) => DropdownMenuItem<String?>(
                        value: l.code,
                        child: Text(
                          l.getLabel(lang),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (val) => setState(() => _interestedJob = val),
                ),
                const SizedBox(height: GrsSpacing.md),
                Text(
                  l10n.get('futureHopes'),
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: _hopeLookups.map((h) {
                    final isSelected = _futureHopes.contains(h.code);
                    return FilterChip(
                      label: Text(h.getLabel(lang)),
                      selected: isSelected,
                      onSelected: (selected) {
                        setState(() {
                          if (selected) {
                            _futureHopes.add(h.code);
                          } else {
                            _futureHopes.remove(h.code);
                          }
                        });
                      },
                    );
                  }).toList(),
                ),
                const SizedBox(height: GrsSpacing.md),
                Text(
                  l10n.get('vulnerabilityFlags'),
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                CheckboxListTile(
                  dense: true,
                  title: Text(l10n.get('epfContributor')),
                  value: _isEpf,
                  onChanged: (val) => setState(() => _isEpf = val ?? false),
                ),
                CheckboxListTile(
                  dense: true,
                  title: Text(l10n.get('etfContributor')),
                  value: _isEtf,
                  onChanged: (val) => setState(() => _isEtf = val ?? false),
                ),
                CheckboxListTile(
                  dense: true,
                  title: Text(l10n.get('specialNeeds')),
                  value: _specialNeeds,
                  onChanged: (val) =>
                      setState(() => _specialNeeds = val ?? false),
                ),
                CheckboxListTile(
                  dense: true,
                  title: Text(l10n.get('samurdhiBeneficiary')),
                  value: _samurdhi,
                  onChanged: (val) => setState(() => _samurdhi = val ?? false),
                ),
                CheckboxListTile(
                  dense: true,
                  title: Text(l10n.get('aswesumaBeneficiary')),
                  value: _aswesuma,
                  onChanged: (val) => setState(() => _aswesuma = val ?? false),
                ),
                const SizedBox(height: GrsSpacing.md),
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: _infoProvidedBy,
                  decoration: InputDecoration(
                    labelText: l10n.get('infoProvidedByLabel'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    ..._savedCodeItem('infoProvidedBy', _infoLookups),
                    ..._infoLookups.map(
                      (l) => DropdownMenuItem<String?>(
                        value: l.code,
                        child: Text(
                          l.getLabel(lang),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (val) {
                    if (val != null) {
                      setState(() => _infoProvidedBy = val);
                    }
                  },
                ),
                if (_infoProvidedBy == 'other') ...[
                  const SizedBox(height: GrsSpacing.sm),
                  GrsTextField(
                    controller: _infoOtherCtrl,
                    suffixIcon: VoiceInputButton(controller: _infoOtherCtrl),
                    label: l10n.get('ifOtherDescribe'),
                  ),
                ],
                const SizedBox(height: GrsSpacing.md),
                GrsTextField(
                  controller: _reasonCtrl,
                  suffixIcon: VoiceInputButton(controller: _reasonCtrl),
                  label: '${l10n.get('correctionReason')} *',
                  hint: l10n.get('correctionReasonHint'),
                  prefixIcon: const Icon(Icons.rate_review_outlined),
                  maxLines: 2,
                  validator: (val) {
                    if (val == null || val.trim().length < 5) {
                      return l10n.get('correctionReasonMinChars');
                    }
                    if (val.trim().length > 255) {
                      return l10n.get('correctionReasonMaxChars');
                    }
                    return null;
                  },
                ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(null),
          child: Text(l10n.get('cancel')),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: GrsColors.primaryMid,
            foregroundColor: Colors.white,
          ),
          onPressed: () {
            if (!_formKey.currentState!.validate()) return;
            final parsedAge = int.tryParse(_ageCtrl.text.trim());
            final ageChanged =
                _ageCtrl.text.trim() !=
                (widget.record['age']?.toString() ?? '');
            if (ageChanged &&
                (parsedAge == null || parsedAge < 18 || parsedAge > 35)) {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text(l10n.get('ageOutOfRange'))),
              );
              return;
            }
            final payload = <String, dynamic>{
              'name': _nameCtrl.text.trim(),
              if (ageChanged) 'age': parsedAge,
              'gender': _selectedGender,
              'address': _addressCtrl.text.trim(),
              'phoneRaw': _phoneCtrl.text.trim(),
              'whatsappRaw': _whatsappCtrl.text.trim(),
              // Lookup codes are sent only when changed, so a saved code the
              // server no longer accepts does not block the correction.
              for (final e in {
                'highestEducation': _highestEducation,
                'highestVocational': _highestVocational,
                'interestedVocationalStream': _interestedVocationalStream,
                'interestedJob': _interestedJob,
              }.entries)
                if ((e.value ?? '') != (widget.record[e.key] ?? ''))
                  e.key: e.value,
              'futureHopes': _futureHopes.toList(),
              'isEpf': _isEpf,
              'isEtf': _isEtf,
              'hasSpecialNeeds': _specialNeeds,
              'isSamurdhi': _samurdhi,
              'isAswesuma': _aswesuma,
              if (_infoProvidedBy != null) ...{
                'infoProvidedBy': _infoProvidedBy,
                'infoProvidedByOther': _infoProvidedBy == 'other'
                    ? _infoOtherCtrl.text.trim()
                    : null,
              },
              'correctionReason': _reasonCtrl.text.trim(),
            };
            Navigator.of(context).pop(payload);
          },
          child: Text(l10n.get('saveCorrection')),
        ),
      ],
    );
  }
}
