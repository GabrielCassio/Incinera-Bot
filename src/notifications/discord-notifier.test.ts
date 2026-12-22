import { describe, expect, it, vi } from 'vitest';
import { ChannelType, PermissionFlagsBits, type Client } from 'discord.js';
import { DiscordNotifier } from './discord-notifier';
import type { StoredTournament } from '../database/tournament-repository';

const storedTournament: StoredTournament = {
	id: 'tournament-1',
	name: 'Test-only tournament',
	game: 'Test Game',
	state: 'OPEN',
	discoveredAt: '2030-01-01T00:00:00.000Z',
	updatedAt: '2030-01-01T00:00:00.000Z',
	notificationStatus: 'pending',
	notifiedAt: null,
	discordMessageId: null,
	url: 'https://example.test/tournament',
	tournament: {
		id: 'tournament-1',
		name: 'Test-only tournament',
		description: '',
		state: 'OPEN',
		game: 'Test Game',
		scheduledStartAt: null,
		confirmationWindowOpenAt: null,
		startedAt: null,
		endedAt: null,
		availableSlotCount: 10,
		confirmedLineupCount: 2,
		signupUserCount: 3,
		url: 'https://example.test/tournament',
		spaceIds: ['space-1'],
	},
};

describe('DiscordNotifier', () => {
	it('sends an embed to the configured channel and propagates delivery failures', async () => {
		const send = vi.fn().mockResolvedValue({ id: 'discord-message-1' });
		const channel = makeChannel(send);
		const client = {
			channels: { fetch: vi.fn().mockResolvedValue(channel) },
		} as unknown as Client;
		const notifier = new DiscordNotifier(client, 'channel-1', 'guild-1', false);

		await expect(notifier.notify(storedTournament)).resolves.toEqual({
			sent: true,
			messageId: 'discord-message-1',
		});
		expect(client.channels.fetch).toHaveBeenCalledWith('channel-1');
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				content: expect.stringContaining('AcadArena Brasil'),
				embeds: [expect.objectContaining({ data: expect.objectContaining({ url: storedTournament.url }) })],
				allowedMentions: { parse: [] },
				nonce: expect.stringMatching(/^[a-f0-9]{24}$/),
				enforceNonce: true,
			}),
		);
		const nonce = send.mock.calls[0]?.[0].nonce;

		send.mockRejectedValueOnce(new Error('Discord unavailable'));
		await expect(notifier.notify(storedTournament)).rejects.toThrow('Discord unavailable');
		await notifier.notify(storedTournament);
		expect(send.mock.calls[2]?.[0].nonce).toBe(nonce);
	});

	it('does not send or report success in dry-run mode', async () => {
		const send = vi.fn();
		const client = {
			channels: { fetch: vi.fn().mockResolvedValue(makeChannel(send)) },
		} as unknown as Client;
		const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
		const notifier = new DiscordNotifier(client, 'channel-1', 'guild-1', true, logger);

		await expect(notifier.notify(storedTournament)).resolves.toEqual({ sent: false });
		expect(send).not.toHaveBeenCalled();
		expect(logger.info).toHaveBeenCalledWith(
			'Dry-run: Discord notification was not sent.',
			expect.objectContaining({ tournamentId: storedTournament.id }),
		);
	});

	it('rejects a channel when the bot lacks an embed permission', async () => {
		const channel = makeChannel(vi.fn(), (permission) => permission !== PermissionFlagsBits.EmbedLinks);
		const client = {
			channels: { fetch: vi.fn().mockResolvedValue(channel) },
		} as unknown as Client;
		const notifier = new DiscordNotifier(client, 'channel-1', 'guild-1', false);

		await expect(notifier.validateChannel()).rejects.toThrow('EmbedLinks');
	});

	it('rejects a channel belonging to a different configured guild', async () => {
		const channel = makeChannel(vi.fn());
		channel.guild.id = 'unexpected-guild';
		const client = {
			channels: { fetch: vi.fn().mockResolvedValue(channel) },
		} as unknown as Client;
		const notifier = new DiscordNotifier(client, 'channel-1', 'guild-1', false);

		await expect(notifier.validateChannel()).rejects.toThrow('does not belong to the configured Discord server');
		expect(channel.send).not.toHaveBeenCalled();
	});
});

function makeChannel(send: ReturnType<typeof vi.fn>, hasPermission: (permission: bigint) => boolean = () => true) {
	return {
		type: ChannelType.GuildText,
		guild: { id: 'guild-1', members: { fetchMe: vi.fn().mockResolvedValue({ id: 'bot-1' }) } },
		permissionsFor: vi.fn(() => ({ has: hasPermission })),
		send,
	};
}
