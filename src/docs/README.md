# Documentação técnica

Este diretório é a referência técnica da aplicação em `src/`. O [README operacional](../README.md)
continua sendo o ponto de entrada para configuração local, comandos, Sandbox e execução com
systemd; esta documentação explica como o código funciona e como evoluí-lo.

## Arquitetura

- [Visão geral e componentes](architecture/overview.md)
- [Fluxos de execução](architecture/execution-flow.md)
- [Integrações externas e comandos](architecture/integrations.md)
- [Scheduler](architecture/scheduler.md)
- [Ciclo de vida das notificações](architecture/notification-lifecycle.md)
- [Decisões arquiteturais](architecture/decisions/README.md)

## Dados e persistência

- [Schema e repositório](database/overview.md)
- [Migrações versionadas](database/migrations.md)
- [Backup e restauração](database/backup-recovery.md)

## Desenvolvimento

- [Setup, qualidade e testes](development/setup-testing.md)
- [Como estender o produto](development/extending.md)

## Engenharia e operação

- [Performance, concorrência, confiabilidade, observabilidade e segurança](engineering/engineering-practices.md)
- [Configuração e ambientes](operations/configuration.md)
- [systemd, atualização e rollback](operations/systemd.md)
- [Diagnóstico de problemas](operations/troubleshooting.md)

## Limites documentados

Os testes automatizados usam mocks e SQLite isolado; eles não comprovam conectividade atual com
Discord ou Challengermode. O deploy, a retenção de logs e a retenção de backups não são
configurados automaticamente pelo repositório. O modo Sandbox é o único habilitado no código, e
`DRY_RUN=true` permanece o padrão. Veja [ambientes](operations/configuration.md) antes de qualquer
alteração operacional.
