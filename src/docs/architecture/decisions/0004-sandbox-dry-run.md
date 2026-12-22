# ADR 0004 — Sandbox obrigatório e dry-run padrão

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

O bot pode publicar mensagens em canal Discord e usa uma API externa. Configuração incorreta
poderia causar comunicação em ambiente não aprovado.

## Decisão

`loadConfig()` aceita apenas `CHALLENGERMODE_ENV=sandbox`, usa `DRY_RUN=true` quando ausente e
exige `DRY_RUN=false` explícito para permitir o caminho de envio real.

## Alternativas consideradas

Permitir seleção de produção por env, feature flag remota ou confirmação interativa. Não há
registro histórico de avaliação dessas alternativas.

## Consequências

- O caminho de publicação pode ser testado sem enviar mensagem.
- Dry-run ainda consulta a Challengermode, verifica canal/permissões e registra o embed.
- O estado de notificações permanece pendente no dry-run.
- O setting Sandbox não controla por si só o escopo que a plataforma concede às credenciais.

## Limitações

Esta decisão não autoriza publicação real. Nenhum mecanismo no código substitui a aprovação
operacional necessária antes de alterar credenciais, ambiente, canal ou dry-run.
