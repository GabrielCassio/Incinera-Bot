import { PermissionFlagsBits, REST, Routes, SlashCommandBuilder, type ChatInputCommandInteraction, type Client } from 'discord.js';
import type { TournamentRepository } from '../../database/tournament-repository';
import type { MonitorService } from '../../modules/monitoring/monitor-service';
import type { MonitorScheduler } from '../../modules/monitoring/scheduler';
import { createLogger } from '../../logger';

const logger = createLogger('info');

export function monitorCommand() {
	return new SlashCommandBuilder()
		.setName('monitor')
		.setDescription('Administra o monitor de campeonatos da AcadArena.')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addSubcommand((command) => command.setName('status').setDescription('Exibe o estado do monitor.'))
		.addSubcommand((command) => command.setName('scan').setDescription('Executa uma consulta manual.'))
		.addSubcommand((command) => command.setName('recent').setDescription('Lista campeonatos identificados recentemente.'))
		.addSubcommand((command) => command.setName('help').setDescription('Exibe os comandos disponíveis.'));
}

export async function registerMonitorCommand(rest: REST, clientId: string, guildId: string): Promise<void> {
	const collectionRoute = Routes.applicationGuildCommands(clientId, guildId);
	const commands: unknown = await rest.get(collectionRoute);
	if (!Array.isArray(commands)) {
		throw new Error('Discord returned an invalid guild command list.');
	}

	const existing = commands.find(
		(command): command is { id: string; name: string } =>
			typeof command === 'object' &&
			command !== null &&
			'id' in command &&
			typeof command.id === 'string' &&
			'name' in command &&
			command.name === 'monitor',
	);
	if (existing) {
		await rest.patch(Routes.applicationGuildCommand(clientId, guildId, existing.id), {
			body: monitorCommand().toJSON(),
		});
		return;
	}
	await rest.post(collectionRoute, { body: monitorCommand().toJSON() });
}

export async function handleMonitorCommand(
	interaction: ChatInputCommandInteraction,
	monitor: MonitorService,
	scheduler: MonitorScheduler,
	repository: TournamentRepository,
	client: Client,
	pollIntervalSeconds: number,
	environment: string,
	dryRun: boolean,
): Promise<void> {
	if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
		await interaction.reply({
			content: 'Você não tem permissão para administrar o monitor.',
			ephemeral: true,
			allowedMentions: { parse: [] },
		});
		return;
	}

	switch (interaction.options.getSubcommand()) {
		case 'status': {
			const stats = repository.stats();
			const lastScanAt = monitor.getLastScanAt();
			const lastScanResult = monitor.getLastScanResult();
			const nextScanAt = scheduler.getNextScanAt();
			const lastError = monitor.getLastError();
			await interaction.reply({
				content: [
					`Discord: ${client.isReady() ? 'conectado' : 'desconectado'}`,
					`Monitoramento: ${scheduler.isRunning() ? 'ativo' : 'inativo'}`,
					`Ambiente Challengermode: ${environment}`,
					`Modo dry-run: ${dryRun ? 'ativo (nenhuma mensagem será enviada)' : 'inativo'}`,
					`Última consulta: ${lastScanAt ? `<t:${Math.floor(lastScanAt.getTime() / 1000)}:R>` : 'ainda não executada'}`,
					`Próxima consulta: ${nextScanAt ? `<t:${Math.floor(nextScanAt.getTime() / 1000)}:R>` : 'não agendada'}`,
					`Último ciclo: ${lastScanResult ? `${lastScanResult.returned} retornados, ${lastScanResult.eligible} elegíveis, ${lastScanResult.discovered} novos, ${lastScanResult.alreadyTracked} já acompanhados, ${lastScanResult.duplicateRows} duplicados (${lastScanResult.durationMs}ms)` : 'sem ciclo concluído'}`,
					`Campeonatos identificados: ${stats.identified}`,
					`Notificações enviadas: ${stats.sent}`,
					`Notificações pendentes: ${stats.pending}`,
					`Intervalo: ${pollIntervalSeconds}s`,
					`Último erro: ${lastError ? lastError.slice(0, 500) : 'nenhum'}`,
				].join('\n'),
				ephemeral: true,
				allowedMentions: { parse: [] },
			});
			return;
		}
		case 'scan': {
			await interaction.deferReply({ ephemeral: true });
			const result = await monitor.scan();
			await interaction.editReply(
				`Consulta concluída às ${result.checkedAt.toLocaleString('pt-BR')}. ` +
					`${result.returned} campeonato(s) retornado(s), ${result.eligible} elegível(is), ` +
					`${result.discovered} novo(s), ${result.alreadyTracked} já acompanhado(s), ` +
					`${result.pending} pendente(s), ${result.notificationFailures} falha(s) de notificação.` +
					(dryRun ? ' Dry-run está ativo; as notificações permanecem pendentes.' : ''),
			);
			return;
		}
		case 'recent': {
			const recent = repository.recent(10);
			const lines = recent.map((tournament) => {
				const name = escapeMarkdown(tournament.name).replace(/\s+/g, ' ').slice(0, 100);
				const url = safeHttpsUrl(tournament.url);
				const title = url ? `[${name}](${url})` : name;
				const discoveredAt = Date.parse(tournament.discoveredAt);
				const discovered = Number.isFinite(discoveredAt) ? `<t:${Math.floor(discoveredAt / 1000)}:R>` : 'data desconhecida';
				return `• ${title} — ${escapeMarkdown(tournament.game).slice(0, 100)} · ${tournament.state} · ${discovered}`;
			});
			const content = lines.reduce((result, line) => {
				if (result.length + line.length + 1 > 1900) {
					return result;
				}
				return result ? `${result}\n${line}` : line;
			}, '');
			await interaction.reply({
				content: content || 'Nenhum campeonato foi identificado ainda.',
				ephemeral: true,
				allowedMentions: { parse: [] },
			});
			return;
		}
		case 'help':
			await interaction.reply({
				content: [
					'`/monitor status` — estado e estatísticas do monitor.',
					'`/monitor scan` — consulta manual respeitando a deduplicação.',
					'`/monitor recent` — campeonatos identificados recentemente.',
					'`/monitor help` — esta ajuda.',
				].join('\n'),
				ephemeral: true,
				allowedMentions: { parse: [] },
			});
			return;
		default:
			await interaction.reply({
				content: 'Subcomando desconhecido.',
				ephemeral: true,
				allowedMentions: { parse: [] },
			});
	}
}

function safeHttpsUrl(value: string): string | undefined {
	try {
		const url = new URL(value);
		const normalized = url.toString();
		return url.protocol === 'https:' && normalized.length <= 1000
			? normalized.replace(/[()]/g, (character) => encodeURIComponent(character))
			: undefined;
	} catch {
		return undefined;
	}
}

function escapeMarkdown(value: string): string {
	return value.replace(/([\\`*_{}[\]()#+\-.!|>~])/g, '\\$1').replace(/@/g, '@\u200b');
}

export function registerMonitorInteractions(
	client: Client,
	monitor: MonitorService,
	scheduler: MonitorScheduler,
	repository: TournamentRepository,
	pollIntervalSeconds: number,
	environment: string,
	dryRun: boolean,
): void {
	client.on('interactionCreate', (interaction) => {
		if (!interaction.isChatInputCommand() || interaction.commandName !== 'monitor') {
			return;
		}
		void handleMonitorCommand(interaction, monitor, scheduler, repository, client, pollIntervalSeconds, environment, dryRun).catch(
			async (error: unknown) => {
				logger.error('Monitor command failed.', {
					error: error instanceof Error ? error.message : 'Unknown error',
				});
				if (interaction.deferred || interaction.replied) {
					await interaction.editReply({
						content: 'Não foi possível concluir o comando.',
						allowedMentions: { parse: [] },
					});
				} else {
					await interaction.reply({
						content: 'Não foi possível concluir o comando.',
						ephemeral: true,
						allowedMentions: { parse: [] },
					});
				}
			},
		);
	});
}
