import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_ui/grs_ui.dart';
import '../../l10n/l10n.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/l10n_text.dart';

/// Second step of sign-in: enter an authenticator code, or (for roles that must
/// enrol) add the account to an authenticator and save the recovery codes.
class MfaPanel extends ConsumerStatefulWidget {
  const MfaPanel({super.key});

  @override
  ConsumerState<MfaPanel> createState() => _MfaPanelState();
}

class _MfaPanelState extends ConsumerState<MfaPanel> {
  final _code = TextEditingController();
  bool _recovery = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  void _submit(PendingMfa pending) {
    final value = _code.text.trim();
    if (value.isEmpty) return;
    final notifier = ref.read(authProvider.notifier);
    if (pending.setupRequired) {
      notifier.confirmMfaSetup(value);
    } else {
      notifier.submitMfa(
        code: _recovery ? null : value,
        recoveryCode: _recovery ? value : null,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider);
    final pending = auth.pendingMfa;
    if (pending == null) return const SizedBox.shrink();
    final l10n = GrsL10n.of(context);
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final muted = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;

    Widget body;
    if (pending.recoveryCodes != null) {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.get('mfaRecoveryTitle'), style: theme.textTheme.titleLarge),
          const SizedBox(height: 8),
          Text(
            l10n.get('mfaRecoveryIntro'),
            style: theme.textTheme.bodyMedium?.copyWith(color: muted),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: isDark
                  ? GrsColors.surfaceVariantDark
                  : GrsColors.surfaceVariantLight,
              borderRadius: BorderRadius.circular(12),
            ),
            child: SelectableText(
              pending.recoveryCodes!.join('\n'),
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium?.copyWith(
                color: ink,
                letterSpacing: 1.5,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ),
          const SizedBox(height: 16),
          GrsButton(
            labelWidget: const L10nText('mfaContinue'),
            isFullWidth: true,
            onPressed: () =>
                ref.read(authProvider.notifier).acknowledgeRecoveryCodes(),
          ),
        ],
      );
    } else {
      final setup = pending.setupRequired;
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            setup ? l10n.get('mfaSetupTitle') : l10n.get('mfaTitle'),
            style: theme.textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          Text(
            setup ? l10n.get('mfaSetupIntro') : l10n.get('mfaEnterCode'),
            style: theme.textTheme.bodyMedium?.copyWith(color: muted),
          ),
          if (setup) ...[
            const SizedBox(height: 16),
            if (pending.secret == null)
              const Center(child: CircularProgressIndicator())
            else
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border.all(
                    color: isDark
                        ? GrsColors.outlineDark
                        : GrsColors.outlineLight,
                  ),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            l10n.get('mfaSecretLabel'),
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: muted,
                            ),
                          ),
                          const SizedBox(height: 4),
                          SelectableText(
                            pending.secret!,
                            style: theme.textTheme.titleMedium?.copyWith(
                              color: ink,
                              letterSpacing: 1.2,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: l10n.get('mfaCopyKey'),
                      icon: const Icon(Icons.copy_rounded),
                      onPressed: () => Clipboard.setData(
                        ClipboardData(text: pending.secret!),
                      ),
                    ),
                  ],
                ),
              ),
          ],
          const SizedBox(height: 16),
          TextField(
            controller: _code,
            autofocus: true,
            keyboardType: _recovery
                ? TextInputType.visiblePassword
                : TextInputType.number,
            maxLength: _recovery ? 16 : 6,
            inputFormatters: _recovery
                ? null
                : [FilteringTextInputFormatter.digitsOnly],
            decoration: InputDecoration(
              labelText: _recovery
                  ? l10n.get('mfaRecoveryLabel')
                  : l10n.get('mfaCodeLabel'),
              counterText: '',
            ),
            onSubmitted: (_) => _submit(pending),
          ),
          if (auth.errorMessage != null) ...[
            const SizedBox(height: 8),
            Text(
              l10n.translateMessage(auth.errorMessage!),
              style: theme.textTheme.bodyMedium?.copyWith(
                color: GrsColors.syncRejected,
              ),
            ),
          ],
          const SizedBox(height: 16),
          GrsButton(
            label: setup ? l10n.get('mfaConfirm') : l10n.get('mfaVerify'),
            isFullWidth: true,
            isLoading: auth.mfaBusy,
            onPressed: auth.mfaBusy ? null : () => _submit(pending),
          ),
          if (!setup)
            TextButton(
              onPressed: () => setState(() {
                _recovery = !_recovery;
                _code.clear();
              }),
              child: Text(
                _recovery ? l10n.get('mfaUseApp') : l10n.get('mfaUseRecovery'),
              ),
            ),
          TextButton(
            onPressed: () => ref.read(authProvider.notifier).cancelMfa(),
            child: L10nText('mfaBack'),
          ),
        ],
      );
    }

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: body,
            ),
          ),
        ),
      ),
    );
  }
}
