import { resolve } from 'node:path';
import { createDatabaseBackup } from '../database/backup';

async function main(): Promise<void> {
	const sourcePath = resolve(Bun.env.DATABASE_PATH?.trim() || './data/database.sqlite');
	const backupDirectory = resolve(process.argv[2] || './backups');
	const timestamp = new Date().toISOString().replaceAll(':', '-');
	const destinationPath = resolve(backupDirectory, `acadarena-monitor-${timestamp}.sqlite`);
	const result = await createDatabaseBackup(sourcePath, destinationPath);
	console.info(JSON.stringify({ message: 'SQLite backup created and integrity-checked.', ...result }));
}

main().catch((error: unknown) => {
	console.error(
		JSON.stringify({
			message: 'SQLite backup failed.',
			error: error instanceof Error ? error.message : 'Unknown error',
		}),
	);
	process.exitCode = 1;
});
