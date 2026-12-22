# SQLite: schema e repositório

## Configuração e consistência

O projeto usa `Database` de `bun:sqlite`, sem pacote SQLite externo. `TournamentRepository`
cria o diretório do caminho configurado, define `busy_timeout = 5000`, ativa WAL, aplica
migrações e executa `PRAGMA quick_check`. O chamador deve fechar o repositório ao encerrar o
processo.

O lote recebido da Challengermode e a chave `initial_sync_complete` são sincronizados em uma
transação. Cada update de confirmação de mensagem é uma operação SQLite separada; o envio ao
Discord não faz parte da transação. Não há foreign keys nem joins entre as tabelas atuais.

## Diagrama ER

```mermaid
erDiagram
    TOURNAMENTS {
        TEXT id PK
        TEXT name
        TEXT game
        TEXT state
        TEXT discovered_at
        TEXT updated_at
        TEXT notification_status
        TEXT notified_at "nullable"
        TEXT discord_message_id "nullable"
        TEXT url
        TEXT payload_json
    }
    MONITOR_METADATA {
        TEXT key PK
        TEXT value
    }
    SCHEMA_MIGRATIONS {
        INTEGER version PK
        TEXT name
        TEXT applied_at
    }
```

As tabelas não possuem relacionamento SQL. A chave `tournaments.id` deduplica torneios. O objeto
interno completo também é serializado em `payload_json`; as colunas de topo suportam ordenação,
status e estatísticas sem depender de decodificar todos os dados para cada consulta.

## Tabelas e índices

### `tournaments`

| Coluna                              | Uso                                                             |
| ----------------------------------- | --------------------------------------------------------------- |
| `id`                                | ID Challengermode e chave primária.                             |
| `name`, `game`, `state`, `url`      | Valores para listas e consultas do monitor.                     |
| `discovered_at`, `updated_at`       | Instantes ISO criados pela aplicação.                           |
| `notification_status`               | `pending`, `sent`, `suppressed` ou `skipped`.                   |
| `notified_at`, `discord_message_id` | Data/ID retornado depois de confirmação; ambos podem ser nulos. |
| `payload_json`                      | `ChallengermodeTournament` completo validado ao ler.            |

O schema base criado pela migração inclui `CHECK` para os estados de notificação. Bancos legados
podem não ter essa restrição física, pois a migração de compatibilidade não reconstrói a tabela;
a aplicação ainda escreve os estados pelo repositório.

Índices atuais:

- `idx_tournaments_status_discovered(notification_status, discovered_at)` serve a seleção e
  ordenação de pendências.
- `idx_tournaments_discovered(discovered_at)` serve a lista recente.

### `monitor_metadata`

Chave/valor interna. `initial_sync_complete=true` impede que o modo baseline volte a suprimir
descobertas após a primeira sincronização persistida.

### `schema_migrations`

Registra o número, nome e instante de cada migração aplicada. `PRAGMA user_version` é a versão
rápida usada para decidir qual migração aplicar; ambos são verificados quanto à consistência.

## Responsabilidade de `TournamentRepository`

O repositório:

- Adapta o modelo interno para as colunas e o JSON.
- Decide a transição de status durante `recordOne`.
- Expõe `syncBatch`, `listPending`, `markSent`, `recent`, `stats` e metadados da sincronização.
- Valida `payload_json` ao reconstruir torneios.
- Falha explicitamente se `markSent` não atualizar exatamente uma pendência.

Ele não faz chamadas de rede nem decide o conteúdo do embed. A regra de elegibilidade e a
coordenação de notificações estão em `MonitorService`.

Veja [migrações](migrations.md), [backup e restauração](backup-recovery.md) e o guia de
[como adicionar entidades](../development/extending.md).
