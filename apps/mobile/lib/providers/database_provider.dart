import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import '../data/local/database.dart';
import '../data/local/secure_storage_service.dart';

String _sanitizeDatabaseFileName(String input) {
  return input
      .replaceAll('..', '')
      .replaceAll('/', '_')
      .replaceAll(r'\', '_')
      .replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
}

final secureStorageProvider = Provider<SecureStorageService>((ref) {
  return SecureStorageService();
});

/// Which account [databaseProvider] last opened the database for.
class DatabaseOwner {
  /// Null until the database is first opened. Empty when it was opened with nobody signed in.
  Future<String>? userId;
}

final databaseOwnerProvider = Provider<DatabaseOwner>((ref) => DatabaseOwner());

final databaseProvider = FutureProvider<AppDatabase>((ref) async {
  final storage = ref.watch(secureStorageProvider);
  final owner = ref.watch(databaseOwnerProvider).userId = storage
      .getActiveProfile()
      .then((profile) => profile?.id ?? '');
  final userId = await owner;

  final cipherKey = await storage.getOrCreateDatabaseKey(
    userId: userId.isEmpty ? null : userId,
  );

  final appDocDir = await getApplicationDocumentsDirectory();
  final fileName = userId.isNotEmpty
      ? 'grs_offline_${_sanitizeDatabaseFileName(userId)}.db'
      : 'grs_offline_v1.db';
  final dbFile = File('${appDocDir.path}/$fileName');

  final db = await AppDatabase.open(file: dbFile, cipherKey: cipherKey);
  ref.onDispose(() async {
    await db.close();
  });
  return db;
});

/// Safely removes SQLite file, WAL, SHM, and encryption key on logout
Future<void> wipeUserDatabase({
  String? userId,
  required SecureStorageService storage,
}) async {
  try {
    final appDocDir = await getApplicationDocumentsDirectory();
    final fileNames = [
      if (userId != null && userId.isNotEmpty)
        'grs_offline_${_sanitizeDatabaseFileName(userId)}.db',
      'grs_offline_v1.db',
    ];

    for (final name in fileNames) {
      final dbFile = File('${appDocDir.path}/$name');
      if (await dbFile.exists()) {
        await dbFile.delete();
      }
      final walFile = File('${appDocDir.path}/$name-wal');
      if (await walFile.exists()) {
        await walFile.delete();
      }
      final shmFile = File('${appDocDir.path}/$name-shm');
      if (await shmFile.exists()) {
        await shmFile.delete();
      }
    }
  } catch (_) {}

  await storage.clearDatabaseKey(userId: userId);
}

/// Checks if the specified user has unsent work in their isolated database file (Build Plan §8.2 #7).
/// Returns null when the file exists but cannot be checked: it must then be left in place.
Future<bool?> hasUnsyncedRecordsForUser({
  required String userId,
  required SecureStorageService storage,
  bool requireCipher = true,
}) async {
  try {
    final appDocDir = await getApplicationDocumentsDirectory();
    final sanitizedUserId = _sanitizeDatabaseFileName(userId);
    final dbFile = File('${appDocDir.path}/grs_offline_$sanitizedUserId.db');
    if (!await dbFile.exists()) {
      return false;
    }
    final cipherKey = await storage.getDatabaseKey(userId: userId);
    if (cipherKey == null) {
      return null;
    }
    final db = await AppDatabase.open(
      file: dbFile,
      cipherKey: cipherKey,
      requireCipher: requireCipher,
    );
    final allClients = await db.getAllClients();
    final unsentVisits = await db.getUnsentVisits();
    final unsentExtra = await db.countUnsentExtra();
    final finishes = await db.getPendingFinishedHouseholdIds();
    final reopens = await db.getPendingReopenedHouseholdIds();
    await db.close();
    return unsentVisits.isNotEmpty ||
        unsentExtra > 0 ||
        finishes.isNotEmpty ||
        reopens.isNotEmpty ||
        allClients.any((c) => c['sync_status'] != 'synced');
  } catch (_) {
    return null;
  }
}
