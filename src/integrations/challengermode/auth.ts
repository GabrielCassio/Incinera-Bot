import { ChallengermodeHttpError, ChallengermodeResponseError } from './errors';
import { fetchWithTimeout, isAbortError, RequestTimeoutError, retryAfterSeconds } from './request';

const ACCESS_KEY_URL = 'https://publicapi.challengermode.com/mk1/v1/auth/access_keys';
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

interface AccessKeyResponse {
	value: string;
	expiresAt: string;
}

export interface AccessToken {
	value: string;
	expiresAt: number;
}

export type FetchFunction = typeof fetch;

function isAccessKeyResponse(value: unknown): value is AccessKeyResponse {
	if (typeof value !== 'object' || value === null) {
		return false;
	}

	const data = value as Record<string, unknown>;
	return typeof data.value === 'string' && data.value.length > 0 && typeof data.expiresAt === 'string';
}

export class ChallengermodeAuth {
	private cachedToken: AccessToken | undefined;
	private pendingRefresh: Promise<AccessToken> | undefined;

	constructor(
		private readonly refreshKey: string,
		private readonly fetcher: FetchFunction = fetch,
		private readonly now: () => number = Date.now,
		private readonly wait: (milliseconds: number) => Promise<void> = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
		private readonly timeoutMs = REQUEST_TIMEOUT_MS,
	) {
		if (!refreshKey.trim()) {
			throw new Error('CHALLENGERMODE_REFRESH_KEY is required.');
		}
	}

	async getAccessToken(): Promise<AccessToken> {
		if (this.cachedToken && this.cachedToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS > this.now()) {
			return this.cachedToken;
		}

		this.pendingRefresh ??= this.fetchAccessToken().finally(() => {
			this.pendingRefresh = undefined;
		});
		return this.pendingRefresh;
	}

	invalidate(tokenValue?: string): void {
		if (!tokenValue || this.cachedToken?.value === tokenValue) {
			this.cachedToken = undefined;
		}
	}

	private async fetchAccessToken(): Promise<AccessToken> {
		let response: Response | undefined;
		for (let attempt = 0; attempt < 3; attempt++) {
			try {
				response = await fetchWithTimeout(
					this.fetcher,
					ACCESS_KEY_URL,
					{
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ refreshKey: this.refreshKey }),
					},
					this.timeoutMs,
					'Challengermode authentication request timed out.',
				);
			} catch (error) {
				if (attempt === 2) {
					if (error instanceof RequestTimeoutError) {
						throw error;
					}
					throw new Error('Unable to reach the Challengermode authentication service.', { cause: error });
				}
				await this.wait(this.backoff(attempt));
				continue;
			}

			if (response.ok || (response.status !== 429 && response.status < 500) || attempt === 2) {
				break;
			}
			await this.wait((retryAfterSeconds(response) ?? this.backoff(attempt)) * 1000);
		}

		if (!response) {
			throw new Error('Unable to reach the Challengermode authentication service.');
		}
		if (!response.ok) {
			throw new ChallengermodeHttpError(
				`Challengermode authentication failed with HTTP ${response.status}.`,
				response.status,
				retryAfterSeconds(response),
			);
		}

		let payload: unknown;
		try {
			payload = await response.json();
		} catch (error) {
			if (isAbortError(error)) {
				throw new RequestTimeoutError('Challengermode authentication response timed out.');
			}
			throw new ChallengermodeResponseError('Challengermode authentication returned invalid JSON.');
		}

		if (!isAccessKeyResponse(payload)) {
			throw new ChallengermodeResponseError('Challengermode authentication response is missing token fields.');
		}

		const expiresAt = Date.parse(payload.expiresAt);
		if (!Number.isFinite(expiresAt) || expiresAt <= this.now()) {
			throw new ChallengermodeResponseError('Challengermode authentication returned an invalid token expiry.');
		}

		const token = { value: payload.value, expiresAt };
		this.cachedToken = token;
		return token;
	}

	private backoff(attempt: number): number {
		return Math.min(1 * 2 ** attempt, 10);
	}
}
