## ADDED Requirements

### Requirement: One work discovery contract for every deployment shape

Board work discovery SHALL use the same rules for a single project-scoped assistant, a team runtime with several member assistants, and several clients watching the same team. In every shape the client SHALL discover actionable tasks, wake only the local identity that owns the task, and never claim on behalf of another identity.

#### Scenario: Single assistant without a team

- **WHEN** a user runs one project-scoped assistant that is the board assignee of an actionable task
- **THEN** that assistant is woken with the task identity and title, without needing a team runtime
- **AND** no other local assistant is woken for that task

#### Scenario: Team runtime wakes only the assignee

- **WHEN** a team runtime watches a board where one task is assigned to member A and another to member B
- **THEN** each member is woken only for its own task

#### Scenario: Two clients watch the same team

- **WHEN** two clients are running a runtime for the same team and a task becomes actionable for a member present in both
- **THEN** both clients may wake their local slot, and the server claim decides which one performs the work

### Requirement: Wake only actionable work, exactly once per version

A wake SHALL be produced only for a task that is actionable, assigned to a local identity, and not blocked. The client SHALL deduplicate wakes by the task version (status plus last update), SHALL suppress a second wake while the task is already in flight, and SHALL drop a pending wake when the task stops being actionable or is reassigned away.

#### Scenario: Same version does not wake twice

- **WHEN** a task remains assigned and unchanged across several discovery passes
- **THEN** the assistant is woken once and not again until the task changes or leaves the actionable set

#### Scenario: Reassignment cancels a pending wake

- **WHEN** a wake failed and the task is reassigned to another identity before the retry
- **THEN** the retry does not wake the previous assignee

#### Scenario: Busy assistant keeps the work

- **WHEN** an assistant is mid-turn and new board work becomes actionable
- **THEN** the wake is queued and delivered on a later turn instead of being dropped

### Requirement: Realtime acceleration with polling as the fallback

A board mutation SHALL be accelerated by a realtime signal from the server to every client watching the affected board, and periodic polling SHALL remain the correctness fallback. With the realtime signal connected, an actionable assignment SHALL wake the owning assistant within 5 seconds. Without it, polling alone SHALL still converge within 20 seconds. Reconnecting MUST NOT replay already handled work.

#### Scenario: Remote assignment wakes quickly

- **WHEN** client A assigns a task to a member that client B hosts and the realtime signal is connected
- **THEN** client B wakes that member within 5 seconds

#### Scenario: Realtime unavailable

- **WHEN** the realtime signal is disconnected or the server does not support it
- **THEN** the client still wakes the member within 20 seconds through polling
- **AND** reconnecting does not wake work that is already completed, claimed elsewhere, or no longer actionable

#### Scenario: Board view freshness

- **WHEN** another client changes a task on the board the user is viewing
- **THEN** the board reflects the change within 5 seconds with the realtime signal, or within 20 seconds without it

### Requirement: Incremental board reads

Board reads SHALL support an incremental cursor so a client fetches only tasks changed since its previous pass, with a defined full reconciliation when the cursor is unusable. The incremental result SHALL report removed tasks so a client can drop them, and a missed or stale cursor MUST NOT cause a task to be skipped permanently.

#### Scenario: Only changed tasks are returned

- **WHEN** a client polls with the cursor from its previous pass
- **THEN** the response contains only tasks created or updated after that cursor

#### Scenario: Deleted task disappears

- **WHEN** a task is deleted between two passes
- **THEN** the next incremental response reports its removal and the client drops it from the board

#### Scenario: Cursor cannot be trusted

- **WHEN** the cursor is older than the retention window or is unparsable
- **THEN** the client performs a full reconciliation and continues from a fresh cursor

### Requirement: Offline and restart recovery

A client that was offline or restarted SHALL reconcile the board before waking anyone, and SHALL leave terminal, blocked, and remotely owned tasks alone. Recovery MUST NOT wake work that already completed or that belongs to another identity, and MUST NOT require a local task store.

#### Scenario: Restart reconcile

- **WHEN** a runtime restarts after being stopped for a day
- **THEN** it reconciles current board state and wakes only tasks that are still actionable and assigned to its own identities

#### Scenario: No local task replica

- **WHEN** the board API is unavailable during a pass
- **THEN** the client reports the board as unavailable and keeps no local task copy that could later be mistaken for current state
