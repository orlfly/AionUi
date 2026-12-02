## ADDED Requirements

### Requirement: Bundled local runtime assets

Packaged desktop builds SHALL include a runnable Kaneo API server, its production dependencies, database migrations, a Node runtime compatible with the API, and a PostgreSQL runtime for the target platform. The runtime MUST NOT depend on a system Node, pnpm, Docker, or system PostgreSQL installation.

#### Scenario: Fresh offline install

- **WHEN** a user installs the packaged application on a supported platform without Node, pnpm, Docker, or PostgreSQL
- **THEN** local mode can start the bundled Kaneo API and database using only packaged resources

#### Scenario: Missing runtime asset

- **WHEN** a required bundled asset is absent or has the wrong architecture
- **THEN** local mode reports a stable `runtime_incomplete` diagnostic and external mode remains available

### Requirement: First-run local data provisioning

On the first local start, the client SHALL initialize a private data directory under the AionUi user-data root, create the PostgreSQL cluster, database, and role, generate and persist a strong `AUTH_SECRET` and database password, and apply Kaneo migrations before reporting the API healthy.

#### Scenario: First local start

- **WHEN** no local Kaneo data directory exists
- **THEN** the client initializes PostgreSQL, stores generated secrets with owner-only permissions, starts the API, and reports ready after migrations and health checks succeed

#### Scenario: Subsequent start

- **WHEN** the local data directory already exists
- **THEN** the client reuses the stored cluster and secrets without regenerating them

#### Scenario: Port selection

- **WHEN** the preferred API or database port is occupied
- **THEN** the client selects a free loopback port, records it for the session, and never terminates the process that owns the occupied port

### Requirement: Startup before login

Local mode SHALL start the local runtime as part of the login flow, before Kaneo credentials are submitted. Authentication SHALL remain disabled until the API health probe succeeds.

#### Scenario: Local login readiness

- **WHEN** the user selects local mode
- **THEN** the login form shows a starting state until the API is healthy, then enables the credentials fields

#### Scenario: Slow database initialization

- **WHEN** first-run initialization exceeds the normal startup budget
- **THEN** the login form keeps showing progress, exposes a cancellable wait, and does not submit credentials early

#### Scenario: API unhealthy

- **WHEN** the API process is alive but health checks keep failing
- **THEN** the login form shows the failure, offers Retry and diagnostics, and keeps the service stoppable

### Requirement: Runtime lifecycle and crash recovery

The client SHALL own the local API and PostgreSQL processes for the lifetime of the application. It SHALL stop both on logout only when configured to do so, stop both on application quit, capture bounded redacted logs, and restart a crashed process at most three times with backoff.

#### Scenario: Application quit

- **WHEN** the application quits while local mode is running
- **THEN** the API and PostgreSQL child processes are terminated before the application exits

#### Scenario: API crash

- **WHEN** the API exits unexpectedly while local mode is signed in
- **THEN** the client records the exit code, attempts a bounded restart, and shows a service-degraded state if restarts are exhausted

#### Scenario: PostgreSQL crash

- **WHEN** the PostgreSQL process exits unexpectedly
- **THEN** the client stops the API, attempts a bounded database restart, and re-runs the health check before restoring the ready state

#### Scenario: Log redaction

- **WHEN** service logs contain passwords, session tokens, agent tokens, or database URLs with credentials
- **THEN** the exposed log tail replaces those values with redaction markers

### Requirement: Local data reset and diagnostics

The client SHALL expose diagnostics that report runtime asset integrity, database reachability, migration state, API health, data directory size, and the last error. The client SHALL expose an explicit reset action that stops the runtime and removes the local Kaneo data directory after confirmation.

#### Scenario: Diagnostics on failure

- **WHEN** local startup fails
- **THEN** diagnostics identify the failed stage and remediation without printing secrets

#### Scenario: Reset local data

- **WHEN** the user confirms a local data reset
- **THEN** the runtime stops, the local Kaneo data directory is removed, and the next start performs first-run provisioning again

#### Scenario: External mode

- **WHEN** the user selects external mode
- **THEN** no local API or PostgreSQL process is spawned and no local data directory is created

### Requirement: WebUI has no local runtime

WebUI deployments SHALL use an external Kaneo API and SHALL NOT offer local runtime controls or attempt to spawn bundled processes.

#### Scenario: WebUI login

- **WHEN** AionUi runs in browser mode
- **THEN** the login screen offers external mode only and reports connectivity from the configured API

#### Scenario: WebUI diagnostics

- **WHEN** an administrator requests service diagnostics in WebUI mode
- **THEN** the response describes the external API health and does not include local runtime state
