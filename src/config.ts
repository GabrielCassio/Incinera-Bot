export interface AppConfig {
	botToken: string;
	clientId: string;
	guildId: string;
	notificationChannelId: string;
	challengermodeRefreshKey: string;
	challengermodeEnvironment: 'sandbox';
	pollIntervalSeconds: number;
	databasePath: string;
	initialSyncMode: 'baseline' | 'notify';
	logLevel: 'debug' | 'info' | 'warn' | 'error';
	dryRun: boolean;
}

function required(env: Record<string, string | undefined>, name: string): string {
	const value = env[name]?.trim();
	if (!value) {
		throw new Error(`Missing required environment variable: ${name}`);
	}

	return value;
}

export function loadConfig(env: Record<string, string | undefined> = Bun.env): AppConfig {
	const environment = env.CHALLENGERMODE_ENV?.trim().toLowerCase() || 'sandbox';
	if (environment !== 'sandbox') {
		throw new Error('Only Challengermode Sandbox is enabled; production is intentionally disabled.');
	}

	const pollIntervalSeconds = Number(env.POLL_INTERVAL_SECONDS ?? '300');
	if (!Number.isInteger(pollIntervalSeconds) || pollIntervalSeconds < 60) {
		throw new Error('POLL_INTERVAL_SECONDS must be an integer of at least 60.');
	}

	const initialSyncMode = env.INITIAL_SYNC_MODE?.trim().toLowerCase() || 'baseline';
	if (initialSyncMode !== 'baseline' && initialSyncMode !== 'notify') {
		throw new Error('INITIAL_SYNC_MODE must be either "baseline" or "notify".');
	}

	const logLevel = env.LOG_LEVEL?.trim().toLowerCase() || 'info';
	if (!isLogLevel(logLevel)) {
		throw new Error('LOG_LEVEL must be one of: debug, info, warn, error.');
	}

	const dryRunValue = env.DRY_RUN?.trim().toLowerCase();
	if (dryRunValue !== undefined && dryRunValue !== 'true' && dryRunValue !== 'false') {
		throw new Error('DRY_RUN must be either "true" or "false".');
	}

	return {
		botToken: required(env, 'BOT_TOKEN'),
		clientId: required(env, 'CLIENT_ID'),
		guildId: required(env, 'GUILD_ID'),
		notificationChannelId: required(env, 'DISCORD_NOTIFICATION_CHANNEL_ID'),
		challengermodeRefreshKey: required(env, 'CHALLENGERMODE_REFRESH_KEY'),
		challengermodeEnvironment: 'sandbox',
		pollIntervalSeconds,
		databasePath: env.DATABASE_PATH?.trim() || './data/database.sqlite',
		initialSyncMode,
		logLevel,
		dryRun: dryRunValue !== 'false',
	};
}

function isLogLevel(value: string): value is AppConfig['logLevel'] {
	return value === 'debug' || value === 'info' || value === 'warn' || value === 'error';
}
