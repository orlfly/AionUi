## MODIFIED Requirements

### Requirement: Configurable service mode

The Kaneo service manager SHALL support two modes: `local`, where AionUi supervises the bundled Kaneo API and PostgreSQL runtime, and `external`, where AionUi only talks to a configured pre-existing Kaneo API. The mode and external base URL SHALL be selected on the login screen and persisted for the next login. There SHALL be no development checkout, package manager, administrator username, or administrator password configuration.

#### Scenario: Default local configuration

- **WHEN** a packaged desktop installation starts with no saved service selection
- **THEN** the login screen defaults to local mode and reports the bundled runtime as available or unavailable

#### Scenario: External mode does not spawn a process

- **WHEN** the saved or selected mode is external
- **THEN** the service manager never spawns a local API or database process and only health-checks the configured base URL

#### Scenario: WebUI mode

- **WHEN** AionUi runs in WebUI mode
- **THEN** local mode is unavailable and the login screen requires an external base URL

### Requirement: Lifecycle state machine

The service manager SHALL model lifecycle as `stopped`, `starting`, `running`, `stopping`, and `failed`, and SHALL expose start, stop, restart, and status operations. In local mode the manager SHALL start the API and database before login and SHALL stop the supervised process trees during application shutdown.

#### Scenario: Successful start

- **WHEN** the user selects local mode and both the database and API become healthy
- **THEN** the state transitions from `starting` to `running` and the reported status includes the resolved loopback API base URL

#### Scenario: Application shutdown

- **WHEN** the application quits while local mode is running
- **THEN** the API and PostgreSQL process trees are terminated before the application exits

#### Scenario: Child process crash

- **WHEN** the supervised API or PostgreSQL process exits unexpectedly with a non-zero code
- **THEN** the state becomes `failed` or `starting` according to the restart policy and the status includes the exit code and the last captured log lines

### Requirement: Health readiness

The manager SHALL consider the local service running only after the database is accepting connections, migrations have completed, and the API health endpoint responds successfully. The probe SHALL use a bounded timeout and SHALL NOT mark the service running when any step fails.

#### Scenario: Slow startup

- **WHEN** the API process is alive but the health endpoint is not ready yet
- **THEN** the manager retries until the readiness timeout and keeps the state at `starting` while retries remain

#### Scenario: Database not ready

- **WHEN** PostgreSQL is running but has not accepted the configured database and role
- **THEN** the manager keeps the state at `starting` and does not enable login

#### Scenario: Health endpoint failure

- **WHEN** the health endpoint responds with HTTP 500 until the readiness timeout expires
- **THEN** the state becomes `failed` with a readiness diagnostic and the process is left in a stoppable state

### Requirement: Preflight diagnostics

Before starting a local service, the manager SHALL verify that bundled runtime assets exist for the current platform and architecture, that the data directory is writable, that the chosen API and database ports are available, and that the runtime can execute. Each failed check SHALL produce a stable diagnostic code and a human-readable remediation. The manager MUST NOT terminate an unrelated process that owns a port.

#### Scenario: Missing runtime assets

- **WHEN** the bundled API, Node, or PostgreSQL asset is missing or has the wrong architecture
- **THEN** start is refused with the `runtime_incomplete` diagnostic and the missing asset name

#### Scenario: Unwritable data directory

- **WHEN** the local data directory cannot be created or written
- **THEN** start is refused with the `data_dir_unwritable` diagnostic and the path

#### Scenario: Port occupied by another process

- **WHEN** a configured API port is bound by a process that does not answer as Kaneo
- **THEN** the manager selects another loopback port or refuses with `port_in_use`, and does not kill the existing process

### Requirement: Service configuration secret handling

Service status and configuration responses SHALL expose only non-secret fields. Generated database passwords, session secrets, agent-token signing secrets, and refresh credentials MUST never be returned to any renderer or written to logs.

#### Scenario: Status response

- **WHEN** the renderer requests service status
- **THEN** the response reports mode, state, resolved API base URL, and error diagnostics with secrets redacted

#### Scenario: Configuration response

- **WHEN** the renderer requests service configuration
- **THEN** the response reports mode, external base URL, and data directory health but no generated secret or credential
