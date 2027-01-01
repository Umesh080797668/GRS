import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:grs_core/grs_core.dart';
import 'package:sqlite3/open.dart' as sqlite_open;
import 'package:sqlcipher_flutter_libs/sqlcipher_flutter_libs.dart';

import 'canonical_lookups.dart';
import '../../services/tap_clock.dart';

class InvalidDatabaseKeyException implements Exception {
  final String message;
  const InvalidDatabaseKeyException(this.message);

  @override
  String toString() => 'InvalidDatabaseKeyException: $message';
}

// --- DRIFT TABLE DEFINITIONS (M2.4) ---

class HouseholdsTable extends Table {
  TextColumn get id => text()();
  TextColumn get districtId => text().nullable()();
  TextColumn get dsId => text().nullable()();
  TextColumn get gnId => text().nullable()();
  TextColumn get teamId => text().nullable()();
  IntColumn get serialNo => integer()();
  TextColumn get houseNo => text()();
  TextColumn get houseLeaderName => text()();
  TextColumn get villageName => text().nullable()();
  TextColumn get address => text().nullable()();
  IntColumn get isEpf => integer().withDefault(const Constant(0))();
  IntColumn get isEtf => integer().withDefault(const Constant(0))();
  IntColumn get isAswesuma => integer().withDefault(const Constant(0))();
  IntColumn get isSamurdhi => integer().withDefault(const Constant(0))();
  IntColumn get isNonBeneficiary => integer().withDefault(const Constant(0))();
  IntColumn get hasSpecialNeeds => integer().withDefault(const Constant(0))();
  IntColumn get targetFemale => integer().nullable()();
  IntColumn get targetMale => integer().nullable()();
  IntColumn get ageGroupMin => integer().nullable()();
  IntColumn get ageGroupMax => integer().nullable()();
  IntColumn get langSinhala => integer().withDefault(const Constant(0))();
  IntColumn get langTamil => integer().withDefault(const Constant(0))();
  IntColumn get langEnglish => integer().withDefault(const Constant(0))();
  TextColumn get status => text().withDefault(const Constant('not_started'))();
  TextColumn get updatedAt => text()();
  TextColumn get notes => text().nullable()(); // Added in schema version 2

  @override
  Set<Column> get primaryKey => {id};
  @override
  String get tableName => 'households';
}

class ClientsTable extends Table {
  TextColumn get id => text()();
  TextColumn get householdId => text()();
  TextColumn get name => text()();
  IntColumn get age => integer()();
  TextColumn get gender => text()();
  TextColumn get address => text().nullable()();
  TextColumn get phoneRaw => text().nullable()();
  TextColumn get phoneE164 => text().nullable()();
  TextColumn get whatsappRaw => text().nullable()();
  TextColumn get whatsappE164 => text().nullable()();
  TextColumn get highestEducation => text().nullable()();
  TextColumn get highestVocational => text().nullable()();
  TextColumn get interestedVocationalStream => text().nullable()();
  TextColumn get interestedJob => text().nullable()();
  IntColumn get isEpf => integer().withDefault(const Constant(0))();
  IntColumn get isEtf => integer().withDefault(const Constant(0))();
  IntColumn get isAswesuma => integer().withDefault(const Constant(0))();
  IntColumn get isSamurdhi => integer().withDefault(const Constant(0))();
  IntColumn get hasSpecialNeeds => integer().withDefault(const Constant(0))();
  TextColumn get futureHopes => text().withDefault(const Constant('[]'))();
  TextColumn get infoProvidedBy => text()();
  TextColumn get infoProvidedByOther => text().nullable()();
  IntColumn get consentGiven => integer()();
  TextColumn get consentAt => text().nullable()();
  TextColumn get consentVersion => text()();
  TextColumn get syncStatus => text().withDefault(const Constant('draft'))();
  IntColumn get localRevision => integer().withDefault(const Constant(1))();
  IntColumn get baseVersion => integer().withDefault(const Constant(0))();
  IntColumn get retryCount => integer().withDefault(const Constant(0))();
  TextColumn get lastErrorCode => text().nullable()();
  TextColumn get clientUpdatedAt => text()();
  TextColumn get createdAt => text()();

  @override
  Set<Column> get primaryKey => {id};
  @override
  String get tableName => 'clients';
}

class LookupsTable extends Table {
  TextColumn get category => text()();
  TextColumn get code => text()();
  TextColumn get labelEn => text()();
  TextColumn get labelSi => text()();
  TextColumn get labelTa => text()();
  IntColumn get sort => integer().withDefault(const Constant(0))();
  IntColumn get isActive => integer().withDefault(const Constant(1))();

  @override
  Set<Column> get primaryKey => {category, code};
  @override
  String get tableName => 'lookups';
}

class MetaTable extends Table {
  TextColumn get key => text()();
  TextColumn get value => text()();

  @override
  Set<Column> get primaryKey => {key};
  @override
  String get tableName => 'meta';
}

/// Thrown when SQLCipher is required but unencrypted plain SQLite was detected.
class SqlCipherNotAvailableException implements Exception {
  final String message;
  const SqlCipherNotAvailableException([
    this.message =
        'SQLCipher is not compiled/linked. PRAGMA cipher_version returned empty. Refusing to open unencrypted database.',
  ]);

  @override
  String toString() => 'SqlCipherNotAvailableException: $message';
}

/// Offline-first encrypted SQLite database (Drift + SQLCipher).
/// Stores households, client surveys, lookups, sync metadata per Build Plan §8.1.
class AppDatabase {
  final QueryExecutor _executor;
  final String _cipherKey;
  String? _cipherVersion;
  int? _cachedSchemaVersion;

  /// Returns the encryption key used to open this database.
  String get cipherKey => _cipherKey;

  /// Returns the SQLCipher library version if encrypted, or null if plain SQLite.
  String? get cipherVersion => _cipherVersion;

  /// Whether this database instance is backed by verified native SQLCipher encryption.
  bool get isEncrypted => _cipherVersion != null && _cipherVersion!.isNotEmpty;

  static const int currentSchemaVersion = 2;
  static bool _sqlCipherInitialized = false;

  /// Ensures SQLCipher native dynamic library binding is configured on Android
  static void initSqlCipher() {
    if (_sqlCipherInitialized) return;
    if (Platform.isAndroid) {
      try {
        sqlite_open.open.overrideFor(
          sqlite_open.OperatingSystem.android,
          openCipherOnAndroid,
        );
      } catch (_) {}
    }
    _sqlCipherInitialized = true;
  }

  AppDatabase._(this._executor, this._cipherKey);

  static Future<AppDatabase> open({
    required File file,
    required String cipherKey,
    int targetSchemaVersion = currentSchemaVersion,
    bool requireCipher = true,
  }) async {
    initSqlCipher();
    if (cipherKey.length < 16) {
      throw const InvalidDatabaseKeyException(
        'Cipher key must be at least 16 characters.',
      );
    }

    final executor = NativeDatabase(
      file,
      setup: (rawDb) {
        final escapedKey = cipherKey.replaceAll("'", "''");
        rawDb.execute("PRAGMA key = '$escapedKey';");
      },
    );

    final db = AppDatabase._(executor, cipherKey);
    try {
      await executor.ensureOpen(
        _AppDatabaseUser(targetVersion: targetSchemaVersion),
      );

      // Startup check: Query PRAGMA cipher_version to verify SQLCipher linkage
      final cipherVersionRows = await executor.runSelect(
        'PRAGMA cipher_version;',
        [],
      );
      final cipherVersion =
          cipherVersionRows.isNotEmpty &&
              cipherVersionRows.first.values.isNotEmpty
          ? cipherVersionRows.first.values.first?.toString()
          : null;

      if (requireCipher &&
          (cipherVersion == null || cipherVersion.trim().isEmpty)) {
        await executor.close();
        throw const SqlCipherNotAvailableException(
          'SQLCipher is not compiled/linked. PRAGMA cipher_version returned empty. Refusing to open unencrypted database.',
        );
      }

      db._cipherVersion = cipherVersion;

      await db._init(targetSchemaVersion: targetSchemaVersion);
      // Read verification to trigger SQLCipher key validation
      await executor.runSelect('SELECT count(*) FROM sqlite_master;', []);
    } catch (e) {
      try {
        await executor.close();
      } catch (_) {}
      final errStr = e.toString().toLowerCase();
      if (e is SqliteException ||
          e is InvalidDatabaseKeyException ||
          errStr.contains('not a database') ||
          errStr.contains('file is encrypted') ||
          errStr.contains('file is not a database') ||
          errStr.contains('code 26')) {
        throw InvalidDatabaseKeyException(
          'Database encryption key mismatch or invalid cipher. Access safely denied: $e',
        );
      }
      rethrow;
    }
    return db;
  }

  static Future<AppDatabase> openInMemory({
    required String cipherKey,
    int targetSchemaVersion = currentSchemaVersion,
  }) async {
    initSqlCipher();
    if (cipherKey.length < 16) {
      throw const InvalidDatabaseKeyException(
        'Cipher key must be at least 16 characters.',
      );
    }
    final executor = NativeDatabase.memory(
      setup: (rawDb) {
        final escapedKey = cipherKey.replaceAll("'", "''");
        rawDb.execute("PRAGMA key = '$escapedKey';");
      },
    );
    final db = AppDatabase._(executor, cipherKey);
    await executor.ensureOpen(
      _AppDatabaseUser(targetVersion: targetSchemaVersion),
    );
    await db._init(targetSchemaVersion: targetSchemaVersion);
    return db;
  }

  Future<void> _init({int targetSchemaVersion = currentSchemaVersion}) async {
    final tables = await _executor.runSelect(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='meta';",
      [],
    );
    if (tables.isEmpty) {
      // Fresh database: create all tables at target schema version
      await _createSchema(version: targetSchemaVersion);
      await _executor.runCustom('PRAGMA user_version = $targetSchemaVersion;');
      _cachedSchemaVersion = targetSchemaVersion;
    } else {
      // Check if households table needs stepwise migration to target schema
      final cols = await _executor.runSelect(
        'PRAGMA table_info(households);',
        [],
      );
      final hasNotesCol = cols.any((c) => c['name'] == 'notes');
      final currentVer = hasNotesCol ? 2 : 1;

      // Stepwise onUpgrade chain: run each migration step sequentially from currentVer to targetSchemaVersion
      if (currentVer < targetSchemaVersion) {
        for (int v = currentVer; v < targetSchemaVersion; v++) {
          await _runUpgradeStep(_executor, v, v + 1);
        }
      }
      await _executor.runCustom('PRAGMA user_version = $targetSchemaVersion;');
      _cachedSchemaVersion = targetSchemaVersion;
    }

    final hCols = await _executor.runSelect(
      'PRAGMA table_info(households);',
      [],
    );
    if (!hCols.any((c) => c['name'] == 'is_non_beneficiary')) {
      await _executor.runCustom(
        'ALTER TABLE households ADD COLUMN is_non_beneficiary INTEGER NOT NULL DEFAULT 0;',
      );
    }
    await _createLocationTable();
    await _createFormTables();
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS household_visits (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, '
      'outcome TEXT NOT NULL, visited_at TEXT NOT NULL, missed_count INTEGER, missed_reason TEXT, '
      'revisit_at TEXT, synced INTEGER NOT NULL DEFAULT 0);',
    );
  }

  // --- PILOT FORMS ---

  Future<void> _createFormTables() async {
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS active_forms (id INTEGER PRIMARY KEY, body TEXT NOT NULL);',
    );
    // The whole version is kept with the answers so it survives retirement.
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS form_answers (client_id TEXT PRIMARY KEY, target TEXT NOT NULL, form TEXT NOT NULL, '
      'answers TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0);',
    );
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS team_records (id INTEGER PRIMARY KEY, body TEXT NOT NULL);',
    );
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS client_extra (client_id TEXT PRIMARY KEY, form TEXT, answers TEXT NOT NULL, '
      'base TEXT, reason TEXT, pending INTEGER NOT NULL DEFAULT 0, error TEXT);',
    );
    // Replaced so that phones with the older trigger also keep unsent answers.
    await _executor.runCustom(
      'DROP TRIGGER IF EXISTS form_answers_house_cleanup;',
    );
    await _executor.runCustom(
      'CREATE TRIGGER form_answers_house_cleanup AFTER DELETE ON households '
      'BEGIN DELETE FROM form_answers WHERE client_id = OLD.id AND synced != 0; END;',
    );
    await _executor.runCustom(
      'CREATE TRIGGER IF NOT EXISTS form_answers_cleanup AFTER DELETE ON clients '
      'BEGIN DELETE FROM form_answers WHERE client_id = OLD.id; END;',
    );
  }

  // Supervisor side: the team list and its extra answers, kept for offline correction.

  /// Also drops cached answers of records no longer listed (deleted or moved).
  Future<void> saveTeamRecords(List<Map<String, dynamic>> records) async {
    final keep = {for (final r in records) r['id']};
    final rows = await _executor.runSelect(
      'SELECT client_id FROM client_extra WHERE pending = 0;',
      [],
    );
    for (final r in rows) {
      if (keep.contains(r['client_id'])) continue;
      await _executor.runCustom(
        'DELETE FROM client_extra WHERE client_id = ?;',
        [r['client_id']],
      );
    }
    await _executor.runInsert(
      'INSERT OR REPLACE INTO team_records (id, body) VALUES (1, ?);',
      [jsonEncode(records)],
    );
  }

  Future<List<Map<String, dynamic>>> getTeamRecords() async {
    final rows = await _executor.runSelect(
      'SELECT body FROM team_records;',
      [],
    );
    if (rows.isEmpty) return [];
    return (jsonDecode(rows.first['body'] as String) as List)
        .cast<Map<String, dynamic>>();
  }

  /// Stores the server's answers. A queued or refused correction is left alone.
  Future<void> cacheClientExtra(
    String clientId,
    Map<String, dynamic>? form,
    Map<String, dynamic> answers,
  ) async {
    await _executor.runCustom(
      'INSERT INTO client_extra (client_id, form, answers) VALUES (?, ?, ?) '
      'ON CONFLICT(client_id) DO UPDATE SET form = excluded.form, answers = excluded.answers '
      'WHERE pending = 0 AND error IS NULL;',
      [clientId, form == null ? null : jsonEncode(form), jsonEncode(answers)],
    );
  }

  Future<Map<String, dynamic>?> getClientExtra(String clientId) async {
    final rows = await _executor.runSelect(
      'SELECT * FROM client_extra WHERE client_id = ?;',
      [clientId],
    );
    return rows.isEmpty ? null : rows.first;
  }

  Future<void> queueCorrection(
    String clientId, {
    required Map<String, dynamic> form,
    required Map<String, dynamic> answers,
    required Map<String, dynamic>? base,
    required String reason,
  }) async {
    await _executor.runInsert(
      'INSERT OR REPLACE INTO client_extra (client_id, form, answers, base, reason, pending, error) '
      'VALUES (?, ?, ?, ?, ?, 1, NULL);',
      [
        clientId,
        jsonEncode(form),
        jsonEncode(answers),
        base == null ? null : jsonEncode(base),
        reason,
      ],
    );
  }

  Future<List<Map<String, dynamic>>> getPendingCorrections() => _executor
      .runSelect('SELECT * FROM client_extra WHERE pending = 1 LIMIT 100;', []);

  /// Corrections the server refused and the supervisor has not redone yet.
  Future<List<String>> getRefusedCorrectionIds() async {
    final rows = await _executor.runSelect(
      'SELECT client_id FROM client_extra WHERE error IS NOT NULL;',
      [],
    );
    return [for (final r in rows) r['client_id'] as String];
  }

  /// Matching on the answers keeps an edit made while the upload was running.
  Future<void> finishCorrection(
    String clientId,
    String answers, {
    String? error,
  }) async {
    await _executor.runCustom(
      'UPDATE client_extra SET pending = 0, error = ?, base = NULL WHERE client_id = ? AND answers = ?;',
      [error, clientId, answers],
    );
  }

  /// Extra answers that exist only on this phone: supervisor corrections, and
  /// form answers of records already uploaded (unsent records are counted as records).
  Future<int> countUnsentExtra() async {
    final rows = await _executor.runSelect(
      'SELECT (SELECT COUNT(*) FROM client_extra WHERE pending = 1) + '
      '(SELECT COUNT(*) FROM form_answers a LEFT JOIN clients c ON c.id = a.client_id '
      "WHERE a.synced = 0 AND (a.target = 'household' OR c.sync_status = 'synced')) AS n;",
      [],
    );
    return (rows.first['n'] as num).toInt();
  }

  /// Work the server accepts only while its GN division is the selected one.
  Future<bool> hasUnsentAreaWork() async {
    if ((await getUnsentVisits()).isNotEmpty) return true;
    if ((await getPendingCorrections()).isNotEmpty) return true;
    if ((await getPendingFinishedHouseholdIds()).isNotEmpty) return true;
    return (await getPendingReopenedHouseholdIds()).isNotEmpty;
  }

  Future<void> saveActiveForms(String body) async {
    await _executor.runInsert(
      'INSERT OR REPLACE INTO active_forms (id, body) VALUES (1, ?);',
      [body],
    );
  }

  Future<List<Map<String, dynamic>>> getActiveForms() async {
    final rows = await _executor.runSelect(
      'SELECT body FROM active_forms;',
      [],
    );
    if (rows.isEmpty) return [];
    return (jsonDecode(rows.first['body'] as String) as List)
        .cast<Map<String, dynamic>>();
  }

  Future<void> saveFormAnswer(
    String clientId,
    Map<String, dynamic> form,
    Map<String, dynamic> answers,
  ) async {
    // For household forms the id column holds the household id.
    await _executor.runInsert(
      'INSERT OR REPLACE INTO form_answers (client_id, target, form, answers, synced) VALUES (?, ?, ?, ?, 0);',
      [clientId, form['target'], jsonEncode(form), jsonEncode(answers)],
    );
  }

  Future<Map<String, dynamic>?> getFormAnswer(String clientId) async {
    final rows = await _executor.runSelect(
      'SELECT form, answers FROM form_answers WHERE client_id = ?;',
      [clientId],
    );
    return rows.isEmpty ? null : rows.first;
  }

  Future<List<Map<String, dynamic>>>
  getUnsentFormAnswers() => _executor.runSelect(
    'SELECT a.client_id, a.target, a.form, a.answers FROM form_answers a LEFT JOIN clients c ON c.id = a.client_id '
    "WHERE a.synced = 0 AND (a.target = 'household' OR c.sync_status = 'synced') LIMIT 100;",
    [],
  );

  /// Matching on the answers keeps an edit made while the upload was running.
  /// A refused row (synced = 2) stays on the phone but is not sent again.
  Future<void> markFormAnswerSent(
    String clientId,
    String answers, {
    bool refused = false,
  }) async {
    await _executor.runCustom(
      'UPDATE form_answers SET synced = ? WHERE client_id = ? AND answers = ?;',
      [refused ? 2 : 1, clientId, answers],
    );
  }

  // --- HOUSE VISITS ---

  Future<void> addVisit(Map<String, Object?> v) async {
    await _executor.runInsert(
      'INSERT INTO household_visits (id, household_id, outcome, visited_at, missed_count, missed_reason, revisit_at) '
      'VALUES (?, ?, ?, ?, ?, ?, ?);',
      [
        v['id'],
        v['household_id'],
        v['outcome'],
        v['visited_at'],
        v['missed_count'],
        v['missed_reason'],
        v['revisit_at'],
      ],
    );
  }

  /// A visit from the server. One already on this phone is left as it is.
  Future<void> addServerVisit(Map<String, dynamic> v) => _executor.runCustom(
    'INSERT OR IGNORE INTO household_visits (id, household_id, outcome, visited_at, missed_count, missed_reason, revisit_at, synced) '
    'VALUES (?, ?, ?, ?, ?, ?, ?, 1);',
    [
      v['id'],
      v['householdId'],
      v['outcome'],
      v['visitedAt'],
      v['missedCount'],
      v['missedReason'],
      v['revisitAt'],
    ],
  );

  /// Newest first.
  Future<List<Map<String, dynamic>>> getVisits(
    String householdId,
  ) => _executor.runSelect(
    'SELECT * FROM household_visits WHERE household_id = ? ORDER BY visited_at DESC;',
    [householdId],
  );

  Future<List<Map<String, dynamic>>> getUnsentVisits() => _executor.runSelect(
    'SELECT * FROM household_visits WHERE synced = 0 ORDER BY visited_at LIMIT 100;',
    [],
  );

  Future<void> settleVisit(String id, {required bool accepted}) async {
    await _executor.runCustom(
      accepted
          ? 'UPDATE household_visits SET synced = 1 WHERE id = ?;'
          : 'DELETE FROM household_visits WHERE id = ?;',
      [id],
    );
  }

  /// Houses whose latest visit on this phone did not reach everyone.
  Future<List<Map<String, dynamic>>> getRevisits() => _executor.runSelect(
    'SELECT v.household_id, v.outcome, v.revisit_at, h.house_no, h.house_leader_name '
    'FROM household_visits v JOIN households h ON h.id = v.household_id '
    "WHERE v.revisit_at IS NOT NULL AND h.status <> 'completed' AND v.visited_at = "
    '(SELECT MAX(visited_at) FROM household_visits WHERE household_id = v.household_id) '
    'ORDER BY v.revisit_at;',
    [],
  );

  /// One GPS fix per record (Decision D15). Kept outside `clients` so edits never overwrite it.
  Future<void> _createLocationTable() async {
    await _executor.runCustom(
      'CREATE TABLE IF NOT EXISTS record_locations (client_id TEXT PRIMARY KEY, fix TEXT NOT NULL);',
    );
    await _executor.runCustom(
      'CREATE TRIGGER IF NOT EXISTS record_locations_cleanup AFTER DELETE ON clients '
      'BEGIN DELETE FROM record_locations WHERE client_id = OLD.id; END;',
    );
  }

  /// The first fix for a record wins.
  Future<void> saveRecordLocation(
    String clientId,
    Map<String, dynamic> fix,
  ) async {
    await _executor.runInsert(
      'INSERT OR IGNORE INTO record_locations (client_id, fix) VALUES (?, ?);',
      [clientId, jsonEncode(fix)],
    );
  }

  Future<Map<String, dynamic>?> getRecordLocation(String clientId) async {
    final rows = await _executor.runSelect(
      'SELECT fix FROM record_locations WHERE client_id = ?;',
      [clientId],
    );
    if (rows.isEmpty) return null;
    return jsonDecode(rows.first['fix'] as String) as Map<String, dynamic>;
  }

  Future<void> _createSchema({required int version}) async {
    await _executor.runCustom('''
      CREATE TABLE IF NOT EXISTS households (
        id TEXT PRIMARY KEY,
        district_id TEXT,
        ds_id TEXT,
        gn_id TEXT,
        team_id TEXT,
        serial_no INTEGER NOT NULL,
        house_no TEXT NOT NULL,
        house_leader_name TEXT NOT NULL,
        village_name TEXT,
        address TEXT,
        is_epf INTEGER NOT NULL DEFAULT 0,
        is_etf INTEGER NOT NULL DEFAULT 0,
        is_aswesuma INTEGER NOT NULL DEFAULT 0,
        is_samurdhi INTEGER NOT NULL DEFAULT 0,
        is_non_beneficiary INTEGER NOT NULL DEFAULT 0,
        has_special_needs INTEGER NOT NULL DEFAULT 0,
        target_female INTEGER,
        target_male INTEGER,
        age_group_min INTEGER,
        age_group_max INTEGER,
        lang_sinhala INTEGER NOT NULL DEFAULT 0,
        lang_tamil INTEGER NOT NULL DEFAULT 0,
        lang_english INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'not_started',
        updated_at TEXT NOT NULL${version >= 2 ? ',\n        notes TEXT' : ''}
      );
    ''');

    await _executor.runCustom('''
      CREATE TABLE IF NOT EXISTS clients (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL,
        name TEXT NOT NULL,
        age INTEGER NOT NULL,
        gender TEXT NOT NULL,
        address TEXT,
        phone_raw TEXT,
        phone_e164 TEXT,
        whatsapp_raw TEXT,
        whatsapp_e164 TEXT,
        highest_education TEXT,
        highest_vocational TEXT,
        interested_vocational_stream TEXT,
        interested_job TEXT,
        is_epf INTEGER NOT NULL DEFAULT 0,
        is_etf INTEGER NOT NULL DEFAULT 0,
        is_aswesuma INTEGER NOT NULL DEFAULT 0,
        is_samurdhi INTEGER NOT NULL DEFAULT 0,
        has_special_needs INTEGER NOT NULL DEFAULT 0,
        future_hopes TEXT NOT NULL DEFAULT '[]',
        info_provided_by TEXT NOT NULL,
        info_provided_by_other TEXT,
        consent_given INTEGER NOT NULL,
        consent_at TEXT,
        consent_version TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'draft',
        local_revision INTEGER NOT NULL DEFAULT 1,
        base_version INTEGER NOT NULL DEFAULT 0,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error_code TEXT,
        client_updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    ''');

    await _executor.runCustom('''
      CREATE TABLE IF NOT EXISTS lookups (
        category TEXT NOT NULL,
        code TEXT NOT NULL,
        label_en TEXT NOT NULL,
        label_si TEXT NOT NULL,
        label_ta TEXT NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (category, code)
      );
    ''');

    await _executor.runCustom('''
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    ''');
  }

  static Future<void> _runUpgradeStep(
    QueryExecutor executor,
    int fromVersion,
    int toVersion,
  ) async {
    if (fromVersion == 1 && toVersion == 2) {
      // Stepwise 1 -> 2: Add optional 'notes' column to households table if missing
      final cols = await executor.runSelect(
        'PRAGMA table_info(households);',
        [],
      );
      final hasNotesCol = cols.any((c) => c['name'] == 'notes');
      if (!hasNotesCol) {
        await executor.runCustom(
          'ALTER TABLE households ADD COLUMN notes TEXT;',
        );
      }
    }
  }

  static Future<void> runDefaultMigration(
    QueryExecutor executor,
    int fromVersion,
    int toVersion,
  ) async {
    for (int v = fromVersion; v < toVersion; v++) {
      await _runUpgradeStep(executor, v, v + 1);
    }
  }

  Future<int> getSchemaVersion() async {
    if (_cachedSchemaVersion != null) return _cachedSchemaVersion!;
    final rows = await _executor.runSelect('PRAGMA user_version;', []);
    if (rows.isEmpty) {
      _cachedSchemaVersion = 1;
      return 1;
    }
    final ver = rows.first.values.first as int;
    _cachedSchemaVersion = ver;
    return ver;
  }

  // --- HOUSEHOLDS CRUD ---

  Future<void> upsertHousehold(
    Household h, {
    String? status,
    String? notes,
  }) async {
    final version = _cachedSchemaVersion ?? await getSchemaVersion();
    final hasNotes = version >= 2;
    final pendingFinished = await getPendingFinishedHouseholdIds();
    final pendingReopened = await getPendingReopenedHouseholdIds();
    final serverStatus = status ?? h.visitStatus ?? 'not_started';
    // The server decides, except while this phone has its own finish or
    // reopen still waiting to reach it.
    final String effectiveStatus;
    if (pendingFinished.contains(h.id)) {
      effectiveStatus = 'completed';
    } else if (pendingReopened.contains(h.id) && serverStatus == 'completed') {
      effectiveStatus = 'in_progress';
    } else {
      effectiveStatus = serverStatus;
    }

    if (hasNotes) {
      await _executor.runInsert(
        '''
        INSERT INTO households (
          id, district_id, ds_id, gn_id, team_id, serial_no, house_no, house_leader_name,
          village_name, address, is_epf, is_etf, is_aswesuma, is_samurdhi, is_non_beneficiary, has_special_needs,
          target_female, target_male, age_group_min, age_group_max, lang_sinhala, lang_tamil, lang_english,
          status, updated_at, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          district_id = excluded.district_id,
          ds_id = excluded.ds_id,
          gn_id = excluded.gn_id,
          team_id = excluded.team_id,
          serial_no = excluded.serial_no,
          house_no = excluded.house_no,
          house_leader_name = excluded.house_leader_name,
          village_name = excluded.village_name,
          address = excluded.address,
          is_epf = excluded.is_epf,
          is_etf = excluded.is_etf,
          is_aswesuma = excluded.is_aswesuma,
          is_samurdhi = excluded.is_samurdhi,
          is_non_beneficiary = excluded.is_non_beneficiary,
          has_special_needs = excluded.has_special_needs,
          target_female = excluded.target_female,
          target_male = excluded.target_male,
          age_group_min = excluded.age_group_min,
          age_group_max = excluded.age_group_max,
          lang_sinhala = excluded.lang_sinhala,
          lang_tamil = excluded.lang_tamil,
          lang_english = excluded.lang_english,
          status = CASE
            WHEN excluded.status = 'completed' THEN 'completed'
            WHEN excluded.status != 'not_started' THEN excluded.status
            WHEN households.status = 'completed' THEN 'not_started'
            ELSE households.status
          END,
          notes = excluded.notes,
          updated_at = excluded.updated_at
      ''',
        [
          h.id,
          h.districtId,
          h.dsId,
          h.gnId,
          h.teamId,
          h.serialNo,
          h.houseNo,
          h.houseLeaderName,
          h.villageName,
          h.address,
          h.isEpf ? 1 : 0,
          h.isEtf ? 1 : 0,
          h.isAswesuma ? 1 : 0,
          h.isSamurdhi ? 1 : 0,
          h.isNonBeneficiary ? 1 : 0,
          h.hasSpecialNeeds ? 1 : 0,
          h.targetFemale,
          h.targetMale,
          h.ageGroupMin,
          h.ageGroupMax,
          h.langSinhala ? 1 : 0,
          h.langTamil ? 1 : 0,
          h.langEnglish ? 1 : 0,
          effectiveStatus,
          h.updatedAt.toIso8601String(),
          notes,
        ],
      );
    } else {
      await _executor.runInsert(
        '''
        INSERT INTO households (
          id, district_id, ds_id, gn_id, team_id, serial_no, house_no, house_leader_name,
          village_name, address, is_epf, is_etf, is_aswesuma, is_samurdhi, is_non_beneficiary, has_special_needs,
          target_female, target_male, age_group_min, age_group_max, lang_sinhala, lang_tamil, lang_english,
          status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          district_id = excluded.district_id,
          ds_id = excluded.ds_id,
          gn_id = excluded.gn_id,
          team_id = excluded.team_id,
          serial_no = excluded.serial_no,
          house_no = excluded.house_no,
          house_leader_name = excluded.house_leader_name,
          village_name = excluded.village_name,
          address = excluded.address,
          is_epf = excluded.is_epf,
          is_etf = excluded.is_etf,
          is_aswesuma = excluded.is_aswesuma,
          is_samurdhi = excluded.is_samurdhi,
          is_non_beneficiary = excluded.is_non_beneficiary,
          has_special_needs = excluded.has_special_needs,
          target_female = excluded.target_female,
          target_male = excluded.target_male,
          age_group_min = excluded.age_group_min,
          age_group_max = excluded.age_group_max,
          lang_sinhala = excluded.lang_sinhala,
          lang_tamil = excluded.lang_tamil,
          lang_english = excluded.lang_english,
          status = CASE
            WHEN excluded.status = 'completed' THEN 'completed'
            WHEN excluded.status != 'not_started' THEN excluded.status
            WHEN households.status = 'completed' THEN 'not_started'
            ELSE households.status
          END,
          updated_at = excluded.updated_at
      ''',
        [
          h.id,
          h.districtId,
          h.dsId,
          h.gnId,
          h.teamId,
          h.serialNo,
          h.houseNo,
          h.houseLeaderName,
          h.villageName,
          h.address,
          h.isEpf ? 1 : 0,
          h.isEtf ? 1 : 0,
          h.isAswesuma ? 1 : 0,
          h.isSamurdhi ? 1 : 0,
          h.isNonBeneficiary ? 1 : 0,
          h.hasSpecialNeeds ? 1 : 0,
          h.targetFemale,
          h.targetMale,
          h.ageGroupMin,
          h.ageGroupMax,
          h.langSinhala ? 1 : 0,
          h.langTamil ? 1 : 0,
          h.langEnglish ? 1 : 0,
          effectiveStatus,
          h.updatedAt.toIso8601String(),
        ],
      );
    }
  }

  /// Removes households from local SQLite database that were deleted or reassigned
  /// on the server, while protecting any households that contain local unsynced clients.
  /// Houses in [keepGnIds] (the user's other areas) are left alone.
  Future<void> removeHouseholdsNotIn(
    Set<String> validIds, {
    Set<String> keepGnIds = const {},
  }) async {
    final marks = List.filled(keepGnIds.length, '?').join(',');
    final allLocal = await _executor.runSelect(
      keepGnIds.isEmpty
          ? 'SELECT id FROM households;'
          : 'SELECT id FROM households WHERE gn_id IS NULL OR gn_id NOT IN ($marks);',
      keepGnIds.toList(),
    );
    final localIds = allLocal.map((r) => r.values.first as String).toSet();
    final toDelete = localIds.difference(validIds);
    if (toDelete.isEmpty) return;

    // Preserve households with unsynced local client drafts/pending
    final unsynced = await _executor.runSelect(
      "SELECT DISTINCT household_id FROM clients WHERE sync_status != 'synced';",
      [],
    );
    final protectedHouseIds = unsynced
        .map((r) => r.values.first as String)
        .toSet();

    final safeToDelete = toDelete.difference(protectedHouseIds);
    if (safeToDelete.isEmpty) return;

    final list = safeToDelete.toList();
    for (var i = 0; i < list.length; i += 200) {
      final chunk = list.sublist(i, (i + 200).clamp(0, list.length));
      final placeholders = List.filled(chunk.length, '?').join(',');
      // Decision C6 & M4.5: Clients are NEVER cascade-deleted; they are kept and flagged
      await _executor.runCustom(
        "UPDATE clients SET last_error_code = 'HOUSE_DELETED' WHERE household_id IN ($placeholders);",
        chunk,
      );
      await _executor.runCustom(
        'DELETE FROM households WHERE id IN ($placeholders);',
        chunk,
      );
    }
  }

  /// Handles deleted households received from changes feed (M4.5 & Decision C6).
  /// A house deleted by Level 4 disappears on the next sync; its clients are kept and flagged.
  Future<void> handleDeletedHouseholds(
    Set<String> deletedIds, {
    String reason = 'HOUSE_DELETED',
  }) async {
    if (deletedIds.isEmpty) return;

    final list = deletedIds.toList();
    for (var i = 0; i < list.length; i += 200) {
      final chunk = list.sublist(i, (i + 200).clamp(0, list.length));
      final placeholders = List.filled(chunk.length, '?').join(',');

      // 1. Keep clients and flag them (Decision C6 / M4.5)
      await _executor.runCustom(
        "UPDATE clients SET last_error_code = ? WHERE household_id IN ($placeholders);",
        [reason, ...chunk],
      );

      // 2. Remove the deleted households from local database
      await _executor.runCustom(
        'DELETE FROM households WHERE id IN ($placeholders);',
        chunk,
      );
    }
  }

  /// Removes local copies of clients that were permanently deleted on the server.
  Future<void> deleteClientsByIds(Iterable<String> ids) async {
    final list = ids.toList();
    for (var i = 0; i < list.length; i += 200) {
      final chunk = list.sublist(i, (i + 200).clamp(0, list.length));
      final placeholders = List.filled(chunk.length, '?').join(',');
      await _executor.runCustom(
        'DELETE FROM clients WHERE id IN ($placeholders);',
        chunk,
      );
    }
  }

  /// Clears deletion/unassignment flags on clients when a household is re-claimed/upserted.
  Future<void> clearHouseholdClientErrors(String householdId) async {
    // Records never accepted by the server, refused only because the house was away from this team, are queued
    // again now that it is back. base_version = 0 leaves out edits of synced records: resending one of those after a
    // conflict would overwrite the server's copy.
    await _executor.runCustom(
      "UPDATE clients SET sync_status = ?, retry_count = 0, last_error_code = NULL "
      "WHERE household_id = ? AND sync_status = ? AND base_version = 0 "
      "AND last_error_code IN ('HOUSE_DELETED', 'HOUSE_UNASSIGNED', 'HOUSEHOLD_OUT_OF_SCOPE', 'HOUSEHOLD_DELETED');",
      [SyncStatus.pending.name, householdId, SyncStatus.rejected.name],
    );
    await _executor.runCustom(
      "UPDATE clients SET last_error_code = NULL WHERE household_id = ? AND last_error_code IN ('HOUSE_DELETED', 'HOUSE_UNASSIGNED');",
      [householdId],
    );
  }

  Future<List<Map<String, dynamic>>> getHouseholds({
    String? search,
    String? statusFilter,
    String? status,
    String? gnId,
  }) async {
    var query = 'SELECT * FROM households';
    final conditions = <String>[];
    final args = <dynamic>[];

    if (gnId != null && gnId.isNotEmpty) {
      conditions.add('gn_id = ?');
      args.add(gnId);
    }

    if (search != null && search.trim().isNotEmpty) {
      final term = '%${search.trim()}%';
      conditions.add(
        '(house_no LIKE ? OR house_leader_name LIKE ? OR id IN (SELECT household_id FROM clients WHERE name LIKE ? OR phone_raw LIKE ? OR phone_e164 LIKE ?))',
      );
      args.addAll([term, term, term, term, term]);
    }

    final effectiveFilter = statusFilter ?? status;
    if (effectiveFilter != null && effectiveFilter != 'all') {
      conditions.add('status = ?');
      args.add(effectiveFilter);
    }

    if (conditions.isNotEmpty) {
      query += ' WHERE ${conditions.join(' AND ')}';
    }

    query += ' ORDER BY serial_no ASC';
    final rows = await _executor.runSelect(query, args);
    return rows;
  }

  Future<Map<String, dynamic>?> getHouseholdById(String id) async {
    final rows = await _executor.runSelect(
      'SELECT * FROM households WHERE id = ?',
      [id],
    );
    return rows.isEmpty ? null : rows.first;
  }

  Future<void> updateHouseholdStatus(String id, String status) async {
    await _executor.runUpdate(
      'UPDATE households SET status = ?, updated_at = ? WHERE id = ?',
      [status, DateTime.now().toUtc().toIso8601String(), id],
    );
  }

  static const String pendingFinishedHouseholdsMetaKey =
      'pending_finished_household_ids';

  static const String clockAnchorMetaKey = 'clock_anchor';

  /// Stores the last server time reading for use after the app is closed.
  Future<void> saveClockAnchor() async {
    TapClock.restore(await getMeta(clockAnchorMetaKey));
    final anchor = TapClock.saved;
    if (anchor != null) await setMeta(clockAnchorMetaKey, anchor);
  }

  static const String pendingFinishTimesMetaKey = 'pending_finish_times';

  /// When each queued finish was tapped. Finishes queued by an older app
  /// version have no entry.
  Future<Map<String, TapStamp>> getPendingFinishTimes() async {
    final raw = await getMeta(pendingFinishTimesMetaKey);
    if (raw == null || raw.trim().isEmpty) return <String, TapStamp>{};
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      return map.map((id, at) => MapEntry(id, TapStamp.parse(at as String)));
    } catch (_) {
      return <String, TapStamp>{};
    }
  }

  Future<void> _savePendingFinishTimes(Map<String, TapStamp> times) async {
    await setMeta(
      pendingFinishTimesMetaKey,
      jsonEncode(times.map((id, at) => MapEntry(id, at.encode()))),
    );
  }

  /// Retrieves the set of household IDs marked completed locally that are pending server push.
  Future<Set<String>> getPendingFinishedHouseholdIds() async {
    final raw = await getMeta(pendingFinishedHouseholdsMetaKey);
    if (raw == null || raw.trim().isEmpty) return <String>{};
    try {
      final list = jsonDecode(raw) as List<dynamic>;
      return list.map((e) => e.toString()).toSet();
    } catch (_) {
      return <String>{};
    }
  }

  /// Adds a household ID to the pending finished set.
  Future<void> addPendingFinishedHouseholdId(String householdId) async {
    final times = await getPendingFinishTimes();
    await saveClockAnchor();
    times[householdId] = TapStamp.now();
    await _savePendingFinishTimes(times);
    final current = await getPendingFinishedHouseholdIds();
    current.add(householdId);
    await setMeta(
      pendingFinishedHouseholdsMetaKey,
      jsonEncode(current.toList()),
    );
  }

  /// Removes household IDs from the pending finished set (e.g. after acknowledged by server).
  Future<void> removePendingFinishedHouseholdIds(Iterable<String> ids) async {
    final times = await getPendingFinishTimes();
    for (final id in ids) {
      times.remove(id);
    }
    await _savePendingFinishTimes(times);
    final current = await getPendingFinishedHouseholdIds();
    current.removeAll(ids);
    await setMeta(
      pendingFinishedHouseholdsMetaKey,
      jsonEncode(current.toList()),
    );
  }

  static const String pendingReopenedHouseholdsMetaKey =
      'pending_reopened_household_ids';

  /// Reopens the server has not accepted yet: household ID to when it was tapped.
  Future<Map<String, TapStamp>> getPendingReopenTimes() async {
    final raw = await getMeta(pendingReopenedHouseholdsMetaKey);
    if (raw == null || raw.trim().isEmpty) return <String, TapStamp>{};
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      return map.map((id, at) => MapEntry(id, TapStamp.parse(at as String)));
    } catch (_) {
      return <String, TapStamp>{};
    }
  }

  Future<Set<String>> getPendingReopenedHouseholdIds() async =>
      (await getPendingReopenTimes()).keys.toSet();

  Future<void> _savePendingReopenTimes(Map<String, TapStamp> times) async {
    await setMeta(
      pendingReopenedHouseholdsMetaKey,
      jsonEncode(times.map((id, at) => MapEntry(id, at.encode()))),
    );
  }

  Future<void> addPendingReopenedHouseholdId(String householdId) async {
    final current = await getPendingReopenTimes();
    await saveClockAnchor();
    current[householdId] = TapStamp.now();
    await _savePendingReopenTimes(current);
  }

  Future<void> removePendingReopenedHouseholdIds(Iterable<String> ids) async {
    final current = await getPendingReopenTimes();
    for (final id in ids) {
      current.remove(id);
    }
    await _savePendingReopenTimes(current);
  }

  /// Marks a household completed locally and queues it for sync push.
  Future<void> markHouseholdCompletedLocally(String householdId) async {
    await removePendingReopenedHouseholdIds([householdId]);
    // Queue first, so a download running now cannot undo the finish.
    await addPendingFinishedHouseholdId(householdId);
    await updateHouseholdStatus(householdId, 'completed');
  }

  /// Reverts a locally completed household back to in_progress if server rejects/forbids it.
  Future<void> revertHouseholdFinish(String householdId) async {
    await updateHouseholdStatus(householdId, 'in_progress');
    await removePendingFinishedHouseholdIds([householdId]);
  }

  /// Reopens a completed household locally and queues it for the server.
  Future<void> reopenHouseholdLocally(String householdId) async {
    await addPendingReopenedHouseholdId(householdId);
    await revertHouseholdFinish(householdId);
  }

  // --- CLIENTS (SURVEYS) CRUD ---

  /// Atomically saves a client survey (Invariant 1).
  Future<void> saveClient({
    required Client client,
    SyncStatus status = SyncStatus.pending,
    int baseVersion = 0,
    String? consentVersion,
  }) async {
    final now = DateTime.now().toUtc().toIso8601String();
    final futureHopesJson = jsonEncode(client.futureHopes);

    await _executor.runInsert(
      '''
      INSERT INTO clients (
        id, household_id, name, age, gender, address, phone_raw, phone_e164, whatsapp_raw, whatsapp_e164,
        highest_education, highest_vocational, interested_vocational_stream, interested_job,
        is_epf, is_etf, is_aswesuma, is_samurdhi, has_special_needs, future_hopes,
        info_provided_by, info_provided_by_other, consent_given, consent_at, consent_version,
        sync_status, local_revision, base_version, retry_count, last_error_code, client_updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        age = excluded.age,
        gender = excluded.gender,
        address = excluded.address,
        phone_raw = excluded.phone_raw,
        phone_e164 = excluded.phone_e164,
        whatsapp_raw = excluded.whatsapp_raw,
        whatsapp_e164 = excluded.whatsapp_e164,
        highest_education = excluded.highest_education,
        highest_vocational = excluded.highest_vocational,
        interested_vocational_stream = excluded.interested_vocational_stream,
        interested_job = excluded.interested_job,
        is_epf = excluded.is_epf,
        is_etf = excluded.is_etf,
        is_aswesuma = excluded.is_aswesuma,
        is_samurdhi = excluded.is_samurdhi,
        has_special_needs = excluded.has_special_needs,
        future_hopes = excluded.future_hopes,
        info_provided_by = excluded.info_provided_by,
        info_provided_by_other = excluded.info_provided_by_other,
        consent_given = excluded.consent_given,
        consent_at = excluded.consent_at,
        consent_version = excluded.consent_version,
        sync_status = excluded.sync_status,
        -- Local edits pass 0: keep the server version this edit is based on.
        base_version = CASE WHEN excluded.base_version > 0 THEN excluded.base_version ELSE clients.base_version END,
        retry_count = 0,
        last_error_code = NULL,
        local_revision = clients.local_revision + 1,
        client_updated_at = excluded.client_updated_at
    ''',
      [
        client.id,
        client.householdId,
        client.name,
        client.age,
        client.gender,
        client.address,
        client.phoneRaw,
        client.phoneE164,
        client.whatsappRaw,
        client.whatsappE164,
        client.highestEducation,
        client.highestVocational,
        client.interestedVocationalStream,
        client.interestedJob,
        client.isEpf ? 1 : 0,
        client.isEtf ? 1 : 0,
        client.isAswesuma ? 1 : 0,
        client.isSamurdhi ? 1 : 0,
        client.hasSpecialNeeds ? 1 : 0,
        futureHopesJson,
        client.infoProvidedBy,
        client.infoProvidedByOther,
        client.consentGiven ? 1 : 0,
        client.consentAt?.toIso8601String() ?? now,
        client.consentGiven ? (consentVersion ?? 'consent.v1') : '',
        status.name,
        1,
        baseVersion,
        0,
        null,
        now,
        now,
      ],
    );

    // Update household status to in_progress or completed
    // Never downgrade a finished house just because one of its clients was saved.
    await _executor.runUpdate(
      "UPDATE households SET status = 'in_progress', updated_at = ? WHERE id = ? AND status != 'completed'",
      [now, client.householdId],
    );
  }

  Future<List<Map<String, dynamic>>> getClientsForHousehold(
    String householdId,
  ) async {
    return await _executor.runSelect(
      'SELECT * FROM clients WHERE household_id = ? ORDER BY created_at ASC',
      [householdId],
    );
  }

  Future<List<Map<String, dynamic>>> getAllClients({SyncStatus? status}) async {
    if (status != null) {
      return await _executor.runSelect(
        'SELECT * FROM clients WHERE sync_status = ? ORDER BY client_updated_at DESC',
        [status.name],
      );
    }
    return await _executor.runSelect(
      'SELECT * FROM clients ORDER BY client_updated_at DESC',
      [],
    );
  }

  Future<List<Map<String, dynamic>>> getAllClientsWithHouseInfo({
    SyncStatus? status,
  }) async {
    final statusClause = status != null ? 'WHERE c.sync_status = ?' : '';
    final args = status != null ? [status.name] : <dynamic>[];
    return await _executor.runSelect(
      'SELECT c.*, h.house_no AS house_no, h.house_leader_name AS house_leader_name '
      'FROM clients c '
      'LEFT JOIN households h ON c.household_id = h.id '
      '$statusClause '
      'ORDER BY c.client_updated_at DESC',
      args,
    );
  }

  Future<Map<String, dynamic>?> getClientById(String id) async {
    final rows = await _executor.runSelect(
      'SELECT * FROM clients WHERE id = ?',
      [id],
    );
    return rows.isEmpty ? null : rows.first;
  }

  /// Updates client sync status with Revision Guard (Build Plan §8.2 #2).
  /// If expectedLocalRevision is provided, the status is updated ONLY if
  /// the record in the local database is still at that exact revision.
  /// Returns true if updated, false if revision mismatch (agent edited while in flight).
  Future<void> setClientBaseVersion(String id, int version) async {
    await _executor.runUpdate(
      'UPDATE clients SET base_version = ? WHERE id = ?',
      [version, id],
    );
  }

  Future<bool> updateClientSyncStatus(
    String id, {
    required SyncStatus status,
    int? baseVersion,
    String? errorCode,
    int? expectedLocalRevision,
    int maxRetries = 5,
  }) async {
    final args = <dynamic>[];
    String setClause;

    if (status == SyncStatus.failed) {
      setClause =
          'sync_status = CASE WHEN retry_count + 1 >= ? THEN ? ELSE ? END, retry_count = retry_count + 1';
      args.addAll([
        maxRetries,
        SyncStatus.rejected.name,
        SyncStatus.failed.name,
      ]);
    } else {
      setClause = 'sync_status = ?';
      args.add(status.name);
      if (status == SyncStatus.synced) {
        setClause += ', retry_count = 0';
      }
    }

    if (baseVersion != null) {
      setClause += ', base_version = ?';
      args.add(baseVersion);
    }
    if (errorCode != null) {
      setClause += ', last_error_code = ?';
      args.add(errorCode);
    } else if (status == SyncStatus.synced) {
      setClause += ', last_error_code = NULL';
    }

    args.add(id);
    var whereClause = 'WHERE id = ?';
    if (expectedLocalRevision != null) {
      whereClause += ' AND local_revision = ?';
      args.add(expectedLocalRevision);
    }

    final count = await _executor.runUpdate(
      'UPDATE clients SET $setClause $whereClause',
      args,
    );
    return count > 0;
  }

  /// Updates client fields in local SQLite database (Decision C2 / C13).
  Future<void> updateClientFields(
    String id, {
    String? name,
    int? age,
    String? gender,
    String? address,
    String? phoneRaw,
    String? phoneE164,
    String? whatsappRaw,
    String? whatsappE164,
    String? highestEducation,
    String? highestVocational,
    String? interestedVocationalStream,
    String? interestedJob,
    List<String>? futureHopes,
    bool? isEpf,
    bool? isEtf,
    bool? hasSpecialNeeds,
    bool? isSamurdhi,
    bool? isAswesuma,
    String? infoProvidedBy,
    String? infoProvidedByOther,
  }) async {
    final sets = <String>[];
    final args = <dynamic>[];

    if (name != null) {
      sets.add('name = ?');
      args.add(name);
    }
    if (age != null) {
      sets.add('age = ?');
      args.add(age);
    }
    if (gender != null) {
      sets.add('gender = ?');
      args.add(gender);
    }
    if (address != null) {
      sets.add('address = ?');
      args.add(address.isEmpty ? null : address);
    }
    if (phoneRaw != null) {
      sets.add('phone_raw = ?');
      args.add(phoneRaw.isEmpty ? null : phoneRaw);
      if (phoneRaw.isEmpty) sets.add('phone_e164 = NULL');
    }
    if (phoneE164 != null) {
      sets.add('phone_e164 = ?');
      args.add(phoneE164);
    }
    if (whatsappRaw != null) {
      sets.add('whatsapp_raw = ?');
      args.add(whatsappRaw.isEmpty ? null : whatsappRaw);
      if (whatsappRaw.isEmpty) sets.add('whatsapp_e164 = NULL');
    }
    if (whatsappE164 != null) {
      sets.add('whatsapp_e164 = ?');
      args.add(whatsappE164);
    }
    if (highestEducation != null) {
      sets.add('highest_education = ?');
      args.add(highestEducation.isEmpty ? null : highestEducation);
    }
    if (highestVocational != null) {
      sets.add('highest_vocational = ?');
      args.add(highestVocational.isEmpty ? null : highestVocational);
    }
    if (interestedVocationalStream != null) {
      sets.add('interested_vocational_stream = ?');
      args.add(
        interestedVocationalStream.isEmpty ? null : interestedVocationalStream,
      );
    }
    if (interestedJob != null) {
      sets.add('interested_job = ?');
      args.add(interestedJob.isEmpty ? null : interestedJob);
    }
    if (futureHopes != null) {
      sets.add('future_hopes = ?');
      args.add(jsonEncode(futureHopes));
    }
    if (isEpf != null) {
      sets.add('is_epf = ?');
      args.add(isEpf ? 1 : 0);
    }
    if (isEtf != null) {
      sets.add('is_etf = ?');
      args.add(isEtf ? 1 : 0);
    }
    if (hasSpecialNeeds != null) {
      sets.add('has_special_needs = ?');
      args.add(hasSpecialNeeds ? 1 : 0);
    }
    if (isSamurdhi != null) {
      sets.add('is_samurdhi = ?');
      args.add(isSamurdhi ? 1 : 0);
    }
    if (isAswesuma != null) {
      sets.add('is_aswesuma = ?');
      args.add(isAswesuma ? 1 : 0);
    }
    if (infoProvidedBy != null) {
      sets.add('info_provided_by = ?');
      args.add(infoProvidedBy);
    }
    if (infoProvidedByOther != null) {
      sets.add('info_provided_by_other = ?');
      args.add(infoProvidedByOther.isEmpty ? null : infoProvidedByOther);
    }

    if (sets.isEmpty) return;

    sets.add('client_updated_at = ?');
    args.add(DateTime.now().toUtc().toIso8601String());

    args.add(id);
    await _executor.runUpdate(
      'UPDATE clients SET ${sets.join(', ')} WHERE id = ?',
      args,
    );
  }

  static Completer<void>? _activeLockCompleter;

  /// Retrieves up to limit pending or failed client records for batch sync processing (§8.3 & §8.5).
  /// Records holding local work the server has not accepted yet.
  Future<Set<String>> getUnsyncedClientIds() async {
    final rows = await _executor.runSelect(
      "SELECT id FROM clients WHERE sync_status != 'synced';",
      [],
    );
    return rows.map((r) => r['id'] as String).toSet();
  }

  /// Houses with records that have never reached the server. Finishing one of
  /// these waits, so it is not marked finished with its records missing.
  Future<Set<String>> getHouseholdIdsAwaitingRecords() async {
    final rows = await _executor.runSelect(
      'SELECT DISTINCT household_id FROM clients '
      'WHERE (sync_status IN (?, ?) OR (sync_status = ? AND base_version = 0)) '
      "AND COALESCE(last_error_code, '') NOT IN ('HOUSE_DELETED', 'HOUSE_UNASSIGNED');",
      [
        SyncStatus.pending.name,
        SyncStatus.failed.name,
        SyncStatus.rejected.name,
      ],
    );
    return rows.map((r) => r['household_id'] as String).toSet();
  }

  Future<List<Map<String, dynamic>>> getPendingClientsBatch({
    int limit = 50,
  }) async {
    return await _executor.runSelect(
      'SELECT * FROM clients WHERE sync_status IN (?, ?) ORDER BY created_at ASC LIMIT ?',
      [SyncStatus.pending.name, SyncStatus.failed.name, limit],
    );
  }

  /// Marks a batch of clients as failed due to a network or transient error,
  /// incrementing retry_count and setting last_error_code (§8.2 #5).
  /// Never rejects: a weak connection or a server outage must not stop a good
  /// record from syncing.
  Future<void> markClientsFailed(List<String> ids, {String? errorCode}) async {
    if (ids.isEmpty) return;
    for (final id in ids) {
      await _executor.runUpdate(
        '''
        UPDATE clients
        SET sync_status = ?,
            retry_count = retry_count + 1,
            last_error_code = ?
        WHERE id = ?
        ''',
        [SyncStatus.failed.name, errorCode ?? 'NETWORK_ERROR', id],
      );
    }
  }

  /// Keeps clients in pending status with an app update warning (for systemic 4xx errors).
  /// Does not increment retry_count to prevent false rejection.
  Future<void> keepClientsPending(
    List<String> ids, {
    String message = 'Please update the app.',
  }) async {
    if (ids.isEmpty) return;
    for (final id in ids) {
      await _executor.runUpdate(
        'UPDATE clients SET sync_status = ?, last_error_code = ? WHERE id = ?',
        [SyncStatus.pending.name, message, id],
      );
    }
  }

  /// Single-flight lock per Build Plan §8.2 #3.
  /// Prevents foreground sync and background workers from colliding.
  /// Atomic across Dart async event loops and SQLite database connections.
  Future<bool> acquireSyncLock({
    Duration timeout = const Duration(minutes: 5),
  }) async {
    while (_activeLockCompleter != null) {
      await _activeLockCompleter!.future;
    }
    final completer = Completer<void>();
    _activeLockCompleter = completer;

    try {
      final now = DateTime.now().toUtc();
      final nowIso = now.toIso8601String();
      final newExpiry = now.add(timeout).toIso8601String();

      // Ensure sync_lock row exists in meta
      await _executor.runInsert(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('sync_lock', '');",
        [],
      );

      // Atomic SQLite conditional update:
      // Only updates if value is empty or expired (<= nowIso)
      final rowsUpdated = await _executor.runUpdate(
        '''
        UPDATE meta
        SET value = ?
        WHERE key = 'sync_lock'
          AND (value = '' OR value <= ?);
        ''',
        [newExpiry, nowIso],
      );

      return rowsUpdated > 0;
    } finally {
      _activeLockCompleter = null;
      completer.complete();
    }
  }

  /// Releases the single-flight sync lock.
  Future<void> releaseSyncLock() async {
    await _executor.runUpdate(
      "UPDATE meta SET value = '' WHERE key = 'sync_lock';",
      [],
    );
  }

  Future<bool> deleteDraftClient(String id) async {
    final deleted = await _executor.runDelete(
      'DELETE FROM clients WHERE id = ? AND sync_status = ?',
      [id, 'draft'],
    );
    return deleted > 0;
  }

  // --- LOOKUPS ---

  Future<void> saveLookups(List<LookupValueModel> lookups) async {
    for (final l in lookups) {
      await _executor.runInsert(
        '''
        INSERT INTO lookups (category, code, label_en, label_si, label_ta, sort, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(category, code) DO UPDATE SET
          label_en = excluded.label_en,
          label_si = excluded.label_si,
          label_ta = excluded.label_ta,
          sort = excluded.sort,
          is_active = excluded.is_active
      ''',
        [
          l.category,
          l.code,
          l.labelEn,
          l.labelSi,
          l.labelTa,
          l.sort,
          l.isActive ? 1 : 0,
        ],
      );
    }
  }

  Future<void> upsertLookups(List<LookupValueModel> lookups) =>
      saveLookups(lookups);

  Future<List<LookupValueModel>> getLookupsByCategory(String category) async {
    final rows = await _executor.runSelect(
      'SELECT * FROM lookups WHERE category = ? AND is_active = 1 ORDER BY sort ASC',
      [category],
    );
    if (rows.isEmpty) {
      return CanonicalLookups.byCategory(category);
    }
    return rows
        .map(
          (r) => LookupValueModel(
            category: r['category'] as String,
            code: r['code'] as String,
            labelEn: r['label_en'] as String,
            labelSi: r['label_si'] as String,
            labelTa: r['label_ta'] as String,
            sort: r['sort'] as int,
            isActive: (r['is_active'] as int) == 1,
          ),
        )
        .toList();
  }

  Future<List<LookupValueModel>> getLookups(String category) =>
      getLookupsByCategory(category);

  // --- META & PACE SETTINGS ---

  Future<void> setMeta(String key, String value) async {
    await _executor.runInsert(
      '''
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    ''',
      [key, value],
    );
  }

  Future<String?> getMeta(String key) async {
    final rows = await _executor.runSelect(
      'SELECT value FROM meta WHERE key = ?',
      [key],
    );
    return rows.isEmpty ? null : rows.first['value'] as String;
  }

  // --- USER SWITCH WIPE (Invariant 8.2 #7) ---
  Future<void> wipeAllData() async {
    await _executor.runCustom('DELETE FROM clients;');
    await _executor.runCustom('DELETE FROM record_locations;');
    await _executor.runCustom('DELETE FROM form_answers;');
    await _executor.runCustom('DELETE FROM client_extra;');
    await _executor.runCustom('DELETE FROM team_records;');
    await _executor.runCustom('DELETE FROM active_forms;');
    await _executor.runCustom('DELETE FROM household_visits;');
    await _executor.runCustom('DELETE FROM households;');
    await _executor.runCustom('DELETE FROM meta;');
  }

  Future<void> close() async {
    await _executor.close();
  }
}

class _AppDatabaseUser extends QueryExecutorUser {
  final int _targetVersion;

  _AppDatabaseUser({int targetVersion = 2}) : _targetVersion = targetVersion;

  @override
  int get schemaVersion => _targetVersion;

  @override
  Future<void> beforeOpen(
    QueryExecutor executor,
    OpeningDetails details,
  ) async {}
}
