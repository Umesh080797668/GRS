import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;

/// Offline speech models (Whisper, run by sherpa-onnx).
///
/// Models are downloaded once from [baseUrl], checked against the SHA-256 in
/// manifest.json and kept in app storage. Only model files travel over the
/// network; audio never does. Build the files with
/// scripts/build_voice_model.py.
class VoiceModels {
  static const baseUrl = String.fromEnvironment('VOICE_MODEL_BASE_URL');
  static const parts = ['encoder.onnx', 'decoder.onnx', 'tokens.txt'];

  static bool get configured => baseUrl.startsWith('https://');

  static final _busy = <String>{};

  static Future<Directory> _dir(String language) async {
    final root = await getApplicationSupportDirectory();
    return Directory('${root.path}/voice/$language');
  }

  static const _channel = MethodChannel('grs/voice');

  /// Whether this build carries models inside the APK (Android only).
  static Future<bool> get hasBundled async {
    try {
      return await _channel.invokeMethod<bool>('bundled') ?? false;
    } on MissingPluginException {
      return false;
    }
  }

  /// Models stay on the phone when it updates to a build without bundled ones.
  static Future<bool> get hasSaved async {
    for (final language in ['en', 'si', 'ta']) {
      final dir = await _dir(language);
      if (await File('${dir.path}/encoder.onnx').exists()) return true;
    }
    return false;
  }

  /// The model folder for [language]: the bundled model (copied out of the APK
  /// when needed), otherwise a downloaded one, otherwise null.
  static Future<String?> installedPath(String language) async {
    try {
      final bundled = await _channel.invokeMethod<String>('install', {
        'model': language,
      });
      if (bundled != null) return bundled;
    } on MissingPluginException {
      // iOS has no bundled models.
    }
    final dir = await _dir(language);
    for (final part in parts) {
      if (!await File('${dir.path}/$part').exists()) return null;
    }
    return dir.path;
  }

  /// Downloads into a temporary folder and renames it only when every file has
  /// passed its checksum, so a broken download is never used.
  static Future<void> download(
    String language,
    void Function(double) onProgress,
  ) async {
    if (!configured || !_busy.add(language)) {
      throw StateError('Download unavailable');
    }
    final client = http.Client();
    try {
      final dir = await _dir(language);
      final temp = Directory('${dir.path}.part');
      if (await temp.exists()) await temp.delete(recursive: true);
      await temp.create(recursive: true);

      final response = await client.get(Uri.parse('$baseUrl/manifest.json'));
      if (response.statusCode != 200) throw const HttpException('manifest');
      final manifest = jsonDecode(response.body) as Map<String, dynamic>;
      final files = (manifest[language] as Map)['files'] as Map;
      final total = parts.fold<int>(
        0,
        (sum, p) => sum + ((files[p] as Map)['bytes'] as int),
      );

      var done = 0;
      for (final part in parts) {
        final info = files[part] as Map;
        final request = http.Request(
          'GET',
          Uri.parse('$baseUrl/$language-$part'),
        );
        final body = await client.send(request);
        if (body.statusCode != 200) throw const HttpException('model');
        final file = File('${temp.path}/$part');
        final sink = file.openWrite();
        try {
          await sink.addStream(
            body.stream.map((chunk) {
              done += chunk.length;
              onProgress(done / total);
              return chunk;
            }),
          );
        } finally {
          await sink.close();
        }
        final digest = await sha256.bind(file.openRead()).first;
        if (digest.toString() != info['sha256']) {
          throw const FormatException('checksum');
        }
      }
      if (await dir.exists()) await dir.delete(recursive: true);
      await temp.rename(dir.path);
    } finally {
      client.close();
      _busy.remove(language);
    }
  }
}

/// 16-bit little-endian PCM to samples in [-1, 1].
Float32List pcm16ToFloat(Uint8List bytes) {
  final data = ByteData.sublistView(bytes);
  return Float32List.fromList([
    for (var i = 0; i + 1 < bytes.length; i += 2)
      data.getInt16(i, Endian.little) / 32768,
  ]);
}

/// Runs the model in its own isolate so the screen stays responsive.
Future<String> transcribe(String modelDir, String language, Uint8List pcm) =>
    Isolate.run(() => _decode(modelDir, language, pcm));

String _decode(String dir, String language, Uint8List pcm) {
  sherpa.initBindings();
  final recognizer = sherpa.OfflineRecognizer(
    sherpa.OfflineRecognizerConfig(
      model: sherpa.OfflineModelConfig(
        whisper: sherpa.OfflineWhisperModelConfig(
          encoder: '$dir/encoder.onnx',
          decoder: '$dir/decoder.onnx',
          language: language,
          task: 'transcribe',
        ),
        tokens: '$dir/tokens.txt',
        numThreads: 4,
        debug: false,
        modelType: 'whisper',
      ),
    ),
  );
  final stream = recognizer.createStream();
  try {
    // The default (6) cuts Sinhala and Tamil off mid-sentence: they need
    // several tokens per letter.
    stream.setOption(key: 'max_tokens_per_second', value: '40');
    stream.acceptWaveform(samples: pcm16ToFloat(pcm), sampleRate: 16000);
    recognizer.decode(stream);
    return recognizer.getResult(stream).text.trim();
  } finally {
    stream.free();
    recognizer.free();
  }
}
