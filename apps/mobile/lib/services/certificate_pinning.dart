import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

/// Base64 of one or more PEM CA certificates the API host's chain must end in.
/// Produce it with `scripts/export-pinned-ca.sh <api-host>` and pass `--dart-define=PINNED_CA_PEM_B64=...`.
/// Empty (the default) disables pinning, so existing builds behave exactly as before.
const String pinnedCaPemBase64 = String.fromEnvironment('PINNED_CA_PEM_B64');

/// Builds an HTTP client that trusts ONLY the pinned CA certificates, or returns null when pinning is not configured.
///
/// Only the API client uses this. APK downloads (GitHub) and other hosts keep the normal system trust store, so pinning
/// the API's CA cannot break them.
///
/// A malformed value throws on purpose: silently falling back to unpinned TLS would be a security downgrade that nobody
/// notices, whereas a broken build is caught in the first test run.
http.Client? buildPinnedHttpClient({String pemBase64 = pinnedCaPemBase64}) {
  if (pemBase64.trim().isEmpty) return null;

  final List<int> pem;
  try {
    pem = base64Decode(pemBase64.trim());
  } on FormatException {
    throw StateError('PINNED_CA_PEM_B64 is not valid base64');
  }
  if (!utf8.decode(pem, allowMalformed: true).contains('BEGIN CERTIFICATE')) {
    throw StateError('PINNED_CA_PEM_B64 does not contain a PEM certificate');
  }

  final context = SecurityContext(withTrustedRoots: false)
    ..setTrustedCertificatesBytes(pem);
  final client = HttpClient(context: context)
    ..badCertificateCallback = (cert, host, port) => false;
  return IOClient(client);
}
