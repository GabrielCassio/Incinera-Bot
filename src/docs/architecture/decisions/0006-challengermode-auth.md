# ADR 0006 — Refresh key e access token em memória

- **Status:** Implementado.
- **Motivação histórica:** não confirmada; racional técnico reconstruído a partir da implementação.

## Contexto

As chamadas GraphQL autenticadas precisam sobreviver à expiração de access tokens sem armazenar
token de curta duração no banco ou no código-fonte.

## Decisão

Trocar `CHALLENGERMODE_REFRESH_KEY` pelo endpoint de access keys, manter o token em memória,
reutilizá-lo até próximo da expiração e compartilhar uma única renovação concorrente. Em resposta
HTTP 401, o cliente GraphQL invalida o token e tenta novamente dentro do limite configurado.

## Alternativas consideradas

Persistir access token, buscar token em cada request ou criar serviço externo de segredos. Não há
evidência de avaliação histórica.

## Consequências

- Access token não precisa ser persistido.
- Várias requests concorrentes podem aguardar o mesmo refresh.
- Reinício exige nova troca usando a refresh key protegida.
- Indisponibilidade de autenticação impede scans, mas não apaga pendências do SQLite.

## Limitações

A proteção operacional da refresh key depende do ambiente e das permissões do arquivo de
configuração. Sandbox e escopo de credenciais devem ser conferidos com a plataforma.
