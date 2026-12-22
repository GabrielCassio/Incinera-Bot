import { ChallengermodeAuth } from '../integrations/challengermode/auth';
import { ChallengermodeGraphqlError, ChallengermodeHttpError } from '../integrations/challengermode/errors';
import { ChallengermodeGraphqlClient } from '../integrations/challengermode/graphql';
import { ChallengermodeTournaments } from '../integrations/challengermode/tournaments';

async function main(): Promise<void> {
	const environment = Bun.env.CHALLENGERMODE_ENV?.trim().toLowerCase() || 'sandbox';
	if (environment !== 'sandbox') {
		throw new Error('Verification only permits CHALLENGERMODE_ENV=sandbox.');
	}

	const refreshKey = Bun.env.CHALLENGERMODE_REFRESH_KEY?.trim();
	if (!refreshKey) {
		throw new Error('Set CHALLENGERMODE_REFRESH_KEY in src/.env before running this verification.');
	}

	const auth = new ChallengermodeAuth(refreshKey);
	const token = await auth.getAccessToken();
	console.info(`Authentication succeeded; access token expires at ${new Date(token.expiresAt).toISOString()}.`);

	const tournamentsApi = new ChallengermodeTournaments(new ChallengermodeGraphqlClient(auth));
	const space = await tournamentsApi.resolveSpace('AcadArena');
	if (space.name !== 'AcadArena Brasil') {
		throw new Error(`Unexpected space returned for AcadArena slug: ${space.name}.`);
	}
	console.info(`Authenticated space query succeeded: ${space.name} (${space.id}).`);

	const tournaments = await tournamentsApi.getTournaments(space.id);
	console.info(`Tournament query succeeded; ${tournaments.length} tournament(s) returned.`);
	if (tournaments.length === 0) {
		console.info('No tournaments are currently visible for this space in the configured Sandbox.');
		return;
	}

	for (const tournament of tournaments.slice(0, 5)) {
		const details = await tournamentsApi.getTournament(tournament.id);
		if (!details) {
			console.info(`Tournament ${tournament.id}: details query returned no accessible object.`);
			continue;
		}
		console.info(
			JSON.stringify({
				tournamentId: details.id,
				name: details.name,
				game: details.game,
				state: details.state,
				start: details.scheduledStartAt,
				end: details.endedAt,
				hostSpaceIds: details.spaceIds,
				confirmedLineups: details.confirmedLineupCount,
				signupUsers: details.signupUserCount,
				availableSlots: details.availableSlotCount,
				url: details.url,
			}),
		);
	}
}

main().catch((error: unknown) => {
	if (error instanceof ChallengermodeHttpError && error.status === 401) {
		console.error('Authentication was rejected (HTTP 401). Check the local refresh key and app approval.');
	} else if (error instanceof ChallengermodeHttpError && error.status === 403) {
		console.error('The API denied access (HTTP 403). Check application approval and Sandbox permissions.');
	} else if (error instanceof ChallengermodeGraphqlError) {
		const messages = error.errors.map((item) => item.message).join('; ');
		console.error(error.isAuthenticationError() ? `GraphQL authentication was rejected: ${messages}` : `GraphQL query failed: ${messages}`);
	} else {
		console.error(error instanceof Error ? error.message : 'Unknown Challengermode verification error.');
	}
	process.exitCode = 1;
});
