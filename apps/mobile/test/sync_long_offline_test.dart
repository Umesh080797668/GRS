import 'package:flutter_test/flutter_test.dart';
import 'package:grs_core/grs_core.dart';
import 'package:mobile/data/local/database.dart';

/// What happens to unsent records when their house leaves the team and later returns (docs/SYNC_MERGE.md).
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const houseId = 'h-offline';

  Client client(String id) => Client(
    id: id,
    householdId: houseId,
    name: 'Person $id',
    age: 30,
    gender: 'F',
    futureHopes: const [],
    infoProvidedBy: 'self',
    consentGiven: true,
    createdAt: DateTime.now(),
    updatedAt: DateTime.now(),
  );

  test(
    'a returned house requeues never-synced records, and nothing else',
    () async {
      final db = await AppDatabase.openInMemory(
        cipherKey: 'TestKey_32CharactersLongCipherKey!',
      );

      Future<void> refused(
        String id,
        String code, {
        int baseVersion = 0,
      }) async {
        await db.saveClient(client: client(id), baseVersion: baseVersion);
        await db.updateClientSyncStatus(
          id,
          status: SyncStatus.rejected,
          errorCode: code,
        );
      }

      await refused('new-record', 'HOUSEHOLD_OUT_OF_SCOPE');
      await refused('flagged-by-pull', 'HOUSE_UNASSIGNED');
      await refused('stale-edit', 'HOUSE_UNASSIGNED', baseVersion: 3);
      await refused('invalid', 'INVALID_AGE');

      await db.clearHouseholdClientErrors(houseId);

      Future<Object?> status(String id) async =>
          (await db.getClientById(id))!['sync_status'];
      expect(await status('new-record'), SyncStatus.pending.name);
      expect(await status('flagged-by-pull'), SyncStatus.pending.name);
      expect(await status('stale-edit'), SyncStatus.rejected.name);
      expect(await status('invalid'), SyncStatus.rejected.name);
    },
  );
}
