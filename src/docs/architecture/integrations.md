# Integrações e comandos Discord

## Challengermode

O código integra-se ao endpoint público de autenticação e ao endpoint GraphQL definidos em
`src/integrations/challengermode/`:

- Troca de refresh key: `https://publicapi.challengermode.com/mk1/v1/auth/access_keys`.
- GraphQL: `https://publicapi.challengermode.com/graphql/`.
- A refresh key permanece em configuração local; o access token fica em memória.
- Cada request usa timeout padrão de 15 segundos. A autenticação e o GraphQL têm retries
  limitados e consideram `Retry-After` em segundos ou data HTTP.
- O cliente GraphQL renova o token após um HTTP 401 inicial; erros GraphQL com código de
  autenticação são classificados, não convertidos em lista vazia.

`ChallengermodeTournaments` contém três operações:

1. `resolveSpace(slug)`: consulta id, nome, slug e `verified`; valida que o slug retornado
   corresponde ao pedido.
2. `getTournaments(spaceId)`: consulta `tournamentsForSpace`, com `includeInviteOnly: false`,
   `includeUnlisted: false` e `excludeRunning: false`; transforma cada objeto usando o adaptador.
3. `getTournament(tournamentId)`: consulta detalhes individuais. O monitor usa a lista; o script
   `verify:challengermode` também exercita detalhes.

O adaptador solicita e valida estado, título e descrição, jogo, agenda, contagens de vagas e
inscrições, URL e IDs dos espaços anfitriões. O resultado interno
`ChallengermodeTournament` usa datas opcionais como `string | null`; descrição ausente vira string
vazia. Estados fora da união conhecida são rejeitados. Não adicione campos à regra de negócio
usando diretamente o payload GraphQL bruto.

O espaço é resolvido por slug e a inicialização confere nome `AcadArena Brasil` e slug
`acadarena`. O monitor ainda cruza `spaceIds` de cada torneio com o `spaceId` resolvido.

## Discord

`createBotClient()` solicita apenas `GatewayIntentBits.Guilds`; não há intents de conteúdo de
mensagem. O notifier aceita canais de texto ou anúncio, verifica que o canal pertence a `GUILD_ID`
e exige `ViewChannel`, `SendMessages` e `EmbedLinks`. As permissões dos usuários são diferentes:
os subcomandos administrativos verificam `PermissionFlagsBits.ManageGuild`.

O embed é construído por `buildTournamentEmbed()` e inclui nome, jogo, status, escalações,
inscritos, vagas e campos de agenda presentes. Campos textuais têm limites aplicados; datas
inválidas ou ausentes são omitidas. Menções automáticas são desativadas com `allowedMentions`.

Em `DRY_RUN`, o notifier ainda valida o canal e constrói/loga o embed, mas não chama `send()` e
retorna `{ sent: false }`. Fora do dry-run, o envio usa nonce determinístico derivado do ID do
torneio e solicita `enforceNonce`; isso reduz duplicatas recentes, não oferece exactly-once.

## Comandos

O comando é guild-scoped: `/monitor status`, `/monitor scan`, `/monitor recent` e
`/monitor help`. O script `src/scripts/register-commands.ts` chama
`registerMonitorCommand()`:

- Consulta o conjunto de comandos do guild configurado.
- Atualiza somente o comando `monitor` se já existir.
- Caso contrário, cria apenas `monitor`.
- Não substitui comandos de outras aplicações ou comandos diferentes da aplicação.

O handler responde de forma efêmera e não processa outros comandos. `recent` limita a dez itens,
escapa Markdown/menções e cria links somente para URLs HTTPS. As descrições e a checagem de
permissão estão cobertas em `src/bot/commands/monitor.test.ts`.

## Verificação externa

`bun run verify:challengermode` é um script de leitura para Sandbox, não um teste automatizado:
troca a chave, resolve o espaço, lista campeonatos e consulta detalhes de até cinco itens. Ele
usa credenciais presentes no ambiente; não o execute em uma validação apenas local/mock sem
autorização para chamadas externas.
