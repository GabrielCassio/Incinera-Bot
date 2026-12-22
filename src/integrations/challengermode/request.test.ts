import { describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout, RequestTimeoutError, retryAfterSeconds } from './request';

describe('Challengermode request helpers', () => {
	it('aborts requests that exceed the configured timeout', async () => {
		const fetcher = vi.fn<typeof fetch>().mockImplementation(
			(_input, init) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(new DOMException('Request aborted.', 'AbortError')), { once: true });
				}),
		);

		await expect(fetchWithTimeout(fetcher, 'https://example.test', {}, 5, 'Timed out.')).rejects.toMatchObject({
			name: 'RequestTimeoutError',
			message: 'Timed out.',
		} satisfies Partial<RequestTimeoutError>);
	});

	it('parses Retry-After HTTP dates as seconds from the current time', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
		try {
			const retryAt = new Date('2030-01-01T00:00:05.000Z').toUTCString();
			expect(retryAfterSeconds(new Response(null, { headers: { 'Retry-After': retryAt } }))).toBe(5);
		} finally {
			vi.useRealTimers();
		}
	});
});
