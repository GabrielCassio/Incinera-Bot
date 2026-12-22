import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabaseBackup, restoreDatabaseBackup } from './backup';
import { TournamentRepository } from './tournament-repository';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';

const temporaryDirectories: string[] = [];

const tournament: ChallengermodeTournament = {
	id: 'backup-tournament',
	name: 'Backup fixture',
	description: 'Non-production SQLite backup test data.',
	state: 'OPEN',
	game: 'Test Game',
	scheduledStartAt: null,
	confirmationWindowOpenAt: null,
	startedAt: null,
	endedAt: null,
	availableSlotCount: 8,
	confirmedLineupCount: 2,
	signupUserCount: 3,
	url: 'https://example.test/tournament',
	spaceIds: ['space-1'],
};

function createTemporaryDirectory(): string {
	const directory = mkdtempSync(join(tmpdir(), 'acadarena-backup-'));
	temporaryDirectories.push(directory);
	return directory;
}

function integrity(database: Database): void {
	expect(database.query<{ integrity_check: string }, []>('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
}

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

describe('SQLite backups and restore', () => {
	it('backs up, survives loss of the source file, and restores the data into an isolated path', async () => {
		const directory = createTemporaryDirectory();
		const sourcePath = join(directory, 'source.sqlite');
		const backupPath = join(directory, 'backups', 'monitor-backup.sqlite');
		const restoredPath = join(directory, 'restored', 'monitor.sqlite');
		const repository = new TournamentRepository(sourcePath);
		repository.record(tournament, { baseline: false, eligible: true });
		repository.markInitialized();
		repository.close();

		const backup = await createDatabaseBackup(sourcePath, backupPath);
		expect(backup.path).toBe(backupPath);
		expect(backup.sizeBytes).toBeGreaterThan(0);
		expect(statSync(backupPath).mode & 0o777).toBe(0o600);
		rmSync(sourcePath);

		const restored = await restoreDatabaseBackup(backupPath, restoredPath);
		expect(restored.path).toBe(restoredPath);
		const recovered = new TournamentRepository(restoredPath);
		try {
			expect(recovered.stats()).toEqual({ identified: 1, sent: 0, pending: 1 });
			expect(recovered.listPending()[0]?.tournament).toEqual(tournament);
			expect(recovered.isInitialized()).toBe(true);
		} finally {
			recovered.close();
		}

		const restoredDatabase = new Database(restoredPath, { readonly: true });
		try {
			integrity(restoredDatabase);
		} finally {
			restoredDatabase.close();
		}
	});

	it('creates a consistent backup while a separate WAL writer continues committing', async () => {
		const directory = createTemporaryDirectory();
		const sourcePath = join(directory, 'source.sqlite');
		const backupPath = join(directory, 'backups', 'concurrent.sqlite');
		const repository = new TournamentRepository(sourcePath);
		repository.close();
		const setup = new Database(sourcePath);
		setup.exec('CREATE TABLE write_probe (value INTEGER NOT NULL);');
		setup.close();

		const writerScript = `
			import { Database } from "bun:sqlite";
			const database = new Database(${JSON.stringify(sourcePath)});
			database.exec("PRAGMA journal_mode = WAL");
			database.query("INSERT INTO write_probe (value) VALUES (?)").run(-1);
			let value = 0;
			const timer = setInterval(() => {
				database.query("INSERT INTO write_probe (value) VALUES (?)").run(value++);
				if (value === 1) console.log("writer-active");
			}, 2);
			console.log("writer-ready");
			process.stdin.on("data", () => {
				clearInterval(timer);
				database.close();
				process.exit(0);
			});
		`;
		const writer = Bun.spawn([process.execPath, '-e', writerScript], {
			stdin: 'pipe',
			stdout: 'pipe',
			stderr: 'pipe',
		});
		try {
			const reader = writer.stdout.getReader();
			let output = '';
			while (!output.includes('writer-active')) {
				const chunk = await reader.read();
				expect(chunk.done).toBe(false);
				output += new TextDecoder().decode(chunk.value);
			}
			expect(output).toContain('writer-ready');

			const backup = await createDatabaseBackup(sourcePath, backupPath);
			writer.stdin.write('stop');
			expect(await writer.exited).toBe(0);

			const snapshot = new Database(backup.path, { readonly: true });
			try {
				integrity(snapshot);
				const copiedRows = snapshot.query<{ count: number }, []>('SELECT COUNT(*) AS count FROM write_probe').get()?.count ?? 0;
				expect(copiedRows).toBeGreaterThan(0);
			} finally {
				snapshot.close();
			}
		} finally {
			if (writer.exitCode === null) {
				writer.stdin.write('stop');
				await writer.exited;
			}
		}
	});

	it('backs up an unversioned legacy database so it can be restored before migration', async () => {
		const directory = createTemporaryDirectory();
		const legacyPath = join(directory, 'legacy.sqlite');
		const backupPath = join(directory, 'backups', 'legacy.sqlite');
		const restoredPath = join(directory, 'restored', 'legacy.sqlite');
		const legacy = new Database(legacyPath);
		legacy.exec(`
			CREATE TABLE tournaments (
				id TEXT PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, state TEXT NOT NULL,
				discovered_at TEXT NOT NULL, updated_at TEXT NOT NULL, notification_status TEXT NOT NULL,
				notified_at TEXT, url TEXT NOT NULL, payload_json TEXT NOT NULL
			);
			CREATE TABLE monitor_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
		`);
		legacy.close();

		expect((await createDatabaseBackup(legacyPath, backupPath)).schemaVersion).toBe(0);
		expect((await restoreDatabaseBackup(backupPath, restoredPath)).schemaVersion).toBe(0);

		const upgraded = new TournamentRepository(restoredPath);
		try {
			expect(upgraded.stats()).toEqual({ identified: 0, sent: 0, pending: 0 });
		} finally {
			upgraded.close();
		}
	});

	it('rejects a corrupt backup and does not create a restore target', async () => {
		const directory = createTemporaryDirectory();
		const corruptBackup = join(directory, 'corrupt.sqlite');
		const restorePath = join(directory, 'restored', 'monitor.sqlite');
		writeFileSync(corruptBackup, 'not a SQLite database');

		await expect(restoreDatabaseBackup(corruptBackup, restorePath)).rejects.toThrow();
		expect(await Bun.file(restorePath).exists()).toBe(false);
	});

	it('refuses to overwrite a database and rejects an insecure backup directory', async () => {
		const directory = createTemporaryDirectory();
		const sourcePath = join(directory, 'source.sqlite');
		const backupPath = join(directory, 'backup.sqlite');
		const repository = new TournamentRepository(sourcePath);
		repository.close();
		writeFileSync(backupPath, 'do not overwrite');

		await expect(createDatabaseBackup(sourcePath, backupPath)).rejects.toThrow('already exists');
		const insecureDirectory = join(directory, 'insecure');
		mkdirSync(insecureDirectory);
		chmodSync(insecureDirectory, 0o755);
		await expect(createDatabaseBackup(sourcePath, join(insecureDirectory, 'backup.sqlite'))).rejects.toThrow('mode 0700');
	});
});
