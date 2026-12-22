import type { Database } from 'bun:sqlite';

interface Migration {
	version: number;
	name: string;
	up(database: Database): void;
}

export class DatabaseMigrationError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'DatabaseMigrationError';
	}
}

const migrations: readonly Migration[] = [
	{
		version: 1,
		name: 'create_monitor_tables',
		up(database) {
			database.exec(`
				CREATE TABLE IF NOT EXISTS tournaments (
					id TEXT PRIMARY KEY,
					name TEXT NOT NULL,
					game TEXT NOT NULL,
					state TEXT NOT NULL,
					discovered_at TEXT NOT NULL,
					updated_at TEXT NOT NULL,
					notification_status TEXT NOT NULL CHECK (notification_status IN ('pending', 'sent', 'suppressed', 'skipped')),
					notified_at TEXT,
					url TEXT NOT NULL,
					payload_json TEXT NOT NULL
				);
				CREATE TABLE IF NOT EXISTS monitor_metadata (
					key TEXT PRIMARY KEY,
					value TEXT NOT NULL
				);
			`);
		},
	},
	{
		version: 2,
		name: 'add_discord_message_id',
		up(database) {
			const columns = database.query<{ name: string }, []>('PRAGMA table_info(tournaments)').all();
			if (!columns.some((column) => column.name === 'discord_message_id')) {
				database.exec('ALTER TABLE tournaments ADD COLUMN discord_message_id TEXT');
			}
		},
	},
	{
		version: 3,
		name: 'add_tournament_query_indexes',
		up(database) {
			database.exec(`
				CREATE INDEX IF NOT EXISTS idx_tournaments_status_discovered
					ON tournaments(notification_status, discovered_at);
				CREATE INDEX IF NOT EXISTS idx_tournaments_discovered
					ON tournaments(discovered_at);
			`);
		},
	},
];

export const CURRENT_SCHEMA_VERSION = migrations.at(-1)?.version ?? 0;

interface MigrationHistoryRow {
	version: number;
	name: string;
}

function getUserVersion(database: Database): number {
	const result = database.query<{ user_version: number }, []>('PRAGMA user_version').get();
	if (!result || !Number.isInteger(result.user_version) || result.user_version < 0) {
		throw new DatabaseMigrationError('SQLite returned an invalid schema version.');
	}
	return result.user_version;
}

function validateMigrationHistory(database: Database, version: number): void {
	const history = database.query<MigrationHistoryRow, []>('SELECT version, name FROM schema_migrations ORDER BY version').all();
	if (history.length !== version) {
		throw new DatabaseMigrationError('SQLite migration history does not match the recorded schema version.');
	}
	for (const [index, row] of history.entries()) {
		const expected = migrations[index];
		if (!expected || row.version !== expected.version || row.name !== expected.name) {
			throw new DatabaseMigrationError('SQLite migration history is inconsistent.');
		}
	}
}

export function validateCurrentSchema(database: Database): void {
	const version = validateSupportedSchema(database);
	if (version !== CURRENT_SCHEMA_VERSION) {
		throw new DatabaseMigrationError(`SQLite schema version ${version} does not match supported version ${CURRENT_SCHEMA_VERSION}.`);
	}
}

function tableExists(database: Database, tableName: string): boolean {
	return Boolean(database.query<{ name: string }, [string]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName));
}

function validateLegacyTables(database: Database, version: number): void {
	const tournamentColumns = database
		.query<{ name: string }, []>('PRAGMA table_info(tournaments)')
		.all()
		.map((column) => column.name);
	const requiredColumns = ['id', 'name', 'game', 'state', 'discovered_at', 'updated_at', 'notification_status', 'notified_at', 'url', 'payload_json'];
	if (version >= 2) {
		requiredColumns.push('discord_message_id');
	}
	if (!requiredColumns.every((column) => tournamentColumns.includes(column)) || !tableExists(database, 'monitor_metadata')) {
		throw new DatabaseMigrationError(`SQLite schema version ${version} has an incompatible tournament schema.`);
	}
}

export function validateSupportedSchema(database: Database): number {
	const version = getUserVersion(database);
	if (version > CURRENT_SCHEMA_VERSION) {
		throw new DatabaseMigrationError(`SQLite schema version ${version} is newer than supported version ${CURRENT_SCHEMA_VERSION}.`);
	}
	if (version === 0 && !tableExists(database, 'schema_migrations')) {
		validateLegacyTables(database, version);
		return version;
	}
	validateMigrationHistory(database, version);
	validateLegacyTables(database, version);
	return version;
}

export function migrateDatabase(database: Database): void {
	database.exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			applied_at TEXT NOT NULL
		);
	`);

	const initialVersion = getUserVersion(database);
	if (initialVersion > CURRENT_SCHEMA_VERSION) {
		throw new DatabaseMigrationError(`SQLite schema version ${initialVersion} is newer than supported version ${CURRENT_SCHEMA_VERSION}.`);
	}
	validateMigrationHistory(database, initialVersion);

	for (const migration of migrations) {
		const applyMigration = database.transaction(() => {
			const currentVersion = getUserVersion(database);
			if (currentVersion >= migration.version) {
				return;
			}
			if (currentVersion !== migration.version - 1) {
				throw new DatabaseMigrationError(`Cannot apply SQLite migration ${migration.version} after schema version ${currentVersion}.`);
			}

			migration.up(database);
			database
				.query('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
				.run(migration.version, migration.name, new Date().toISOString());
			database.exec(`PRAGMA user_version = ${migration.version}`);
		});
		try {
			applyMigration.immediate();
		} catch (error) {
			if (error instanceof DatabaseMigrationError) {
				throw error;
			}
			throw new DatabaseMigrationError(`SQLite migration ${migration.version} (${migration.name}) failed.`, {
				cause: error,
			});
		}
	}

	validateCurrentSchema(database);
}
