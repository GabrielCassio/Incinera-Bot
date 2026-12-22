# Setup, workflow e testes

## Requisitos

- Bun 1.4 ou posterior, conforme o README da aplicação.
- Dependências definidas por `src/package.json` e `src/bun.lock`.
- Stack declarada: TypeScript `^5.9.3`, discord.js `^14.27.0`, Vitest `^5.0.2`,
  ESLint `>=10.4` e Prettier `>=3`; SQLite vem de `bun:sqlite`, sem pacote adicional.
- Para executar o bot: aplicação Discord, guild/canal autorizados e credenciais Challengermode
  Sandbox.

Não há workflow CI do GitHub Actions no repositório. O `Dockerfile` da raiz é um artefato do
template anterior (Fastify/Drizzle) e não representa o app de Discord; não o use como procedimento
de build/deploy.

## Instalação e execução local

Execute a partir da pasta `src/`:

```sh
bun install
cp .env.example .env
# Preencha o arquivo localmente; não imprima nem compartilhe segredos.
chmod 600 .env
bun run dev
```

`bun run dev` usa `bun --watch`; `bun run start` inicia o processo sem watch. O arquivo `.env`
deve conter a configuração necessária descrita em [configuração](../operations/configuration.md).
Os testes não precisam de credenciais nem de chamadas externas.

## Comandos de qualidade disponíveis

| Comando                                         | Resultado                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------- |
| `bun run build`                                 | Executa `tsc --noEmit`.                                                           |
| `bun run lint`                                  | Executa ESLint no pacote.                                                         |
| `bun run format:check`                          | Verifica Prettier sem gravar arquivos.                                            |
| `bun run test`                                  | Executa `vitest run`.                                                             |
| `bun run test:watch`                            | Inicia Vitest em modo watch.                                                      |
| `bun run register:commands`                     | Registra/atualiza o `/monitor` no guild configurado; faz chamada real ao Discord. |
| `bun run verify:challengermode`                 | Faz chamadas reais de leitura à Challengermode Sandbox.                           |
| `bun run db:backup -- <diretório>`              | Cria snapshot validado do `DATABASE_PATH`.                                        |
| `bun run db:restore -- <backup> <destino-novo>` | Restaura para um caminho novo e validado.                                         |

Validação completa:

```sh
bun run build
bun run lint
bun run format:check
bun run test
```

`bun run test` usa Vitest porque é o runner declarado no `package.json`; os arquivos seguem
`*.test.ts`. A configuração habilita globals e inclui todos os testes TypeScript do pacote, exceto
`node_modules` e `e2e`.

## Convenções de código

- TypeScript em modo `strict`, módulo ESNext e resolução de módulos `bundler`.
- `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch` e `noImplicitOverride` estão ativos.
- Prettier define aspas simples, tabs e `printWidth: 150`; rode o formatador somente nos arquivos
  da mudança, depois `bun run format:check`.
- ESLint aplica regras TypeScript e exige tratar promises não aguardadas (`no-floating-promises`).
  Evite `any`, casts sem validação e `catch` que esconda erros.
- Separe tipos internos dos tipos de Discord/GraphQL; valide dados externos antes de usá-los.
- Logs passam pelo logger estruturado; não inclua tokens, refresh keys ou payloads desnecessários.
- Use imports explícitos e mantenha responsabilidades nos módulos existentes; não introduza
  abstrações genéricas sem necessidade comprovada.

## Estratégia de testes existente

- Regras de configuração, mapper Challengermode, auth, HTTP/GraphQL, monitor, scheduler, embeds e
  comandos usam Vitest e mocks.
- Persistência usa `TournamentRepository(':memory:')` ou diretórios temporários.
- Migrações cobrem versão legada, preservação, rollback e versão futura.
- Backup/restore exercita WAL com escritor separado e cópia restaurada isolada.
- Testes Discord substituem `Client`/channel/send por doubles; não são chamadas reais.
- O script `verify:challengermode` é uma verificação externa separada, não faz parte da suite.

## Teste de alteração de ponta a ponta

Para uma mudança de domínio, teste a regra e a persistência sem inicializar o cliente Discord.
Para um caminho de falha externo, injete mock que rejeita ou retorna status relevante e confirme
que o erro não vira sucesso vazio. Para migrações/backups, crie banco temporário por teste e
feche-o em `finally`/hook de limpeza. Não use o banco definido no `.env`.

Exemplo reduzido baseado em `monitor-service.test.ts` (o fixture `tournament` é uma instância
sintética de `ChallengermodeTournament`):

```ts
const repository = new TournamentRepository(':memory:');
const notifier = {
	notify: vi.fn().mockRejectedValue(new Error('Discord unavailable')),
};
const monitor = new MonitorService({ getTournaments: vi.fn(async () => [tournament]) }, repository, notifier, 'space-1', 'notify');

try {
	const result = await monitor.scan();
	expect(result.notificationFailures).toBe(1);
	expect(repository.stats().pending).toBe(1);
} finally {
	repository.close();
}
```

O mock representa o notifier, não uma chamada real ao Discord. Outros exemplos concretos estão
em `src/modules/monitoring/monitor-service.test.ts`,
`src/database/tournament-repository.test.ts` e `src/database/migrations.test.ts`.

Veja [como estender o sistema](extending.md) e [como evoluir o banco](../database/migrations.md).
