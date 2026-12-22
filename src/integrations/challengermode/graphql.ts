import { ChallengermodeAuth, type FetchFunction } from './auth';
import { ChallengermodeGraphqlError, ChallengermodeHttpError, ChallengermodeResponseError } from './errors';
import { fetchWithTimeout, isAbortError, RequestTimeoutError, retryAfterSeconds } from './request';

const GRAPHQL_URL = 'https://publicapi.challengermode.com/graphql/';
const REQUEST_TIMEOUT_MS = 15_000;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

export interface ChallengermodeGraphqlQuery {
	query<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
}

export class ChallengermodeGraphqlClient implements ChallengermodeGraphqlQuery {
	constructor(
		private readonly auth: ChallengermodeAuth,
		private readonly fetcher: FetchFunction = fetch,
		private readonly wait: (milliseconds: number) => Promise<void> = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
		private readonly maxAttempts = 3,
		private readonly timeoutMs = REQUEST_TIMEOUT_MS,
	) {}

	async query<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
		for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
			const token = await this.auth.getAccessToken();
			let response: Response;
			try {
				response = await fetchWithTimeout(
					this.fetcher,
					GRAPHQL_URL,
					{
						method: 'POST',
						headers: {
							'Content-Type': 'application/json',
							Authorization: `Bearer ${token.value}`,
						},
						body: JSON.stringify({ query, variables }),
					},
					this.timeoutMs,
					'Challengermode GraphQL request timed out.',
				);
			} catch (error) {
				if (attempt + 1 === this.maxAttempts) {
					if (error instanceof RequestTimeoutError) {
						throw error;
					}
					throw new Error('Unable to reach the Challengermode GraphQL service.', { cause: error });
				}
				await this.wait(this.backoff(attempt));
				continue;
			}

			if (response.status === 401 && attempt === 0) {
				this.auth.invalidate(token.value);
				continue;
			}

			if (response.status === 429 || response.status >= 500) {
				if (attempt + 1 < this.maxAttempts) {
					await this.wait((retryAfterSeconds(response) ?? this.backoff(attempt)) * 1000);
					continue;
				}
			}

			if (!response.ok) {
				throw new ChallengermodeHttpError(
					`Challengermode GraphQL request failed with HTTP ${response.status}.`,
					response.status,
					retryAfterSeconds(response),
				);
			}

			let payload: unknown;
			try {
				payload = await response.json();
			} catch (error) {
				if (isAbortError(error)) {
					throw new RequestTimeoutError('Challengermode GraphQL response timed out.');
				}
				throw new ChallengermodeResponseError('Challengermode GraphQL response is invalid JSON.');
			}

			if (!isObject(payload)) {
				throw new ChallengermodeResponseError('Challengermode GraphQL response has an invalid shape.');
			}

			if ('errors' in payload && !Array.isArray(payload.errors)) {
				throw new ChallengermodeResponseError('Challengermode GraphQL errors field is invalid.');
			}

			if (Array.isArray(payload.errors) && payload.errors.length > 0) {
				const errors = payload.errors.map((error) => {
					if (!isObject(error)) {
						return { message: 'Unknown GraphQL error' };
					}
					const extensions = isObject(error.extensions) ? error.extensions : {};
					return {
						message: typeof error.message === 'string' ? error.message : 'Unknown GraphQL error',
						...(typeof extensions.code === 'string' ? { code: extensions.code } : {}),
					};
				});
				throw new ChallengermodeGraphqlError(errors);
			}

			if (!('data' in payload) || payload.data === undefined) {
				throw new ChallengermodeResponseError('Challengermode GraphQL response did not contain data.');
			}

			return payload.data as T;
		}

		throw new Error('Challengermode GraphQL request exhausted its retries.');
	}

	private backoff(attempt: number): number {
		return Math.min(1_000 * 2 ** attempt, 10_000);
	}
}
