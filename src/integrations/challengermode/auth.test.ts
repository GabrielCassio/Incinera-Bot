import { describe, expect, it, vi } from 'vitest';
import { ChallengermodeAuth } from './auth';

function tokenResponse(value = 'test-access-token', expiresAt = '2030-01-01T00:20:00.000Z'): Response {
	return new Response(JSON.stringify({ value, expiresAt }), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
	});
}

describe('ChallengermodeAuth', () => {
	it('exchanges the refresh key and caches the access token in memory', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(tokenResponse());
		const auth = new ChallengermodeAuth('local-test-refresh-key', fetcher, () => Date.parse('2030-01-01T00:00:00Z'));

		const first = await auth.getAccessToken();
		const second = await auth.getAccessToken();

		expect(first).toEqual({ value: 'test-access-token', expiresAt: Date.parse('2030-01-01T00:20:00Z') });
		expect(second).toBe(first);
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(fetcher).toHaveBeenCalledWith(
			'https://publicapi.challengermode.com/mk1/v1/auth/access_keys',
			expect.objectContaining({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ refreshKey: 'local-test-refresh-key' }),
			}),
		);
	});

	it('shares a single in-flight token refresh between concurrent callers', async () => {
		let resolveResponse: ((response: Response) => void) | undefined;
		const fetcher = vi.fn<typeof fetch>().mockImplementation(
			() =>
				new Promise((resolve) => {
					resolveResponse = resolve;
				}),
		);
		const auth = new ChallengermodeAuth('local-test-refresh-key', fetcher, () => 0);
		const first = auth.getAccessToken();
		const second = auth.getAccessToken();
		resolveResponse?.(tokenResponse());

		expect(await Promise.all([first, second])).toHaveLength(2);
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('refreshes before the returned expiry', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('first', '2030-01-01T00:01:00Z'))
			.mockResolvedValueOnce(tokenResponse('second', '2030-01-01T00:20:00Z'));
		let now = Date.parse('2030-01-01T00:00:00Z');
		const auth = new ChallengermodeAuth('local-test-refresh-key', fetcher, () => now);

		expect((await auth.getAccessToken()).value).toBe('first');
		now += 1;
		expect((await auth.getAccessToken()).value).toBe('second');
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('does not include the refresh key in authentication errors', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
		const auth = new ChallengermodeAuth('never-log-this-key', fetcher);

		await expect(auth.getAccessToken()).rejects.toThrow('HTTP 401');
		await expect(auth.getAccessToken()).rejects.not.toThrow('never-log-this-key');
	});

	it('rejects responses without an explicit valid expiry', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ value: 'token' }), { status: 200 }));
		const auth = new ChallengermodeAuth('local-test-refresh-key', fetcher);

		await expect(auth.getAccessToken()).rejects.toThrow('missing token fields');
	});

	it('retries transient rate-limit failures without logging credentials', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '1' } }))
			.mockResolvedValueOnce(tokenResponse());
		const wait = vi.fn(async () => {});
		const auth = new ChallengermodeAuth('local-test-refresh-key', fetcher, Date.now, wait);

		await expect(auth.getAccessToken()).resolves.toMatchObject({ value: 'test-access-token' });
		expect(fetcher).toHaveBeenCalledTimes(2);
		expect(wait).toHaveBeenCalledWith(1_000);
	});

	it('surfaces a timeout from the authentication service without exposing the refresh key', async () => {
		const fetcher = vi.fn<typeof fetch>().mockImplementation(
			(_input, init) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(new DOMException('Request aborted.', 'AbortError')), { once: true });
				}),
		);
		const auth = new ChallengermodeAuth('secret-refresh-key', fetcher, Date.now, async () => {}, 5);

		await expect(auth.getAccessToken()).rejects.toThrow('Challengermode authentication request timed out.');
		expect(fetcher).toHaveBeenCalledTimes(3);
	});
});
