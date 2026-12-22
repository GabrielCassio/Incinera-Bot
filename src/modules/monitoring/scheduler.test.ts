import { describe, expect, it, vi } from 'vitest';
import type { MonitorScanResult } from './monitor-service';
import { MonitorScheduler } from './scheduler';

describe('MonitorScheduler', () => {
	it('shares concurrent starts and schedules only one recurring scan', async () => {
		const scan = vi.fn().mockResolvedValue({
			scanId: 'scan-1',
			checkedAt: new Date('2030-01-01T00:00:00.000Z'),
			durationMs: 1,
			returned: 0,
			spaceMatched: 0,
			eligible: 0,
			discovered: 0,
			alreadyTracked: 0,
			duplicateRows: 0,
			pending: 0,
			notificationFailures: 0,
			dryRunDeferred: 0,
		});
		const scheduler = new MonitorScheduler({ scan, getLastAttemptId: () => 'scan-1' } as never, 300);

		await Promise.all([scheduler.start(), scheduler.start()]);
		expect(scan).toHaveBeenCalledTimes(1);
		expect(scheduler.isRunning()).toBe(true);
		expect(scheduler.getNextScanAt()).toBeInstanceOf(Date);
		await scheduler.stop();
		expect(scheduler.isRunning()).toBe(false);
	});

	it('does not install the interval if stopped while its startup scan is running', async () => {
		let finishScan: ((value: MonitorScanResult) => void) | undefined;
		const scan = vi.fn(
			() =>
				new Promise<MonitorScanResult>((resolve) => {
					finishScan = resolve;
				}),
		);
		const scheduler = new MonitorScheduler({ scan, getLastAttemptId: () => 'scan-1' } as never, 300);
		const starting = scheduler.start();
		const stopping = scheduler.stop();
		finishScan?.({
			scanId: 'scan-1',
			checkedAt: new Date(),
			durationMs: 1,
			returned: 0,
			spaceMatched: 0,
			eligible: 0,
			discovered: 0,
			alreadyTracked: 0,
			duplicateRows: 0,
			pending: 0,
			notificationFailures: 0,
			dryRunDeferred: 0,
		});

		await Promise.all([starting, stopping]);
		expect(scheduler.isRunning()).toBe(false);
		expect(scheduler.getNextScanAt()).toBeUndefined();
	});

	it('backs off exponentially after a failed scan', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
		const scheduler = new MonitorScheduler(
			{
				scan: vi.fn().mockRejectedValue(new Error('API unavailable')),
				getLastAttemptId: () => 'scan-1',
			} as never,
			300,
		);
		try {
			await scheduler.start();
			expect(scheduler.getNextScanAt()).toEqual(new Date('2030-01-01T00:10:00.000Z'));
			await scheduler.stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it('backs off after a notification failure even when the scan itself completes', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
		const result: MonitorScanResult = {
			scanId: 'scan-1',
			checkedAt: new Date(),
			durationMs: 1,
			returned: 1,
			spaceMatched: 1,
			eligible: 1,
			discovered: 1,
			alreadyTracked: 0,
			duplicateRows: 0,
			pending: 1,
			notificationFailures: 1,
			dryRunDeferred: 0,
		};
		const scheduler = new MonitorScheduler({ scan: vi.fn().mockResolvedValue(result), getLastAttemptId: () => 'scan-1' } as never, 300);
		try {
			await scheduler.start();
			expect(scheduler.getNextScanAt()).toEqual(new Date('2030-01-01T00:10:00.000Z'));
			await scheduler.stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it('recovers after an API outage and restores the normal polling interval', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
		const scan = vi.fn().mockRejectedValueOnce(new Error('API unavailable')).mockResolvedValue({
			scanId: 'scan-2',
			checkedAt: new Date(),
			durationMs: 1,
			returned: 0,
			spaceMatched: 0,
			eligible: 0,
			discovered: 0,
			alreadyTracked: 0,
			duplicateRows: 0,
			pending: 0,
			notificationFailures: 0,
			dryRunDeferred: 0,
		});
		const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
		const scheduler = new MonitorScheduler({ scan, getLastAttemptId: () => 'scan-1' } as never, 300, logger);
		try {
			await scheduler.start();
			expect(scheduler.getNextScanAt()).toEqual(new Date('2030-01-01T00:10:00.000Z'));

			await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
			expect(scan).toHaveBeenCalledTimes(2);
			expect(scheduler.getNextScanAt()).toEqual(new Date('2030-01-01T00:15:00.000Z'));
			await scheduler.stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it('runs many sequential cycles without accumulating timers or overlapping scans', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
		const scan = vi.fn().mockImplementation(async () => ({
			scanId: `scan-${scan.mock.calls.length}`,
			checkedAt: new Date(),
			durationMs: 1,
			returned: 0,
			spaceMatched: 0,
			eligible: 0,
			discovered: 0,
			alreadyTracked: 0,
			duplicateRows: 0,
			pending: 0,
			notificationFailures: 0,
			dryRunDeferred: 0,
		}));
		const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
		const scheduler = new MonitorScheduler({ scan, getLastAttemptId: () => 'scan' } as never, 300, logger);
		try {
			await scheduler.start();
			await vi.advanceTimersByTimeAsync(25 * 300 * 1000);

			expect(scan).toHaveBeenCalledTimes(26);
			expect(vi.getTimerCount()).toBe(1);
			expect(scheduler.isRunning()).toBe(true);
			await scheduler.stop();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
});
