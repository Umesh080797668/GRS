import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart';
import 'package:grs_ui/grs_ui.dart';
import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/connectivity_provider.dart';
import '../../providers/database_provider.dart';
import '../../providers/sync_provider.dart';
import '../../services/form_service.dart';
import '../client/pilot_questions.dart';
import '../../widgets/voice_input.dart';

/// Screen for Level 4 (CDC Secretary) to add a house pre-visit (M4.4 / Form DD/S/002).
///
/// Pre-visit typed entry based on voter / election lists.
/// Concurrency-safe serial numbers are allocated dynamically by the API backend (M4.1).
/// Online-only writes: offline shows a clear "needs internet" state, never a crash.
class AddHouseScreen extends ConsumerStatefulWidget {
  const AddHouseScreen({super.key});

  @override
  ConsumerState<AddHouseScreen> createState() => _AddHouseScreenState();
}

class _AddHouseScreenState extends ConsumerState<AddHouseScreen> {
  final _formKey = GlobalKey<FormState>();
  final _houseNoCtrl = TextEditingController();
  final _leaderNameCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _villageNameCtrl = TextEditingController();
  final _targetFemaleCtrl = TextEditingController();
  final _targetMaleCtrl = TextEditingController();

  bool _isEpf = false;
  bool _isEtf = false;
  bool _isAswesuma = false;
  bool _isSamurdhi = false;
  bool _isNonBeneficiary = false;
  bool _hasSpecialNeeds = false;

  bool _langSinhala = true;
  bool _langTamil = false;
  bool _langEnglish = false;

  bool _isSaving = false;

  Map<String, dynamic>? _extraForm;
  final Map<String, dynamic> _extraAnswers = {};
  // Bumped on reset so the extra-question fields drop their old text.
  int _formGeneration = 0;

  @override
  void initState() {
    super.initState();
    _loadExtraForm();
  }

  Future<void> _loadExtraForm() async {
    final db = await ref.read(databaseProvider.future);
    await refreshForms(db, ref.read(apiClientProvider));
    final form = pickForm(
      await db.getActiveForms(),
      ref.read(authProvider).profile?.gnId,
      target: 'household',
    );
    if (mounted) setState(() => _extraForm = form);
  }

  @override
  void dispose() {
    _houseNoCtrl.dispose();
    _leaderNameCtrl.dispose();
    _addressCtrl.dispose();
    _villageNameCtrl.dispose();
    _targetFemaleCtrl.dispose();
    _targetMaleCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitHouse() async {
    if (!_formKey.currentState!.validate()) return;
    final unanswered = PilotQuestions.missing(_extraForm, _extraAnswers);
    if (unanswered != null) {
      final lang = Localizations.localeOf(context).languageCode;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${PilotQuestions.label(unanswered, lang)} *')),
      );
      return;
    }

    if (!_langSinhala && !_langTamil && !_langEnglish) {
      final l10n = GrsL10n.of(context);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.get('selectAtLeastOneLanguage').isNotEmpty
                ? l10n.get('selectAtLeastOneLanguage')
                : 'Please select at least one preferred language.',
          ),
          backgroundColor: GrsColors.syncRejected,
        ),
      );
      return;
    }

    final isOnline = ref.read(connectivityProvider);
    if (!isOnline) {
      final l10n = GrsL10n.of(context);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.get('internetRequiredAction')),
          backgroundColor: GrsColors.syncRejected,
        ),
      );
      return;
    }

    setState(() => _isSaving = true);

    try {
      final auth = ref.read(authProvider);
      final gnId = auth.profile?.gnId;
      if (gnId == null || gnId.isEmpty) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(GrsL10n.of(context).get('noGnDivisionAssigned')),
              backgroundColor: GrsColors.syncRejected,
            ),
          );
        }
        return;
      }

      final payload = {
        'gnId': gnId,
        'houseNo': _houseNoCtrl.text.trim(),
        'houseLeaderName': _leaderNameCtrl.text.trim(),
        'address': _addressCtrl.text.trim().isNotEmpty
            ? _addressCtrl.text.trim()
            : null,
        'villageName': _villageNameCtrl.text.trim().isNotEmpty
            ? _villageNameCtrl.text.trim()
            : null,
        'isEpf': _isEpf,
        'isEtf': _isEtf,
        'isAswesuma': _isAswesuma,
        'isSamurdhi': _isSamurdhi,
        'isNonBeneficiary': _isNonBeneficiary,
        'hasSpecialNeeds': _hasSpecialNeeds,
        'targetFemale': int.tryParse(_targetFemaleCtrl.text.trim()) ?? 0,
        'targetMale': int.tryParse(_targetMaleCtrl.text.trim()) ?? 0,
        'ageGroupMin': 18,
        'ageGroupMax': 35,
        'langSinhala': _langSinhala,
        'langTamil': _langTamil,
        'langEnglish': _langEnglish,
      };

      final apiClient = ref.read(apiClientProvider);
      final created = await apiClient.createHousehold(payload);

      // Save into local Drift database immediately
      final db = await ref.read(databaseProvider.future);
      final household = Household.fromJson(created);
      await db.upsertHousehold(household);
      if (_extraForm != null) {
        // Queued first, so a failed upload is retried by the next sync.
        await db.saveFormAnswer(
          created['id'] as String,
          _extraForm!,
          _extraAnswers,
        );
        await flushFormAnswers(db, apiClient);
      }
      // Refresh the Home house list so the new house shows up immediately.
      ref.read(recordsRevisionProvider.notifier).increment();

      if (mounted) {
        final dlgL10n = GrsL10n.of(context);
        showDialog(
          context: context,
          barrierDismissible: false,
          builder: (ctx) => AlertDialog(
            title: Row(
              children: [
                const Icon(Icons.check_circle, color: GrsColors.syncSynced),
                const SizedBox(width: 8),
                Text(dlgL10n.get('houseRegisteredTitle')),
              ],
            ),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${dlgL10n.get('houseNumber')}: ${created['houseNo']}',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 4),
                Text(
                  dlgL10n.translate('allocatedSerialLabel', {
                    'serial': '${created['serialNo']}',
                  }),
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    color: GrsColors.primaryLight,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  dlgL10n.translate('leaderLabel', {
                    'name': '${created['houseLeaderName']}',
                  }),
                ),
                const SizedBox(height: 12),
                Text(
                  dlgL10n.get('housePoolNotice'),
                  style: TextStyle(
                    fontSize: 12,
                    color: Theme.of(ctx).brightness == Brightness.dark
                        ? GrsColors.textSecondaryDark
                        : GrsColors.textSecondaryLight,
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () {
                  Navigator.of(ctx).pop();
                  _resetForm();
                },
                child: Text(dlgL10n.get('addAnother')),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: GrsColors.primaryMid,
                  foregroundColor: Colors.white,
                ),
                onPressed: () {
                  Navigator.of(ctx).pop();
                  Navigator.of(context).pop(true);
                },
                child: Text(dlgL10n.get('done')),
              ),
            ],
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        String msg = GrsL10n.of(context).describeError(e);
        if (e.toString().contains('HOUSEHOLD_ALREADY_EXISTS')) {
          msg = GrsL10n.of(context).get('houseAlreadyExists');
        }
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(msg), backgroundColor: GrsColors.syncRejected),
        );
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  void _resetForm() {
    _formGeneration++;
    _extraAnswers.clear();
    _houseNoCtrl.clear();
    _leaderNameCtrl.clear();
    _addressCtrl.clear();
    _villageNameCtrl.clear();
    _targetFemaleCtrl.clear();
    _targetMaleCtrl.clear();
    setState(() {
      _isEpf = false;
      _isEtf = false;
      _isAswesuma = false;
      _isSamurdhi = false;
      _isNonBeneficiary = false;
      _hasSpecialNeeds = false;
      _langSinhala = true;
      _langTamil = false;
      _langEnglish = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isOnline = ref.watch(connectivityProvider);
    final l10n = GrsL10n.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final secondary = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;

    return GrsScaffold(
      title: l10n.get('addHouse'),
      showBackButton: true,
      isOffline: !isOnline,
      offlineMessage: l10n.get('onlineOnlyNotice'),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(GrsSpacing.lg),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              GrsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.get('preVisitHouseholdDataTitle'),
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                        color: ink,
                      ),
                    ),
                    const SizedBox(height: GrsSpacing.sm),
                    Text(
                      l10n.get('preVisitHouseholdDataDesc'),
                      style: TextStyle(fontSize: 12, color: secondary),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: GrsSpacing.lg),
              Text(
                '1. ${l10n.get('houseDetails').isNotEmpty ? l10n.get('houseDetails') : 'House Information'}',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: ink,
                ),
              ),
              const SizedBox(height: GrsSpacing.sm),
              GrsTextField(
                controller: _houseNoCtrl,
                suffixIcon: VoiceInputButton(
                  controller: _houseNoCtrl,
                  enabled: isOnline && !_isSaving,
                ),
                label: '1.1. ${l10n.get('houseNumber')} *',
                hint: l10n.get('houseNumberHint'),
                prefixIcon: const Icon(Icons.home_outlined),
                enabled: isOnline && !_isSaving,
                validator: (val) {
                  if (val == null || val.trim().isEmpty) {
                    return l10n.get('pleaseEnterHouseNo');
                  }
                  return null;
                },
              ),
              const SizedBox(height: GrsSpacing.md),
              GrsTextField(
                controller: _leaderNameCtrl,
                suffixIcon: VoiceInputButton(
                  controller: _leaderNameCtrl,
                  enabled: isOnline && !_isSaving,
                ),
                label: '1.2. ${l10n.get('houseLeaderName')} *',
                hint: l10n.get('houseLeaderNameHint'),
                prefixIcon: const Icon(Icons.person_outline),
                enabled: isOnline && !_isSaving,
                validator: (val) {
                  if (val == null || val.trim().isEmpty) {
                    return l10n.get('pleaseEnterLeaderName');
                  }
                  return null;
                },
              ),
              const SizedBox(height: GrsSpacing.md),
              GrsTextField(
                controller: _addressCtrl,
                suffixIcon: VoiceInputButton(
                  controller: _addressCtrl,
                  enabled: isOnline && !_isSaving,
                ),
                label: '1.3. ${l10n.get('address')}',
                hint: l10n.get('optionalStreetAddressHint'),
                prefixIcon: const Icon(Icons.location_on_outlined),
                enabled: isOnline && !_isSaving,
              ),
              const SizedBox(height: GrsSpacing.md),
              GrsTextField(
                controller: _villageNameCtrl,
                suffixIcon: VoiceInputButton(
                  controller: _villageNameCtrl,
                  enabled: isOnline && !_isSaving,
                ),
                label: '1.4. ${l10n.get('village')}',
                hint: l10n.get('villageHint'),
                prefixIcon: const Icon(Icons.map_outlined),
                enabled: isOnline && !_isSaving,
              ),
              const SizedBox(height: GrsSpacing.lg),
              Text(
                '2. ${l10n.get('welfarePrograms')}',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: ink,
                ),
              ),
              const SizedBox(height: GrsSpacing.xs),
              CheckboxListTile(
                title: Text('2.1. ${l10n.get('epf')}'),
                value: _isEpf,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() {
                        _isEpf = v ?? false;
                        if (_isEpf) _isNonBeneficiary = false;
                      })
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              CheckboxListTile(
                title: Text('2.2. ${l10n.get('etf')}'),
                value: _isEtf,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() {
                        _isEtf = v ?? false;
                        if (_isEtf) _isNonBeneficiary = false;
                      })
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              CheckboxListTile(
                title: Text('2.3. ${l10n.get('aswesuma')}'),
                value: _isAswesuma,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() {
                        _isAswesuma = v ?? false;
                        if (_isAswesuma) _isNonBeneficiary = false;
                      })
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              CheckboxListTile(
                title: Text('2.4. ${l10n.get('samurdhi')}'),
                value: _isSamurdhi,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() {
                        _isSamurdhi = v ?? false;
                        if (_isSamurdhi) _isNonBeneficiary = false;
                      })
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              CheckboxListTile(
                title: Text('2.5. ${l10n.get('nonBeneficiary')}'),
                value: _isNonBeneficiary,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() {
                        _isNonBeneficiary = v ?? false;
                        if (_isNonBeneficiary) {
                          _isEpf = false;
                          _isEtf = false;
                          _isAswesuma = false;
                          _isSamurdhi = false;
                        }
                      })
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              CheckboxListTile(
                title: Text('2.6. ${l10n.get('specialNeeds')}'),
                value: _hasSpecialNeeds,
                onChanged: isOnline && !_isSaving
                    ? (v) => setState(() => _hasSpecialNeeds = v ?? false)
                    : null,
                contentPadding: EdgeInsets.zero,
              ),
              const SizedBox(height: GrsSpacing.lg),
              Text(
                '3. ${l10n.get('targetDemographics')} ${l10n.get('only1835')}',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: ink,
                ),
              ),
              const SizedBox(height: GrsSpacing.sm),
              Row(
                children: [
                  Expanded(
                    child: GrsTextField(
                      controller: _targetFemaleCtrl,
                      suffixIcon: VoiceInputButton(
                        controller: _targetFemaleCtrl,
                        enabled: isOnline && !_isSaving,
                        kind: VoiceKind.number,
                      ),
                      label:
                          '3.1. ${l10n.get('female')} ${l10n.get('only1835')}',
                      hint: '0',
                      prefixIcon: const Icon(Icons.woman),
                      keyboardType: TextInputType.number,
                      enabled: isOnline && !_isSaving,
                      validator: (val) {
                        if (val == null || val.trim().isEmpty) return null;
                        final parsed = int.tryParse(val.trim());
                        if (parsed == null || parsed < 0) {
                          return l10n.get('enterValidCount');
                        }
                        return null;
                      },
                    ),
                  ),
                  const SizedBox(width: GrsSpacing.md),
                  Expanded(
                    child: GrsTextField(
                      controller: _targetMaleCtrl,
                      suffixIcon: VoiceInputButton(
                        controller: _targetMaleCtrl,
                        enabled: isOnline && !_isSaving,
                        kind: VoiceKind.number,
                      ),
                      label: '3.2. ${l10n.get('male')} ${l10n.get('only1835')}',
                      hint: '0',
                      prefixIcon: const Icon(Icons.man),
                      keyboardType: TextInputType.number,
                      enabled: isOnline && !_isSaving,
                      validator: (val) {
                        if (val == null || val.trim().isEmpty) return null;
                        final parsed = int.tryParse(val.trim());
                        if (parsed == null || parsed < 0) {
                          return l10n.get('enterValidCount');
                        }
                        return null;
                      },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: GrsSpacing.lg),
              Text(
                '4. ${l10n.get('preferredLanguage')}',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: ink,
                ),
              ),
              Wrap(
                spacing: GrsSpacing.sm,
                children: [
                  FilterChip(
                    label: Text('4.1. ${l10n.get('sinhalaOption')}'),
                    selected: _langSinhala,
                    onSelected: isOnline && !_isSaving
                        ? (s) => setState(() => _langSinhala = s)
                        : null,
                  ),
                  FilterChip(
                    label: Text('4.2. ${l10n.get('tamilOption')}'),
                    selected: _langTamil,
                    onSelected: isOnline && !_isSaving
                        ? (s) => setState(() => _langTamil = s)
                        : null,
                  ),
                  FilterChip(
                    label: Text('4.3. ${l10n.get('englishOption')}'),
                    selected: _langEnglish,
                    onSelected: isOnline && !_isSaving
                        ? (s) => setState(() => _langEnglish = s)
                        : null,
                  ),
                ],
              ),
              const SizedBox(height: GrsSpacing.xl),
              if (_extraForm != null) ...[
                PilotQuestions(
                  key: ValueKey(_formGeneration),
                  form: _extraForm!,
                  answers: _extraAnswers,
                  lang: Localizations.localeOf(context).languageCode,
                  enabled: true,
                  onChanged: () => setState(() {}),
                ),
                const SizedBox(height: GrsSpacing.xl),
              ],
              GrsButton(
                label: _isSaving ? '...' : l10n.get('createHouse'),
                onPressed: isOnline && !_isSaving ? _submitHouse : null,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
