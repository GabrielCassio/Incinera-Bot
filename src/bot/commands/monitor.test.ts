import { describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits, Routes, type REST } from 'discord.js';
import { handleMonitorCommand, monitorCommand, registerMonitorCommand } from './monitor';

describe('monitorCommand', () => {
	it('registers status, scan, recent and help under the Manage Server permission', () => {
		const command = monitorCommand().toJSON();

		expect(command.name).toBe('monitor');
		expect(command.default_member_permissions).toBeDefined();
		expect(command.options?.map((option) => option.name)).toEqual(['status', 'scan', 'recent', 'help']);
	});

	it('updates only its existing guild command and preserves other application commands', async () => {
		const rest = {
			get: vi.fn().mockResolvedValue([
				{ id: 'existing-monitor', name: 'monitor' },
				{ id: 'other-command', name: 'other' },
			]),
			patch: vi.fn().mockResolvedValue({}),
			post: vi.fn(),
			put: vi.fn(),
		} as unknown as REST;
		await registerMonitorCommand(rest, 'client-1', 'guild-1');
		expect(rest.get).toHaveBeenCalledWith(Routes.applicationGuildCommands('client-1', 'guild-1'));
		expect(rest.patch).toHaveBeenCalledWith(
			Routes.applicationGuildCommand('client-1', 'guild-1', 'existing-monitor'),
			expect.objectContaining({ body: expect.objectContaining({ name: 'monitor' }) }),
		);
		expect(rest.put).not.toHaveBeenCalled();
		expect(rest.post).not.toHaveBeenCalled();
	});

	it('creates only the monitor guild command when it is not registered', async () => {
		const rest = {
			get: vi.fn().mockResolvedValue([{ id: 'other-command', name: 'other' }]),
			post: vi.fn().mockResolvedValue({}),
		} as unknown as REST;
		await registerMonitorCommand(rest, 'client-1', 'guild-1');
		expect(rest.post).toHaveBeenCalledWith(
			Routes.applicationGuildCommands('client-1', 'guild-1'),
			expect.objectContaining({ body: expect.objectContaining({ name: 'monitor' }) }),
		);
	});

	it('rejects users without Manage Server before running admin operations', async () => {
		const interaction = {
			memberPermissions: { has: vi.fn(() => false) },
			reply: vi.fn().mockResolvedValue(undefined),
		};
		const monitor = { scan: vi.fn(), getLastScanAt: vi.fn(), getLastError: vi.fn() };

		await handleMonitorCommand(interaction as never, monitor as never, {} as never, {} as never, {} as never, 300, 'sandbox', true);
		expect(interaction.memberPermissions.has).toHaveBeenCalledWith(PermissionFlagsBits.ManageGuild);
		expect(monitor.scan).not.toHaveBeenCalled();
		expect(interaction.reply).toHaveBeenCalledWith(
			expect.objectContaining({ ephemeral: true, content: expect.stringContaining('não tem permissão') }),
		);
	});

	it('shows Discord connection, Sandbox, dry-run, scan times and errors in status', async () => {
		const checkedAt = new Date('2030-01-01T00:00:00.000Z');
		const nextScanAt = new Date('2030-01-01T00:05:00.000Z');
		const interaction = {
			memberPermissions: { has: vi.fn(() => true) },
			options: { getSubcommand: () => 'status' },
			reply: vi.fn().mockResolvedValue(undefined),
		};
		const monitor = {
			getLastScanAt: () => checkedAt,
			getLastScanResult: () => ({
				returned: 4,
				eligible: 3,
				discovered: 2,
				alreadyTracked: 1,
				duplicateRows: 0,
				durationMs: 125,
			}),
			getLastError: () => 'API temporarily unavailable',
		};
		const scheduler = { isRunning: () => true, getNextScanAt: () => nextScanAt };
		const repository = { stats: () => ({ identified: 4, sent: 2, pending: 1 }) };
		const client = { isReady: () => true };

		await handleMonitorCommand(
			interaction as never,
			monitor as never,
			scheduler as never,
			repository as never,
			client as never,
			300,
			'sandbox',
			true,
		);
		const reply = interaction.reply.mock.calls[0]?.[0];
		expect(reply.content).toContain('Discord: conectado');
		expect(reply.content).toContain('Ambiente Challengermode: sandbox');
		expect(reply.content).toContain('Modo dry-run: ativo');
		expect(reply.content).toContain('4 retornados, 3 elegíveis');
		expect(reply.content).toContain('API temporarily unavailable');
	});

	it('runs a manual scan and clearly reports dry-run delivery behavior', async () => {
		const interaction = {
			memberPermissions: { has: vi.fn(() => true) },
			options: { getSubcommand: () => 'scan' },
			deferReply: vi.fn().mockResolvedValue(undefined),
			editReply: vi.fn().mockResolvedValue(undefined),
		};
		const monitor = {
			scan: vi.fn().mockResolvedValue({
				checkedAt: new Date('2030-01-01T00:00:00.000Z'),
				discovered: 2,
				pending: 2,
			}),
		};

		await handleMonitorCommand(interaction as never, monitor as never, {} as never, {} as never, {} as never, 300, 'sandbox', true);
		expect(monitor.scan).toHaveBeenCalledTimes(1);
		expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining('permanecem pendentes'));
	});

	it('shows recent discovery times and only links valid HTTPS tournament URLs', async () => {
		const interaction = {
			memberPermissions: { has: vi.fn(() => true) },
			options: { getSubcommand: () => 'recent' },
			reply: vi.fn().mockResolvedValue(undefined),
		};
		const repository = {
			recent: () => [
				{
					name: '@everyone Finals',
					game: 'Test Game',
					state: 'OPEN',
					discoveredAt: '2030-01-01T00:00:00.000Z',
					url: 'https://example.test/tournament',
				},
				{
					name: 'Unsafe link',
					game: 'Test Game',
					state: 'OPEN',
					discoveredAt: '2030-01-01T00:00:00.000Z',
					url: 'javascript:alert(1)',
				},
			],
		};

		await handleMonitorCommand(interaction as never, {} as never, {} as never, repository as never, {} as never, 300, 'sandbox', true);
		const content = interaction.reply.mock.calls[0]?.[0].content as string;
		expect(content).toContain('@\u200b');
		expect(content).toContain('<t:');
		expect(content).toContain('https://example.test/tournament');
		expect(content).not.toContain('javascript:');
	});
});
