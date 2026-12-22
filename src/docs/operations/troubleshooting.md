# Diagnóstico de problemas

Comece pela mensagem JSON do logger, `scanId`, timestamp e estado do serviço. Não exponha
credenciais, `.env`, access tokens ou dumps completos de payload em tickets.

| Sintoma                                 | Verificação e ação                                                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Processo encerra por configuração       | Confira nomes e formatos em [configuração](configuration.md). Não mostre valores secretos; `CHALLENGERMODE_ENV` precisa ser `sandbox`, intervalo ao menos 60s e `DRY_RUN` booleano.                                                         |
| `Missing required environment variable` | Confirme que systemd lê o `EnvironmentFile` correto e que os campos obrigatórios existem. Restrinja acesso ao arquivo.                                                                                                                      |
| Falha SQLite/migração ao iniciar        | Preserve banco e sidecars, confirme permissões e `DATABASE_PATH`. Não altere `user_version` manualmente. Confira a versão/histórico; banco mais novo que o binário é rejeitado. Use backup verificado e plano de restauração se necessário. |
| `quick_check` ou integridade falha      | Pare a escrita e preserve o original com `-wal`/`-shm`. Teste um backup em caminho novo; não apague sidecars nem tente reparar o único original.                                                                                            |
| Canal inválido/permissões ausentes      | Confirme `DISCORD_NOTIFICATION_CHANNEL_ID`, guild e permissões mínimas `ViewChannel`, `SendMessages`, `EmbedLinks`. O bot não exige `Administrator`.                                                                                        |
| Comando não aparece                     | O registro é separado do startup e guild-scoped. Após autorização, `bun run register:commands` atualiza `/monitor` somente. Confirme `CLIENT_ID`, `GUILD_ID` e escopos instalados.                                                          |
| Comando responde sem permissão          | O handler exige `Manage Server`; isso é separado das permissões do bot no canal.                                                                                                                                                            |
| Erro Challengermode                     | O scan registra falha e o scheduler aplica backoff. Verifique conectividade, autorização e disponibilidade Sandbox sem divulgar refresh key. `bun run verify:challengermode` faz chamada externa e deve ser usado somente com autorização.  |
| Scan retorna zero elegíveis             | A regra exige espaço host correspondente, estado `OPEN` e vaga disponível. Consulte contagens do scan; resultado vazio não implica erro de autenticação.                                                                                    |
| Pendências permanecem em dry-run        | É esperado: dry-run não envia nem marca como entregue. Não há retry de envio real enquanto `DRY_RUN=true`.                                                                                                                                  |
| Falha de envio Discord                  | A pendência permanece para retry; verifique permissões e erro. Um crash após envio aceito, antes de `markSent`, pode causar duplicata.                                                                                                      |
| Falhas consecutivas/backoff             | Um ciclo sem falhas zera o contador; o contador não persiste após restart. Confira logs externos e o estado atual, não apenas `/monitor status` após reboot.                                                                                |
| Serviço parado após muitos restarts     | `StartLimitBurst` do systemd pode ter sido atingido. Use `systemctl status` e `journalctl`; corrija a causa antes de iniciar novamente.                                                                                                     |

## Comandos locais sem efeitos externos

Dentro de `src/`, os seguintes comandos não fazem deploy nem publicam mensagens:

```sh
bun run build
bun run lint
bun run format:check
bun run test
```

`register:commands`, `verify:challengermode` e `DRY_RUN=false` podem interagir com serviços
externos. Não os use como sondas de diagnóstico sem autorização apropriada.
