import 'dart:convert';
import 'dart:io';

import 'package:grs_core/grs_core.dart';
import 'package:path_provider/path_provider.dart';

typedef Remote =
    Future<dynamic> Function(
      String method,
      String path,
      Object? body,
      String? ds, [
      String? idempotencyKey,
    ]);

/// Offline store: caches every read and queues writes until the server accepts them.
class SdaStore {
  SdaStore(this.userId, this.remote);
  final String userId;
  final Remote remote;
  Map<String, dynamic> cache = {};
  List queue = [];
  File? _file;
  Future<void>? _running;

  /// Shared by every store, so a wipe runs after any write already in progress.
  static Future<void> _saving = Future.value();
  static int _wipes = 0;
  int _openedAfterWipes = 0;

  /// Remote wipe: deletes every user's offline file, including temporary and
  /// set-aside copies. Stores opened earlier cannot write them back.
  static Future<void> eraseAll() {
    _wipes++;
    final next = _saving.then((_) async {
      final dir = await getApplicationDocumentsDirectory();
      final ours = RegExp(r'^sda_.*\.json(\.tmp|\.corrupt)?$');
      await for (final f in dir.list()) {
        if (f is File && ours.hasMatch(f.uri.pathSegments.last)) {
          await f.delete();
        }
      }
    });
    _saving = next.catchError((_) {});
    return next;
  }

  Future<void> open() async {
    if (_file != null) return;
    _openedAfterWipes = _wipes;
    final f = File(
      '${(await getApplicationDocumentsDirectory()).path}/sda_$userId.json',
    );
    if (await f.exists()) {
      try {
        final j = jsonDecode(await f.readAsString());
        cache = Map<String, dynamic>.from(j['cache']);
        queue = j['queue'];
      } catch (_) {
        // Set a damaged file aside (kept for recovery) and start clean.
        cache = {};
        queue = [];
        await f.rename('${f.path}.corrupt');
      }
    }
    _file = f;
  }

  /// Writes a temporary file and renames it over the old one, one write at a
  /// time, so an interrupted save cannot leave half a file.
  Future<void> save() {
    final next = _saving.then((_) async {
      if (_openedAfterWipes != _wipes) return;
      final tmp = File('${_file!.path}.tmp');
      await tmp.writeAsString(
        jsonEncode({'cache': cache, 'queue': queue}),
        flush: true,
      );
      await tmp.rename(_file!.path);
    });
    _saving = next.catchError((_) {});
    return next;
  }

  bool _rejected(Object e) =>
      e is GrsApiException &&
      e.statusCode >= 400 &&
      e.statusCode < 500 &&
      e.statusCode != 401 &&
      e.statusCode != 423 && // platform locked
      e.statusCode != 426 && // app must be updated
      e.statusCode != 429 &&
      e.code != 'IDEMPOTENCY_IN_PROGRESS'; // first attempt still running

  Future<void> flush() =>
      _running ??= _flush().whenComplete(() => _running = null);

  Future<void> _flush() async {
    await open();
    for (final op in List.from(queue)) {
      if (op['error'] != null || !queue.contains(op)) continue;
      try {
        // One key per queued write: if the response is lost and this is retried,
        // the server returns the original result instead of creating a duplicate.
        op['k'] ??= _newKey();
        await save();
        final res = await remote(op['m'], op['p'], op['b'], op['ds'], op['k']);
        queue.remove(op);
        // Later entries may point at a record that was created offline.
        if (op['m'] == 'POST' && res is Map && res['id'] != null) {
          for (final q in queue) {
            q['b'] = jsonDecode(
              jsonEncode(q['b']).replaceAll(op['id'], res['id']),
            );
          }
        }
      } catch (e) {
        if (!_rejected(e)) break;
        op['error'] = '$e';
      }
      await save();
    }
  }

  static int _keyCounter = 0;
  String _newKey() =>
      'sda-$userId-${DateTime.now().microsecondsSinceEpoch}-${_keyCounter++}';

  Future<dynamic> call(String m, String p, Object? body, String? ds) async {
    await open();
    if (m == 'GET') {
      await flush();
      final key = '$ds:$p';
      try {
        cache[key] = await remote(m, p, null, ds);
        await save();
      } catch (e) {
        if (_rejected(e) || !cache.containsKey(key)) rethrow;
      }
      return _overlay(jsonDecode(jsonEncode(cache[key])), p, ds);
    }
    final parts = p.split('/');
    if (parts.last.startsWith('local-')) {
      final i = queue.indexWhere((o) => o['id'] == parts.last);
      if (i >= 0) {
        if (m == 'DELETE') {
          queue.removeAt(i);
        } else {
          queue[i]['b'] = {...queue[i]['b'], ...body as Map};
          queue[i].remove('error');
          // The request changed, so it is a different write: new key.
          queue[i].remove('k');
        }
      }
      await save();
      return flush();
    }
    final id = 'local-${DateTime.now().microsecondsSinceEpoch}';
    queue.add({'m': m, 'p': p, 'b': body, 'ds': ds, 'id': id});
    await save();
    await flush();
    final i = queue.indexWhere((o) => o['id'] == id);
    if (i >= 0 && queue[i]['error'] != null) {
      final error = queue.removeAt(i)['error'];
      await save();
      throw Exception(error);
    }
  }

  dynamic _overlay(dynamic data, String p, String? ds) {
    final base = p.split('?').first;
    final query = p.contains('=') ? p.split('=').last : '';
    for (final op in queue.where((o) => o['ds'] == ds)) {
      final parts = (op['p'] as String).split('/');
      void apply(List list, String? id) {
        if (op['m'] == 'POST') {
          list.add({'status': 'planned', ...op['b'], 'id': op['id']});
        } else if (op['m'] == 'DELETE') {
          list.removeWhere((r) => r['id'] == id);
        } else {
          final i = list.indexWhere((r) => r['id'] == id);
          if (i >= 0) list[i] = <String, dynamic>{...list[i], ...op['b']};
        }
      }

      final id = parts.last;
      if (base == 'pethikada' && parts.first == base) {
        if (parts[1] == 'profile') {
          data['profile'] = op['b'];
        } else {
          apply(data[parts[1]], id);
        }
      } else if (base == 'context' &&
          parts.length > 1 &&
          parts[1] == 'schools') {
        apply(data['schools'], id);
      } else if (base == 'plan' &&
          op['p'] == 'plan' &&
          '${op['b']['year']}' == query) {
        for (final c in op['b']['cells']) {
          (data['cells'] as List).removeWhere(
            (x) =>
                x['programmeCode'] == c['programmeCode'] &&
                x['month'] == c['month'],
          );
          data['cells'].add(c);
        }
        if (op['b']['extra'] != null) data['extra'] = op['b']['extra'];
      } else if (parts.first == base &&
          (base == 'activities' || base == 'upcoming')) {
        if (op['m'] != 'POST' || '${op['b']['entryDate']}'.startsWith(query)) {
          apply(data['items'], id);
        }
      }
    }
    return data;
  }
}
