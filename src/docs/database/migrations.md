# Migrações e evolução do schema

## Mecanismo atual

`src/database/migrations.ts` contém uma lista ordenada de migrações. `CURRENT_SCHEMA_VERSION`
vem da última entrada. A versão é guardada em `PRAGMA user_version`; `schema_migrations` mantém
histórico com `version`, `name` e `applied_at`.

Antes de migrar, o código cria a tabela de histórico se necessário, rejeita uma versão futura e
verifica que o histórico corresponde à versão gravada. Cada migração roda em `BEGIN IMMEDIATE`;
seu DDL, a linha de histórico e o novo `user_version` são confirmados juntos. Uma falha lança
`DatabaseMigrationError` e a transação daquela versão é revertida. Migrações anteriores já
confirmadas permanecem aplicadas.

Banco antigo sem versão é tratado como versão 0. A migração v1 usa `CREATE TABLE IF NOT EXISTS`;
a v2 só adiciona `discord_message_id` se a coluna não existir; a v3 cria índices com
`IF NOT EXISTS`. Os dados existentes não são descartados. A validação final rejeita colunas
incompatíveis e histórico divergente. Um banco com `user_version` maior que a aplicação suporta
não é aberto.

| Versão | Nome                           | Mudança                                                   |
| -----: | ------------------------------ | --------------------------------------------------------- |
|      1 | `create_monitor_tables`        | Cria `tournaments` e `monitor_metadata` se não existirem. |
|      2 | `add_discord_message_id`       | Adiciona a coluna opcional de ID da mensagem, se ausente. |
|      3 | `add_tournament_query_indexes` | Cria índices para pendências e lista recente.             |

## Procedimento para uma nova migração

Nunca edite uma migração já publicada/aplicada e nunca execute DDL manualmente contra uma base
existente. Para adicionar uma nova mudança:

1. Defina o schema desejado e como os dados antigos serão preservados.
2. Acrescente ao final de `migrations` uma entrada com `version` sequencial, nome imutável e
   função `up(database)`.
3. Deixe o runner fornecer a transação; não abra outra transação dentro de `up`.
4. Se a alteração depende de dados, faça a transformação dentro da mesma `up`, com SQL
   parametrizado e validação de pré-condições.
5. Atualize os repositórios e os tipos somente em conjunto com a migração.
6. Escreva testes de banco temporário para schema novo, atualização desde a versão anterior,
   preservação de linhas, reabertura idempotente, falha/rollback e rejeição de versões futuras.
7. Execute `bun run build`, `bun run test`, `bun run lint` e `bun run format:check`.

### Adicionar coluna

Exemplo de padrão para uma coluna opcional:

```ts
{
	version: 4,
	name: 'add_example_field',
	up(database) {
		const columns = database.query<{ name: string }, []>('PRAGMA table_info(tournaments)').all();
		if (!columns.some((column) => column.name === 'example_field')) {
			database.exec('ALTER TABLE tournaments ADD COLUMN example_field TEXT');
		}
	},
}
```

O exemplo ilustra o padrão da v2; a tabela real e os tipos devem ser escolhidos para a necessidade
concreta. Prefira nulabilidade ou um default compatível com todas as linhas antigas. Adicione a
propriedade ao modelo, ao parser `isStoredTournament`, aos `SELECT`/`INSERT`/`UPDATE` pertinentes e
aos fixtures.

### Adicionar tabela ou índice

Use `CREATE TABLE`/`CREATE INDEX` dentro de uma migração versionada. Índices não devem ser criados
apenas em startup fora do histórico; isso torna o estado do schema difícil de auditar. Nomeie
índices de forma estável e teste a consulta que deve utilizá-los.

### Alterar restrição ou relacionamento

SQLite não permite alterar toda restrição com `ALTER TABLE`. O padrão compatível é criar uma
tabela nova com a definição final, copiar explicitamente as colunas, validar as linhas, remover a
tabela antiga e renomear a nova, tudo na transação da migração; recrie índices necessários na
mesma migração ou em uma versão seguinte. Teste rollback com uma linha inválida e confirme que
nenhum dado foi perdido.

O schema atual não tem foreign keys e a conexão não configura `PRAGMA foreign_keys=ON`. Se uma
nova relação exigir foreign keys, primeiro introduza e teste a ativação em todas as conexões,
planeje a validação de dados existentes e só então crie a restrição. Não documente nem dependa de
integridade referencial até isso estar implementado.

### Migrar dados ou remover estrutura

Para transformar linhas existentes, leia e atualize dentro do `up` com statements preparados;
garanta que a migração seja atômica e que valores antigos possam ser convertidos antes de remover
colunas. Para remover uma coluna/tabela, copie somente as colunas que serão mantidas para a nova
estrutura, valide contagens e constraints, recrie índices e confirme que nenhum código ainda
depende do campo. Backups e uma restauração isolada são necessários antes de aplicar migrações em
produção.

## Testes e operação

`src/database/migrations.test.ts` cobre schema v3, upgrade de v1 preservando torneios, rollback
de v3 e rejeição de versão futura. `src/database/tournament-repository.test.ts` cobre o schema
legado sem histórico. Execute sempre a suite em `:memory:` ou diretório temporário. Testes não
devem apontar para o `DATABASE_PATH` de operação.

Na inicialização normal, o repositório executa as migrações antes do login Discord. Isso significa
que um novo binário pode migrar o arquivo ao iniciar, mesmo que a conexão Discord falhe depois.
Faça backup compatível antes da atualização; nunca restaure sobre o arquivo aberto. Ver
[backup e recuperação](backup-recovery.md).
