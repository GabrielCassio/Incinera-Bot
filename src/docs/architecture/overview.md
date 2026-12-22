# Arquitetura e componentes

## Propósito e limites

O monitor consulta a lista de campeonatos associados ao espaço AcadArena Brasil na Challengermode,
adapta os dados externos a um modelo interno, registra o estado no SQLite e, quando a configuração
permite, envia embeds ao canal Discord configurado.

A aplicação é um processo Bun/TypeScript de longa duração, sem servidor HTTP. Discord é usado
para o gateway, comandos slash e envio de mensagens. Challengermode é consultada por GraphQL.
SQLite guarda a deduplicação e o estado de entrega. O processo não controla inscrições, não
administra campeonatos e não oferece uma interface web.

## Arquitetura em execução

```mermaid
flowchart LR
    Env[".env / variáveis de ambiente"] --> Entry["src/index.ts"]
    Entry --> Config["loadConfig"]
    Entry --> Client["Discord Client"]
    Entry --> Auth["ChallengermodeAuth"]
    Auth --> CM["Challengermode public API"]
    Auth --> GraphQL["ChallengermodeGraphqlClient"]
    GraphQL --> CM
    GraphQL --> Adapter["ChallengermodeTournaments"]
    Client --> Events["Discord gateway e interações"]
    Events --> Commands["/monitor"]
    Entry --> Monitor["MonitorService"]
    Adapter --> Monitor
    Monitor --> Repository["TournamentRepository"]
    Monitor --> Notifier["DiscordNotifier"]
    Repository --> SQLite[("SQLite: torneios, metadados e migrações")]
    Notifier --> Client
    Notifier --> Discord["Discord REST"]
    Entry --> Scheduler["MonitorScheduler"]
    Scheduler --> Monitor
    Scripts["scripts/"] --> GraphQL
    Scripts --> Repository
```

## Componentes e responsabilidades

| Componente                  | Responsabilidade                                                                                                          | Código principal                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Composição e ciclo de vida  | Lê configuração, constrói dependências, valida pré-condições e trata sinais de encerramento.                              | `src/index.ts`                                                          |
| Configuração                | Valida variáveis obrigatórias, limita o ambiente a Sandbox e define padrões seguros.                                      | `src/config.ts`                                                         |
| Cliente Discord             | Cria o cliente com apenas a intent `Guilds`.                                                                              | `src/bot/client.ts`                                                     |
| Comandos                    | Registra e atende `/monitor`; verifica `Manage Server` em cada interação.                                                 | `src/bot/commands/monitor.ts`                                           |
| Autenticação Challengermode | Troca refresh key por access token em memória, compartilha refresh concorrente e renova antes do vencimento.              | `src/integrations/challengermode/auth.ts`                               |
| Transporte GraphQL          | Envia consultas autenticadas, limita duração, trata HTTP/GraphQL e aplica retries limitados.                              | `src/integrations/challengermode/graphql.ts`, `request.ts`, `errors.ts` |
| Adaptação de dados          | Valida respostas externas e cria os tipos internos de espaço e torneio.                                                   | `src/integrations/challengermode/tournaments.ts`                        |
| Monitoramento               | Deduplica linhas da resposta, aplica associação e elegibilidade, sincroniza o banco e coordena as notificações pendentes. | `src/modules/monitoring/monitor-service.ts`                             |
| Agendamento                 | Executa o primeiro scan, agenda scans sem sobreposição, aplica backoff e aguarda o ciclo ativo ao parar.                  | `src/modules/monitoring/scheduler.ts`                                   |
| Persistência                | Armazena torneios, estados de notificação e metadados; aplica migrações e valida a integridade.                           | `src/database/tournament-repository.ts`, `migrations.ts`                |
| Notificação                 | Valida canal/servidor/permissões, monta o embed, aplica dry-run e envia mensagens.                                        | `src/notifications/discord-notifier.ts`, `embed-builder.ts`             |
| Operações de banco          | Cria snapshots e restaura arquivos em novos caminhos.                                                                     | `src/database/backup.ts`, `src/scripts/`                                |
| Observabilidade             | Emite linhas JSON para stdout/stderr, normalmente coletadas pelo journald sob systemd.                                    | `src/logger.ts`                                                         |

## Direção das dependências

`src/index.ts` é a composition root: instancia implementações concretas e injeta-as nos serviços.
O monitor depende das interfaces estruturais de consulta, repositório e notifier, mas não consulta
GraphQL nem Discord diretamente. A camada Challengermode converte o formato externo antes que a
regra de elegibilidade o utilize.

O repositório é a fonte de verdade para deduplicação e status persistentes. Métricas do último
ciclo e o contador de falhas consecutivas do scheduler permanecem em memória. Não existe
abstração genérica de plugin, container de dependências ou interface de persistência além do
SQLite atual.

## Extensões naturais

- Regras de campeonato pertencem ao módulo de monitoramento ou à adaptação Challengermode,
  conforme sejam regra de domínio ou validação de payload.
- Novos campos persistentes exigem migração, atualização do modelo armazenado e testes.
- Novos comandos seguem o registro e a autorização existentes; não há registry dinâmico.
- Novos provedores externos devem ter cliente e tipos próprios em `src/integrations/`.

O guia [Como estender o produto](../development/extending.md) descreve os caminhos práticos.
