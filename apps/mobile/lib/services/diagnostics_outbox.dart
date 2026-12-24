// Pure Dart (no Flutter imports) so it can be unit-tested anywhere.
import 'dart:convert';

/// Largest number of not-yet-uploaded entries kept on the phone (oldest are dropped first).
const int maxOutboxEntries = 100;

/// Entries sent per upload call (the API accepts at most 20).
const int maxUploadBatch = 20;

/// Longest message stored for upload (the API truncates at 2000).
const int maxOutboxMessageChars = 1500;

/// Where scrubbed entries wait for upload (the on-device log implements it; tests use an in-memory fake).
abstract class DiagnosticsOutbox {
  /// Oldest entries still waiting to be uploaded (at most [max]).
  Future<List<PendingDiagnostic>> readPending({int max});

  /// Removes the [count] oldest entries after they were uploaded.
  Future<void> dropPending(int count);
}

/// A scrubbed error waiting to be sent to the server.
class PendingDiagnostic {
  const PendingDiagnostic({
    required this.category,
    required this.message,
    required this.occurredAt,
  });

  final String category;
  final String message;
  final DateTime occurredAt;

  Map<String, dynamic> toJson() => {
    'category': category,
    'message': message,
    'occurred_at': occurredAt.toUtc().toIso8601String(),
  };

  static PendingDiagnostic? tryFromJson(Object? json) {
    if (json is! Map) return null;
    final category = json['category'];
    final message = json['message'];
    final at = DateTime.tryParse('${json['occurred_at']}');
    if (category is! String || message is! String || at == null) return null;
    return PendingDiagnostic(
      category: category,
      message: message,
      occurredAt: at,
    );
  }
}

/// One JSONL line for the outbox file (no trailing newline).
String encodeOutboxLine(PendingDiagnostic entry) {
  final message = entry.message.length > maxOutboxMessageChars
      ? entry.message.substring(0, maxOutboxMessageChars)
      : entry.message;
  return jsonEncode(
    PendingDiagnostic(
      category: entry.category,
      message: message,
      occurredAt: entry.occurredAt,
    ).toJson(),
  );
}

/// Parses the outbox file, silently skipping corrupt lines (a crash mid-write must not wedge uploads forever).
List<PendingDiagnostic> parseOutbox(String text) {
  final result = <PendingDiagnostic>[];
  for (final line in const LineSplitter().convert(text)) {
    if (line.trim().isEmpty) continue;
    try {
      final entry = PendingDiagnostic.tryFromJson(jsonDecode(line));
      if (entry != null) result.add(entry);
    } catch (_) {}
  }
  return result;
}

/// Keeps only the newest [max] lines.
List<String> trimOutboxLines(List<String> lines, {int max = maxOutboxEntries}) {
  final nonEmpty = lines.where((l) => l.trim().isNotEmpty).toList();
  return nonEmpty.length <= max
      ? nonEmpty
      : nonEmpty.sublist(nonEmpty.length - max);
}

/// Removes the lines holding the [count] oldest readable entries. Corrupt lines in between go too; counting them as
/// entries would leave already-uploaded reports behind to be sent again.
List<String> dropOutboxEntries(List<String> lines, int count) {
  var i = 0;
  var dropped = 0;
  while (i < lines.length && dropped < count) {
    if (parseOutbox(lines[i]).isNotEmpty) dropped++;
    i++;
  }
  return lines.sublist(i);
}
