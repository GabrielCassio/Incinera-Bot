import { describe, expect, it } from 'vitest';
import { ChallengermodeTournaments } from './tournaments';

const space = {
	id: 'space-uuid',
	name: 'AcadArena Brasil',
	slug: 'AcadArena',
	verified: true,
};

const rawTournament = {
	id: 'tournament-uuid',
	name: 'Test-only Sandbox fixture',
	description: 'Synthetic payload used by the automated test; not live tournament data.',
	state: 'OPEN',
	gameTitle: { title: 'Test Game' },
	schedule: {
		scheduledStartTimeAt: '2030-01-01T12:00:00Z',
		confirmationWindowOpenAt: null,
		startedAt: null,
		endedAt: null,
	},
	attendance: {
		availableSlotCount: 20,
		confirmedLineupCount: 4,
		signups: { userCount: 8 },
	},
	links: { overviewUrl: 'https://www.challengermode.com/s/AcadArena/tournaments/test' },
	hosts: { spaces: [{ id: 'space-uuid' }] },
};

function graphqlMock(payload: unknown) {
	const calls: { query: string; variables?: Record<string, unknown> }[] = [];
	return {
		calls,
		async query<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
			calls.push({ query, variables });
			return payload as T;
		},
	};
}

describe('ChallengermodeTournaments', () => {
	it('resolves a space by slug and verifies the returned slug', async () => {
		const graphql = graphqlMock({ space });
		const client = new ChallengermodeTournaments(graphql);

		await expect(client.resolveSpace('AcadArena')).resolves.toEqual(space);
		expect(graphql.calls[0]).toEqual({
			query: expect.stringContaining('ResolveSpace'),
			variables: { slug: 'AcadArena' },
		});
	});

	it('maps only fields supported by the validated tournament response', async () => {
		const graphql = graphqlMock({ tournamentsForSpace: [rawTournament] });
		const client = new ChallengermodeTournaments(graphql);

		await expect(client.getTournaments(space.id)).resolves.toEqual([
			{
				id: rawTournament.id,
				name: rawTournament.name,
				description: rawTournament.description,
				state: 'OPEN',
				game: 'Test Game',
				scheduledStartAt: '2030-01-01T12:00:00Z',
				confirmationWindowOpenAt: null,
				startedAt: null,
				endedAt: null,
				availableSlotCount: 20,
				confirmedLineupCount: 4,
				signupUserCount: 8,
				url: rawTournament.links.overviewUrl,
				spaceIds: ['space-uuid'],
			},
		]);
	});

	it('rejects unexpected tournament states', async () => {
		const graphql = graphqlMock({
			tournamentsForSpace: [{ ...rawTournament, state: 'NEW_STATE' }],
		});

		await expect(new ChallengermodeTournaments(graphql).getTournaments(space.id)).rejects.toThrow('unsupported tournament state');
	});
});
