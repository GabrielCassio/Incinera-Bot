# ADR 0005 — Backup SQLite por `VACUUM INTO`

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

O banco usa WAL. Copiar apenas o arquivo principal não garante que as últimas transações
confirmadas estejam no snapshot. Bun `bun:sqlite` não expõe a Online Backup API usada por uma
conexão externa.

## Decisão

Criar snapshot por `VACUUM INTO` em arquivo novo, validá-lo com `integrity_check` e schema
suportado, restringir permissões e recusar sobrescrita. Restaurar também para destino novo e
validar a cópia.

## Alternativas consideradas

Copiar arquivo principal e sidecars; instalar binding para Online Backup API; executar `sqlite3`
externo. Não há evidência histórica da análise dessas alternativas.

## Consequências

- Snapshot inclui dados confirmados visíveis pela conexão e não depende de cópia manual de WAL.
- Não adiciona dependência nem executável externo.
- `VACUUM INTO` é síncrono e pode consumir CPU, disco e tempo conforme o banco cresce.
- Não existe retenção automática nem substituição de banco em produção pelo script.

## Limitações

O procedimento de restauração requer parar o serviço antes de reconfigurar o caminho usado pela
aplicação. O operador precisa validar contagens/dados relevantes no destino isolado.
