export class RequestTimeoutError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RequestTimeoutError';
	}
}

export async function fetchWithTimeout(
	fetcher: typeof fetch,
	url: string,
	init: RequestInit,
	timeoutMs: number,
	timeoutMessage: string,
): Promise<Response> {
	const signal = AbortSignal.timeout(timeoutMs);
	try {
		return await fetcher(url, { ...init, signal });
	} catch (error) {
		if (signal.aborted || isAbortError(error)) {
			throw new RequestTimeoutError(timeoutMessage);
		}
		throw error;
	}
}

export function isAbortError(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'name' in error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function retryAfterSeconds(response: Response): number | undefined {
	const value = response.headers.get('retry-after');
	if (!value) {
		return undefined;
	}
	const seconds = Number(value);
	if (Number.isFinite(seconds)) {
		return Math.max(0, seconds);
	}
	const date = Date.parse(value);
	return Number.isNaN(date) ? undefined : Math.max(0, (date - Date.now()) / 1000);
}
