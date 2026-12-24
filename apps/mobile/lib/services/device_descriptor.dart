import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

/// Builds the User-Agent the app sends so the server can list this phone by name:
///   GRS-Mobile/<appVersion> (<OS version>; <device model>)
class DeviceDescriptor {
  static String _clean(String? v) =>
      (v ?? '').replaceAll(RegExp(r'[;()]'), ' ').trim();

  static Future<String> userAgent(String appVersion) async {
    try {
      final plugin = DeviceInfoPlugin();
      if (Platform.isAndroid) {
        final a = await plugin.androidInfo;
        final maker = _clean(a.manufacturer);
        final model = _clean(a.model);
        final label = model.toLowerCase().startsWith(maker.toLowerCase())
            ? model
            : '$maker $model'.trim();
        return _cap(
          'GRS-Mobile/$appVersion (Android ${_clean(a.version.release)}; $label)',
        );
      }
      if (Platform.isIOS) {
        final i = await plugin.iosInfo;
        return _cap(
          'GRS-Mobile/$appVersion (iOS ${_clean(i.systemVersion)}; ${_clean(i.model)})',
        );
      }
    } catch (_) {
      // fall through to the generic form
    }
    return _cap('GRS-Mobile/$appVersion (${_clean(Platform.operatingSystem)})');
  }

  /// Random id for this install, kept in a plain file in the app's support folder.
  /// It is NOT in secure storage because logout wipes that, and the id must outlive it.
  static Future<String?> installId() async {
    final inFlight = _installIdFuture ??= _loadInstallId();
    final id = await inFlight;
    // Do not remember a failure: the next caller tries the file again.
    if (id == null && identical(_installIdFuture, inFlight)) {
      _installIdFuture = null;
    }
    return id;
  }

  /// Shared so concurrent first-launch callers (the API client header, the remote-command poller, sessions) cannot each
  /// create a different id.
  static Future<String?>? _installIdFuture;

  static Future<String?> _loadInstallId() async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/install_id.txt');
      if (await file.exists()) {
        final existing = (await file.readAsString()).trim();
        if (existing.length >= 16) return existing;
      }
      final id = const Uuid().v4();
      await file.writeAsString(id, flush: true);
      return id;
    } catch (_) {
      return null; // The server then simply cannot merge repeat sign-ins of this phone
    }
  }

  static String _cap(String v) => v.length > 200 ? v.substring(0, 200) : v;
}
