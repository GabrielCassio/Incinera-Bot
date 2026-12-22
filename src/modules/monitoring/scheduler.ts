import type { MonitorService } from './monitor-service';
import { createLogger, type Logger } from '../../logger';
import type { MonitorScanResult } from './monitor-service';

export class MonitorScheduler {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private nextScanAt: Date | undefined;
	private startInProgress: Promise<void> | undefined;
	private stopInProgress: Promise<void> | undefined;
	private activeScan: Promise<void> | undefined;
	private stopping = false;
	private consecutiveFailures = 0;

	constructor(
		private readonly monitor: MonitorService,
		private readonly intervalSeconds: number,
		private readonly logger: Logger = createLogger('info'),
	) {}

	async start(): Promise<void> {
		if (this.stopInProgress) {
			await this.stopInProgress;
		}
		if (this.timer) {
			return;
		}
		if (this.startInProgress) {
			return this.startInProgress;
		}
		this.stopping = false;
		this.startInProgress = (async () => {
			this.nextScanAt = new Date();
			await this.runScan();
			if (this.stopping) {
				return;
			}
			this.scheduleNextScan();
			this.logger.info('Tournament monitor scheduler started.', {
				intervalSeconds: this.intervalSeconds,
			});
		})().finally(() => {
			this.startInProgress = undefined;
		});
		return this.startInProgress;
	}

	async stop(): Promise<void> {
		if (this.stopInProgress) {
			return this.stopInProgress;
		}
		this.stopping = true;
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
		this.stopInProgress = (async () => {
			await this.startInProgress;
			await this.activeScan;
			this.nextScanAt = undefined;
			this.logger.info('Tournament monitor scheduler stopped.');
		})().finally(() => {
			this.stopInProgress = undefined;
		});
		return this.stopInProgress;
	}

	isRunning(): boolean {
		return !this.stopping && Boolean(this.timer || this.activeScan || this.startInProgress);
	}

	getNextScanAt(): Date | undefined {
		return this.nextScanAt;
	}

	private runScan(): Promise<void> {
		if (this.activeScan) {
			this.logger.debug('Monitor scan skipped because a cycle is already running.');
			return this.activeScan;
		}
		const scan = this.monitor.scan();
		this.activeScan = scan
			.then((result: MonitorScanResult) => {
				if (result.notificationFailures > 0) {
					this.consecutiveFailures++;
					this.logger.warn('Some Discord notifications remain pending; scheduler backoff increased.', {
						scanId: result.scanId,
						notificationFailures: result.notificationFailures,
						consecutiveFailures: this.consecutiveFailures,
					});
				} else {
					this.consecutiveFailures = 0;
				}
				this.logger.info('Tournament monitor scan completed.', {
					scanId: result.scanId,
					discovered: result.discovered,
					pending: result.pending,
					durationMs: result.durationMs,
					notificationFailures: result.notificationFailures,
				});
			})
			.catch((error: unknown) => {
				this.consecutiveFailures++;
				this.logger.error('Tournament monitor scan failed.', {
					scanId: this.monitor.getLastAttemptId(),
					error: error instanceof Error ? error.message : 'Unknown error',
					consecutiveFailures: this.consecutiveFailures,
				});
			})
			.finally(() => {
				this.activeScan = undefined;
				if (this.timer === undefined && !this.stopping && this.startInProgress === undefined) {
					this.scheduleNextScan();
				}
			});
		this.logger.info('Tournament monitor scan started.', {
			scanId: this.monitor.getLastAttemptId(),
		});
		return this.activeScan;
	}

	private scheduleNextScan(): void {
		const maxDelaySeconds = Math.max(this.intervalSeconds, 3600);
		const delaySeconds = Math.min(this.intervalSeconds * 2 ** this.consecutiveFailures, maxDelaySeconds);
		this.nextScanAt = new Date(Date.now() + delaySeconds * 1000);
		this.timer = setTimeout(() => {
			this.timer = undefined;
			this.nextScanAt = undefined;
			void this.runScan();
		}, delaySeconds * 1000);
	}
}
