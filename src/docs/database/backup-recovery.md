# Backup e recuperação SQLite

## Implementação

Os scripts `bun run db:backup` e `bun run db:restore` chamam
`createDatabaseBackup()`/`restoreDatabaseBackup()` em `src/database/backup.ts`.
Bun `bun:sqlite` não expõe a Online Backup API do SQLite. A implementação usa `VACUUM INTO` em
uma conexão somente leitura para produzir um arquivo independente; no modo WAL, o snapshot inclui
alterações confirmadas visíveis pela conexão, sem copiar apenas o arquivo principal ou depender de
copiar `-wal` e `-shm`.

Antes e depois da cópia, o código executa `PRAGMA integrity_check` e valida versão/histórico
suportados. Um arquivo temporário no mesmo diretório é validado, restringido a `0600` e ligado ao
nome final sem sobrescrever um destino existente. O diretório deve ser privado (`0700`). A API
aceita versões de schema 0 a 3, incluindo o formato legado reconhecido, para permitir backup
pré-atualização.

## Criar backup

Execute de `src/`:

```sh
bun run db:backup -- ./backups
```

O script lê `DATABASE_PATH` do ambiente ou usa `./data/database.sqlite`; o segundo argumento é
um diretório de saída. O nome inclui timestamp UTC. O caminho da fonte precisa existir e não pode
ser `:memory:`. A pasta de backup é criada com modo `0700` quando ausente, e uma pasta existente
com permissões mais abertas é rejeitada. O destino não é sobrescrito. O resumo JSON informa o
caminho, tamanho e versão, nunca credenciais.

O backup pode ser executado enquanto o monitor grava: o teste usa um processo escritor separado
com WAL ativo. `VACUUM INTO` é uma operação síncrona no processo do script; para bancos grandes,
considere duração e carga de I/O antes de agendar backups frequentes.

`src/database/backup.test.ts` também verifica banco legado, backup corrompido, recusa a sobrescrita
de destinos e rejeição de diretório de backup com permissões inseguras.

## Restaurar para caminho novo

```sh
bun run db:restore -- ./backups/acadarena-monitor-<timestamp>.sqlite ./restore-check/monitor.sqlite
```

O script valida a origem e o resultado, exige schema suportado, cria somente um destino novo e
recusa sobrescrever qualquer arquivo existente. O teste em
`src/database/backup.test.ts` cria dados pendentes, gera o backup, remove a fonte de teste,
restaura em diretório isolado e compara status, payload e marcador de inicialização.

## Runbook de recuperação

1. Pare o serviço para impedir novos ciclos durante a substituição.
2. Preserve o arquivo danificado **e** seus sidecars `-wal`/`-shm` em local restrito para
   diagnóstico; não os apague durante a coleta.
3. Selecione um backup verificado e restaure para um novo caminho isolado.
4. Confirme integridade e versão pelo comando; compare contagens e pendências esperadas antes de
   apontar a aplicação ao arquivo restaurado.
5. Mantenha uma cópia preservada do arquivo original. Atualize `DATABASE_PATH` de forma explícita,
   recomece o serviço e confirme `/monitor status` e logs.
6. Não altere `DRY_RUN` nem o canal como parte automática de um restore.

O script não realiza troca atômica do banco de produção, não move sidecars, não exclui backups e
não restaura diretamente por cima de um caminho. Essas ações exigem procedimento operacional
planejado e o serviço parado.

## Retenção

Não há retenção automática. Recomendação documental: manter ao menos sete backups diários e
quatro semanais em armazenamento separado do host, proteger permissões (`0700` diretório,
`0600` arquivo) e validar uma cópia antes de remover versões antigas. A política concreta e
eventual retenção externa são responsabilidade do operador.
