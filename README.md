# IoT AirCon Control

A learning project modelling one temperature-controlled home zone with simulated **OFF**, **HEAT**, and **COOL** modes. Built with TypeScript and NestJS to practise domain modelling, idempotent event processing, and test-driven development.

Rebuilt from an earlier university IoT project through small, tested increments.

> **Work in progress.** This project simulates a single bedroom zone. PostgreSQL integration tests cover atomic writes and concurrent processing of two readings with distinct event IDs. MQTT ingestion is planned for after Checkpoint C.

## Current progress

| Area                                                              | Status                                             |
| ----------------------------------------------------------------- | -------------------------------------------------- |
| Pure mode decisions and hysteresis                                | Implemented with unit tests                        |
| Transition modelling and direct-reversal guards                   | Implemented with unit tests                        |
| Duplicate, conflicting, stale, and equal-timestamp event handling | Implemented in the application use case            |
| Persistence contract and sequential retry behaviour               | Tested with in-memory repositories                 |
| PostgreSQL adapter and transaction rollback                       | Implemented with 8 real-database integration tests |
| Two concurrent readings with distinct event IDs in one zone       | Verified by 2 PostgreSQL integration tests         |
| MQTT ingestion, payload validation, and deterministic simulator   | Planned                                            |
| End-to-end flow, instrumentation, and load testing                | Planned                                            |

See the [task list](documents/tasks/todo.md) for acceptance criteria and the [implementation plan](documents/tasks/plan.md) for scope.

## Control rules

The initial scope is one home, one zone (`bedroom`), and one simulated temperature sensor. Comfort preferences are supplied as lower and upper Celsius bounds.

- From **OFF**, heating starts below `lowerC - 2`; cooling starts above `upperC + 2`.
- An active mode returns to **OFF** at the rounded midpoint of the comfort range.
- Direct **HEAT → COOL** and **COOL → HEAT** transitions are forbidden. Opposite modes must be separated by **OFF** on a later accepted event.
- Transition history records mode changes, rather than every reading.

For a comfort range of **20–24°C**, **17°C** requests **HEAT** from **OFF**. A subsequent accepted reading of **19°C** keeps heating active; **22°C** requests **OFF**.

These are simulation rules, not equipment-safety guarantees.

## Event processing

Each logical temperature reading has its own identity:

```json
{
  "eventId": "event-112",
  "sensorId": "bedroom-temperature-1",
  "zoneId": "bedroom",
  "observedAt": "2026-11-26T16:05:00.000Z",
  "roomTemperatureC": 17
}
```

The application use case expects validated input. Identity checks precede timestamp ordering:

| Condition                                                               | Outcome     |
| ----------------------------------------------------------------------- | ----------- |
| Processed ID, same validated payload                                    | `DUPLICATE` |
| Processed ID, different validated payload                               | `CONFLICT`  |
| New ID, observation older than the last accepted reading                | `STALE`     |
| New ID, observation equal to the last accepted reading                  | `NON_NEWER` |
| New ID, newer observation, or first observation for an initialized zone | `ACCEPTED`  |

An accepted event is recorded even when the mode does not change. It advances the observation time, but creates history only when the mode changes.

The persistence port requires the processed event, updated state, and optional history to commit atomically. The PostgreSQL adapter implements this boundary with one Prisma transaction. Integration tests inspect stored records for accepted events with and without a mode change. A failure test makes history reference a nonexistent source event and verifies that the event insert and zone-state update are rolled back.

Application unit tests cover sequential retries using an in-memory repository. Two PostgreSQL integration tests run the full use case with distinct event IDs for the same zone. When the older event commits first, the newer event retries using the updated mode. When the newer event commits first, the older event retries and returns `STALE`. Both tests inspect the final zone state and transition history.

Version 1 requires UTC observation timestamps in `YYYY-MM-DDTHH:mm:ss.SSSZ` form, with exactly three fractional-second digits. Incoming-message validation is still deferred to the ingestion boundary; the use case and adapter expect validated input.

See the [event contract](documents/event-contract.md) for validation rules, ordering, and invariants.

## Architecture

The project uses a **modular monolith**. Pure domain functions are independent of NestJS, messaging clients, and database libraries.

Application unit tests use an in-memory implementation of the persistence port. PostgreSQL integration tests exercise the adapter directly and through the use case.

```mermaid
flowchart LR
    E[Validated temperature event] --> A[Application use case]
    A --> D[Pure domain functions]
    A --> P[Persistence port]
    P --> F[In-memory repository in application tests]
    P --> R[Prisma PostgreSQL adapter]
    R --> DB[(PostgreSQL)]
```

The persistence adapter maps database records to application types and stores decisions already prepared by the use case. It does not decide operating modes. Prisma and database-specific types stay inside infrastructure code. The planned system adds a simulator and Mosquitto ingestion adapter before the application boundary. Starting the NestJS scaffold does not yet wire up or run the complete event-processing flow.

| Decision                                                                   | Rationale                                                                                                                                                        |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Modular monolith](documents/decisions/001-use-modular-monolith.md)        | Keep deployment simple while preserving boundaries; independent service scaling is not currently needed.                                                         |
| [PostgreSQL](documents/decisions/002-use-postgresql-for-persistence.md)    | Provide an authoritative store with unique event IDs, transactions, and relational constraints. The adapter uses Prisma 7 and version-controlled SQL migrations. |
| [Local Mosquitto](documents/decisions/003-use-mosquitto-for-local-mqtt.md) | Introduce MQTT locally after core state processing is established. Integration is deferred.                                                                      |

## Try the current implementation

Use Node.js **24.23.0**, recorded in `.node-version`, and npm. The Task 10 checks passed with npm **11.21.3**, bundled with that Node installation. The `packageManager` field currently still records `npm@12.2.0`; it has not been aligned with the local toolchain. `package-lock.json` records dependency versions.

```sh
git clone https://github.com/HaydenDuong/IoT-AirCon-Control.git
cd IoT-AirCon-Control
npm ci
npm test
```

No broker or database is needed for the current unit tests. To run the application-processing scenarios:

```sh
npm test -- src/aircon/application/process-temperature-event.spec.ts
```

Tests cover decisions, transitions, ordering, first observations, missing state, accepted readings without mode changes, and sequential retries without repeated history.

### Local PostgreSQL and Prisma setup

Run the following commands from the repository root. Docker Desktop or another Docker Engine with Compose must be running. PostgreSQL runs in the container on port `5432`; clients on the PC use `localhost:5435`.

Create an ignored `.env` file with these local-development example values. Replace `CHANGE_ME_LOCAL_ONLY` consistently before starting PostgreSQL. These are setup examples, not deployed credentials. URL-encode special characters in connection-string passwords.

```dotenv
POSTGRES_USER=aircon
POSTGRES_PASSWORD=CHANGE_ME_LOCAL_ONLY
POSTGRES_DB=aircon_dev
DATABASE_URL="postgresql://aircon:CHANGE_ME_LOCAL_ONLY@localhost:5435/aircon_dev?schema=public"
```

Start the service and check the logs for `database system is ready to accept connections` before applying migrations:

```sh
docker compose up -d postgres
docker compose ps
docker compose logs --tail 30 postgres
```

The named volume retains database files when the container is recreated. `POSTGRES_*` values initialise an empty data directory; changing `.env` does not change passwords or recreate databases in an existing volume.

Apply the checked-in migrations and generate the client:

```sh
npx prisma migrate deploy --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
```

`migrate deploy` applies existing migrations; it does not create new ones. For a schema change during development, create and review a migration with `migrate dev --create-only`. Keep custom `CHECK` constraints in the SQL migrations. Client generation is a separate step after model changes. Generated files under `src/generated/prisma` are ignored and should not be edited manually.

The adapter requires a zone to be explicitly initialised before processing its first event. It does not silently create a missing zone or assume `OFF`. Integration-test fixtures initialise `bedroom`; there is no application startup seed yet.

### Local MQTT broker

With Docker Desktop running and the local PostgreSQL `.env` from the setup above in place, run these commands in PowerShell from the repository root:

```powershell
docker compose up -d postgres mosquitto
docker compose ps
docker compose logs --tail 20 mosquitto
Test-NetConnection 127.0.0.1 -Port 1883 -InformationLevel Quiet
```

Both services should show `Up`. Look for `127.0.0.1:1883->1883/tcp` on the Mosquitto row and `mosquitto version 2.0.23 running` in the broker logs. The PowerShell check returns `True` when Windows can open a TCP connection.

Windows MQTT clients connect to `127.0.0.1:1883`. Clients in other containers on the same Compose network connect to `mosquitto:1883`. The local broker accepts anonymous connections and reads its configuration from [mosquitto.conf](mosquitto/config/mosquitto.conf). See the [MQTT delivery contract](documents/event-contract.md#mqtt-delivery) for the temperature topic, QoS, retain flag, and client IDs.

### Real PostgreSQL integration tests

Create the separate test database once, using the example user above:

```sh
docker compose exec postgres psql -U aircon -d aircon_dev -c "CREATE DATABASE aircon_test;"
```

Create an ignored `.env.test` file containing only the test URL, using the same actual user/password as `.env`:

```dotenv
DATABASE_URL="postgresql://aircon:CHANGE_ME_LOCAL_ONLY@localhost:5435/aircon_test?schema=public"
```

Then prepare the test schema and run the suite:

```sh
npx prisma migrate deploy --config prisma7.test.config.ts
npm run test:integration
```

To run the adapter and concurrency tests together:

```sh
npm run test:integration -- test/integration/prisma-event-processing-repository.test.ts
```

The Prisma test config and Vitest integration config explicitly load `.env.test` and reject URLs whose database name is not `aircon_test`. The test database is separate from `aircon_dev`, but uses the same local server. Test setup deletes history, processed events, and zone state before each test, then creates an initial `OFF` bedroom. Use a disposable local test database: its rows are replaced by the tests. Test files run sequentially; do not run multiple integration-test processes against this same database at once.

Eight tests exercise the adapter's reads, accepted-event writes, and transaction rollback. Two concurrency tests coordinate overlapping calls to the use case against the same bedroom row.

### Verification checkpoint

For Task 11, the developer ran all **31 unit tests** and all **10 PostgreSQL integration tests**. The integration suite passed three consecutive times. Type-aware lint reported zero warnings and errors.

### Development commands

| Command                    | Purpose                                 |
| -------------------------- | --------------------------------------- |
| `npm test`                 | Run unit tests                          |
| `npm run test:integration` | Run PostgreSQL integration tests        |
| `npm run test:watch`       | Rerun tests during development          |
| `npm run lint`             | Run type-aware Oxlint checks            |
| `npm run build`            | Compile the NestJS application          |
| `npm run format`           | Format TypeScript source and tests      |
| `npm run start:dev`        | Start the NestJS scaffold in watch mode |

See [project commands](documents/learning_documents/project-commands.md) for explanations and additional scripts.

## Explore the code

- [Domain logic](src/aircon/domain): pure mode decisions, transition models, and their tests.
- [Application processing](src/aircon/application): event-processing use case, persistence port, and tests.
- [Persistence adapter](src/aircon/infrastructure/prisma-event-processing-repository.ts): Prisma-backed reads and atomic accepted-event writes.
- [PostgreSQL integration tests](test/integration/prisma-event-processing-repository.test.ts): adapter behaviour, rollback, and state and history after concurrent readings.
- [Prisma schema and migrations](prisma): database models, relationships, and SQL constraints.
- [Architecture decisions](documents/decisions): alternatives, trade-offs, and rationale.
- [Learning notes](documents/learning_documents): concepts and development workflow.

## Next steps and limits

Review Tasks 8–11 at Checkpoint C before adding MQTT ingestion and payload validation. The concurrency evidence covers two distinct event IDs targeting the same zone with one retry after a competing update.

Multiple zones, occupancy rules, weather forecasts, physical actuation, microservices, Kubernetes, and cloud deployment are outside the initial scope. This project makes no production-readiness or building-scale performance claims.

## License

No project license has been granted; `package.json` currently declares `UNLICENSED`. Dependencies retain their own licenses.
