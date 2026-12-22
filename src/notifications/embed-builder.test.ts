import { describe, expect, it } from 'vitest';
import { buildTournamentEmbed } from './embed-builder';
import type { ChallengermodeTournament } from '../integrations/challengermode/tournaments';

const tournament: ChallengermodeTournament = {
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
};

describe('buildTournamentEmbed', () => {
	it('includes known fields and omits unavailable optional fields', () => {
		const embed = buildTournamentEmbed(tournament).toJSON();

		expect(embed.url).toBe(tournament.url);
		expect(embed.description).toBeUndefined();
		expect(embed.fields?.map((field) => field.name)).not.toContain('Início previsto');
		expect(embed.fields?.map((field) => field.name)).toContain('Vagas disponíveis');
	});
});
