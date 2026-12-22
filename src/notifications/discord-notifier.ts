import { createHash } from 'node:crypto';
import { ChannelType, Client, PermissionFlagsBits } from 'discord.js';
import { buildTournamentEmbed } from './embed-builder';
import type { StoredTournament } from '../database/tournament-repository';
import { createLogger, type Logger } from '../logger';

export interface NotificationResult {
	sent: boolean;
	messageId?: string;
}

export class DiscordNotifier {
	constructor(
		private readonly client: Client,
		private readonly channelId: string,
		private readonly guildId: string,
		private readonly dryRun = true,
		private readonly logger: Logger = createLogger('info'),
	) {}

	async validateChannel(): Promise<void> {
		await this.getChannel();
	}

	async notify(tournament: StoredTournament): Promise<NotificationResult> {
		const channel = await this.getChannel();
		const embed = buildTournamentEmbed(tournament.tournament);
		if (this.dryRun) {
			this.logger.info('Dry-run: Discord notification was not sent.', {
				tournamentId: tournament.id,
				channelId: this.channelId,
				embed: embed.toJSON(),
			});
			return { sent: false };
		}

		const message = await channel.send({
			content: '🏆 Novo campeonato disponível na AcadArena Brasil!',
			embeds: [embed],
			allowedMentions: { parse: [] },
			nonce: createHash('sha256').update(tournament.id).digest('hex').slice(0, 24),
			enforceNonce: true,
		});
		this.logger.info('Discord notification sent.', {
			tournamentId: tournament.id,
			channelId: this.channelId,
			messageId: message.id,
		});
		return { sent: true, messageId: message.id };
	}

	private async getChannel() {
		const channel = await this.client.channels.fetch(this.channelId);
		if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
			throw new Error('Configured notification channel is unavailable or cannot receive messages.');
		}
		if (channel.guild.id !== this.guildId) {
			throw new Error('Configured notification channel does not belong to the configured Discord server.');
		}

		const botMember = await channel.guild.members.fetchMe();
		const permissions = channel.permissionsFor(botMember);
		const requiredPermissions = [
			['ViewChannel', PermissionFlagsBits.ViewChannel],
			['SendMessages', PermissionFlagsBits.SendMessages],
			['EmbedLinks', PermissionFlagsBits.EmbedLinks],
		] as const;
		const missing = requiredPermissions.filter(([, permission]) => !permissions?.has(permission)).map(([name]) => name);
		if (missing.length > 0) {
			throw new Error(`Bot is missing required permissions in the notification channel: ${missing.join(', ')}.`);
		}

		return channel;
	}
}
