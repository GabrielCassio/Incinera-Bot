import type { ChallengermodeGraphqlQuery } from './graphql';

export interface ChallengermodeSpace {
	id: string;
	name: string;
	slug: string;
	verified: boolean;
}

export interface ChallengermodeTournament {
	id: string;
	name: string;
	description: string;
	state: 'UNKNOWN' | 'UNLISTED' | 'OPEN' | 'STARTING' | 'RUNNING' | 'COMPLETED' | 'CANCELLED';
	game: string;
	scheduledStartAt: string | null;
	confirmationWindowOpenAt: string | null;
	startedAt: string | null;
	endedAt: string | null;
	availableSlotCount: number;
	confirmedLineupCount: number;
	signupUserCount: number;
	url: string;
	spaceIds: string[];
}

interface SpaceResponse {
	space: unknown;
}

interface TournamentResponse {
	tournamentsForSpace: unknown;
}

interface TournamentByIdResponse {
	tournament: unknown;
}

const SPACE_QUERY = `
	query ResolveSpace($slug: String!) {
		space(space: { slug: $slug }) {
			id
			name
			slug
			verified
		}
	}
`;

const TOURNAMENT_FIELDS = `
	id
	name
	description
	state
	gameTitle { title }
	schedule {
		scheduledStartTimeAt
		confirmationWindowOpenAt
		startedAt
		endedAt
	}
	attendance {
		availableSlotCount
		confirmedLineupCount
		signups { userCount }
	}
	links { overviewUrl }
	hosts { spaces { id } }
`;

const TOURNAMENTS_FOR_SPACE_QUERY = `
	query TournamentsForSpace($input: TournamentsForSpaceInput!) {
		tournamentsForSpace(input: $input) { ${TOURNAMENT_FIELDS} }
	}
`;

const TOURNAMENT_BY_ID_QUERY = `
	query TournamentDetails($tournamentId: UUID!) {
		tournament(tournamentId: $tournamentId) { ${TOURNAMENT_FIELDS} }
	}
`;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isTournamentState(value: string): value is ChallengermodeTournament['state'] {
	return ['UNKNOWN', 'UNLISTED', 'OPEN', 'STARTING', 'RUNNING', 'COMPLETED', 'CANCELLED'].includes(value);
}

function requiredString(value: unknown, field: string, tournamentId: string): string {
	if (typeof value !== 'string' || value.length === 0) {
		throw new Error(`Challengermode tournament ${tournamentId} has an invalid ${field}.`);
	}
	return value;
}

function optionalDate(value: unknown, field: string, tournamentId: string): string | null {
	if (value === null) {
		return null;
	}
	if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
		throw new Error(`Challengermode tournament ${tournamentId} has an invalid ${field}.`);
	}
	return value;
}

function mapTournament(value: unknown): ChallengermodeTournament {
	if (!isObject(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.state !== 'string') {
		throw new Error('Challengermode tournament response is missing required fields.');
	}

	const state = value.state;
	if (!isTournamentState(state)) {
		throw new Error(`Challengermode returned an unsupported tournament state: ${state}.`);
	}

	const id = requiredString(value.id, 'id', value.id);
	const name = requiredString(value.name, 'name', id);
	if (!isObject(value.schedule) || !isObject(value.attendance) || !isObject(value.gameTitle) || !isObject(value.links) || !isObject(value.hosts)) {
		throw new Error(`Challengermode tournament ${id} response is incomplete.`);
	}

	const schedule = value.schedule;
	const attendance = value.attendance;
	const gameTitle = value.gameTitle;
	const links = value.links;
	const signups = attendance.signups;
	if (
		typeof attendance.availableSlotCount !== 'number' ||
		!Number.isFinite(attendance.availableSlotCount) ||
		typeof attendance.confirmedLineupCount !== 'number' ||
		!Number.isFinite(attendance.confirmedLineupCount) ||
		!isObject(signups) ||
		typeof signups.userCount !== 'number' ||
		!Number.isFinite(signups.userCount) ||
		typeof gameTitle.title !== 'string' ||
		typeof links.overviewUrl !== 'string'
	) {
		throw new Error(`Challengermode tournament ${id} response is incomplete.`);
	}

	return {
		id,
		name,
		description: typeof value.description === 'string' ? value.description : '',
		state,
		game: gameTitle.title,
		scheduledStartAt: optionalDate(schedule.scheduledStartTimeAt, 'scheduledStartTimeAt', id),
		confirmationWindowOpenAt: optionalDate(schedule.confirmationWindowOpenAt, 'confirmationWindowOpenAt', id),
		startedAt: optionalDate(schedule.startedAt, 'startedAt', id),
		endedAt: optionalDate(schedule.endedAt, 'endedAt', id),
		availableSlotCount: attendance.availableSlotCount,
		confirmedLineupCount: attendance.confirmedLineupCount,
		signupUserCount: signups.userCount,
		url: requiredString(links.overviewUrl, 'overviewUrl', id),
		spaceIds: hostsSpaces(value.hosts, id),
	};
}

function hostsSpaces(hosts: Record<string, unknown>, tournamentId: string): string[] {
	if (!Array.isArray(hosts.spaces)) {
		throw new Error(`Challengermode tournament ${tournamentId} response is missing host spaces.`);
	}
	return hosts.spaces.map((space) => {
		if (!isObject(space) || typeof space.id !== 'string') {
			throw new Error(`Challengermode tournament ${tournamentId} contains an invalid host space.`);
		}
		return space.id;
	});
}

export class ChallengermodeTournaments {
	constructor(private readonly graphql: ChallengermodeGraphqlQuery) {}

	async resolveSpace(slug: string): Promise<ChallengermodeSpace> {
		const result = await this.graphql.query<SpaceResponse>(SPACE_QUERY, { slug });
		if (!isObject(result) || !isObject(result.space)) {
			throw new Error(`Challengermode space "${slug}" was not found or is not accessible.`);
		}
		const rawSpace = result.space;
		if (
			typeof rawSpace.id !== 'string' ||
			typeof rawSpace.name !== 'string' ||
			typeof rawSpace.slug !== 'string' ||
			typeof rawSpace.verified !== 'boolean'
		) {
			throw new Error('Challengermode returned an invalid space response.');
		}
		const space: ChallengermodeSpace = {
			id: rawSpace.id,
			name: rawSpace.name,
			slug: rawSpace.slug,
			verified: rawSpace.verified,
		};
		if (space.slug.toLowerCase() !== slug.toLowerCase()) {
			throw new Error(`Challengermode returned a different space than requested: ${space.slug}.`);
		}
		return space;
	}

	async getTournaments(spaceId: string): Promise<ChallengermodeTournament[]> {
		const result = await this.graphql.query<TournamentResponse>(TOURNAMENTS_FOR_SPACE_QUERY, {
			input: {
				spaceId,
				tournamentFilter: { openTournamentSelector: { excludeRunning: false } },
				includeInviteOnly: false,
				includeUnlisted: false,
			},
		});
		if (!isObject(result) || !Array.isArray(result.tournamentsForSpace)) {
			throw new Error('Challengermode tournament response is not a list.');
		}
		return result.tournamentsForSpace.map(mapTournament);
	}

	async getTournament(tournamentId: string): Promise<ChallengermodeTournament | undefined> {
		const result = await this.graphql.query<TournamentByIdResponse>(TOURNAMENT_BY_ID_QUERY, {
			tournamentId,
		});
		if (!isObject(result)) {
			throw new Error('Challengermode tournament detail response is invalid.');
		}
		return result.tournament === null ? undefined : mapTournament(result.tournament);
	}
}
