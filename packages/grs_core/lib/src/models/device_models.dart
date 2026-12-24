/// A remote command queued by an administrator for a lost or compromised device.
class DeviceCommand {
  const DeviceCommand({required this.id, required this.command, this.deviceId});

  /// Server id, used to acknowledge the command.
  final String id;

  /// `lock` (sign out, keep the encrypted data) or `wipe` (erase local data).
  final String command;

  /// Target installation, or null when addressed to every device of the account.
  final String? deviceId;

  bool get isLock => command == 'lock';
  bool get isWipe => command == 'wipe';

  factory DeviceCommand.fromJson(Map<String, dynamic> json) => DeviceCommand(
    id: json['id'] as String,
    command: json['command'] as String,
    deviceId: json['device_id'] as String?,
  );
}
