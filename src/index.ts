import { Events } from 'discord.js';
import { loadConfig } from './config';
import { registerMonitorInteractions } from './bot/commands/monitor';
import { createBotClient } from './bot/client';
import { TournamentRepository } from './database/tournament-repository';
import { ChallengermodeAuth } from './integrations/challengermode/auth';
import { ChallengermodeGraphqlClient } from './integrations/challengermode/graphql';
import { ChallengermodeTournaments } from './integrations/challengermode/tournaments';
import { MonitorService } from './modules/monitoring/monitor-service';
import { MonitorScheduler } from './modules/monitoring/scheduler';
import { DiscordNotifier } from './notifications/discord-notifier';
import { createLogger } from './logger';

const config = loadConfig();
const logger = createLogger(config.logLevel);
const client = createBotClient();
const repository = new TournamentRepository(config.databasePath);
const auth = new ChallengermodeAuth(config.challengermodeRefreshKey);
const graphql = new ChallengermodeGraphqlClient(auth);
const tournaments = new ChallengermodeTournaments(graphql);
const notifier = new DiscordNotifier(client, config.notificationChannelId, config.guildId, config.dryRun, logger);
let monitor: MonitorService | undefined;
let scheduler: MonitorScheduler | undefined;
let shuttingDown = false;

async function shutdown(exitCode = 0): Promise<void> {
	if (shuttingDown) {
		return;
	}
	shuttingDown = true;
	try {
		await scheduler?.stop();
	} catch (error) {
		logger.error('Failed while stopping the monitor scheduler.', {
			error: error instanceof Error ? error.message : 'Unknown error',
		});
		exitCode = 1;
	}
	client.destroy();
	repository.close();
	process.exitCode = exitCode;
}

client.once(Events.ClientReady, async (readyClient) => {
	try {
		await notifier.validateChannel();
		const space = await tournaments.resolveSpace('AcadArena');
		if (space.name !== 'AcadArena Brasil' || space.slug.toLowerCase() !== 'acadarena') {
			throw new Error('Resolved Challengermode space does not match AcadArena Brasil.');
		}

		monitor = new MonitorService(tournaments, repository, notifier, space.id, config.initialSyncMode, logger);
		scheduler = new MonitorScheduler(monitor, config.pollIntervalSeconds, logger);

		registerMonitorInteractions(client, monitor, scheduler, repository, config.pollIntervalSeconds, config.challengermodeEnvironment, config.dryRun);
		await scheduler.start();
		logger.info('Discord client ready; Challengermode Sandbox monitor started.', {
			user: readyClient.user.tag,
			spaceName: space.name,
			spaceId: space.id,
		});
	} catch (error) {
		logger.error('Unable to start tournament monitoring.', {
			error: error instanceof Error ? error.message : 'Unknown error',
		});
		await shutdown(1);
	}
});

client.on(Events.ShardDisconnect, (closeEvent, shardId) => {
	logger.warn('Discord gateway shard disconnected; discord.js will manage reconnection.', {
		shardId,
		code: closeEvent.code,
		wasClean: closeEvent.wasClean,
	});
});

client.on(Events.ShardReconnecting, (shardId) => {
	logger.info('Discord gateway shard reconnecting.', { shardId });
});

client.on(Events.ShardResume, (shardId, replayedEvents) => {
	logger.info('Discord gateway shard resumed.', { shardId, replayedEvents });
});

client.on(Events.Error, (error) => {
	logger.error('Discord client error.', { error: error.message });
});

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

client.login(config.botToken).catch((error: unknown) => {
	logger.error('Discord login failed.', {
		error: error instanceof Error ? error.message : 'Unknown error',
	});
	void shutdown(1);
});
