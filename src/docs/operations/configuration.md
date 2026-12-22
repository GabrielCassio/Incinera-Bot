# Configuração e ambientes

## Fonte de configuração

`src/config.ts` lê `Bun.env` e retorna um `AppConfig` validado. Variáveis obrigatórias ausentes
ou valores malformados lançam erro e impedem a inicialização. Valores padrão refletem
`src/.env.example`:

| Variável                          | Obrigatória | Padrão                   | Semântica                                                                             |
| --------------------------------- | ----------: | ------------------------ | ------------------------------------------------------------------------------------- |
| `BOT_TOKEN`                       |         Sim | —                        | Token do bot Discord.                                                                 |
| `CLIENT_ID`                       |         Sim | —                        | ID da aplicação Discord; usado no registro do comando.                                |
| `GUILD_ID`                        |         Sim | —                        | Guild do canal e dos comandos guild-scoped.                                           |
| `DISCORD_NOTIFICATION_CHANNEL_ID` |         Sim | —                        | Único canal configurado para notificações.                                            |
| `CHALLENGERMODE_REFRESH_KEY`      |         Sim | —                        | Chave refresh Server authentication.                                                  |
| `CHALLENGERMODE_ENV`              |         Não | `sandbox`                | Qualquer valor diferente de `sandbox` é rejeitado.                                    |
| `POLL_INTERVAL_SECONDS`           |         Não | `300`                    | Inteiro maior ou igual a 60.                                                          |
| `INITIAL_SYNC_MODE`               |         Não | `baseline`               | `baseline` suprime alertas históricos; `notify` enfileira elegíveis no primeiro scan. |
| `DATABASE_PATH`                   |         Não | `./data/database.sqlite` | Caminho SQLite; relativo ao diretório de execução.                                    |
| `LOG_LEVEL`                       |         Não | `info`                   | `debug`, `info`, `warn` ou `error`.                                                   |
| `DRY_RUN`                         |         Não | `true`                   | Só `true`/`false`; omitido significa `true`.                                          |

Não há suporte a configuração de URL GraphQL/API, ambiente de produção, intervalo inferior a um
minuto ou destino de canal alternativo por comando. A implementação usa os endpoints definidos
no módulo Challengermode.

## Sandbox e dry-run

São proteções diferentes:

- `CHALLENGERMODE_ENV=sandbox` é validado no startup. O código não habilita produção.
- `DRY_RUN=true` ainda consulta APIs, valida o canal, filtra e constrói embeds, mas não envia nem
  marca entrega.

Não altere qualquer valor em produção sem autorização explícita. A existência de um script de
verificação externa não torna testes automatizados dependentes da rede.

## Arquivos locais e serviço

Para desenvolvimento, copie `.env.example` para `.env` e restrinja permissões (`chmod 600 .env`).
Em systemd, o README apresenta `EnvironmentFile`, diretório privado do serviço e `UMask=0077`.
Use um caminho estável para `DATABASE_PATH`, fora do diretório de release, para preservar estado
entre atualizações. O processo deve ter acesso de leitura ao arquivo de ambiente e escrita ao
diretório do banco.

Não leia ou imprima `.env` ao diagnosticar. Para verificar configuração, use mensagens de erro
de campos ausentes, status sem segredos e `systemctl show` com cuidado para não expor o ambiente.

## Ações manuais com efeitos externos

- `bun run register:commands` altera comandos da aplicação no guild configurado.
- `bun run verify:challengermode` envia requests reais de leitura à Sandbox.
- `DRY_RUN=false` habilita envio Discord pelo notifier se demais condições forem atendidas.

Os dois scripts externos não fazem parte da validação local de build/testes. Não os execute nem
desative dry-run como parte de uma tarefa documental ou teste mock.
