import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { TournamentRepository } from './tournament-repository';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';

const tournament: ChallengermodeTournament = {
	id: 'tournament-1',
	name: 'Test-only tournament',
	description: 'Synthetic fixture for persistence tests.',
	state: 'OPEN',
	game: 'Test Game',
	scheduledStartAt: null,
	confirmationWindowOpenAt: null,
	startedAt: null,
	endedAt: null,
	availableSlotCount: 12,
	confirmedLineupCount: 2,
	signupUserCount: 4,
	url: 'https://example.test/tournament',
	spaceIds: ['space-1'],
};

describe('TournamentRepository', () => {
	it('deduplicates tournament IDs and recovers pending notifications', () => {
		const repository = new TournamentRepository(':memory:');

		expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(true);
		expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(false);
		expect(repository.stats()).toEqual({ identified: 1, sent: 0, pending: 1 });
		expect(repository.listPending()[0]?.tournament).toEqual(tournament);

		repository.markSent(tournament.id, 'discord-message-1');
		expect(repository.stats()).toEqual({ identified: 1, sent: 1, pending: 0 });
		expect(repository.listPending()).toEqual([]);
		expect(repository.recent()[0]?.discordMessageId).toBe('discord-message-1');
		repository.close();
	});

	it('records baseline tournaments without marking them for notification', () => {
		const repository = new TournamentRepository(':memory:');

		expect(repository.record(tournament, { baseline: true, eligible: true })).toBe(false);
		expect(repository.stats()).toEqual({ identified: 1, sent: 0, pending: 0 });
		expect(repository.recent()[0]?.notificationStatus).toBe('suppressed');
		repository.close();
	});

	it('queues an existing tournament when it becomes open with available slots', () => {
		const repository = new TournamentRepository(':memory:');
		const fullTournament = { ...tournament, availableSlotCount: 0 };

		expect(repository.record(fullTournament, { baseline: true, eligible: false })).toBe(false);
		expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(true);
		expect(repository.stats().pending).toBe(1);
		repository.close();
	});

	it('cancels a pending item when it becomes ineligible and requeues it if it later becomes eligible again', () => {
		const repository = new TournamentRepository(':memory:');

		expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(true);
		expect(repository.record({ ...tournament, state: 'RUNNING' }, { baseline: false, eligible: false })).toBe(false);
		expect(repository.listPending()).toHaveLength(0);
		expect(repository.recent()[0]?.notificationStatus).toBe('skipped');

		expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(true);
		expect(repository.listPending()).toHaveLength(1);
		repository.close();
	});

	it('applies a tournament batch and initialization marker atomically', () => {
		const repository = new TournamentRepository(':memory:');
		const invalidTournament = { ...tournament, id: 'tournament-invalid', name: null as unknown as string };

		expect(() =>
			repository.syncBatch(
				[
					{ tournament, eligible: true },
					{ tournament: invalidTournament, eligible: true },
				],
				'notify',
			),
		).toThrow();
		expect(repository.stats()).toEqual({ identified: 0, sent: 0, pending: 0 });
		expect(repository.isInitialized()).toBe(false);
		repository.close();
	});

	it('recovers pending notifications and initialization state after reopening the database', () => {
		const directory = mkdtempSync(join(tmpdir(), 'acadarena-monitor-'));
		const path = join(directory, 'monitor.sqlite');
		try {
			const first = new TournamentRepository(path);
			first.record(tournament, { baseline: false, eligible: true });
			first.markInitialized();
			first.close();

			const reopened = new TournamentRepository(path);
			expect(reopened.isInitialized()).toBe(true);
			expect(reopened.listPending()[0]?.tournament).toEqual(tournament);
			reopened.close();
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it('adds the Discord message ID column when opening a pre-existing database', () => {
		const directory = mkdtempSync(join(tmpdir(), 'acadarena-legacy-'));
		const path = join(directory, 'monitor.sqlite');
		try {
			const database = new Database(path);
			database.exec(`
				CREATE TABLE tournaments (
					id TEXT PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, state TEXT NOT NULL,
					discovered_at TEXT NOT NULL, updated_at TEXT NOT NULL, notification_status TEXT NOT NULL,
					notified_at TEXT, url TEXT NOT NULL, payload_json TEXT NOT NULL
				);
				CREATE TABLE monitor_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			`);
			database.close();

			const repository = new TournamentRepository(path);
			expect(repository.record(tournament, { baseline: false, eligible: true })).toBe(true);
			expect(repository.recent()[0]?.discordMessageId).toBeNull();
			repository.close();
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it('fails closed when the database file is corrupt', () => {
		const directory = mkdtempSync(join(tmpdir(), 'acadarena-corrupt-'));
		const path = join(directory, 'monitor.sqlite');
		try {
			writeFileSync(path, 'not a SQLite database');
			expect(() => new TournamentRepository(path)).toThrow('Unable to initialize SQLite database');
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});
});
