import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:grs_core/grs_core.dart';
import 'package:grs_ui/grs_ui.dart';
import 'package:mobile/data/local/canonical_lookups.dart';
import 'package:uuid/uuid.dart';
import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/config_provider.dart';
import '../../providers/database_provider.dart';
import '../../services/form_service.dart';
import '../../services/location_service.dart';
import 'pilot_questions.dart';
import '../../providers/sync_provider.dart';
import '../../widgets/voice_input.dart';

class ClientFormScreen extends ConsumerStatefulWidget {
  final String houseId;
  final String? clientId;
  final bool consentGiven;

  const ClientFormScreen({
    super.key,
    required this.houseId,
    this.clientId,
    this.consentGiven = false,
  });

  @override
  ConsumerState<ClientFormScreen> createState() => _ClientFormScreenState();
}

class _ClientFormScreenState extends ConsumerState<ClientFormScreen> {
  final _formKey = GlobalKey<FormState>();

  // ── Form fields (10.1–10.13) ───────────────────────────────────────────────
  final _nameController = TextEditingController();
  final _ageController = TextEditingController();
  int? _originalAge;
  String _gender = 'F';
  final _addressController = TextEditingController();
  final _phoneController = TextEditingController();
  final _whatsappController = TextEditingController();
  String? _highestEducation;
  String? _highestVocational;
  String? _interestedVocationalStream;
  String? _interestedJob;
  bool _isEpf = false;
  bool _isEtf = false;
  bool _isAswesuma = false;
  bool _isSamurdhi = false;
  bool _hasSpecialNeeds = false;
  final Set<String> _futureHopes = {};
  String _infoProvidedBy = 'self';
  final _infoOtherController = TextEditingController();

  List<LookupValueModel> _educationLookups = CanonicalLookups.byCategory(
    'education',
  );
  List<LookupValueModel> _vocationalLookups = CanonicalLookups.byCategory(
    'vocational_qualification',
  );
  List<LookupValueModel> _streamLookups = CanonicalLookups.byCategory(
    'vocational_stream',
  );
  List<LookupValueModel> _jobLookups = CanonicalLookups.byCategory('job');
  List<LookupValueModel> _futureHopeLookups = CanonicalLookups.byCategory(
    'future_hope',
  );
  List<LookupValueModel> _infoProvidedByLookups = CanonicalLookups.byCategory(
    'info_provided_by',
  );

  bool _isLocked = false;
  Map<String, dynamic>? _pilotForm;
  final Map<String, dynamic> _pilotAnswers = {};
  bool _isPreviouslySynced = false;
  // The server has this record, even if a newer edit has not uploaded yet.
  bool _hasServerCopy = false;
  bool _isDraft = true;
  bool _isConsentConfirmed = false;
  bool _isLoading = true;
  DateTime? _originalCreatedAt;
  // Consent already recorded on this record. Editing must not restamp it.
  String? _originalConsentVersion;
  DateTime? _originalConsentAt;
  // Started when a new record's form opens, so the fix is taken at the house.
  Future<Map<String, dynamic>?>? _gpsFix;
  Map<String, dynamic>? _household;

  List<DuplicateCandidateInput> _houseMembers = const [];
  List<SameHouseDuplicateMatch> _sameHouseMatches = const [];
  bool _dismissedWarning = false;
  String _lastWarningSignature = '';

  @override
  void initState() {
    super.initState();
    if (widget.clientId == null) {
      _gpsFix = const LocationService().currentFix();
    }
    _isConsentConfirmed = widget.consentGiven;
    _nameController.addListener(_evaluateSameHouseDuplicates);
    _ageController.addListener(_evaluateSameHouseDuplicates);
    _phoneController.addListener(_evaluateSameHouseDuplicates);
    _whatsappController.addListener(_evaluateSameHouseDuplicates);
    _loadInitialData();
  }

  @override
  void dispose() {
    _nameController.removeListener(_evaluateSameHouseDuplicates);
    _ageController.removeListener(_evaluateSameHouseDuplicates);
    _phoneController.removeListener(_evaluateSameHouseDuplicates);
    _whatsappController.removeListener(_evaluateSameHouseDuplicates);
    _nameController.dispose();
    _ageController.dispose();
    _addressController.dispose();
    _phoneController.dispose();
    _whatsappController.dispose();
    _infoOtherController.dispose();
    super.dispose();
  }

  void _evaluateSameHouseDuplicates() {
    if (!mounted || _houseMembers.isEmpty || _isLocked) return;

    final matches = GrsDuplicates.findSameHouseMatches(
      draft: DuplicateCandidateInput(
        id: widget.clientId ?? '__draft__',
        name: _nameController.text.trim(),
        age: int.tryParse(_ageController.text.trim()) ?? _originalAge ?? 25,
        gender: _gender,
        phone: _phoneController.text.trim().isEmpty
            ? null
            : _phoneController.text.trim(),
        whatsapp: _whatsappController.text.trim().isEmpty
            ? null
            : _whatsappController.text.trim(),
        householdId: widget.houseId,
        gnId: _household?['gn_id'] as String?,
      ),
      existingInHouse: _houseMembers,
    );

    final signature = matches.map((m) => m.existing.id).join(',');
    final shouldResetDismiss =
        signature.isNotEmpty && signature != _lastWarningSignature;

    setState(() {
      _sameHouseMatches = matches;
      if (shouldResetDismiss || signature.isEmpty) {
        _dismissedWarning = false;
      }
      _lastWarningSignature = signature;
    });
  }

  Future<void> _loadInitialData() async {
    final db = await ref.read(databaseProvider.future);
    _educationLookups = await db.getLookupsByCategory('education');
    _vocationalLookups = await db.getLookupsByCategory(
      'vocational_qualification',
    );
    _streamLookups = await db.getLookupsByCategory('vocational_stream');
    _jobLookups = await db.getLookupsByCategory('job');
    _futureHopeLookups = await db.getLookupsByCategory('future_hope');
    _infoProvidedByLookups = await db.getLookupsByCategory('info_provided_by');

    final house = await db.getHouseholdById(widget.houseId);
    _household = house;

    final localHouseClients = await db.getClientsForHousehold(widget.houseId);
    _houseMembers = localHouseClients
        .where((c) => c['id'] != widget.clientId)
        .map(
          (c) => DuplicateCandidateInput(
            id: c['id'] as String,
            name: (c['name'] as String?) ?? '',
            age: c['age'] as int?,
            gender: c['gender'] as String?,
            phone: (c['phone_e164'] as String?) ?? (c['phone_raw'] as String?),
            whatsapp:
                (c['whatsapp_e164'] as String?) ??
                (c['whatsapp_raw'] as String?),
            householdId: c['household_id'] as String?,
            gnId: house?['gn_id'] as String?,
          ),
        )
        .toList();

    if (widget.clientId != null) {
      final client = await db.getClientById(widget.clientId!);
      if (client != null) {
        _nameController.text = client['name'] as String;
        _originalAge = client['age'] as int?;
        // Drafts saved without an age are stored as 0.
        if (_originalAge != null && _originalAge! > 0) {
          _ageController.text = _originalAge.toString();
        }
        _gender = client['gender'] as String;
        _addressController.text = client['address'] as String? ?? '';
        _phoneController.text = client['phone_raw'] as String? ?? '';
        _whatsappController.text = client['whatsapp_raw'] as String? ?? '';
        _highestEducation = client['highest_education'] as String?;
        _highestVocational = client['highest_vocational'] as String?;
        _interestedVocationalStream =
            client['interested_vocational_stream'] as String?;
        _interestedJob = client['interested_job'] as String?;
        _isEpf = (client['is_epf'] as int) == 1;
        _isEtf = (client['is_etf'] as int) == 1;
        _isAswesuma = (client['is_aswesuma'] as int) == 1;
        _isSamurdhi = (client['is_samurdhi'] as int) == 1;
        _hasSpecialNeeds = (client['has_special_needs'] as int) == 1;

        final hopesList =
            jsonDecode(client['future_hopes'] as String) as List<dynamic>;
        _futureHopes.clear();
        _futureHopes.addAll(hopesList.map((e) => e.toString()));

        _infoProvidedBy = client['info_provided_by'] as String;
        _infoOtherController.text =
            client['info_provided_by_other'] as String? ?? '';
        _isConsentConfirmed = (client['consent_given'] as int) == 1;
        if (_isConsentConfirmed) {
          final version = client['consent_version'] as String?;
          _originalConsentVersion = (version?.isEmpty ?? true) ? null : version;
          _originalConsentAt = DateTime.tryParse(
            client['consent_at'] as String? ?? '',
          );
        }
        _originalCreatedAt = DateTime.tryParse(
          client['created_at'] as String? ?? '',
        );

        final syncStatus = client['sync_status'] as String;
        _isDraft = syncStatus == 'draft';
        _isPreviouslySynced = syncStatus == 'synced';
        _hasServerCopy = (client['base_version'] as int? ?? 0) > 0;

        if (_isPreviouslySynced) {
          final profile = ref.read(authProvider).profile;
          final isTeamMember = profile?.role == 'team_member';
          if (isTeamMember) {
            final canEdit = await ref.read(agentCanEditSyncedProvider.future);
            _isLocked = !canEdit;
          } else {
            _isLocked = false;
          }
        } else {
          _isLocked = false;
        }
      }
    } else {
      // Pre-fill address from household
      if (house != null && house['address'] != null) {
        _addressController.text = house['address'] as String;
      }
    }

    final saved = widget.clientId == null
        ? null
        : await db.getFormAnswer(widget.clientId!);
    if (saved != null) {
      _pilotForm = jsonDecode(saved['form'] as String) as Map<String, dynamic>;
      _pilotAnswers.addAll(
        jsonDecode(saved['answers'] as String) as Map<String, dynamic>,
      );
    } else {
      // A record downloaded to this phone has no local answers. Fetch them; if
      // that fails, hide the questions so blanks cannot overwrite saved answers.
      Map<String, dynamic>? remote;
      var known = true;
      if (widget.clientId != null) {
        final row = await db.getClientById(widget.clientId!);
        if (row?['sync_status'] == 'synced') {
          try {
            remote = await ref
                .read(apiClientProvider)
                .getFormAnswers('client', widget.clientId!)
                .timeout(const Duration(seconds: 8));
          } catch (_) {
            known = false;
          }
        }
      }
      if (remote != null) {
        _pilotForm = remote['form'] as Map<String, dynamic>;
        _pilotAnswers.addAll(remote['answers'] as Map<String, dynamic>);
      } else if (known) {
        final household = await db.getHouseholdById(widget.houseId);
        _pilotForm = pickForm(
          await db.getActiveForms(),
          household?['gn_id'] as String?,
        );
      }
    }

    if (mounted) {
      setState(() => _isLoading = false);
      _evaluateSameHouseDuplicates();
    }
  }

  bool _saving = false;

  /// A second tap while a save is running must not create a second person.
  Future<bool> _saveRecord({required SyncStatus status}) async {
    if (_saving) return false;
    _saving = true;
    try {
      return await _writeRecord(status: status);
    } finally {
      _saving = false;
    }
  }

  Future<bool> _writeRecord({required SyncStatus status}) async {
    final parsedAge = int.tryParse(_ageController.text.trim());

    if (status != SyncStatus.draft) {
      if (!_isConsentConfirmed) {
        final l10n = GrsL10n.of(context);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.get('consentRequiredError'))),
        );
        return false;
      }
      if (!(_formKey.currentState?.validate() ?? false)) return false;
      if (_highestEducation == null) {
        final l10n = GrsL10n.of(context);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${l10n.get('highestEducationLabel')} *')),
        );
        return false;
      }

      // Age validation: preserve only 18-35. If below 18 or above 35, must NOT record the data!
      if (parsedAge == null || parsedAge < 18 || parsedAge > 35) {
        final l10n = GrsL10n.of(context);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              l10n.get('ageOutOfRange').isNotEmpty
                  ? l10n.get('ageOutOfRange')
                  : 'Age must be between 18 and 35. Outside range cannot be recorded.',
            ),
            backgroundColor: GrsColors.syncRejected,
          ),
        );
        return false;
      }
    }

    // Drafts may be unfinished, but must not hold anyone outside 18-35.
    if (status == SyncStatus.draft &&
        parsedAge != null &&
        (parsedAge < 18 || parsedAge > 35)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(GrsL10n.of(context).get('ageOutOfRange'))),
      );
      return false;
    }

    final form = _pilotForm;
    if (form != null && status != SyncStatus.draft) {
      for (final q in (form['questions'] as List).cast<Map>()) {
        if (q['required'] == true && !_pilotAnswers.containsKey(q['key'])) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                '${PilotQuestions.label(q, Localizations.localeOf(context).languageCode)} *',
              ),
            ),
          );
          return false;
        }
      }
    }

    final db = await ref.read(databaseProvider.future);
    final id = widget.clientId ?? const Uuid().v4();
    final now = DateTime.now().toUtc();

    final phoneNorm = GrsValidators.normalizePhone(_phoneController.text);
    final waNorm = GrsValidators.normalizeWhatsApp(_whatsappController.text);

    final client = Client(
      id: id,
      householdId: widget.houseId,
      name: _nameController.text.trim(),
      age: parsedAge ?? (widget.clientId != null ? (_originalAge ?? 0) : 0),
      gender: _gender,
      address: _addressController.text.trim(),
      phoneRaw: _phoneController.text.trim().isEmpty
          ? null
          : _phoneController.text.trim(),
      phoneE164: phoneNorm.isValid ? phoneNorm.value : null,
      whatsappRaw: _whatsappController.text.trim().isEmpty
          ? null
          : _whatsappController.text.trim(),
      whatsappE164: waNorm.isValid ? waNorm.value : null,
      highestEducation: _highestEducation,
      highestVocational: _highestVocational,
      interestedVocationalStream: _interestedVocationalStream,
      interestedJob: _interestedJob,
      isEpf: _isEpf,
      isEtf: _isEtf,
      isAswesuma: _isAswesuma,
      isSamurdhi: _isSamurdhi,
      hasSpecialNeeds: _hasSpecialNeeds,
      futureHopes: _futureHopes.toList(),
      infoProvidedBy: _infoProvidedBy,
      infoProvidedByOther: _infoProvidedBy == 'other'
          ? _infoOtherController.text.trim()
          : null,
      consentGiven: _isConsentConfirmed,
      consentAt: _isConsentConfirmed ? (_originalConsentAt ?? now) : null,
      createdAt: widget.clientId != null ? (_originalCreatedAt ?? now) : now,
      updatedAt: now,
    );

    final config = await ref.read(appConfigProvider.future);
    // Stored before the record so a sync can never send the record without it.
    final fix = await _gpsFix?.timeout(
      const Duration(seconds: 3),
      onTimeout: () => {'status': 'unavailable'},
    );
    if (fix != null) await db.saveRecordLocation(id, fix);
    await db.saveClient(
      client: client,
      status: status,
      consentVersion: _originalConsentVersion ?? config.consentVersion,
    );
    if (form != null) await db.saveFormAnswer(id, form, _pilotAnswers);
    ref.read(recordsRevisionProvider.notifier).increment();
    if (status == SyncStatus.pending) {
      ref.read(syncProvider.notifier).triggerDebouncedSync();
    }
    return true;
  }

  Future<void> _handleDeleteDraft() async {
    if (widget.clientId == null || _isPreviouslySynced) return;
    final db = await ref.read(databaseProvider.future);
    await db.deleteDraftClient(widget.clientId!);
    ref.read(recordsRevisionProvider.notifier).increment();
    if (!mounted) return;
    Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final currentLang = ref.watch(languageProvider);
    final l10n = GrsL10n.of(context);

    if (_isLoading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final houseNo = _household?['house_no'] as String? ?? 'N/A';
    final leader = _household?['house_leader_name'] as String? ?? 'N/A';

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.get('clientFormTitle')),
        actions: [
          // Synced state indicator in app bar (per Blueprint §7.4 synced records remain editable)
          if (_isPreviouslySynced)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 5,
                ),
                decoration: BoxDecoration(
                  color: isDark
                      ? GrsColors.syncSyncedBgDark
                      : GrsColors.syncSyncedBg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.check_circle_outline_rounded,
                      size: 13,
                      color: GrsColors.syncSynced,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      l10n.get('statusSynced'),
                      style: GrsTypography.labelSmall(
                        color: GrsColors.syncSynced,
                      ).copyWith(fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          if (widget.clientId == null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: Text(
                l10n.get('gpsNotice'),
                style: GrsTypography.labelSmall(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
          // ── Synced info banner (Blueprint §7.4) ─────────────────────────────
          if (_isPreviouslySynced)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              color: isDark
                  ? GrsColors.syncSyncedBgDark
                  : GrsColors.syncSyncedBg,
              child: Row(
                children: [
                  const Icon(
                    Icons.cloud_done_outlined,
                    size: 16,
                    color: GrsColors.syncSynced,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      l10n.get('recordSyncedNotice'),
                      style: GrsTypography.labelSmall(
                        color: GrsColors.syncSynced,
                      ).copyWith(fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),

          // ── Form body ──────────────────────────────────────────────────────
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(
                GrsSpacing.pagePad,
                12,
                GrsSpacing.pagePad,
                32,
              ),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // ── Household context card ───────────────────────────────
                    GrsFadeSlideItem(
                      index: 0,
                      child: GrsCard(
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Expanded(
                              child: GrsReadOnlyBadge(
                                label: l10n.get('houseNumber'),
                                value: houseNo,
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: GrsReadOnlyBadge(
                                label: l10n.get('houseLeader'),
                                value: leader,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                    if (_isLocked) ...[
                      const SizedBox(height: GrsSpacing.sm),
                      GrsFadeSlideItem(
                        index: 0,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 12,
                          ),
                          decoration: BoxDecoration(
                            color: GrsColors.syncRejected.withValues(
                              alpha: 0.1,
                            ),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: GrsColors.syncRejected.withValues(
                                alpha: 0.3,
                              ),
                            ),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.lock_outline_rounded,
                                color: GrsColors.syncRejected,
                                size: 22,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  l10n.get('recordLockedNotice'),
                                  style: GrsTypography.bodyMedium(
                                    color: isDark
                                        ? GrsColors.textPrimaryDark
                                        : GrsColors.textPrimaryLight,
                                  ).copyWith(fontSize: 13),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],

                    const SizedBox(height: GrsSpacing.sectionGap),

                    // ── Section: Personal Info ───────────────────────────────
                    GrsFadeSlideItem(
                      index: 1,
                      child: _SectionHeader(
                        icon: Icons.person_outline_rounded,
                        title: '1. ${l10n.get('personalInfo')}',
                        isDark: isDark,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 2,
                      child: GrsTextField(
                        key: const Key('client_form_name_field'),
                        controller: _nameController,
                        suffixIcon: VoiceInputButton(
                          controller: _nameController,
                          enabled: !_isLocked,
                        ),
                        label: '1.1. ${l10n.get('nameLabel')} *',
                        hint: l10n.get('nameHint'),
                        prefixIcon: const Icon(Icons.badge_outlined, size: 20),
                        enabled: !_isLocked,
                        validator: (val) {
                          final res = GrsValidators.validateName(val);
                          return res.isValid
                              ? null
                              : l10n.validationMessage(res.error);
                        },
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // 1.2 Age + 1.3 Gender row
                    GrsFadeSlideItem(
                      index: 3,
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            flex: 2,
                            child: GrsTextField(
                              key: const Key('client_form_age_field'),
                              controller: _ageController,
                              suffixIcon: VoiceInputButton(
                                controller: _ageController,
                                enabled: !_isLocked,
                                kind: VoiceKind.number,
                              ),
                              label: '1.2. ${l10n.get('ageLabel')} *',
                              hint: '18-35',
                              keyboardType: TextInputType.number,
                              enabled: !_isLocked,
                              validator: (val) {
                                if (val == null || val.trim().isEmpty) {
                                  return l10n.get('ageRequired').isNotEmpty
                                      ? l10n.get('ageRequired')
                                      : 'Age is required';
                                }
                                final parsed = int.tryParse(val.trim());
                                if (parsed == null) {
                                  return l10n.get('enterValidAge');
                                }
                                if (parsed < 18 || parsed > 35) {
                                  return l10n.get('ageOutOfRange').isNotEmpty
                                      ? l10n.get('ageOutOfRange')
                                      : 'Age must be 18-35';
                                }
                                return null;
                              },
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            flex: 3,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '1.3. ${l10n.get('genderLabel')} *',
                                  style: GrsTypography.labelMedium(
                                    color: isDark
                                        ? GrsColors.textSecondaryDark
                                        : GrsColors.textSecondaryLight,
                                  ).copyWith(fontWeight: FontWeight.w600),
                                ),
                                const SizedBox(height: 6),
                                _GenderSelector(
                                  selected: _gender,
                                  enabled: !_isLocked,
                                  femaleLabel: l10n.get('genderFemale'),
                                  maleLabel: l10n.get('genderMale'),
                                  onChanged: (v) => setState(() => _gender = v),
                                  isDark: isDark,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // Address
                    GrsFadeSlideItem(
                      index: 4,
                      child: GrsTextField(
                        controller: _addressController,
                        suffixIcon: VoiceInputButton(
                          controller: _addressController,
                          enabled: !_isLocked,
                        ),
                        label: '1.4. ${l10n.get('clientAddressLabel')}',
                        prefixIcon: const Icon(
                          Icons.location_on_outlined,
                          size: 20,
                        ),
                        enabled: !_isLocked,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    // Phone + WhatsApp
                    GrsFadeSlideItem(
                      index: 5,
                      child: Row(
                        children: [
                          Expanded(
                            child: GrsTextField(
                              key: const Key('client_form_phone_field'),
                              controller: _phoneController,
                              suffixIcon: VoiceInputButton(
                                controller: _phoneController,
                                enabled: !_isLocked,
                                kind: VoiceKind.phone,
                              ),
                              label: '1.5. ${l10n.get('phoneLabel')}',
                              hint: l10n.get('phoneHint'),
                              validator: (val) {
                                if ((val ?? '').trim().isEmpty) return null;
                                final res = GrsValidators.normalizePhone(val);
                                return res.isValid
                                    ? null
                                    : l10n.validationMessage(res.error);
                              },
                              keyboardType: TextInputType.phone,
                              enabled: !_isLocked,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: GrsTextField(
                              key: const Key('client_form_whatsapp_field'),
                              controller: _whatsappController,
                              suffixIcon: VoiceInputButton(
                                controller: _whatsappController,
                                enabled: !_isLocked,
                                kind: VoiceKind.phone,
                              ),
                              label: '1.6. ${l10n.get('whatsappLabel')}',
                              hint: l10n.get('whatsappHint'),
                              validator: (val) {
                                if ((val ?? '').trim().isEmpty) return null;
                                final res = GrsValidators.normalizeWhatsApp(
                                  val,
                                );
                                return res.isValid
                                    ? null
                                    : l10n.validationMessage(res.error);
                              },
                              keyboardType: TextInputType.phone,
                              enabled: !_isLocked,
                            ),
                          ),
                        ],
                      ),
                    ),

                    if (_sameHouseMatches.isNotEmpty &&
                        !_dismissedWarning &&
                        !_isLocked) ...[
                      const SizedBox(height: GrsSpacing.md),
                      _buildSameHouseDuplicateBanner(l10n, isDark),
                    ],

                    const SizedBox(height: GrsSpacing.sectionGap),

                    // ── Section: Qualifications ──────────────────────────────
                    GrsFadeSlideItem(
                      index: 6,
                      child: _SectionHeader(
                        icon: Icons.school_outlined,
                        title: l10n.get('qualificationsTitle'),
                        isDark: isDark,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 7,
                      child: GrsDropdown<String>(
                        label: '2. ${l10n.get('highestEducationLabel')} *',
                        value:
                            _educationLookups.any(
                              (l) => l.code == _highestEducation,
                            )
                            ? _highestEducation
                            : null,
                        enabled: !_isLocked,
                        hint: l10n.get('selectLevelHint'),
                        items: _educationLookups
                            .map(
                              (l) => GrsDropdownItem(
                                value: l.code,
                                label: l.getLabel(currentLang),
                              ),
                            )
                            .toList(),
                        onChanged: (val) =>
                            setState(() => _highestEducation = val),
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 8,
                      child: GrsDropdown<String>(
                        label: '3. ${l10n.get('highestVocationalLabel')}',
                        value:
                            _vocationalLookups.any(
                              (l) => l.code == _highestVocational,
                            )
                            ? _highestVocational
                            : null,
                        enabled: !_isLocked,
                        hint: l10n.get('selectLevelHint'),
                        items: _vocationalLookups
                            .map(
                              (l) => GrsDropdownItem(
                                value: l.code,
                                label: l.getLabel(currentLang),
                              ),
                            )
                            .toList(),
                        onChanged: (val) =>
                            setState(() => _highestVocational = val),
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 9,
                      child: GrsDropdown<String>(
                        label:
                            '4. ${l10n.get('interestedVocationalStreamLabel')}',
                        value:
                            _streamLookups.any(
                              (l) => l.code == _interestedVocationalStream,
                            )
                            ? _interestedVocationalStream
                            : null,
                        enabled: !_isLocked,
                        hint: l10n.get('selectStreamHint'),
                        items: _streamLookups
                            .map(
                              (l) => GrsDropdownItem(
                                value: l.code,
                                label: l.getLabel(currentLang),
                              ),
                            )
                            .toList(),
                        onChanged: (val) =>
                            setState(() => _interestedVocationalStream = val),
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 10,
                      child: GrsDropdown<String>(
                        label: '5. ${l10n.get('interestedJobLabel')}',
                        value: _jobLookups.any((l) => l.code == _interestedJob)
                            ? _interestedJob
                            : null,
                        enabled: !_isLocked,
                        hint: l10n.get('selectRoleHint'),
                        items: _jobLookups
                            .map(
                              (l) => GrsDropdownItem(
                                value: l.code,
                                label: l.getLabel(currentLang),
                              ),
                            )
                            .toList(),
                        onChanged: (val) =>
                            setState(() => _interestedJob = val),
                      ),
                    ),

                    const SizedBox(height: GrsSpacing.sectionGap),

                    // ── Section: Welfare & Special Needs ─────────────────────
                    GrsFadeSlideItem(
                      index: 11,
                      child: _SectionHeader(
                        icon: Icons.favorite_border_rounded,
                        title: '6. ${l10n.get('welfareTitle')}',
                        isDark: isDark,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 12,
                      child: GrsCard(
                        padding: EdgeInsets.zero,
                        child: Column(
                          children: [
                            _CheckRow(
                              value: _isEpf,
                              label: '6.1. ${l10n.get('isEpf')}',
                              enabled: !_isLocked,
                              onChanged: (v) =>
                                  setState(() => _isEpf = v ?? false),
                              isDark: isDark,
                            ),
                            _Divider(isDark: isDark),
                            _CheckRow(
                              value: _isEtf,
                              label: '6.2. ${l10n.get('isEtf')}',
                              enabled: !_isLocked,
                              onChanged: (v) =>
                                  setState(() => _isEtf = v ?? false),
                              isDark: isDark,
                            ),
                            _Divider(isDark: isDark),
                            _CheckRow(
                              value: _isAswesuma,
                              label: '6.3. ${l10n.get('isAswesuma')}',
                              enabled: !_isLocked,
                              onChanged: (v) =>
                                  setState(() => _isAswesuma = v ?? false),
                              isDark: isDark,
                            ),
                            _Divider(isDark: isDark),
                            _CheckRow(
                              value: _isSamurdhi,
                              label: '6.4. ${l10n.get('isSamurdhi')}',
                              enabled: !_isLocked,
                              onChanged: (v) =>
                                  setState(() => _isSamurdhi = v ?? false),
                              isDark: isDark,
                            ),
                            _Divider(isDark: isDark),
                            _CheckRow(
                              value: _hasSpecialNeeds,
                              label: '6.5. ${l10n.get('hasSpecialNeeds')}',
                              enabled: !_isLocked,
                              isAlert: true,
                              onChanged: (v) =>
                                  setState(() => _hasSpecialNeeds = v ?? false),
                              isDark: isDark,
                            ),
                          ],
                        ),
                      ),
                    ),

                    const SizedBox(height: GrsSpacing.sectionGap),

                    // ── Section: Future Hopes ─────────────────────────────────
                    GrsFadeSlideItem(
                      index: 13,
                      child: _SectionHeader(
                        icon: Icons.lightbulb_outline_rounded,
                        title: '7. ${l10n.get('futureHopesTitle')}',
                        isDark: isDark,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 14,
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: _futureHopeLookups.map((l) {
                          return _buildHopeChip(
                            l.code,
                            l.getLabel(currentLang),
                            isDark: isDark,
                          );
                        }).toList(),
                      ),
                    ),

                    const SizedBox(height: GrsSpacing.sectionGap),

                    // ── Section: Info Source ──────────────────────────────────
                    GrsFadeSlideItem(
                      index: 15,
                      child: _SectionHeader(
                        icon: Icons.record_voice_over_outlined,
                        title: '8. ${l10n.get('infoSourceTitle')}',
                        isDark: isDark,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.md),

                    GrsFadeSlideItem(
                      index: 16,
                      child: GrsDropdown<String>(
                        label: '8.1. ${l10n.get('infoProvidedByLabel')} *',
                        value:
                            _infoProvidedByLookups.any(
                              (l) => l.code == _infoProvidedBy,
                            )
                            ? _infoProvidedBy
                            : null,
                        enabled: !_isLocked,
                        items: _infoProvidedByLookups.map((l) {
                          return GrsDropdownItem(
                            value: l.code,
                            label: l.getLabel(currentLang),
                          );
                        }).toList(),
                        onChanged: (val) =>
                            setState(() => _infoProvidedBy = val ?? 'self'),
                      ),
                    ),

                    if (_infoProvidedBy == 'other') ...[
                      const SizedBox(height: GrsSpacing.md),
                      GrsFadeIn(
                        child: GrsTextField(
                          controller: _infoOtherController,
                          suffixIcon: VoiceInputButton(
                            controller: _infoOtherController,
                            enabled: !_isLocked,
                          ),
                          label:
                              '8.2. ${l10n.get('infoProvidedByOtherLabel')} *',
                          enabled: !_isLocked,
                          validator: (val) => (val ?? '').trim().isEmpty
                              ? '${l10n.get('infoProvidedByOtherLabel')} *'
                              : null,
                        ),
                      ),
                    ],

                    const SizedBox(height: GrsSpacing.sectionGap),

                    if (_pilotForm != null) ...[
                      PilotQuestions(
                        form: _pilotForm!,
                        answers: _pilotAnswers,
                        lang: currentLang,
                        enabled: !_isLocked,
                        onChanged: () => setState(() {}),
                      ),
                      const SizedBox(height: GrsSpacing.sectionGap),
                    ],

                    // ── Action buttons ────────────────────────────────────────
                    if (!_isLocked) ...[
                      GrsFadeSlideItem(
                        index: 17,
                        child: GrsButton(
                          label: l10n.get('saveAndNextButton'),
                          icon: Icons.arrow_forward_rounded,
                          isFullWidth: true,
                          size: GrsButtonSize.large,
                          onPressed: () async {
                            final ok = await _saveRecord(
                              status: SyncStatus.pending,
                            );
                            if (ok && context.mounted) {
                              // The next person has to give their own consent.
                              context.pushReplacement(
                                '/houses/${widget.houseId}/consent',
                              );
                            }
                          },
                        ),
                      ),
                      const SizedBox(height: GrsSpacing.xs),

                      GrsFadeSlideItem(
                        index: 18,
                        child: GrsButton(
                          label: l10n.get('saveAndFinishButton'),
                          icon: Icons.check_circle_outline_rounded,
                          variant: GrsButtonVariant.secondary,
                          isFullWidth: true,
                          onPressed: () async {
                            final ok = await _saveRecord(
                              status: SyncStatus.pending,
                            );
                            if (ok && context.mounted) {
                              Navigator.of(context).maybePop();
                            }
                          },
                        ),
                      ),
                      if (!_isPreviouslySynced && !_hasServerCopy) ...[
                        const SizedBox(height: GrsSpacing.xs),
                        GrsFadeSlideItem(
                          index: 19,
                          child: GrsButton(
                            label: l10n.get('saveDraftButton'),
                            icon: Icons.save_outlined,
                            variant: GrsButtonVariant.outline,
                            isFullWidth: true,
                            onPressed: () async {
                              final ok = await _saveRecord(
                                status: SyncStatus.draft,
                              );
                              if (ok && context.mounted) {
                                Navigator.of(context).maybePop();
                              }
                            },
                          ),
                        ),
                      ],

                      if (_isDraft &&
                          !_isPreviouslySynced &&
                          !_hasServerCopy &&
                          widget.clientId != null) ...[
                        const SizedBox(height: GrsSpacing.xs),
                        GrsFadeSlideItem(
                          index: 20,
                          child: GrsButton(
                            label: l10n.get('delete'),
                            icon: Icons.delete_outline_rounded,
                            variant: GrsButtonVariant.danger,
                            isFullWidth: true,
                            onPressed: _handleDeleteDraft,
                          ),
                        ),
                      ],
                    ],
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHopeChip(String code, String label, {required bool isDark}) {
    final isSelected = _futureHopes.contains(code);
    final selectedBg = isDark
        ? GrsColors.primaryContainerDark
        : GrsColors.primaryContainerLight;
    final selectedInk = isDark ? GrsColors.primaryDark : GrsColors.primaryLight;
    final unselectedBg = isDark
        ? GrsColors.surfaceVariantDark
        : GrsColors.surfaceVariantLight;
    final unselectedInk = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;

    return GrsBounceTouch(
      onTap: _isLocked
          ? null
          : () {
              setState(() {
                if (isSelected) {
                  _futureHopes.remove(code);
                } else {
                  _futureHopes.add(code);
                }
              });
            },
      haptic: false,
      child: AnimatedContainer(
        duration: GrsMotion.durationFast,
        curve: GrsMotion.curveEnter,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: isSelected ? selectedBg : unselectedBg,
          borderRadius: BorderRadius.circular(8),
          border: isSelected
              ? Border.all(
                  color: isDark
                      ? GrsColors.primaryDark
                      : GrsColors.primaryLight,
                  width: 1.5,
                )
              : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (isSelected) ...[
              Icon(Icons.check_rounded, size: 14, color: selectedInk),
              const SizedBox(width: 5),
            ],
            Flexible(
              child: Text(
                label,
                style:
                    GrsTypography.labelMedium(
                      color: isSelected ? selectedInk : unselectedInk,
                    ).copyWith(
                      fontWeight: isSelected
                          ? FontWeight.w700
                          : FontWeight.w500,
                    ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSameHouseDuplicateBanner(GrsL10n l10n, bool isDark) {
    final top = _sameHouseMatches.first;
    final pct = (top.nameSimilarity * 100).round().clamp(0, 100);
    final bannerBg = isDark
        ? const Color(0xFF3B2806)
        : GrsColors.duplicateAlertBg;
    final bannerBorder = GrsColors.duplicateAlert.withValues(alpha: 0.7);
    final titleColor = isDark
        ? const Color(0xFFFCD34D)
        : const Color(0xFF92400E);
    final bodyColor = isDark
        ? const Color(0xFFFDE68A)
        : const Color(0xFF78350F);

    return Container(
      key: const Key('duplicate_warning_banner'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: bannerBg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: bannerBorder, width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(
                Icons.warning_amber_rounded,
                color: GrsColors.duplicateAlert,
                size: 20,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.get('possibleDuplicateFoundTitle'),
                  style: GrsTypography.labelMedium(
                    color: titleColor,
                  ).copyWith(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            l10n.translate('possibleDuplicateFoundDesc', {
              'name': top.existing.name,
            }),
            style: GrsTypography.bodyMedium(color: bodyColor),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              if (top.nameSimilarity >= 0.70)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: GrsColors.duplicateAlert.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    l10n.translate('duplicateSameNameReason', {
                      'percent': '$pct',
                    }),
                    style: GrsTypography.labelSmall(
                      color: titleColor,
                    ).copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
              if (top.samePhone)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: GrsColors.duplicateAlert.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    l10n.get('duplicateSamePhoneReason'),
                    style: GrsTypography.labelSmall(
                      color: titleColor,
                    ).copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 8,
            runSpacing: 6,
            children: [
              TextButton(
                onPressed: () {
                  setState(() => _dismissedWarning = true);
                },
                style: TextButton.styleFrom(foregroundColor: titleColor),
                child: Text(l10n.get('continueAnyway')),
              ),
              OutlinedButton(
                onPressed: () {
                  final targetRoute =
                      '/houses/${widget.houseId}/client/${top.existing.id}';
                  if (GoRouter.maybeOf(context) != null) {
                    context.pushReplacement(targetRoute);
                  } else {
                    Navigator.of(context).pushReplacement(
                      MaterialPageRoute<void>(
                        builder: (_) => ClientFormScreen(
                          houseId: widget.houseId,
                          clientId: top.existing.id,
                        ),
                      ),
                    );
                  }
                },
                style: OutlinedButton.styleFrom(
                  foregroundColor: titleColor,
                  side: BorderSide(color: bannerBorder),
                ),
                child: Text(l10n.get('openExistingRecord')),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Sub-widgets
// ────────────────────────────────────────────────────────────────────────────

/// Section header with icon, title, and a one-tone-step separator line.
class _SectionHeader extends StatelessWidget {
  const _SectionHeader({
    required this.icon,
    required this.title,
    required this.isDark,
  });
  final IconData icon;
  final String title;
  final bool isDark;

  @override
  Widget build(BuildContext context) {
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final primary = isDark ? GrsColors.primaryDark : GrsColors.primaryLight;

    return Row(
      children: [
        Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: isDark
                ? GrsColors.primaryContainerDark
                : GrsColors.primaryContainerLight,
            borderRadius: BorderRadius.circular(9),
          ),
          child: Icon(icon, size: 18, color: primary),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: GrsTypography.headlineMedium(
                  color: ink,
                ).copyWith(fontSize: 16),
              ),
              const SizedBox(height: 4),
              Container(
                height: 1,
                color: isDark ? GrsColors.outlineDark : GrsColors.outlineLight,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Gender selector — two pill buttons with animated toggle.
class _GenderSelector extends StatelessWidget {
  const _GenderSelector({
    required this.selected,
    required this.enabled,
    required this.femaleLabel,
    required this.maleLabel,
    required this.onChanged,
    required this.isDark,
  });
  final String selected;
  final bool enabled;
  final String femaleLabel;
  final String maleLabel;
  final ValueChanged<String> onChanged;
  final bool isDark;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        _GenderPill(
          label: femaleLabel,
          value: 'F',
          selected: selected == 'F',
          enabled: enabled,
          onTap: () => onChanged('F'),
          isDark: isDark,
          accentColor: const Color(0xFF9333EA),
          accentBg: isDark ? const Color(0xFF2D1B45) : const Color(0xFFF3E8FF),
        ),
        const SizedBox(width: 8),
        _GenderPill(
          label: maleLabel,
          value: 'M',
          selected: selected == 'M',
          enabled: enabled,
          onTap: () => onChanged('M'),
          isDark: isDark,
          accentColor: isDark ? GrsColors.primaryDark : GrsColors.primaryLight,
          accentBg: isDark
              ? GrsColors.primaryContainerDark
              : GrsColors.primaryContainerLight,
        ),
      ],
    );
  }
}

class _GenderPill extends StatelessWidget {
  const _GenderPill({
    required this.label,
    required this.value,
    required this.selected,
    required this.enabled,
    required this.onTap,
    required this.isDark,
    required this.accentColor,
    required this.accentBg,
  });
  final String label;
  final String value;
  final bool selected;
  final bool enabled;
  final VoidCallback onTap;
  final bool isDark;
  final Color accentColor;
  final Color accentBg;

  @override
  Widget build(BuildContext context) {
    final unselBg = isDark
        ? GrsColors.surfaceVariantDark
        : GrsColors.surfaceVariantLight;
    final unselInk = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;

    return GrsBounceTouch(
      onTap: enabled ? onTap : null,
      haptic: false,
      child: AnimatedContainer(
        duration: GrsMotion.durationFast,
        curve: GrsMotion.curveEnter,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: selected ? accentBg : unselBg,
          borderRadius: BorderRadius.circular(8),
          border: selected ? Border.all(color: accentColor, width: 1.5) : null,
        ),
        child: Text(
          label,
          style: GrsTypography.labelMedium(
            color: selected ? accentColor : unselInk,
          ).copyWith(fontWeight: selected ? FontWeight.w700 : FontWeight.w500),
        ),
      ),
    );
  }
}

/// Checkbox row inside a GrsCard with proper touch target and alignment.
class _CheckRow extends StatelessWidget {
  const _CheckRow({
    required this.value,
    required this.label,
    required this.enabled,
    required this.onChanged,
    required this.isDark,
    this.isAlert = false,
  });
  final bool value;
  final String label;
  final bool enabled;
  final ValueChanged<bool?> onChanged;
  final bool isDark;
  final bool isAlert;

  @override
  Widget build(BuildContext context) {
    final labelColor = isAlert && value
        ? GrsColors.duplicateAlert
        : (isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight);
    final checkColor = isDark ? GrsColors.primaryDark : GrsColors.primaryLight;

    // Screen readers hear the label together with its checked state.
    return MergeSemantics(
      child: Semantics(
        checked: value,
        enabled: enabled,
        child: InkWell(
          onTap: enabled ? () => onChanged(!value) : null,
          borderRadius: BorderRadius.circular(0),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    label,
                    style: GrsTypography.bodyLarge(color: labelColor).copyWith(
                      fontSize: 14,
                      fontWeight: value ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ),
                AnimatedContainer(
                  duration: GrsMotion.durationFast,
                  curve: GrsMotion.curveEnter,
                  width: 22,
                  height: 22,
                  decoration: BoxDecoration(
                    color: value
                        ? (isAlert ? GrsColors.duplicateAlert : checkColor)
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(
                      color: value
                          ? (isAlert ? GrsColors.duplicateAlert : checkColor)
                          : (isDark
                                ? GrsColors.outlineDark
                                : GrsColors.outlineLight),
                      width: 1.5,
                    ),
                  ),
                  child: value
                      ? const Icon(
                          Icons.check_rounded,
                          size: 14,
                          color: Colors.white,
                        )
                      : null,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Divider extends StatelessWidget {
  const _Divider({required this.isDark});
  final bool isDark;

  @override
  Widget build(BuildContext context) {
    return Divider(
      height: 1,
      color: isDark ? GrsColors.outlineDark : GrsColors.outlineLight,
      indent: 16,
      endIndent: 16,
    );
  }
}
