import { randomUUID } from 'node:crypto';
import type { TournamentRepository } from '../../database/tournament-repository';
import type { TournamentSyncEntry } from '../../database/tournament-repository';
import type { ChallengermodeTournament, ChallengermodeTournaments } from '../../integrations/challengermode/tournaments';
import type { DiscordNotifier } from '../../notifications/discord-notifier';
import type { NotificationResult } from '../../notifications/discord-notifier';
import { createLogger, type Logger } from '../../logger';

export interface MonitorScanResult {
	scanId: string;
	checkedAt: Date;
	durationMs: number;
	returned: number;
	spaceMatched: number;
	eligible: number;
	discovered: number;
	alreadyTracked: number;
	duplicateRows: number;
	pending: number;
	notificationFailures: number;
	dryRunDeferred: number;
}

export class MonitorService {
	private scanInProgress: Promise<MonitorScanResult> | undefined;
	private lastScanAt: Date | undefined;
	private lastError: string | undefined;
	private lastScanResult: MonitorScanResult | undefined;
	private lastAttemptId: string | undefined;

	constructor(
		private readonly tournaments: Pick<ChallengermodeTournaments, 'getTournaments'>,
		private readonly repository: TournamentRepository,
		private readonly notifier: Pick<DiscordNotifier, 'notify'>,
		private readonly spaceId: string,
		private readonly initialSyncMode: 'baseline' | 'notify',
		private readonly logger: Logger = createLogger('info'),
	) {}

	scan(): Promise<MonitorScanResult> {
		if (!this.scanInProgress) {
			const scanId = randomUUID();
			this.lastAttemptId = scanId;
			this.scanInProgress = this.performScan(scanId)
				.then((result) => {
					this.lastScanResult = result;
					return result;
				})
				.catch((error: unknown) => {
					this.lastError = error instanceof Error ? error.message : 'Unknown error';
					this.logger.error('Tournament monitor scan failed.', {
						scanId,
						error: this.lastError,
					});
					throw error;
				})
				.finally(() => {
					this.scanInProgress = undefined;
				});
		}
		return this.scanInProgress;
	}

	getLastScanAt(): Date | undefined {
		return this.lastScanAt;
	}

	getLastError(): string | undefined {
		return this.lastError;
	}

	getLastScanResult(): MonitorScanResult | undefined {
		return this.lastScanResult;
	}

	getLastAttemptId(): string | undefined {
		return this.lastAttemptId;
	}

	private async performScan(scanId: string): Promise<MonitorScanResult> {
		const startedAt = Date.now();
		this.lastError = undefined;
		const checkedAt = new Date();
		this.logger.info('Tournament monitor scan started.', { scanId, checkedAt: checkedAt.toISOString() });
		const tournaments = await this.tournaments.getTournaments(this.spaceId);
		if (!Array.isArray(tournaments)) {
			throw new Error('Challengermode returned an invalid tournament list.');
		}

		const uniqueTournaments = new Map<string, ChallengermodeTournament>();
		let duplicateRows = 0;
		for (const tournament of tournaments) {
			if (uniqueTournaments.has(tournament.id)) {
				duplicateRows++;
			}
			uniqueTournaments.set(tournament.id, tournament);
		}

		const entries: TournamentSyncEntry[] = [];
		for (const tournament of uniqueTournaments.values()) {
			if (!tournament.spaceIds.includes(this.spaceId)) {
				continue;
			}
			entries.push({ tournament, eligible: this.isEligibleForDiscovery(tournament) });
		}

		const sync = this.repository.syncBatch(entries, this.initialSyncMode);
		const delivery = await this.sendPending(new Set(sync.eligibleIds), scanId);
		const completedAt = new Date();
		const eligible = entries.filter((entry) => entry.eligible).length;
		const result: MonitorScanResult = {
			scanId,
			checkedAt,
			durationMs: Date.now() - startedAt,
			returned: tournaments.length,
			spaceMatched: entries.length,
			eligible,
			discovered: sync.newlyQueued,
			alreadyTracked: sync.alreadyTracked,
			duplicateRows,
			pending: this.repository.stats().pending,
			notificationFailures: delivery.failures,
			dryRunDeferred: delivery.deferred,
		};
		this.lastScanAt = completedAt;
		this.logger.info('Tournament monitor scan completed.', {
			...result,
			checkedAt: checkedAt.toISOString(),
			completedAt: completedAt.toISOString(),
		});
		return result;
	}

	private async sendPending(eligibleIds: Set<string>, scanId: string): Promise<{ failures: number; deferred: number }> {
		let failures = 0;
		let deferred = 0;
		for (const tournament of this.repository.listPending()) {
			if (!eligibleIds.has(tournament.id)) {
				continue;
			}
			let result: NotificationResult;
			try {
				result = await this.notifier.notify(tournament);
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Unknown error';
				this.lastError = message;
				failures++;
				this.logger.error('Discord notification failed; it remains pending for retry.', {
					scanId,
					tournamentId: tournament.id,
					error: message,
				});
				continue;
			}

			if (!result.sent) {
				deferred++;
				continue;
			}
			if (!result.messageId) {
				this.lastError = 'Discord reported a successful send without returning a message ID.';
				failures++;
				this.logger.error('Discord delivery could not be reconciled because the message ID is missing.', {
					scanId,
					tournamentId: tournament.id,
				});
				continue;
			}
			try {
				this.repository.markSent(tournament.id, result.messageId);
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Unknown error';
				this.lastError = message;
				failures++;
				this.logger.error('Discord accepted the message, but SQLite could not record confirmation; a retry may duplicate it.', {
					scanId,
					tournamentId: tournament.id,
					messageId: result.messageId,
					error: message,
				});
			}
		}
		return { failures, deferred };
	}

	private isEligibleForDiscovery(tournament: ChallengermodeTournament): boolean {
		return tournament.state === 'OPEN' && tournament.availableSlotCount > 0;
	}
}
