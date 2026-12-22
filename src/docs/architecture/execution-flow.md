# Fluxos de execução

## Inicialização

`src/index.ts` constrói o logger, o cliente Discord, o repositório SQLite, a autenticação e os
clientes Challengermode antes de chamar `client.login()`. Ao construir o repositório, o processo
ativa WAL, aplica migrações e executa `PRAGMA quick_check`. Erros nessa fase impedem a aplicação
de continuar.

No primeiro evento `ClientReady`, a aplicação:

1. Busca o canal configurado e valida tipo, servidor e permissões.
2. Resolve o espaço pelo slug `AcadArena`.
3. Confirma o nome `AcadArena Brasil` e o slug retornado.
4. Cria `MonitorService` e `MonitorScheduler`.
5. Registra o handler local de interações.
6. Inicia o scheduler, que executa um scan inicial.

O registro remoto dos comandos não ocorre no startup. É uma operação separada, invocada
explicitamente com `bun run register:commands`.

```mermaid
sequenceDiagram
    participant Main as index.ts
    participant DB as TournamentRepository
    participant Discord as Discord Client
    participant Notifier as DiscordNotifier
    participant CM as Challengermode
    participant Scheduler as MonitorScheduler

    Main->>DB: abrir, migrar e quick_check
    Main->>Discord: login(BOT_TOKEN)
    Discord-->>Main: ClientReady
    Main->>Notifier: validateChannel()
    Notifier->>Discord: buscar canal, guild e permissões
    Main->>CM: resolveSpace("AcadArena")
    CM-->>Main: espaço validado
    Main->>Scheduler: criar serviços e chamar start()
    Scheduler->>CM: scan inicial
```

Uma falha ao validar canal ou espaço é registrada, e `shutdown(1)` interrompe o processo. Uma
falha de scan posterior é tratada pelo scheduler, que mantém a aplicação viva e agenda uma nova
tentativa com backoff.

## Ciclo de sincronização

```mermaid
flowchart TD
    A["MonitorService.scan()"] --> B{"Já há scan ativo?"}
    B -- sim --> C["Compartilhar a Promise existente"]
    B -- não --> D["Gerar scanId e consultar Challengermode"]
    D --> E{"Resposta é uma lista válida?"}
    E -- não --> F["Registrar erro e propagar falha"]
    E -- sim --> G["Deduplicar por tournament.id"]
    G --> H["Filtrar hosts.spaces pelo spaceId AcadArena"]
    H --> I["Elegível: state OPEN e availableSlotCount > 0"]
    I --> J["syncBatch: atualizar torneios e marcador inicial em transação"]
    J --> K["Listar pendências persistidas"]
    K --> L{"Torneio continua elegível na resposta atual?"}
    L -- não --> M["Não enviar neste ciclo"]
    L -- sim --> N["Notificar em série"]
    N --> O{"DRY_RUN / Discord / SQLite"}
    O --> P["Dry-run: log do embed; permanece pending"]
    O --> Q["Falha de envio: permanece pending"]
    O --> R["Envio confirmado: markSent com messageId"]
    O --> S["Discord aceitou, SQLite falhou: permanece pending; retry pode duplicar"]
```

Se a consulta à Challengermode falha, o método lança o erro antes de sincronizar o banco ou tentar
pendências. Após uma consulta válida, o lote e o marcador `initial_sync_complete` são escritos
juntos; só depois ocorre I/O de Discord. Falhas individuais de notificação são registradas e não
impedem que outras pendências sejam tentadas no mesmo ciclo.

## Encerramento

`SIGINT` e `SIGTERM` chamam `shutdown()`. O scheduler cancela o próximo timer e aguarda o ciclo
em andamento; depois o processo destrói o cliente Discord, fecha SQLite e define `process.exitCode`.
Uma segunda chamada de shutdown não repete o encerramento. Não há migração ou limpeza de banco no
shutdown.
