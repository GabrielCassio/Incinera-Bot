# ADR 0001 — SQLite embarcado com Bun

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

O processo único precisa guardar torneios observados, estados de notificação e um marcador de
sincronização inicial. A aplicação é um worker Bun, sem serviço de API ou banco externo no
repositório.

## Decisão

Usar `bun:sqlite` no arquivo configurado por `DATABASE_PATH`, WAL, `busy_timeout`, migrações
versionadas e transações para sincronização em lote.

## Alternativas consideradas

PostgreSQL ou outro banco servidor; arquivo JSON; serviço de persistência externo; SQLite por
biblioteca adicionada. Não há evidência suficiente de que essas alternativas tenham sido avaliadas
historicamente.

## Consequências

- Banco e deployment são simples para uma instância em host Linux.
- Estado local sobrevive a reinicializações e suporta deduplicação e pendências.
- Backup requer procedimento consistente para WAL; o projeto fornece `VACUUM INTO`.
- SQLite e scheduler não coordenam várias instâncias do bot.
- Não há replicação, failover ou acesso concorrente distribuído.

## Limitações

O modelo atual pressupõe um único processo por banco. Migrações, backup, permissões e crescimento
do arquivo continuam sendo responsabilidade operacional.
