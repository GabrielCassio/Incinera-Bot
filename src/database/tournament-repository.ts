import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Database } from 'bun:sqlite';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';
import { DatabaseMigrationError, migrateDatabase } from './migrations';

export type NotificationStatus = 'pending' | 'sent' | 'suppressed' | 'skipped';

export interface StoredTournament {
	id: string;
	name: string;
	game: string;
	state: string;
	discoveredAt: string;
	updatedAt: string;
	notificationStatus: NotificationStatus;
	notifiedAt: string | null;
	discordMessageId: string | null;
	url: string;
	tournament: ChallengermodeTournament;
}

export interface TournamentStats {
	identified: number;
	sent: number;
	pending: number;
}

export interface TournamentSyncEntry {
	tournament: ChallengermodeTournament;
	eligible: boolean;
}

export interface TournamentSyncResult {
	baseline: boolean;
	newlyQueued: number;
	alreadyTracked: number;
	eligibleIds: string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isTournamentState(value: unknown): value is ChallengermodeTournament['state'] {
	return (
		value === 'UNKNOWN' ||
		value === 'UNLISTED' ||
		value === 'OPEN' ||
		value === 'STARTING' ||
		value === 'RUNNING' ||
		value === 'COMPLETED' ||
		value === 'CANCELLED'
	);
}

function isStoredTournament(value: unknown): value is ChallengermodeTournament {
	return (
		isObject(value) &&
		typeof value.id === 'string' &&
		typeof value.name === 'string' &&
		typeof value.description === 'string' &&
		isTournamentState(value.state) &&
		typeof value.game === 'string' &&
		(value.scheduledStartAt === null || typeof value.scheduledStartAt === 'string') &&
		(value.confirmationWindowOpenAt === null || typeof value.confirmationWindowOpenAt === 'string') &&
		(value.startedAt === null || typeof value.startedAt === 'string') &&
		(value.endedAt === null || typeof value.endedAt === 'string') &&
		typeof value.availableSlotCount === 'number' &&
		Number.isFinite(value.availableSlotCount) &&
		typeof value.confirmedLineupCount === 'number' &&
		Number.isFinite(value.confirmedLineupCount) &&
		typeof value.signupUserCount === 'number' &&
		Number.isFinite(value.signupUserCount) &&
		typeof value.url === 'string' &&
		Array.isArray(value.spaceIds) &&
		value.spaceIds.every((spaceId) => typeof spaceId === 'string')
	);
}

function parseTournament(payload: string): ChallengermodeTournament {
	try {
		const parsed: unknown = JSON.parse(payload);
		if (isStoredTournament(parsed)) {
			return parsed;
		}
	} catch {
		throw new Error('Stored Challengermode tournament payload is invalid.');
	}
	throw new Error('Stored Challengermode tournament payload is invalid.');
}

export class TournamentRepository {
	private readonly database: Database;

	constructor(path: string) {
		if (path !== ':memory:') {
			mkdirSync(dirname(path), { recursive: true });
		}
		this.database = new Database(path);
		try {
			this.database.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
			migrateDatabase(this.database);
			const integrity = this.database.query<{ quick_check: string }, []>('PRAGMA quick_check').get();
			if (integrity?.quick_check !== 'ok') {
				throw new Error('SQLite database integrity check failed.');
			}
		} catch (error) {
			this.database.close();
			if (error instanceof DatabaseMigrationError || (error instanceof Error && error.message === 'SQLite database integrity check failed.')) {
				throw error;
			}
			throw new Error('Unable to initialize SQLite database.', { cause: error });
		}
	}

	record(tournament: ChallengermodeTournament, options: { baseline: boolean; eligible: boolean }): boolean {
		return this.recordOne(tournament, options);
	}

	syncBatch(entries: readonly TournamentSyncEntry[], initialSyncMode: 'baseline' | 'notify'): TournamentSyncResult {
		return this.database.transaction((batch: readonly TournamentSyncEntry[]) => {
			const baseline = !this.isInitialized() && initialSyncMode === 'baseline';
			const eligibleIds: string[] = [];
			let newlyQueued = 0;
			for (const { tournament, eligible } of batch) {
				if (eligible) {
					eligibleIds.push(tournament.id);
				}
				if (this.recordOne(tournament, { baseline, eligible })) {
					newlyQueued++;
				}
			}
			this.markInitialized();
			return {
				baseline,
				newlyQueued,
				alreadyTracked: eligibleIds.length - newlyQueued,
				eligibleIds,
			};
		})(entries);
	}

	private recordOne(tournament: ChallengermodeTournament, options: { baseline: boolean; eligible: boolean }): boolean {
		const now = new Date().toISOString();
		const existing = this.database
			.query<{ notification_status: NotificationStatus; payload_json: string }, [string]>(
				'SELECT notification_status, payload_json FROM tournaments WHERE id = ?',
			)
			.get(tournament.id);

		if (!existing) {
			const notificationStatus: NotificationStatus = options.baseline
				? options.eligible
					? 'suppressed'
					: 'skipped'
				: options.eligible
					? 'pending'
					: 'skipped';
			this.database
				.query(
					`INSERT INTO tournaments
						(id, name, game, state, discovered_at, updated_at, notification_status, url, payload_json)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.run(
					tournament.id,
					tournament.name,
					tournament.game,
					tournament.state,
					now,
					now,
					notificationStatus,
					tournament.url,
					JSON.stringify(tournament),
				);
			return notificationStatus === 'pending';
		}

		const previousTournament = parseTournament(existing.payload_json);
		const wasEligible = previousTournament.state === 'OPEN' && previousTournament.availableSlotCount > 0;
		const shouldNotify = existing.notification_status !== 'sent' && existing.notification_status !== 'pending' && !wasEligible && options.eligible;
		const notificationStatus =
			existing.notification_status === 'sent'
				? existing.notification_status
				: existing.notification_status === 'pending'
					? options.eligible
						? 'pending'
						: 'skipped'
					: shouldNotify
						? 'pending'
						: existing.notification_status;

		this.database
			.query(
				`UPDATE tournaments
				 SET name = ?, game = ?, state = ?, updated_at = ?, notification_status = ?, url = ?,
					payload_json = ?
				 WHERE id = ?`,
			)
			.run(tournament.name, tournament.game, tournament.state, now, notificationStatus, tournament.url, JSON.stringify(tournament), tournament.id);
		return notificationStatus === 'pending' && existing.notification_status !== 'pending';
	}

	isInitialized(): boolean {
		return Boolean(this.database.query('SELECT value FROM monitor_metadata WHERE key = ?').get('initial_sync_complete'));
	}

	markInitialized(): void {
		this.database
			.query(
				`INSERT INTO monitor_metadata (key, value) VALUES (?, ?)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
			)
			.run('initial_sync_complete', 'true');
	}

	listPending(): StoredTournament[] {
		return this.database
			.query<Omit<StoredTournament, 'tournament'> & { payloadJson: string }, []>(
				`SELECT id, name, game, state, discovered_at AS discoveredAt,
					updated_at AS updatedAt, notification_status AS notificationStatus,
					notified_at AS notifiedAt, discord_message_id AS discordMessageId,
					url, payload_json AS payloadJson
				 FROM tournaments WHERE notification_status = 'pending'
				 ORDER BY discovered_at ASC`,
			)
			.all()
			.map((row) => ({ ...row, tournament: parseTournament(row.payloadJson) }));
	}

	markSent(id: string, discordMessageId: string): void {
		if (!discordMessageId.trim()) {
			throw new Error('A Discord message ID is required to mark a notification as sent.');
		}
		const result = this.database
			.query(
				`UPDATE tournaments
				 SET notification_status = 'sent', notified_at = ?, discord_message_id = ?
				 WHERE id = ? AND notification_status = 'pending'`,
			)
			.run(new Date().toISOString(), discordMessageId, id);
		if (result.changes !== 1) {
			throw new Error(`Pending tournament notification ${id} could not be marked as sent.`);
		}
	}

	recent(limit = 10): StoredTournament[] {
		return this.database
			.query<Omit<StoredTournament, 'tournament'> & { payloadJson: string }, [number]>(
				`SELECT id, name, game, state, discovered_at AS discoveredAt,
					updated_at AS updatedAt, notification_status AS notificationStatus,
					notified_at AS notifiedAt, discord_message_id AS discordMessageId,
					url, payload_json AS payloadJson
				 FROM tournaments ORDER BY discovered_at DESC LIMIT ?`,
			)
			.all(limit)
			.map((row) => ({ ...row, tournament: parseTournament(row.payloadJson) }));
	}

	stats(): TournamentStats {
		const result = this.database
			.query<{ identified: number; sent: number; pending: number }, []>(
				`SELECT COUNT(*) AS identified,
					SUM(CASE WHEN notification_status = 'sent' THEN 1 ELSE 0 END) AS sent,
					SUM(CASE WHEN notification_status = 'pending' THEN 1 ELSE 0 END) AS pending
				 FROM tournaments`,
			)
			.get();
		return {
			identified: result?.identified ?? 0,
			sent: result?.sent ?? 0,
			pending: result?.pending ?? 0,
		};
	}

	close(): void {
		this.database.close();
	}
}
