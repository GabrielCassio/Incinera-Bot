export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
	debug(message: string, context?: Record<string, unknown>): void;
	info(message: string, context?: Record<string, unknown>): void;
	warn(message: string, context?: Record<string, unknown>): void;
	error(message: string, context?: Record<string, unknown>): void;
}

const priorities: Record<LogLevel, number> = {
	debug: 10,
	info: 20,
	warn: 30,
	error: 40,
};

export function createLogger(level: LogLevel): Logger {
	const write =
		(severity: LogLevel) =>
		(message: string, context: Record<string, unknown> = {}) => {
			if (priorities[severity] < priorities[level]) {
				return;
			}
			const entry = JSON.stringify({
				timestamp: new Date().toISOString(),
				level: severity,
				message,
				...context,
			});
			if (severity === 'error') {
				console.error(entry);
			} else if (severity === 'warn') {
				console.warn(entry);
			} else {
				console.info(entry);
			}
		};

	return {
		debug: write('debug'),
		info: write('info'),
		warn: write('warn'),
		error: write('error'),
	};
}
