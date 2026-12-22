import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const validEnv = {
	BOT_TOKEN: 'discord-token',
	CLIENT_ID: 'client-id',
	GUILD_ID: 'guild-id',
	DISCORD_NOTIFICATION_CHANNEL_ID: 'channel-id',
	CHALLENGERMODE_REFRESH_KEY: 'refresh-key',
};

describe('loadConfig', () => {
	it('defaults to Sandbox and baseline synchronization', () => {
		expect(loadConfig(validEnv)).toMatchObject({
			challengermodeEnvironment: 'sandbox',
			pollIntervalSeconds: 300,
			initialSyncMode: 'baseline',
			dryRun: true,
		});
	});

	it('requires the explicit value false to enable real Discord delivery', () => {
		expect(loadConfig({ ...validEnv, DRY_RUN: 'false' }).dryRun).toBe(false);
		expect(loadConfig({ ...validEnv, DRY_RUN: 'true' }).dryRun).toBe(true);
		expect(() => loadConfig({ ...validEnv, DRY_RUN: 'no' })).toThrow('DRY_RUN');
	});

	it('rejects production mode', () => {
		expect(() => loadConfig({ ...validEnv, CHALLENGERMODE_ENV: 'production' })).toThrow('Only Challengermode Sandbox is enabled');
	});

	it('rejects polling intervals below one minute', () => {
		expect(() => loadConfig({ ...validEnv, POLL_INTERVAL_SECONDS: '10' })).toThrow('POLL_INTERVAL_SECONDS');
	});
});
