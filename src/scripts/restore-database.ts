import { resolve } from 'node:path';
import { restoreDatabaseBackup } from '../database/backup';

async function main(): Promise<void> {
	const [backupPath, destinationPath] = process.argv.slice(2);
	if (!backupPath || !destinationPath) {
		throw new Error('Usage: bun run db:restore -- <backup.sqlite> <new-database.sqlite>');
	}

	const result = await restoreDatabaseBackup(resolve(backupPath), resolve(destinationPath));
	console.info(JSON.stringify({ message: 'SQLite backup restored and integrity-checked.', ...result }));
}

main().catch((error: unknown) => {
	console.error(
		JSON.stringify({
			message: 'SQLite restore failed.',
			error: error instanceof Error ? error.message : 'Unknown error',
		}),
	);
	process.exitCode = 1;
});
