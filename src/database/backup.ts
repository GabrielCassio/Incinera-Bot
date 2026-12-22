import { chmodSync, existsSync, linkSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Database } from 'bun:sqlite';
import { validateSupportedSchema } from './migrations';

export interface DatabaseFileResult {
	path: string;
	sizeBytes: number;
	schemaVersion: number;
}

function assertDatabase(database: Database): number {
	const integrity = database.query<{ integrity_check: string }, []>('PRAGMA integrity_check').all();
	if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
		throw new Error('SQLite integrity check failed.');
	}

	return validateSupportedSchema(database);
}

function ensurePrivateDirectory(path: string): void {
	mkdirSync(path, { recursive: true, mode: 0o700 });
	const directory = statSync(path);
	if (!directory.isDirectory() || (directory.mode & 0o077) !== 0) {
		throw new Error('Backup directory must be a directory accessible only to its owner (mode 0700).');
	}
}

async function createDatabaseFile(sourcePath: string, destinationPath: string): Promise<DatabaseFileResult> {
	if (sourcePath === ':memory:' || destinationPath === ':memory:') {
		throw new Error('Source and destination must be different SQLite file paths.');
	}
	const source = resolve(sourcePath);
	const destination = resolve(destinationPath);
	if (source === destination) {
		throw new Error('Source and destination must be different SQLite file paths.');
	}
	if (!(await Bun.file(source).exists())) {
		throw new Error('SQLite source file does not exist.');
	}
	if (await Bun.file(destination).exists()) {
		throw new Error('SQLite destination already exists; refusing to overwrite it.');
	}

	const directory = dirname(destination);
	ensurePrivateDirectory(directory);
	const temporaryPath = resolve(directory, `.${basename(destination)}.${randomUUID()}.partial`);

	try {
		const sourceDatabase = new Database(source, { readonly: true });
		let sourceSchemaVersion: number;
		try {
			sourceSchemaVersion = assertDatabase(sourceDatabase);
			sourceDatabase.query('VACUUM INTO ?').run(temporaryPath);
		} finally {
			sourceDatabase.close();
		}

		const snapshot = new Database(temporaryPath, { readonly: true });
		try {
			if (assertDatabase(snapshot) !== sourceSchemaVersion) {
				throw new Error('SQLite snapshot schema version does not match the source database.');
			}
		} finally {
			snapshot.close();
		}

		chmodSync(temporaryPath, 0o600);
		linkSync(temporaryPath, destination);
		unlinkSync(temporaryPath);
		return {
			path: destination,
			sizeBytes: statSync(destination).size,
			schemaVersion: sourceSchemaVersion,
		};
	} catch (error) {
		if (existsSync(temporaryPath)) {
			unlinkSync(temporaryPath);
		}
		throw error;
	}
}

export function createDatabaseBackup(sourcePath: string, destinationPath: string): Promise<DatabaseFileResult> {
	return createDatabaseFile(sourcePath, destinationPath);
}

export function restoreDatabaseBackup(backupPath: string, destinationPath: string): Promise<DatabaseFileResult> {
	return createDatabaseFile(backupPath, destinationPath);
}
