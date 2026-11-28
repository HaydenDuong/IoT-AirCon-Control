# IoT AirCon Control

A learning project modelling one temperature-controlled home zone with simulated **OFF**, **HEAT**, and **COOL** modes. Built with TypeScript and NestJS to practise domain modelling, idempotent event processing, and test-driven development.

Rebuilt from an earlier university IoT project through small, tested increments.

> **Work in progress.** Domain rules and application processing are implemented and tested with in-memory repositories. PostgreSQL persistence and MQTT integration are planned. This project does not control physical HVAC equipment.

## Current progress

| Area                                                              | Status                                  |
| ----------------------------------------------------------------- | --------------------------------------- |
| Pure mode decisions and hysteresis                                | Implemented with unit tests             |
| Transition modelling and direct-reversal guards                   | Implemented with unit tests             |
| Duplicate, conflicting, stale, and equal-timestamp event handling | Implemented in the application use case |
| Persistence contract and sequential retry behaviour               | Tested with in-memory repositories      |
| PostgreSQL adapter, transactions, and concurrency verification    | Planned                                 |
| MQTT ingestion, payload validation, and deterministic simulator   | Planned                                 |
| End-to-end flow, instrumentation, and load testing                | Planned                                 |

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

The persistence port requires the processed event, updated state, and optional history to commit atomically. Application tests verify orchestration and sequential retries. Database atomicity and concurrent processing require the planned PostgreSQL adapter and integration tests.

See the [event contract](documents/event-contract.md) for validation rules, ordering, and invariants.

## Architecture

The project uses a **modular monolith**. Pure domain functions are independent of NestJS, messaging clients, and database libraries.

Current flow, exercised through tests:

```mermaid
flowchart LR
    E[Validated temperature event] --> A[Application use case]
    A --> D[Pure domain functions]
    A --> P[Persistence port]
    P --> F[In-memory test repository]
```

The planned system adds a simulator and Mosquitto ingestion adapter before the application boundary, and a PostgreSQL adapter behind the persistence port. Starting the NestJS scaffold does not yet run that complete flow.

| Decision                                                                   | Rationale                                                                                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [Modular monolith](documents/decisions/001-use-modular-monolith.md)        | Keep deployment simple while preserving boundaries; independent service scaling is not currently needed.                        |
| [PostgreSQL](documents/decisions/002-use-postgresql-for-persistence.md)    | Provide an authoritative store with unique event IDs, transactions, and relational constraints. Adapter implementation is next. |
| [Local Mosquitto](documents/decisions/003-use-mosquitto-for-local-mqtt.md) | Introduce MQTT locally after core state processing is established. Integration is deferred.                                     |

## Try the current implementation

Use Node.js and npm. The repository records `npm@12.2.0` in `package.json`; the lockfile records dependency versions.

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

### Development commands

| Command              | Purpose                                 |
| -------------------- | --------------------------------------- |
| `npm test`           | Run unit tests                          |
| `npm run test:watch` | Rerun tests during development          |
| `npm run lint`       | Run type-aware Oxlint checks            |
| `npm run build`      | Compile the NestJS application          |
| `npm run format`     | Format TypeScript source and tests      |
| `npm run start:dev`  | Start the NestJS scaffold in watch mode |

See [project commands](documents/learning_documents/project-commands.md) for explanations and additional scripts.

## Explore the code

- [Domain logic](src/aircon/domain): pure mode decisions, transition models, and their tests.
- [Application processing](src/aircon/application): event-processing use case, persistence port, and tests.
- [Architecture decisions](documents/decisions): alternatives, trade-offs, and rationale.
- [Learning notes](documents/learning_documents): concepts and development workflow.

## Next steps and limits

Next: implement the PostgreSQL adapter and verify transactions against an isolated real database, followed by concurrency tests and MQTT integration.

Multiple zones, occupancy rules, weather forecasts, physical actuation, microservices, Kubernetes, and cloud deployment are outside the initial scope. This project makes no production-readiness or building-scale performance claims.

## License

No project license has been granted; `package.json` currently declares `UNLICENSED`. Dependencies retain their own licenses.
