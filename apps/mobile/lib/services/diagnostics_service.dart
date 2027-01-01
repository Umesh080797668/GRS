import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import 'diagnostics_outbox.dart';
import 'diagnostics_scrub.dart';

export 'diagnostics_scrub.dart' show scrubDiagnosticText;

/// Small rotating, scrubbed error log kept in the app's private storage.
///
/// Feeds the "Report a problem" screen. Each entry is also queued in a small outbox that the upload service sends to
/// the server in the background (see diagnostics_upload_service.dart); everything stored here is already scrubbed.
class DiagnosticsService implements DiagnosticsOutbox {
  DiagnosticsService._();
  static final DiagnosticsService instance = DiagnosticsService._();

  static const int maxBytes = 200 * 1024;
  static const String _fileName = 'grs_diagnostics.log';
  static const String _outboxName = 'grs_diagnostics_outbox.jsonl';
  static const String _exitMarkerName = '.grs_last_exit_ts';
  static const MethodChannel _channel = MethodChannel('lk.gov.grs/diagnostics');

  Future<void> _queue = Future.value();

  // Old entries trimmed since the last read; they were at the front of that batch.
  int _trimmed = 0;

  Future<File> _logFile() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/$_fileName');
  }

  /// Appends one scrubbed entry. Never throws.
  Future<void> record(String category, Object error, [StackTrace? stack]) {
    final entry = _format(category, error, stack);
    final pending = PendingDiagnostic(
      category: _apiCategory(category),
      message: _plainMessage(error, stack),
      occurredAt: DateTime.now().toUtc(),
    );
    _queue = _queue
        .then((_) async {
          await _append(entry);
          await _enqueue(pending);
        })
        .catchError((_) {});
    return _queue;
  }

  /// The API accepts `[A-Za-z0-9_:.-]{1,48}` as a category.
  String _apiCategory(String category) {
    final cleaned = category.replaceAll(RegExp(r'[^A-Za-z0-9_:.\-]'), '_');
    if (cleaned.isEmpty) return 'unknown';
    return cleaned.length > 48 ? cleaned.substring(0, 48) : cleaned;
  }

  String _plainMessage(Object error, StackTrace? stack) {
    final buffer = StringBuffer(scrubDiagnosticText(error.toString()));
    if (stack != null) {
      for (final line in stack.toString().split('\n').take(6)) {
        buffer
          ..writeln()
          ..write(scrubDiagnosticText(line));
      }
    }
    return buffer.toString();
  }

  Future<File> _outboxFile() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/$_outboxName');
  }

  Future<void> _enqueue(PendingDiagnostic entry) async {
    final file = await _outboxFile();
    await file.parent.create(recursive: true);
    await file.writeAsString(
      '${encodeOutboxLine(entry)}\n',
      mode: FileMode.append,
      flush: true,
    );
    final lines = (await file.readAsString()).split('\n');
    if (lines.where((l) => l.trim().isNotEmpty).length > maxOutboxEntries) {
      final kept = trimOutboxLines(lines);
      _trimmed += lines.where((l) => l.trim().isNotEmpty).length - kept.length;
      await file.writeAsString('${kept.join('\n')}\n', flush: true);
    }
  }

  @override
  Future<List<PendingDiagnostic>> readPending({
    int max = maxUploadBatch,
  }) async {
    try {
      await _queue; // let in-flight writes finish
      _trimmed = 0;
      final file = await _outboxFile();
      if (!await file.exists()) return const [];
      final all = parseOutbox(await file.readAsString());
      return all.length <= max ? all : all.sublist(0, max);
    } catch (_) {
      return const [];
    }
  }

  @override
  Future<void> dropPending(int count) {
    _queue = _queue
        .then((_) async {
          final file = await _outboxFile();
          if (!await file.exists()) return;
          final lines = (await file.readAsString())
              .split('\n')
              .where((l) => l.trim().isNotEmpty)
              .toList();
          final remaining = dropOutboxEntries(
            lines,
            count > _trimmed ? count - _trimmed : 0,
          );
          await file.writeAsString(
            remaining.isEmpty ? '' : '${remaining.join('\n')}\n',
            flush: true,
          );
        })
        .catchError((_) {});
    return _queue;
  }

  String _format(String category, Object error, StackTrace? stack) {
    final buffer = StringBuffer()
      ..write(DateTime.now().toUtc().toIso8601String())
      ..write(' [')
      ..write(category)
      ..write('] ')
      ..writeln(scrubDiagnosticText(error.toString()));
    if (stack != null) {
      final lines = stack.toString().split('\n').take(12);
      for (final line in lines) {
        buffer.writeln('    ${scrubDiagnosticText(line)}');
      }
    }
    return buffer.toString();
  }

  Future<void> _append(String entry) async {
    final file = await _logFile();
    await file.parent.create(recursive: true);
    await file.writeAsString(entry, mode: FileMode.append, flush: true);
    if (await file.length() > maxBytes) {
      // Keep the newest half so the log never grows without bound.
      final text = await file.readAsString();
      final tail = text.substring(text.length ~/ 2);
      final firstEntry = tail.indexOf('\n20');
      await file.writeAsString(
        firstEntry >= 0 ? tail.substring(firstEntry + 1) : tail,
        flush: true,
      );
    }
  }

  /// Most recent log text (newest last), already scrubbed.
  Future<String> readRecent({int maxChars = 20000}) async {
    try {
      final file = await _logFile();
      if (!await file.exists()) return '';
      final text = await file.readAsString();
      return text.length <= maxChars
          ? text
          : text.substring(text.length - maxChars);
    } catch (_) {
      return '';
    }
  }

  Future<void> clear() async {
    try {
      final file = await _logFile();
      if (await file.exists()) await file.delete();
    } catch (_) {}
  }

  /// Android 11+ records why previous app processes ended (ANR, crash, native crash). Imports the new ones into the log.
  Future<void> importNativeExitReasons() async {
    if (!Platform.isAndroid) return;
    try {
      final dir = await getApplicationSupportDirectory();
      final marker = File('${dir.path}/$_exitMarkerName');
      var lastSeen = 0;
      if (await marker.exists()) {
        lastSeen = int.tryParse((await marker.readAsString()).trim()) ?? 0;
      }

      final raw = await _channel.invokeMethod<List<dynamic>>('exitReasons');
      if (raw == null) return;
      var newest = lastSeen;
      for (final item in raw) {
        if (item is! Map) continue;
        final ts = (item['timestamp'] as num?)?.toInt() ?? 0;
        if (ts <= lastSeen) continue;
        if (ts > newest) newest = ts;
        final reason = '${item['reason']}';
        final desc = '${item['description'] ?? ''}';
        final when = DateTime.fromMillisecondsSinceEpoch(
          ts,
          isUtc: true,
        ).toIso8601String();
        await record('native_exit:$reason', 'process ended at $when $desc');
      }
      if (newest > lastSeen) {
        await marker.writeAsString('$newest', flush: true);
      }
    } catch (_) {
      // Missing channel (tests, older Android) is not an error.
    }
  }
}
