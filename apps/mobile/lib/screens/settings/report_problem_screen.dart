import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';
import '../../providers/device_security_provider.dart';
import '../../services/diagnostics_service.dart';
import '../../widgets/voice_input.dart';
import '../../widgets/l10n_text.dart';

/// Lets a field agent send a diagnostic report to support through the system share sheet.
///
/// Works offline (nothing is uploaded by the app), and the report holds only the app version, phone/OS details, the
/// installation id and recent scrubbed error messages. It never contains household or client records.
class ReportProblemScreen extends ConsumerStatefulWidget {
  const ReportProblemScreen({super.key});

  @override
  ConsumerState<ReportProblemScreen> createState() =>
      _ReportProblemScreenState();
}

class _ReportProblemScreenState extends ConsumerState<ReportProblemScreen> {
  final TextEditingController _note = TextEditingController();
  String _log = '';
  String _installId = '';
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final log = await DiagnosticsService.instance.readRecent(maxChars: 8000);
    String id = '';
    try {
      id = await ref.read(installIdServiceProvider).get();
    } catch (_) {}
    if (!mounted) return;
    setState(() {
      _log = log;
      _installId = id;
      _loading = false;
    });
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String _buildReport() {
    final buffer = StringBuffer()
      ..writeln('GRS problem report')
      ..writeln('Time (UTC): ${DateTime.now().toUtc().toIso8601String()}')
      ..writeln('App version: ${AppEnv.appVersion}')
      ..writeln(
        'Platform: ${Platform.operatingSystem} ${Platform.operatingSystemVersion}',
      )
      ..writeln('Installation id: $_installId');
    final note = scrubDiagnosticText(_note.text.trim());
    if (note.isNotEmpty) {
      buffer
        ..writeln()
        ..writeln('Note from user:')
        ..writeln(note);
    }
    buffer
      ..writeln()
      ..writeln('--- Recent errors ---')
      ..writeln(_log.isEmpty ? '(none recorded)' : _log);
    return buffer.toString();
  }

  Future<void> _share() async {
    try {
      await SharePlus.instance.share(
        ShareParams(text: _buildReport(), subject: 'GRS problem report'),
      );
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.get('reportProblemTitle'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  l10n.get('reportProblemIntro'),
                  style: theme.textTheme.bodyMedium,
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.get('reportProblemAutoNote'),
                  style: theme.textTheme.bodySmall,
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: _note,
                  maxLines: 4,
                  maxLength: 500,
                  decoration: InputDecoration(
                    labelText: l10n.get('reportProblemNoteLabel'),
                    border: const OutlineInputBorder(),
                    suffixIcon: VoiceInputButton(
                      controller: _note,
                      maxLength: 500,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.get('reportProblemPreview'),
                  style: theme.textTheme.titleSmall,
                ),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: SelectableText(
                    _log.isEmpty ? l10n.get('reportProblemEmpty') : _log,
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontFamily: 'monospace',
                    ),
                  ),
                ),
                const SizedBox(height: 24),
                SizedBox(
                  height: 52,
                  child: FilledButton.icon(
                    onPressed: _share,
                    icon: const Icon(Icons.ios_share_rounded),
                    label: L10nText('reportProblemShare'),
                  ),
                ),
              ],
            ),
    );
  }
}
