# Como estender o sistema

O projeto não possui registry de plugins nem uma camada genérica de casos de uso. Adicione a
mudança no módulo existente que possui a responsabilidade, injete suas dependências pela
composition root e mantenha testes próximos ao código.

## Adicionar uma regra de monitoramento

1. Defina se a nova condição é interpretação do payload ou regra interna. Validação e
   normalização do retorno Challengermode pertencem a
   `src/integrations/challengermode/tournaments.ts`; elegibilidade e coordenação pertencem a
   `src/modules/monitoring/monitor-service.ts`.
2. Adicione o campo ao tipo `ChallengermodeTournament` somente se a resposta consultada o fornece
   e o mapper o valida. Não passe objetos GraphQL brutos ao monitor.
3. Se a regra depende apenas de dados atuais, mantenha-a sem estado persistente quando possível.
   Se precisar de novo estado durável, desenhe a migração antes de modificar o repositório.
4. Atualize `MonitorScanResult` e logs/comando de status se a métrica nova for operacionalmente
   relevante.
5. Teste elegibilidade positiva/negativa, mudança de estado, espaço incorreto, duplicatas e
   falha de API. Reutilize o fixture e o padrão de `monitor-service.test.ts`.

O monitor consulta todos os campeonatos da resposta e conta `returned`, `spaceMatched`,
`eligible`, `discovered`, `alreadyTracked`, `duplicateRows`, pendências e falhas individuais.
`syncBatch()` precede o envio e o conjunto `eligibleIds` do ciclo limita quais pendências são
tentadas.

## Adicionar um subcomando Discord

1. Adicione a definição em `monitorCommand()` de `src/bot/commands/monitor.ts`.
2. Implemente o `case` correspondente em `handleMonitorCommand()`.
3. Mantenha a verificação de `PermissionFlagsBits.ManageGuild` antes de qualquer operação
   administrativa. Respostas atuais são efêmeras e usam `allowedMentions` restritivo.
4. Se o novo subcomando exige serviço novo, injete-o no handler e atualize
   `registerMonitorInteractions()`/a composição em `src/index.ts`; evite importar singleton de
   cliente/banco diretamente.
5. Acrescente teste de schema do comando, autorização, resposta e caminhos de erro em
   `src/bot/commands/monitor.test.ts`.

O script de registro só conhece o comando `/monitor`, usa escopo guild-scoped e atualiza somente
esse comando. Uma nova raiz de comando exige ampliar explicitamente o registro e seus testes.
Não troque para registro global sem requisito e revisão operacional.

## Adicionar integração externa

Crie um módulo em `src/integrations/<provedor>/` com tipos, cliente/adaptador e erros próprios.
Use `fetch` nativo, timeout por `AbortSignal.timeout`, retries limitados e interpretação de
`Retry-After` quando a API documentar esses comportamentos. `request.ts` implementa helpers
específicos da integração atual; reaproveite-os somente se a semântica da nova API for a mesma.

Para GraphQL, siga o padrão do cliente atual: variável tipada, validação do envelope e tratamento
separado de HTTP errors, GraphQL errors e respostas inválidas. Para REST, valide `unknown` antes
de criar tipos internos. Nunca registre headers, refresh keys ou tokens. Use `vi.fn<typeof fetch>`
ou um `FetchFunction` injetado para testar sucesso, timeout, rate limit, erro permanente e JSON
malformado sem rede.

Autenticação Challengermode atual não é uma abstração genérica. Um provedor diferente deve ter
seu próprio ciclo de credenciais; não reutilize o token Challenger.

## Adicionar entidade ou persistência

1. Defina o modelo de domínio sem tipos de discord.js, `Database` ou payload GraphQL.
2. Crie/estenda um repositório responsável por serialização, leituras e escritas.
3. Atualize a migração versionada e o parser de payload, se os dados forem duráveis.
4. Faça operações correlatas em transação; não mantenha transação aberta durante I/O de rede.
5. Defina chaves, nulabilidade, estado inicial, índices e plano de compatibilidade.
6. Teste banco novo, banco anterior, rollback, valores opcionais, reabertura e duplicatas.

O repositório atual demonstra esse padrão em `TournamentRepository`: colunas consultáveis mais
`payload_json`, `syncBatch()` transacional, `listPending()` e `markSent()` com verificação de
linhas afetadas.

## Checklist de feature

- [ ] Responsabilidade e dono do módulo estão claros.
- [ ] Entradas externas são validadas e adaptadas a tipos internos.
- [ ] Erros são explícitos; nenhuma falha vira lista vazia/sucesso silencioso.
- [ ] Chamadas externas têm timeout/retry limitado apropriado à API.
- [ ] Mudanças persistentes têm migração versionada, transação e teste de upgrade.
- [ ] A concorrência e a idempotência foram consideradas.
- [ ] Logs incluem contexto operacional sem segredos.
- [ ] Testes usam mocks ou banco temporário, nunca recursos reais.
- [ ] Comandos/configuração/documentação e README foram atualizados.
- [ ] `build`, `lint`, `format:check` e `test` passam.

Continue em [testes e setup](setup-testing.md), [migrações](../database/migrations.md) e
[práticas de engenharia](../engineering/engineering-practices.md).
