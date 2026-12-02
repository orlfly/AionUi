## ADDED Requirements

### Requirement: Configurable service mode

The Kaneo service manager SHALL support two modes: `dev`, where AionUi supervises a local Kaneo API process, and `external`, where AionUi only talks to a pre-existing Kaneo API. The active mode, API base URL, local checkout root, and database URL reference SHALL be configurable and persisted. The default dev checkout root SHALL be the repository's `vendor/kaneo` checkout when it exists, otherwise `/opt/workspace/kaneo`. The default API base URL SHALL be `http://127.0.0.1:1337`.

#### Scenario: Default development configuration

- **WHEN** AionUi starts in development with no saved Kaneo service configuration
- **THEN** the service manager reports mode `dev`, root `vendor/kaneo` (or `/opt/workspace/kaneo` when the vendored checkout is absent), and API base URL `http://127.0.0.1:1337`

#### Scenario: External mode does not spawn a process

- **WHEN** the configured mode is `external`
- **THEN** the service manager never spawns a child process and only health-checks the configured base URL

### Requirement: Lifecycle state machine

The service manager SHALL model lifecycle as `stopped`, `starting`, `running`, `stopping`, and `failed`, and SHALL expose start, stop, restart, and status operations. When `autoStart` is enabled in dev mode, the manager SHALL start the service during application startup and SHALL stop the supervised child process during application shutdown.

#### Scenario: Successful start

- **WHEN** the user starts the service and the API becomes healthy
- **THEN** the state transitions from `starting` to `running` and the reported status includes the resolved API base URL

#### Scenario: Application shutdown

- **WHEN** the application quits while the service is running in dev mode
- **THEN** the supervised child process tree is terminated before the application exits

#### Scenario: Child process crash

- **WHEN** the supervised API process exits unexpectedly with a non-zero code
- **THEN** the state becomes `failed` and the status includes the exit code and the last captured log lines

### Requirement: Health readiness

The manager SHALL consider the service running only after an authenticated health probe of the configured Kaneo API succeeds. The probe SHALL use a bounded timeout and SHALL NOT mark the service running when the endpoint returns a non-2xx response.

#### Scenario: Slow startup

- **WHEN** the API process is alive but the health endpoint is not ready yet
- **THEN** the manager retries until the readiness timeout and keeps the state at `starting` while retries remain

#### Scenario: Health endpoint failure

- **WHEN** the health endpoint responds with HTTP 500 until the readiness timeout expires
- **THEN** the state becomes `failed` with a readiness diagnostic and the process is left in a stoppable state

### Requirement: Preflight diagnostics

Before starting a dev service, the manager SHALL verify that the checkout root exists and contains a Kaneo workspace, that the required package manager and Node runtime are available, that a database connection is configured and reachable, and that the configured API port is available. Each failed check SHALL produce a stable diagnostic code and a human-readable remediation. The manager MUST NOT terminate an unrelated process that owns the port.

#### Scenario: Missing checkout

- **WHEN** the configured checkout root does not exist or has no Kaneo workspace manifest
- **THEN** start is refused with the `checkout_missing` diagnostic and the configured path

#### Scenario: Database unreachable

- **WHEN** the configured database URL cannot be reached
- **THEN** start is refused with the `database_unreachable` diagnostic that names the environment variable to fix and does not include the password

#### Scenario: Port occupied by another process

- **WHEN** the configured API port is bound by a process that does not answer as Kaneo
- **THEN** start is refused with the `port_in_use` diagnostic and the manager does not kill the existing process

### Requirement: Log capture and redaction

The manager SHALL capture stdout and stderr from the supervised Kaneo API into a log file under the AionUi user-data directory, SHALL bound the log size with rotation, and SHALL expose a tail of the log for diagnostics. Log output and exposed tails MUST redact database passwords, admin passwords, API keys, and bearer tokens.

#### Scenario: Failure log tail

- **WHEN** startup fails and the user requests diagnostics
- **THEN** the returned tail contains the failing command or error line and contains no plaintext credential

#### Scenario: Log rotation

- **WHEN** the log file exceeds the configured maximum size
- **THEN** the manager rotates the file and continues capturing without truncating the active stream

### Requirement: Service configuration secret handling

Service status and configuration responses SHALL expose only non-secret fields. Database URLs SHALL be returned with password segments redacted, and admin credentials MUST never be returned to any renderer.

#### Scenario: Status response

- **WHEN** the renderer requests service status while a database URL with a password is configured
- **THEN** the response reports the host and database name with the password replaced by a redaction marker

### Requirement: WebUI and external deployments

In WebUI mode there is no Electron main process, so the service manager MUST NOT claim to supervise a local process. WebUI deployments SHALL use an externally configured Kaneo base URL and SHALL report connectivity from the shared AionCore health and link state.

#### Scenario: WebUI with external service

- **WHEN** AionUi runs in browser mode with an external Kaneo base URL configured
- **THEN** the Projects connection panel reports the external service health and does not offer local start or stop controls

#### Scenario: WebUI without service configuration

- **WHEN** AionUi runs in browser mode with no Kaneo base URL configured
- **THEN** the Projects connection panel explains that an administrator must configure the external Kaneo service
