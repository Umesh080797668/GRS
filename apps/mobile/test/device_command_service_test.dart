import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:mobile/data/local/secure_storage_service.dart';
import 'package:mobile/services/device_command_service.dart';
import 'package:mobile/services/install_id_service.dart';

class _FakeApi implements GrsApiClient {
  List<DeviceCommand> pending = [];
  bool failAck = false;
  bool failFetch = false;
  final List<String> log = [];

  @override
  Future<List<DeviceCommand>> getPendingDeviceCommands({
    String? deviceId,
  }) async {
    if (failFetch) throw Exception('offline');
    log.add('fetch:$deviceId');
    return pending;
  }

  @override
  Future<void> acknowledgeDeviceCommand(
    String commandId, {
    String? deviceId,
  }) async {
    if (failAck) throw Exception('ack failed');
    log.add('ack:$commandId');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FixedInstallId extends InstallIdService {
  _FixedInstallId() : super(SecureStorageService());
  @override
  Future<String> get() async => 'install-1';
}

void main() {
  late _FakeApi api;
  late List<String> events;
  late DeviceCommandService service;

  setUp(() {
    api = _FakeApi();
    events = [];
    String? wipedCommand;
    service = DeviceCommandService(
      readWipedCommand: () async => wipedCommand,
      saveWipedCommand: (id) async => wipedCommand = id,
      api: api,
      installId: _FixedInstallId(),
      eraseLocalData: () async {
        events.add('erase');
        api.log.add('erase');
      },
      endSession: ({required bool wiped}) async {
        events.add('end(wiped=$wiped)');
        api.log.add('end:$wiped');
      },
    );
  });

  test('does nothing when no command is pending', () async {
    await service.checkIfDue();
    expect(events, isEmpty);
  });

  test('wipe erases data, then acknowledges, then ends the session', () async {
    api.pending = [const DeviceCommand(id: 'c1', command: 'wipe')];
    await service.checkIfDue();
    expect(api.log, ['fetch:install-1', 'erase', 'ack:c1', 'end:true']);
  });

  test('a wipe whose ack failed is acknowledged later, not repeated', () async {
    api.pending = [const DeviceCommand(id: 'c1', command: 'wipe')];
    api.failAck = true;
    await service.checkIfDue();
    api.failAck = false;
    events.clear();
    await service.checkIfDue(force: true);
    expect(events, isEmpty);
    expect(api.log.last, 'ack:c1');
  });

  test(
    'wipe still erases and signs out when the acknowledgement fails',
    () async {
      api.pending = [const DeviceCommand(id: 'c1', command: 'wipe')];
      api.failAck = true;
      await service.checkIfDue();
      expect(events, ['erase', 'end(wiped=true)']);
    },
  );

  test('lock acknowledges and signs out without erasing data', () async {
    api.pending = [const DeviceCommand(id: 'c2', command: 'lock')];
    await service.checkIfDue();
    expect(api.log, ['fetch:install-1', 'ack:c2', 'end:false']);
  });

  test('a wipe outranks a lock', () async {
    api.pending = [
      const DeviceCommand(id: 'c2', command: 'lock'),
      const DeviceCommand(id: 'c3', command: 'wipe'),
    ];
    await service.checkIfDue();
    expect(api.log, ['fetch:install-1', 'erase', 'ack:c3', 'end:true']);
  });

  test('offline checks have no side effects', () async {
    api.failFetch = true;
    await service.checkIfDue();
    expect(events, isEmpty);
  });

  test('checks are rate limited unless forced', () async {
    api.pending = [const DeviceCommand(id: 'c2', command: 'lock')];
    await service.checkIfDue();
    api.log.clear();
    await service.checkIfDue();
    expect(api.log, isEmpty);
    await service.checkIfDue(force: true);
    expect(api.log, contains('fetch:install-1'));
  });
}
