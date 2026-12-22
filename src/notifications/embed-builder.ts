import { EmbedBuilder } from 'discord.js';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';

function truncate(value: string, limit: number): string {
	return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function dateValue(value: string | null): string | undefined {
	if (!value) {
		return undefined;
	}
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : `<t:${Math.floor(date.getTime() / 1000)}:F>`;
}

export function buildTournamentEmbed(tournament: ChallengermodeTournament): EmbedBuilder {
	const embed = new EmbedBuilder()
		.setColor(0x5865f2)
		.setTitle(truncate(tournament.name, 256))
		.setURL(tournament.url)
		.addFields(
			{ name: 'Jogo', value: truncate(tournament.game, 1024), inline: true },
			{ name: 'Status', value: tournament.state, inline: true },
			{
				name: 'Escalações confirmadas',
				value: String(tournament.confirmedLineupCount),
				inline: true,
			},
			{ name: 'Inscritos', value: String(tournament.signupUserCount), inline: true },
			{ name: 'Vagas disponíveis', value: String(tournament.availableSlotCount), inline: true },
		);
	if (tournament.description) {
		embed.setDescription(truncate(tournament.description, 4096));
	}

	const start = dateValue(tournament.scheduledStartAt);
	const end = dateValue(tournament.endedAt);
	const signupDeadline = dateValue(tournament.confirmationWindowOpenAt);
	const optionalFields = [
		start && { name: 'Início previsto', value: start, inline: true },
		end && { name: 'Encerramento', value: end, inline: true },
		signupDeadline && { name: 'Abertura da confirmação', value: signupDeadline, inline: true },
	].filter((field): field is { name: string; value: string; inline: true } => Boolean(field));

	if (optionalFields.length > 0) {
		embed.addFields(optionalFields);
	}

	embed.setFooter({ text: 'AcadArena Brasil · Challengermode' });
	return embed;
}
