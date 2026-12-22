import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TournamentRepository } from '../../database/tournament-repository';
import type { ChallengermodeTournament } from '../../integrations/challengermode/tournaments';
import { MonitorService } from './monitor-service';

const tournament: ChallengermodeTournament = {
	id: 'tournament-1',
	name: 'Test-only tournament',
	description: 'Synthetic monitor fixture.',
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

describe('MonitorService', () => {
	it('uses baseline mode on first scan and notifies only later discoveries', async () => {
		let results = [tournament];
		const tournaments = { getTournaments: vi.fn(async () => results) };
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const monitor = new MonitorService(tournaments, repository, notifier, 'space-1', 'baseline');

		await monitor.scan();
		expect(notifier.notify).not.toHaveBeenCalled();

		results = [{ ...tournament, id: 'tournament-2' }];
		await monitor.scan();
		expect(notifier.notify).toHaveBeenCalledTimes(1);
		expect(repository.stats()).toEqual({ identified: 2, sent: 1, pending: 0 });
		expect(repository.recent()[0]?.discordMessageId).toBe('discord-message-1');
		repository.close();
	});

	it('shares overlapping scans instead of running duplicate cycles', async () => {
		let finishScan: ((value: ChallengermodeTournament[]) => void) | undefined;
		const getTournaments = vi.fn(
			() =>
				new Promise<ChallengermodeTournament[]>((resolve) => {
					finishScan = resolve;
				}),
		);
		const repository = new TournamentRepository(':memory:');
		const monitor = new MonitorService(
			{ getTournaments },
			repository,
			{ notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) },
			'space-1',
			'baseline',
		);

		const first = monitor.scan();
		const second = monitor.scan();
		await vi.waitFor(() => expect(getTournaments).toHaveBeenCalledTimes(1));
		finishScan?.([]);
		await Promise.all([first, second]);
		expect(getTournaments).toHaveBeenCalledTimes(1);
		repository.close();
	});

	it('retains failed notification attempts for the next scan', async () => {
		const repository = new TournamentRepository(':memory:');
		const notifier = {
			notify: vi
				.fn()
				.mockRejectedValueOnce(Object.assign(new Error('Discord rate limited'), { status: 429 }))
				.mockResolvedValue({ sent: true, messageId: 'discord-message-1' }),
		};
		const monitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament]) }, repository, notifier, 'space-1', 'notify');

		await monitor.scan();
		expect(repository.stats().pending).toBe(1);
		expect(monitor.getLastScanResult()?.notificationFailures).toBe(1);
		await monitor.scan();
		expect(notifier.notify).toHaveBeenCalledTimes(2);
		expect(repository.stats().sent).toBe(1);
		repository.close();
	});

	it('keeps a delivered notification pending if SQLite cannot confirm it and retries on the next scan', async () => {
		const directory = mkdtempSync(join(tmpdir(), 'acadarena-delivery-recovery-'));
		const databasePath = join(directory, 'monitor.sqlite');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		try {
			const repository = new TournamentRepository(databasePath);
			vi.spyOn(repository, 'markSent').mockImplementationOnce(() => {
				throw new Error('SQLite unavailable');
			});
			const monitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament]) }, repository, notifier, 'space-1', 'notify');

			const firstResult = await monitor.scan();
			expect(firstResult.notificationFailures).toBe(1);
			expect(repository.stats().pending).toBe(1);
			repository.close();

			const reopened = new TournamentRepository(databasePath);
			const restartedMonitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament]) }, reopened, notifier, 'space-1', 'notify');
			await restartedMonitor.scan();
			expect(notifier.notify).toHaveBeenCalledTimes(2);
			expect(reopened.stats().sent).toBe(1);
			reopened.close();
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it('preserves pending notifications when the API is unavailable and retries after a successful scan', async () => {
		const repository = new TournamentRepository(':memory:');
		repository.record(tournament, { baseline: false, eligible: true });
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const getTournaments = vi.fn().mockRejectedValueOnce(new Error('API unavailable')).mockResolvedValue([tournament]);
		const monitor = new MonitorService({ getTournaments }, repository, notifier, 'space-1', 'baseline');

		await expect(monitor.scan()).rejects.toThrow('API unavailable');
		expect(notifier.notify).not.toHaveBeenCalled();
		expect(repository.stats().pending).toBe(1);

		await monitor.scan();
		expect(notifier.notify).toHaveBeenCalledTimes(1);
		expect(repository.stats().pending).toBe(0);
		repository.close();
	});

	it('does not send a pending tournament after it becomes ineligible, but requeues it if it becomes eligible again', async () => {
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const getTournaments = vi
			.fn()
			.mockResolvedValueOnce([{ ...tournament, state: 'RUNNING' }])
			.mockResolvedValueOnce([tournament]);
		repository.record(tournament, { baseline: false, eligible: true });
		const monitor = new MonitorService({ getTournaments }, repository, notifier, 'space-1', 'notify');

		await monitor.scan();
		expect(notifier.notify).not.toHaveBeenCalled();
		expect(repository.recent()[0]?.notificationStatus).toBe('skipped');

		await monitor.scan();
		expect(notifier.notify).toHaveBeenCalledTimes(1);
		expect(repository.stats().sent).toBe(1);
		repository.close();
	});

	it('deduplicates duplicate tournament rows returned by Challengermode', async () => {
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const monitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament, tournament]) }, repository, notifier, 'space-1', 'notify');

		const result = await monitor.scan();
		expect(result.returned).toBe(2);
		expect(result.eligible).toBe(1);
		expect(result.duplicateRows).toBe(1);
		expect(notifier.notify).toHaveBeenCalledTimes(1);
		expect(repository.stats().identified).toBe(1);
		repository.close();
	});

	it.each([
		{ state: 'OPEN', slots: 5, shouldNotify: true },
		{ state: 'OPEN', slots: 0, shouldNotify: false },
		{ state: 'RUNNING', slots: 5, shouldNotify: false },
		{ state: 'COMPLETED', slots: 5, shouldNotify: false },
		{ state: 'CANCELLED', slots: 5, shouldNotify: false },
	] as const)('applies eligibility for state $state with $slots available slots', async ({ state, slots, shouldNotify }) => {
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const monitor = new MonitorService(
			{ getTournaments: vi.fn(async () => [{ ...tournament, state, availableSlotCount: slots }]) },
			repository,
			notifier,
			'space-1',
			'notify',
		);

		await monitor.scan();
		expect(notifier.notify).toHaveBeenCalledTimes(shouldNotify ? 1 : 0);
		expect(repository.stats().sent).toBe(shouldNotify ? 1 : 0);
		repository.close();
	});

	it('does not notify a tournament hosted by a different space', async () => {
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: true, messageId: 'discord-message-1' })) };
		const monitor = new MonitorService(
			{ getTournaments: vi.fn(async () => [{ ...tournament, spaceIds: ['another-space'] }]) },
			repository,
			notifier,
			'space-1',
			'notify',
		);

		await monitor.scan();
		expect(notifier.notify).not.toHaveBeenCalled();
		expect(repository.stats()).toEqual({ identified: 0, sent: 0, pending: 0 });
		repository.close();
	});

	it('keeps dry-run notifications pending and does not count them as sent', async () => {
		const repository = new TournamentRepository(':memory:');
		const notifier = { notify: vi.fn(async () => ({ sent: false })) };
		const monitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament]) }, repository, notifier, 'space-1', 'notify');

		await monitor.scan();
		expect(repository.stats()).toEqual({ identified: 1, sent: 0, pending: 1 });
		expect(monitor.getLastError()).toBeUndefined();
		repository.close();
	});
});
