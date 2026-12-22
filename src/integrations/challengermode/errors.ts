export class ChallengermodeHttpError extends Error {
	constructor(
		message: string,
		public readonly status: number,
		public readonly retryAfterSeconds?: number,
	) {
		super(message);
		this.name = 'ChallengermodeHttpError';
	}
}

export class ChallengermodeGraphqlError extends Error {
	constructor(public readonly errors: { message: string; code?: string }[]) {
		super(`Challengermode GraphQL error: ${errors.map((error) => error.message).join('; ')}`);
		this.name = 'ChallengermodeGraphqlError';
	}

	isAuthenticationError(): boolean {
		return this.errors.some((error) => error.code?.startsWith('AUTH_'));
	}
}

export class ChallengermodeResponseError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ChallengermodeResponseError';
	}
}
