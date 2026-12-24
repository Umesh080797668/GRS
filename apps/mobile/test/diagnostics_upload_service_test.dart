import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/services/diagnostics_outbox.dart';
import 'package:mobile/services/diagnostics_upload_service.dart';
import 'package:mobile/services/install_id_service.dart';

class _FakeOutbox implements DiagnosticsOutbox {
  _FakeOutbox(int count) {
    for (var i = 0; i < count; i++) {
      queue.add(
        PendingDiagnostic(
          category: 'c',
          message: 'm$i',
          occurredAt: DateTime.utc(2026),
        ),
      );
    }
  }

  final List<PendingDiagnostic> queue = [];

  @override
  Future<List<PendingDiagnostic>> readPending({int max = 20}) async =>
      queue.take(max).toList();

  @override
  Future<void> dropPending(int count) async =>
      queue.removeRange(0, count > queue.length ? queue.length : count);
}

class _FakeApi implements GrsApiClient {
  final List<int> batches = [];
  bool fail = false;

  @override
  Future<void> uploadDiagnostics({
    required String deviceId,
    required List<Map<String, dynamic>> entries,
    String? appVersion,
  }) async {
    if (fail) throw Exception('429');
    batches.add(entries.length);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FixedInstallId extends InstallIdService {
  _FixedInstallId() : super(SecureStorageService());
  @override
  Future<String> get() async => 'install-1';
}

DiagnosticsUploadService _service(
  _FakeApi api,
  _FakeOutbox outbox, {
  bool enabled = true,
}) => DiagnosticsUploadService(
  api: api,
  installId: _FixedInstallId(),
  appVersion: '2.0.3',
  diagnostics: outbox,
  enabled: enabled,
);

void main() {
  test('a backlog is uploaded in batches of 20 and then cleared', () async {
    final api = _FakeApi();
    final outbox = _FakeOutbox(45);
    await _service(api, outbox).uploadIfDue();
    expect(api.batches, [20, 20, 5]);
    expect(outbox.queue, isEmpty);
  });

  test('a failed upload keeps every entry for the next attempt', () async {
    final api = _FakeApi()..fail = true;
    final outbox = _FakeOutbox(30);
    await _service(api, outbox).uploadIfDue();
    expect(outbox.queue, hasLength(30));
  });

  test('a build with uploads disabled sends nothing', () async {
    final api = _FakeApi();
    await _service(api, _FakeOutbox(3), enabled: false).uploadIfDue();
    expect(api.batches, isEmpty);
  });

  test('uploads are rate limited unless forced', () async {
    final api = _FakeApi();
    final outbox = _FakeOutbox(3);
    final service = _service(api, outbox);
    await service.uploadIfDue();
    outbox.queue.add(
      PendingDiagnostic(
        category: 'c',
        message: 'late',
        occurredAt: DateTime.utc(2026),
      ),
    );
    await service.uploadIfDue();
    expect(api.batches, [3]);
    await service.uploadIfDue(force: true);
    expect(api.batches, [3, 1]);
  });

  test('nothing pending means no network call', () async {
    final api = _FakeApi();
    await _service(api, _FakeOutbox(0)).uploadIfDue();
    expect(api.batches, isEmpty);
  });
}
