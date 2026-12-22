# Ciclo de vida da notificação

## Elegibilidade e estados

Um torneio só entra no conjunto candidato se:

1. Seu `hosts.spaces` contiver o ID do espaço AcadArena resolvido.
2. Seu estado for exatamente `OPEN`.
3. `availableSlotCount > 0`.

O monitor deduplica linhas repetidas por ID antes da sincronização. Para um ID já conhecido,
`TournamentRepository` compara o payload persistido com o atual:

| Situação                                                             | Estado gravado / ação                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Primeira sincronização em `baseline`, elegível                       | `suppressed`; não envia alerta histórico.                     |
| Primeira sincronização em `baseline`, inelegível                     | `skipped`.                                                    |
| Descoberta em modo `notify`, elegível                                | `pending`.                                                    |
| Nova descoberta inelegível                                           | `skipped`.                                                    |
| Pendência continua elegível                                          | Continua `pending`, candidata a retry.                        |
| Pendência fica inelegível                                            | Passa a `skipped`; não é enviada naquele ciclo.               |
| `skipped`/`suppressed` torna-se elegível depois de estado inelegível | Volta a `pending`.                                            |
| Estado `sent`                                                        | Continua `sent`; não é reaberto por mudança de elegibilidade. |

`INITIAL_SYNC_MODE=notify` permite enfileirar elegíveis já presentes no primeiro scan. Escolha
`baseline` para registrar o estado inicial sem publicar histórico.

## Envio e confirmação

`syncBatch()` persiste o lote, incluindo o payload, e marca a sincronização inicial em uma
transação SQLite. O envio acontece fora da transação. Após `channel.send()` retornar um ID,
`markSent(id, messageId)` atualiza somente uma linha `pending` para `sent`.

Se o envio falha, o item fica pendente. Se o Discord aceitou a mensagem e o processo falha antes
de `markSent`, o registro continua pendente e pode ser tentado de novo. O nonce determinístico
ajuda somente na janela de deduplicação suportada pelo Discord; não há consulta ao histórico do
canal nem garantia de entrega exatamente uma vez. Não foi solicitado `Read Message History`
apenas para tentar reconciliar esse intervalo.

O notifier atualmente envia em série as pendências retornadas pelo repositório. O monitor só tenta
as pendências cujos IDs permanecem elegíveis na consulta válida do ciclo atual; falha da API
impede que uma pendência antiga seja enviada sem confirmar o estado atual.

## Dry-run

`DRY_RUN` ausente equivale a `true`. Nesse modo:

- Canal e permissões são verificados.
- O embed é construído e registrado nos logs.
- Nenhuma mensagem é enviada.
- Nenhuma linha é marcada `sent`.
- A pendência permanece no banco.

Desativar dry-run é uma mudança operacional explícita e não concede autorização para publicar
campeonatos reais. O README operacional contém a advertência e o procedimento de validação.
