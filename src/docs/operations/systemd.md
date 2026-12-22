# Linux com systemd

O exemplo abaixo é o procedimento operacional já documentado em `src/README.md`. Ajuste caminhos,
conta de serviço e executável Bun ao host; não instale ou inicie o serviço automaticamente.

```ini
[Unit]
Description=AcadArena Tournament Monitor
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=5min
StartLimitBurst=5

[Service]
Type=simple
User=acadarena
WorkingDirectory=/opt/acadarena-monitor/src
EnvironmentFile=/opt/acadarena-monitor/src/.env
ExecStart=/usr/local/bin/bun run start
StateDirectory=acadarena-monitor
StateDirectoryMode=0700
Restart=on-failure
RestartSec=10
TimeoutStopSec=180
KillSignal=SIGTERM
UMask=0077
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/acadarena-monitor
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

`DATABASE_PATH` deve apontar para `/var/lib/acadarena-monitor/monitor.sqlite`. `StateDirectory`
garante o diretório de estado persistente; `ProtectSystem=strict` deixa o restante do sistema
somente leitura. O `.env` deve ser protegido, por exemplo `root:acadarena` e modo `0640`.
Confirme o caminho absoluto de Bun para a conta do serviço. As permissões sugeridas são
diretório `0700`, arquivos SQLite/sidecars `0600` e `UMask=0077`.

## Instalação e observação manual

Após revisão e autorização operacional, salve em
`/etc/systemd/system/acadarena-monitor.service`, depois:

```sh
sudo systemctl daemon-reload
sudo systemctl start acadarena-monitor
sudo systemctl status acadarena-monitor
journalctl -u acadarena-monitor -f
```

Ativação no boot é uma escolha explícita:

```sh
sudo systemctl enable acadarena-monitor
```

Este repositório não instala, inicia nem habilita serviços. `Restart=on-failure` tenta recuperar
falhas; `StartLimitIntervalSec`/`StartLimitBurst` evitam loop ilimitado de inicializações. Se o
limite for atingido, investigue antes de reiniciar manualmente.

O processo trata `SIGTERM`/`SIGINT`, cancela timer futuro e espera scan ativo antes de fechar
SQLite. `TimeoutStopSec=180` é valor do exemplo, não uma garantia de que todo scan terminará nesse
tempo; aumente após medir duração máxima e revisar timeouts/retries. O serviço depende da rede e
do gateway, mas não possui health endpoint.

## Atualização e rollback

1. Revise o diff e o lockfile; execute `bun run build`, `lint`, `format:check` e `test` na nova
   release.
2. Gere e verifique backup antes de iniciar binário que possa migrar o schema.
3. Mantenha release anterior para rollback e dados em diretório persistente independente.
4. Pare/reinicie manualmente o serviço conforme a política aprovada. Não atualize um arquivo
   SQLite aberto copiando por cima.
5. Depois da atualização, confira `systemctl status`, logs e `/monitor status`. Migrações ocorrem
   no startup antes do login Discord.
6. Se precisar restaurar, pare o serviço, preserve banco e sidecars originais e restaure para um
   caminho novo isolado. Verifique a cópia e altere `DATABASE_PATH` deliberadamente.

```sh
sudo systemctl stop acadarena-monitor
sudo systemctl restart acadarena-monitor
journalctl -u acadarena-monitor --since today
```

Rollback de código não reverte migrações. Antes de voltar um binário, confirme compatibilidade da
versão de schema; a aplicação antiga rejeita versões futuras. Se necessário, restaure backup
verificado em caminho novo. Não use `systemctl restart` como substituto para diagnóstico de um
banco inconsistente.

## Logs

O aplicativo grava logs JSON no console, encaminhados a journald. O projeto não define rotação ou
retenção de journald; isso depende da política do host. Use `journalctl -u acadarena-monitor
--since today` para investigar falhas e evite compartilhar logs sem revisar conteúdo/contexto.
