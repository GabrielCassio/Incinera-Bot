declare module 'bun' {
	interface Env {
		BOT_TOKEN: string;
		CLIENT_ID: string;
		GUILD_ID: string;
		DISCORD_NOTIFICATION_CHANNEL_ID: string;
		CHALLENGERMODE_REFRESH_KEY: string;
		CHALLENGERMODE_ENV: string;
		POLL_INTERVAL_SECONDS: string;
		INITIAL_SYNC_MODE: string;
		DATABASE_PATH: string;
		LOG_LEVEL: string;
		DRY_RUN: string;
	}
}
