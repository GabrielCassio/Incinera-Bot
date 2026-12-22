import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from './migrations';
import { TournamentRepository } from './tournament-repository';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';

const temporaryDirectories: string[] = [];
const legacyTournament: ChallengermodeTournament = {
	id: 'legacy-tournament',
	name: 'Legacy tournament',
	description: 'Preserved during schema migration.',
	state: 'OPEN',
	game: 'Test Game',
	scheduledStartAt: null,
	confirmationWindowOpenAt: null,
	startedAt: null,
	endedAt: null,
	availableSlotCount: 4,
	confirmedLineupCount: 1,
	signupUserCount: 2,
	url: 'https://example.test/tournament',
	spaceIds: ['space-1'],
};

function createTemporaryDirectory(): string {
	const directory = mkdtempSync(join(tmpdir(), 'acadarena-migrations-'));
	temporaryDirectories.push(directory);
	return directory;
}

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

describe('SQLite schema migrations', () => {
	it('records each applied migration and keeps the schema version in sync', () => {
		const path = join(createTemporaryDirectory(), 'monitor.sqlite');
		const repository = new TournamentRepository(path);
		repository.close();
		const reopened = new TournamentRepository(path);
		reopened.close();

		const database = new Database(path, { readonly: true });
		try {
			expect(database.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version).toBe(CURRENT_SCHEMA_VERSION);
			expect(database.query<{ version: number; name: string }, []>('SELECT version, name FROM schema_migrations ORDER BY version').all()).toEqual([
				{ version: 1, name: 'create_monitor_tables' },
				{ version: 2, name: 'add_discord_message_id' },
				{ version: 3, name: 'add_tournament_query_indexes' },
			]);
		} finally {
			database.close();
		}
	});

	it('upgrades a version-one database without losing tournament rows', () => {
		const path = join(createTemporaryDirectory(), 'legacy.sqlite');
		const legacy = new Database(path);
		legacy.exec(`
			CREATE TABLE tournaments (
				id TEXT PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, state TEXT NOT NULL,
				discovered_at TEXT NOT NULL, updated_at TEXT NOT NULL, notification_status TEXT NOT NULL,
				notified_at TEXT, url TEXT NOT NULL, payload_json TEXT NOT NULL
			);
			CREATE TABLE monitor_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			CREATE TABLE schema_migrations (
				version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
			);
		`);
		legacy
			.query(
				`INSERT INTO tournaments
					(id, name, game, state, discovered_at, updated_at, notification_status, notified_at, url, payload_json)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				legacyTournament.id,
				legacyTournament.name,
				legacyTournament.game,
				legacyTournament.state,
				'2030-01-01T00:00:00.000Z',
				'2030-01-01T00:00:00.000Z',
				'pending',
				null,
				legacyTournament.url,
				JSON.stringify(legacyTournament),
			);
		legacy.query('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(1, 'create_monitor_tables', '2030-01-01T00:00:00.000Z');
		legacy.exec('PRAGMA user_version = 1');
		legacy.close();

		const repository = new TournamentRepository(path);
		try {
			expect(repository.stats()).toEqual({ identified: 1, sent: 0, pending: 1 });
			expect(repository.recent()[0]?.id).toBe('legacy-tournament');
			const database = new Database(path, { readonly: true });
			try {
				expect(database.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version).toBe(CURRENT_SCHEMA_VERSION);
			} finally {
				database.close();
			}
		} finally {
			repository.close();
		}
	});

	it('rolls back a failed migration without advancing its version or history', () => {
		const path = join(createTemporaryDirectory(), 'broken-legacy.sqlite');
		const legacy = new Database(path);
		legacy.exec(`
			CREATE TABLE tournaments (
				id TEXT PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, state TEXT NOT NULL,
				discovered_at TEXT NOT NULL, updated_at TEXT NOT NULL, notification_status TEXT NOT NULL,
				notified_at TEXT, url TEXT NOT NULL, payload_json TEXT NOT NULL
			);
			CREATE TABLE monitor_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			CREATE VIEW idx_tournaments_status_discovered AS SELECT 1 AS value;
		`);
		legacy.close();

		expect(() => new TournamentRepository(path)).toThrow('SQLite migration 3 (add_tournament_query_indexes) failed.');

		const database = new Database(path, { readonly: true });
		try {
			expect(database.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version).toBe(2);
			expect(database.query<{ version: number }, []>('SELECT version FROM schema_migrations ORDER BY version').all()).toEqual([
				{ version: 1 },
				{ version: 2 },
			]);
		} finally {
			database.close();
		}
	});

	it('refuses to open a database created by a newer application version', () => {
		const path = join(createTemporaryDirectory(), 'future.sqlite');
		const database = new Database(path);
		database.exec('PRAGMA user_version = 99');
		database.close();

		expect(() => new TournamentRepository(path)).toThrow('newer than supported version');
	});
});
