# ADR 0002 — Notificações pendentes e confirmação após envio

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

Discord REST e SQLite são sistemas independentes; não há transação distribuída entre enviar uma
mensagem e persistir seu ID.

## Decisão

Persistir candidatos como `pending`, enviar fora da transação do lote e marcá-los `sent` somente
após Discord retornar o ID. Persistir `discord_message_id`, usar nonce determinístico com
`enforceNonce` e deixar falhas pendentes para retry. Antes de enviar uma pendência, o monitor
exige que ela ainda esteja elegível na resposta Challengermode válida do ciclo.

## Alternativas consideradas

Marcar como enviada antes do REST evitaria algumas duplicatas, mas perderia notificações caso o
processo falhasse antes do envio. Uma outbox não elimina a janela entre REST e confirmação sem
idempotência/reconciliação provida pelo receptor. Não há evidência de alternativas avaliadas no
histórico.

## Consequências

- Falhas antes do envio mantêm a pendência recuperável.
- A aplicação pode repetir após falha transitória e o processo não descarta silenciosamente a
  pendência.
- Se Discord aceitar e o processo falhar antes do commit SQLite, a próxima tentativa pode
  duplicar.
- Nonce determinístico reduz duplicatas recentes, mas tem janela limitada e não transforma o
  fluxo em exactly-once.

## Garantias e limites

Não existe entrega exatamente uma vez nem consulta do histórico do canal para reconciliação. A
garantia prática é retry de itens ainda pendentes, sujeito à elegibilidade atual, com possibilidade
de duplicata nessa janela distribuída. `DRY_RUN=true` mantém itens pendentes sem chamar Discord.
