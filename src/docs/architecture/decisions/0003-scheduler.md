# ADR 0003 — Scheduler recursivo com prevenção de sobreposição

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

Uma consulta de monitor pode levar mais tempo que o intervalo de polling. Um timer periódico fixo
poderia iniciar ciclos simultâneos ou acumular trabalho.

## Decisão

Executar o scan inicial em `start()`, agendar o próximo timeout só depois da conclusão, compartilhar
uma execução ativa e aplicar backoff exponencial limitado após falhas. `stop()` cancela o timer e
aguarda o scan ativo.

## Alternativas consideradas

`setInterval` sem trava, fila de ciclos e scheduler externo. Não há evidência histórica sobre
comparações formais.

## Consequências

- Não há acúmulo de ciclos atrasados nem concorrência do scheduler no mesmo processo.
- A periodicidade é intervalo após conclusão, não cron com horário fixo.
- Contador de falhas e próxima execução não persistem entre reinicializações.
- A prevenção de sobreposição não se estende a outro processo.

## Limitações

Os testes com timers controlados comprovam comportamento determinístico, não operação prolongada
real. A parada aguarda chamadas ativas; `TimeoutStopSec` deve acomodar o maior scan medido.
