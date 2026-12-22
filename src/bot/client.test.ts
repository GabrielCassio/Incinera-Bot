import { describe, expect, it } from 'vitest';
import { GatewayIntentBits } from 'discord.js';
import { createBotClient } from './client';

describe('createBotClient', () => {
	it('requests only the guild intent required for slash commands', () => {
		const client = createBotClient();
		expect(client.options.intents.bitfield).toBe(GatewayIntentBits.Guilds);
		client.destroy();
	});
});
