import { describe, expect, it, vi } from 'vitest';
import { ChallengermodeAuth } from './auth';
import { ChallengermodeGraphqlClient } from './graphql';
import { ChallengermodeGraphqlError } from './errors';

function tokenResponse(value: string): Response {
	return new Response(JSON.stringify({ value, expiresAt: '2030-01-01T00:20:00.000Z' }), { status: 200 });
}

describe('ChallengermodeGraphqlClient', () => {
	it('sends authenticated GraphQL POST requests and returns data', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('access-token'))
			.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ping: true } }), { status: 200 }));
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher);

		await expect(client.query<{ ping: boolean }>('query { ping }')).resolves.toEqual({ ping: true });
		expect(fetcher).toHaveBeenNthCalledWith(
			2,
			'https://publicapi.challengermode.com/graphql/',
			expect.objectContaining({
				method: 'POST',
				headers: expect.objectContaining({ Authorization: 'Bearer access-token' }),
			}),
		);
	});

	it('renews the access token and retries once after HTTP 401', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('expired-token'))
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(tokenResponse('new-token'))
			.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher, async () => {});

		await expect(client.query<{ ok: boolean }>('query { ok }')).resolves.toEqual({ ok: true });
		expect(fetcher).toHaveBeenCalledTimes(4);
	});

	it('surfaces GraphQL errors instead of treating them as empty data', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('access-token'))
			.mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ message: 'Not authorized' }] }), { status: 200 }));
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher);

		await expect(client.query('query { privateData }')).rejects.toBeInstanceOf(ChallengermodeGraphqlError);
	});

	it('classifies Challengermode authentication error codes separately', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('access-token'))
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						errors: [{ message: 'Not authenticated', extensions: { code: 'AUTH_NOT_AUTHENTICATED' } }],
					}),
					{ status: 200 },
				),
			);
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher);

		try {
			await client.query('query { privateData }');
			throw new Error('Expected the query to fail.');
		} catch (error) {
			expect(error).toBeInstanceOf(ChallengermodeGraphqlError);
			expect((error as ChallengermodeGraphqlError).isAuthenticationError()).toBe(true);
		}
	});

	it('retries transient rate-limit errors', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('access-token'))
			.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '1' } }))
			.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
		const wait = vi.fn(async () => {});
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher, wait);

		await expect(client.query<{ ok: boolean }>('query { ok }')).resolves.toEqual({ ok: true });
		expect(wait).toHaveBeenCalledWith(1_000);
	});

	it('fails explicitly when access-token renewal after HTTP 401 fails', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('expired-token'))
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(new Response(null, { status: 401 }));
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher, async () => {});

		await expect(client.query('query { privateData }')).rejects.toThrow('HTTP 401');
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it('surfaces a timeout from the GraphQL service after bounded retries', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(tokenResponse('access-token'))
			.mockImplementation(
				(_input, init) =>
					new Promise<Response>((_resolve, reject) => {
						init?.signal?.addEventListener('abort', () => reject(new DOMException('Request aborted.', 'AbortError')), { once: true });
					}),
			);
		const client = new ChallengermodeGraphqlClient(new ChallengermodeAuth('refresh', fetcher), fetcher, async () => {}, 2, 5);

		await expect(client.query('query { ping }')).rejects.toThrow('Challengermode GraphQL request timed out.');
		expect(fetcher).toHaveBeenCalledTimes(3);
	});
});
