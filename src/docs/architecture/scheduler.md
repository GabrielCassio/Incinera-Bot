# Scheduler e execução contínua

`MonitorScheduler` é criado uma vez após o canal Discord e o espaço Challengermode serem
validados. `start()` executa um scan imediatamente e só então agenda o próximo ciclo com
`setTimeout`; não usa `setInterval`.

## Concorrência e temporização

- `startInProgress`, `stopInProgress` e `activeScan` compartilham operações concorrentes.
- Um scan já ativo é reutilizado; não se inicia outro enquanto a execução anterior continua.
- O timer seguinte é criado após o scan finalizar, portanto ciclos não se acumulam atrasados.
- `stop()` cancela o timer e aguarda inicialização/scan ativos antes de resolver.
- O scan manual `/monitor scan` também usa a mesma `MonitorService`, que é single-flight.

Após erro de scan ou falha individual de notificação, o scheduler incrementa
`consecutiveFailures`. O atraso começa no intervalo configurado, cresce exponencialmente e é
limitado a `max(intervalo configurado, 3600 segundos)`. Uma execução sem falhas de notificação
zera o contador. Dry-run não conta como falha de entrega.

O estado do timer e o contador são voláteis. Reiniciar o processo inicia um scan imediato; não há
checkpoint de próximo ciclo nem persistência do contador. A API GraphQL aplica seus próprios
timeouts/retries; o scheduler não cancela uma request ativa ao receber `stop()`.

## Operação e limites

Os testes de `src/modules/monitoring/scheduler.test.ts` cobrem start concorrente, stop durante
scan, backoff, recuperação após indisponibilidade e 25 ciclos simulados sem timers acumulados.
Isso não equivale a um soak test real de dias. A unidade systemd deve permitir tempo suficiente
para o maior scan e precisa ser observada em ambiente de homologação.

O desenho pressupõe **uma instância do processo** por arquivo SQLite. Não há lock/lease
distribuído para coordenar dois processos; múltiplas instâncias podem disputar pendências e
enviar duplicatas. Para a operação atual, use um único serviço systemd e um único `DATABASE_PATH`.

Veja [concorrência e confiabilidade](../engineering/engineering-practices.md) e
[systemd](../operations/systemd.md).
