import { REST } from 'discord.js';
import { registerMonitorCommand } from '../bot/commands/monitor';

function requiredEnvironmentValue(name: string): string {
	const value = Bun.env[name]?.trim();
	if (!value) {
		throw new Error(`${name} must be configured.`);
	}
	return value;
}

async function main(): Promise<void> {
	const token = requiredEnvironmentValue('BOT_TOKEN');
	const clientId = requiredEnvironmentValue('CLIENT_ID');
	const guildId = requiredEnvironmentValue('GUILD_ID');
	const rest = new REST({ version: '10' }).setToken(token);
	await registerMonitorCommand(rest, clientId, guildId);
	console.info('Guild-scoped /monitor command registered or updated; other guild commands were preserved.');
}

main().catch((error: unknown) => {
	console.error(
		JSON.stringify({
			level: 'error',
			message: 'Unable to register Discord slash commands.',
			error: error instanceof Error ? error.message : 'Unknown error',
		}),
	);
	process.exitCode = 1;
});
