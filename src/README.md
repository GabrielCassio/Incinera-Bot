# Acadarena Tournament Monitor

Discord bot that monitors tournaments associated with the AcadArena Brasil space on
Challengermode and publishes eligible discoveries to a configured Discord channel.
The application is intentionally restricted to the Challengermode Sandbox.

See the [technical documentation](docs/README.md) for architecture, execution flows, development,
SQLite evolution, engineering practices, and operations.

## Requirements

- Bun 1.4 or newer.
- A Discord application and bot with the `bot` and `applications.commands` scopes.
- A Challengermode developer application with an authorized Server authentication refresh key.
- Access to a Discord server where the bot can read and send messages in the configured channel.

## Configuration

Copy `.env.example` to `.env` in this directory. Keep `.env` local; it is ignored by Git.
Set the Discord values and `CHALLENGERMODE_REFRESH_KEY` locally. Never paste the refresh key
into source code, logs, issues, or chat. Restrict a local `.env` to mode `0600`; use mode `0077`
for the service process so SQLite files and sidecars are not created world-readable.

| Variable                          | Required | Default                  | Description                                                                                           |
| --------------------------------- | -------- | ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `BOT_TOKEN`                       | Yes      | —                        | Discord bot token.                                                                                    |
| `CLIENT_ID`                       | Yes      | —                        | Discord application ID.                                                                               |
| `GUILD_ID`                        | Yes      | —                        | Discord server ID used to register guild slash commands.                                              |
| `DISCORD_NOTIFICATION_CHANNEL_ID` | Yes      | —                        | Destination channel ID.                                                                               |
| `CHALLENGERMODE_REFRESH_KEY`      | Yes      | —                        | Server-auth refresh key from the Challengermode developer portal.                                     |
| `CHALLENGERMODE_ENV`              | No       | `sandbox`                | Only `sandbox` is accepted; production mode is disabled.                                              |
| `POLL_INTERVAL_SECONDS`           | No       | `300`                    | Poll interval, minimum 60 seconds.                                                                    |
| `INITIAL_SYNC_MODE`               | No       | `baseline`               | `baseline` suppresses notifications for tournaments found on first run; `notify` sends eligible ones. |
| `DATABASE_PATH`                   | No       | `./data/database.sqlite` | SQLite database path, relative to this directory when relative.                                       |
| `LOG_LEVEL`                       | No       | `info`                   | `debug`, `info`, `warn`, or `error`.                                                                  |
| `DRY_RUN`                         | No       | `true`                   | Builds and logs notifications without sending them or marking them delivered.                         |

Create the refresh key in the [Challengermode developer portal](https://www.challengermode.com/developers/applications)
under application credentials and Server authentication. Consult the
[official API documentation](https://www.challengermode.com/developers/docs) for application
approval and access restrictions. The API client exchanges the refresh key for an access token
in memory; the token and key are never intentionally logged or persisted.

The current public API endpoint is shared at `publicapi.challengermode.com`. The `sandbox`
setting prevents this application from selecting a production mode, but API access and data
scope are ultimately governed by the Challengermode application's credentials and approvals.
Do not use production credentials until the application is approved and production use is
explicitly authorized.

## Discord application setup

In the [Discord Developer Portal](https://discord.com/developers/applications), open or create the
application and copy **General Information → Application ID** to `CLIENT_ID`. Under **Bot**, add
the bot if needed. If `BOT_TOKEN` is already configured locally, keep using it; do not reset or
regenerate it. If it is missing, create/reset it in the portal and place it directly in the
local, Git-ignored `.env` file—never send it in chat or commit it.

Under **OAuth2 → URL Generator**, select the `bot` and `applications.commands` scopes. Grant only
`View Channels`, `Send Messages`, and `Embed Links`; do not grant Administrator. Use the generated
invite URL to install the application into the intended test server if it is not already there.
With Discord Developer Mode enabled, copy the server ID to `GUILD_ID` and the chosen text channel
ID to `DISCORD_NOTIFICATION_CHANNEL_ID`. Ensure the bot's role/channel overrides retain those
three permissions. These are bot permissions; people invoking `/monitor` separately need the
native `Manage Server` permission.

`DISCORD_NOTIFICATION_CHANNEL_ID` is the only destination used by the notifier. Keep it pointed
at the test channel during validation. Before any future production change, obtain the exact
`#campeonatos` channel ID from an authorized server operator, update the local environment, and
confirm the bot's permissions there. Do not copy a channel name into this setting or reuse a test
channel ID as a production value.

## Install and run

```sh
bun install
cp .env.example .env
# Fill the local .env values; do not commit it.
bun run dev
```

The first Discord `ClientReady` event validates that the configured notification channel exists
and that the bot has `ViewChannel`, `SendMessages`, and `EmbedLinks`. It then resolves the
`AcadArena` space through the authenticated API. Startup stops if the returned space is not named
`AcadArena Brasil`. The initial monitor scan runs after Discord is ready, followed by the polling
timer. Slash commands are intentionally registered separately from normal startup.

Production-style local run:

```sh
bun run start
```

The SQLite database is stored under `src/data/` by default. Back it up and retain it across
restarts to preserve deduplication and pending notifications. Tournament synchronization and the
initialization marker are committed in one SQLite transaction. Startup enables WAL, applies
versioned migrations transactionally, verifies the migration history, and checks database
integrity. A schema newer than the running application or inconsistent migration history fails
closed.

### SQLite migrations and recovery

The schema version is stored in `PRAGMA user_version`; `schema_migrations` records each applied
migration and timestamp. The current schema is version 3. Existing unversioned databases are
treated as the legacy schema and upgraded without replacing tournament rows. Each migration
commits its DDL, history row, and version change together. Failed migrations leave their version
and data unchanged so the cause can be repaired before retrying.

Create a standalone, timestamped backup with:

```sh
bun run db:backup -- ./backups
```

The command reads `DATABASE_PATH` (or its normal default) and creates a new file under the
specified backup directory. It uses SQLite `VACUUM INTO` to produce a consistent snapshot that
includes committed WAL data, then checks the schema history and `integrity_check`. Bun's
`bun:sqlite` does not expose the SQLite Online Backup API; `VACUUM INTO` is the built-in SQLite
snapshot mechanism used here. The destination must be new, and its directory must have mode
`0700`; backup files are created with mode `0600`. No backup pruning is automatic. Keep at least
seven daily and four weekly backups, preferably on storage separate from the application host,
and delete old copies only after newer backups have been verified.

The backup utility accepts schema versions 0 through the current version 3, including the
recognized unversioned legacy schema, so an operator can make a pre-upgrade backup before
deploying a version that applies migrations.

Restore into a new isolated path; the command refuses to overwrite an existing destination:

```sh
bun run db:restore -- ./backups/acadarena-monitor-<timestamp>.sqlite ./restore-check/monitor.sqlite
```

The restore command validates the backup and restored file for supported schema history and
integrity. For recovery, first stop the service and preserve the failed database together with any
`-wal`/`-shm` sidecars for diagnosis. Restore to a new path, verify the expected tournament and
pending counts in an isolated copy, then explicitly point `DATABASE_PATH` at the restored file
before restarting. Never overwrite the source backup or restore directly over a live database.

## Commands

Register or update the guild-scoped `/monitor` command explicitly:

```sh
bun run register:commands
```

This uses `BOT_TOKEN`, `CLIENT_ID`, and `GUILD_ID` and does not start the bot. Commands require
Discord's native `Manage Server` permission; the runtime also checks this permission before
handling each interaction:

- `/monitor status` — Discord connection, Sandbox environment, dry-run state, last and next scan,
  counts, and most recent error.
- `/monitor scan` — manually scan, using the same deduplication rules.
- `/monitor recent` — up to ten recently identified tournaments with discovery time and safe link.
- `/monitor help` — command descriptions.

The registration endpoint is guild-scoped, not global. It bulk-updates this application's command
set for the configured guild; keep all commands registered by this app in the registration script.

## Dry-run and controlled Discord validation

`DRY_RUN` defaults to `true`, including when omitted. The bot still queries Challengermode,
applies tournament filters, and constructs the same embeds, but logs the would-be embed and leaves
notifications pending. It does not publish messages or mark them sent. Real delivery requires
the operator to set `DRY_RUN=false` explicitly; startup never changes this setting.

Recommended test sequence:

1. Use a Discord test server and channel; configure `DRY_RUN=true`.
2. Run `bun run register:commands`, then start with `bun run start`.
3. Check `/monitor status`, run `/monitor scan`, and verify permission rejection with an account
   lacking `Manage Server`. Verify the pending count and structured dry-run embed log.
4. The default initial synchronization suppresses existing tournaments. For actual rendering,
   wait for a newly discovered eligible tournament in the isolated test server, obtain explicit
   authorization, then set `DRY_RUN=false` and scan. This can publish a real tournament
   notification; do not do this against an unapproved channel or without authorization. Restore
   `DRY_RUN=true` after the controlled test. If a new eligible tournament is not available, the
   live delivery test remains unperformed rather than replaying historical tournaments.

No live Discord connection, slash-command registration, or real message delivery was performed
as part of automated validation. Mock tests do not establish successful operation against Discord.

## Behavior and limitations

- Tournaments are queried by the resolved AcadArena Brasil space UUID and cross-checked against
  their `hosts.spaces` IDs.
- Only tournaments in the `OPEN` state with available slots are eligible for a new notification.
  The API schema exposes state and signup counts but does not establish that every such
  tournament is joinable by every user; verify the exact Sandbox semantics before production use.
- Baseline mode records tournaments seen at initial synchronization without historical alerts.
  Later discoveries in `OPEN` state are queued and delivered.
- The scheduler does not overlap cycles and increases the delay exponentially after failed scans
  or notification delivery failures, up to one hour (or the configured poll interval if longer).
  It resets the backoff after a cycle without notification failures.
- Notification attempts stay pending until Discord confirms sending. A process crash after a
  successful Discord send but before the SQLite update can cause a duplicate on restart. The
  notifier reuses a deterministic Discord nonce to reduce near-term duplicates when Discord can
  enforce it, but this is not an exactly-once guarantee. The message ID is stored after
  confirmation for audit; there is no message-history reconciliation because it would require
  additional Discord history permissions and still cannot eliminate the failure window. Retries
  after Discord's nonce-deduplication window may create a duplicate. Persistent
  database/Discord transactions are not possible.
- The database persists tournament and delivery state, while last-cycle metrics and consecutive
  scheduler failures remain in memory. Structured cycle logs include a scan ID and are sent to
  journald under systemd; their retention depends on the host's journald configuration.
  `/monitor status` has no historical run timeline after a process restart.
- API data is validated and adapted to an internal tournament model. Unknown tournament states
  fail the scan rather than being silently reclassified.
- Challengermode can return no tournament data even when authentication succeeds. Empty results,
  authorization errors, HTTP errors, and GraphQL errors are handled separately.
- Automated tests use synthetic fixtures only and do not represent live Challengermode data.
- Live Sandbox verification confirmed the refresh-key exchange, bearer-authenticated GraphQL
  access, AcadArena Brasil space UUID, tournament-list query, and tournament-detail query. The
  official portal did not expose a complete textual server-auth contract to this environment;
  the exchange format is confirmed by the successful live call.

## Live Sandbox verification

To repeat the live Sandbox verification with the local refresh key, run:

```sh
bun run verify:challengermode
```

This performs authenticated, read-only calls: token exchange, the AcadArena slug lookup,
the space tournament list, and details for at most five returned tournaments. It prints the
token expiry (never the token), resolved space UUID, response count, and selected public
tournament fields. An empty list is reported as no visible Sandbox data, not as an auth failure.

## Linux service

**Recommendation: systemd** for a single Linux host. It is the simplest fit for this Bun process,
uses journald, and avoids adding container-build/storage complexity. Docker is not configured;
the existing root Dockerfile still targets the previous template and is not suitable for this app.
Run under a dedicated service account, keep `.env` readable only by root and the service group,
and store the SQLite database under systemd's private state directory. Set
`DATABASE_PATH=/var/lib/acadarena-monitor/monitor.sqlite` in the protected `.env` for this unit.
The `StateDirectory` directive creates the persistent directory; systemd's `UMask=0077` restricts
new database, WAL, and backup files. Example unit (adjust the install path and Bun executable):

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

`SIGTERM`/`SIGINT` stop future polling and wait for an in-progress scan before closing SQLite.
Save the unit as `/etc/systemd/system/acadarena-monitor.service`, set ownership and mode on the
environment file (for example `root:acadarena`, `0640`), then manually review and start it:

```sh
sudo systemctl daemon-reload
sudo systemctl start acadarena-monitor
sudo systemctl status acadarena-monitor
journalctl -u acadarena-monitor -f
```

The unit starts on boot only after an operator explicitly enables it with
`sudo systemctl enable acadarena-monitor`; this repository does not enable it.
Use `sudo systemctl restart acadarena-monitor` after a reviewed code update and
`sudo systemctl stop acadarena-monitor` before file-level recovery or replacement. The backup
command itself is safe to run while the monitor is active; it snapshots committed WAL data without
copying sidecars. Keep the environment file at `0640 root:acadarena`, state and backup directories
at `0700`, and SQLite files at `0600`. Use `journalctl -u acadarena-monitor --since today` to
diagnose startup, cycle, and shutdown failures. After installing an update, review the diff,
install dependencies only if the lockfile changed, run the checks below, then restart and inspect
the service logs. Keep a rollback copy of the previous release and a verified database backup.

`TimeoutStopSec` must exceed the longest expected in-flight scan; increase it if API timeouts or
pagination change. On repeated startup failures systemd stops automatic restart attempts at the
configured start limit, requiring operator diagnosis. This project does not install, start, or
enable system services automatically. Keep `DRY_RUN=true` until a separate, controlled
live-delivery authorization is given.

## Tests and checks

```sh
bun run test
bun run build
bun run lint
bun run format:check
```

Automated tests mock HTTP and Discord-facing dependencies and use an in-memory SQLite database.
They do not require the Sandbox or live Discord credentials and do not count as a real Discord
integration test.
