# Práticas de engenharia

Este documento separa comportamento presente no código de recomendações que ainda exigem
implementação. Não há profiling contínuo, banco de métricas externo, alerta remoto ou retenção
automática de estado.

## Performance

### O que existe

- O monitor faz uma consulta de lista por ciclo; não chama `getTournament()` para cada item.
- Linhas repetidas da resposta são deduplicadas em memória por ID antes da sincronização.
- O repositório mantém colunas indexáveis para status e datas e serializa o modelo completo em
  `payload_json`.
- `listPending()` ordena por data de descoberta; `recent()` tem limite de dez itens no comando.
- Backup usa `VACUUM INTO` e realiza trabalho síncrono no processo do script.

O custo da filtragem e deduplicação do scan cresce linearmente com o número de torneios da
resposta. Os registros históricos não são removidos automaticamente; banco, consultas de
estatísticas e backup crescerão com o tempo. Não existe paginação implementada na integração
atual; não presuma que uma lista incompleta significa ausência de torneios.

### Como investigar antes de otimizar

1. Use o `scanId`, duração e contagens do log estruturado para confirmar qual etapa é lenta.
2. Compare duração total com os logs de request; diferencie latência externa, parsing, SQLite e
   envio sequencial.
3. Para SQLite, inspecione as consultas em `src/database/tournament-repository.ts`, use
   `EXPLAIN QUERY PLAN` num banco temporário representativo e confirme se o índice proposto serve
   a uma consulta real.
4. Meça uso de memória e tamanho do payload com dados sintéticos; não registre tokens nem dumps
   de respostas com dados sensíveis.
5. Para mudança de algoritmo ou SQL, mantenha testes funcionais e acrescente benchmark isolado
   apenas se houver gargalo reproduzível.

Bun fornece `--cpu-prof` e `--heap-prof`, mas o repositório não tem scripts de profiling. Em uma
execução Sandbox isolada e autorizada, um operador pode capturar perfis em um diretório privado:

```sh
mkdir -m 700 /tmp/acadarena-profile
bun --cpu-prof --cpu-prof-dir=/tmp/acadarena-profile run index.ts
# Para heap, execute separadamente:
bun --heap-prof --heap-prof-dir=/tmp/acadarena-profile run index.ts
```

Esses comandos iniciam a aplicação completa: fazem login Discord e consultam Challengermode,
mesmo com `DRY_RUN=true`; não os execute em validação offline ou sem autorização. Proteja e
remova os arquivos de perfil após análise. Profiling e benchmarks não fazem parte do workflow
atual. Não adicione índices, cache ou limpeza de registros sem medir o impacto e definir como
estados pendentes e deduplicação histórica serão preservados.

## Concorrência

`MonitorService` compartilha um scan ativo e `MonitorScheduler` só agenda o ciclo seguinte depois
que o atual termina. `syncBatch()` sincroniza todas as linhas e o marcador inicial numa transação
SQLite; chamadas de rede acontecem depois do commit. `markSent()` é uma escrita distinta e
condicional ao status `pending`.

Esse desenho não fornece coordenação entre processos. Dois processos usando o mesmo banco podem
buscar a mesma pendência e ambos enviar antes de confirmar. `busy_timeout` ajuda a aguardar locks
SQLite, mas não é um lock de negócio. Operação suportada pressupõe uma instância por arquivo de
banco. Para escalar horizontalmente seria necessário lease/claim atômico, política de expiração,
coordenação e testes de falhas; não basta aumentar o número de serviços.

## Confiabilidade e entrega

- Challengermode usa timeout de 15 segundos e retries limitados; 429/5xx podem considerar
  `Retry-After`.
- O scheduler aplica backoff exponencial até `max(pollInterval, 3600s)` e reinicia a sequência
  após um ciclo sem falhas de notificação.
- Erros de scan impedem sincronização e envio naquele ciclo; a próxima tentativa ocorre pelo
  scheduler.
- Erros individuais de envio ficam como `pending`, são registrados e outras pendências continuam.
- Dry-run não envia e mantém os registros pendentes.
- Discord e SQLite não compartilham transação. Após aceitação pelo Discord e falha antes de
  `markSent`, retries podem duplicar. Nonce determinístico reduz, mas não elimina, duplicatas.

Não há promessa de exactly-once nem reconciliação pelo histórico do canal. Veja
[notificações](../architecture/notification-lifecycle.md).

## Observabilidade

O logger escreve eventos JSON no console. O monitor registra `scanId`, duração, contagens de
retorno/filtragem, pendências, envios e erros. `/monitor status` mostra último/ próximo scan,
último erro, contagens atuais e estado de dry-run.

O repositório persiste torneios, status de notificação e `initial_sync_complete`. A última
execução, duração/contagens mais recentes e falhas consecutivas ficam em memória e se perdem no
restart. O histórico de logs depende do journald e da configuração do host; o app não mantém
histórico de execuções ou alertas autônomos.

Melhorias futuras possíveis (não implementadas): armazenar sumário compacto de ciclos, emitir
alerta operacional após limiar de falhas, monitorar idade do último scan bem-sucedido e definir
retenção de logs/backups. Não são necessárias dependências externas para essas mudanças iniciais.

## Segurança e permissões mínimas

### Credenciais e arquivos

- `BOT_TOKEN` e `CHALLENGERMODE_REFRESH_KEY` são segredos de ambiente. O código não os inclui
  intencionalmente nos logs nem no SQLite; access token Challengermode fica em memória.
- `.env` é local/ignorado; em host, mantenha `0640 root:<grupo-do-serviço>` ou mais restrito.
- Use `UMask=0077`; diretório de estado/backup `0700`, banco e sidecars `0600`.
- Não inclua `.env`, dumps de payload ou backups em commits, issues ou logs.
- Tratamento de erros externos preserva tipos/contexto operacional; mensagens do provedor não
  devem ser ampliadas com headers ou tokens.

### Discord

Scopes de instalação: `bot` e `applications.commands`. Intents: somente `Guilds`. Permissões
mínimas do bot no canal: `View Channel`, `Send Messages`, `Embed Links`. Não conceda
`Administrator`. O bot valida canal, guild e essas permissões antes de iniciar o monitor.
Pessoas que executam comandos administrativos precisam de `Manage Server`; essa checagem ocorre
no handler.

`Read Message History` não é necessário para o fluxo atual; não existe reconciliação pelo
histórico. A menor permissão de Discord e o comportamento sem exactly-once são trade-offs
explícitos.

### Persistência

O código não audita/ajusta permissões de um banco preexistente. Verifique-as durante instalação
ou migração de host; `UMask` só protege arquivos criados pelo processo. SQLite armazena payloads e
IDs de mensagem, não segredos de autenticação.

### Limite de ambiente

`loadConfig()` rejeita `CHALLENGERMODE_ENV` diferente de `sandbox`, e `DRY_RUN` ausente equivale a
`true`. A configuração Sandbox não garante que as credenciais ou dados fornecidos pela plataforma
sejam isolados. Publicação real permanece fora do comportamento autorizado. Consulte
[configuração](../operations/configuration.md).
