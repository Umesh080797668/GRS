import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_ui/grs_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../l10n/l10n.dart';
import '../../providers/auth_provider.dart';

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

  /// Copies the authenticator key and clears it from the clipboard after 30 seconds.
  Future<void> _copySecret(String secret) async {
    await Clipboard.setData(ClipboardData(text: secret));
    // Not tied to this widget: the clipboard must be cleared even after leaving the screen.
    Future<void>.delayed(const Duration(seconds: 30), () async {
      try {
        final current = await Clipboard.getData(Clipboard.kTextPlain);
        if (current?.text == secret) {
          await Clipboard.setData(const ClipboardData(text: ''));
        }
      } catch (_) {}
    });
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit(PendingMfa pending) async {
    final value = _code.text.trim();
    if (value.isEmpty || ref.read(authProvider).mfaBusy) return;
    final notifier = ref.read(authProvider.notifier);
    if (pending.isEnrolling) {
      await notifier.confirmMfaSetup(value);
    } else if (_recovery) {
      // A recovery code means the authenticator is gone: set up a new one.
      final started = await notifier.startMfaReplacement(value);
      if (started && mounted) {
        setState(() {
          _recovery = false;
          _code.clear();
        });
      }
    } else {
      await notifier.submitMfa(code: value);
    }
  }

  Future<void> _openAuthenticator(String uri) async {
    var opened = false;
    try {
      opened = await launchUrl(
        Uri.parse(uri),
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {
      // No app handles otpauth links.
    }
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(GrsL10n.of(context).get('mfaNoApp'))),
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
            label: l10n.get('mfaContinue'),
            isFullWidth: true,
            onPressed: () =>
                ref.read(authProvider.notifier).acknowledgeRecoveryCodes(),
          ),
        ],
      );
    } else {
      final setup = pending.isEnrolling;
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            setup ? l10n.get('mfaSetupTitle') : l10n.get('mfaTitle'),
            style: theme.textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          Text(
            pending.isReplacing
                ? l10n.get('mfaReplaceIntro')
                : setup
                ? l10n.get('mfaSetupIntro')
                : l10n.get('mfaEnterCode'),
            style: theme.textTheme.bodyMedium?.copyWith(color: muted),
          ),
          if (setup) ...[
            const SizedBox(height: 16),
            if (pending.secret == null && auth.errorMessage == null)
              const Center(child: CircularProgressIndicator())
            else if (pending.secret == null)
              TextButton.icon(
                icon: const Icon(Icons.refresh_rounded),
                label: Text(l10n.get('mfaRetry')),
                onPressed: () =>
                    ref.read(authProvider.notifier).startMfaSetup(),
              )
            else ...[
              if (pending.otpauthUri != null) ...[
                // White backing so the code also scans in dark mode.
                Center(
                  child: Container(
                    color: Colors.white,
                    padding: const EdgeInsets.all(8),
                    child: QrImageView(
                      data: pending.otpauthUri!,
                      size: 200,
                      padding: EdgeInsets.zero,
                      backgroundColor: Colors.white,
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                // A phone cannot scan its own screen: hand the account over directly.
                OutlinedButton.icon(
                  icon: const Icon(Icons.open_in_new_rounded),
                  label: Text(l10n.get('mfaOpenApp')),
                  onPressed: () => _openAuthenticator(pending.otpauthUri!),
                ),
                const SizedBox(height: 12),
              ],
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
                      onPressed: () => _copySecret(pending.secret!),
                    ),
                  ],
                ),
              ),
            ],
          ],
          const SizedBox(height: 16),
          TextField(
            controller: _code,
            // Keep the keyboard from covering the QR code during setup.
            autofocus: !setup,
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
            onPressed: auth.mfaBusy || (setup && pending.secret == null)
                ? null
                : () => _submit(pending),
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
            child: Text(l10n.get('mfaBack')),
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
