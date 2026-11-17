# ADR-002: Use PostgreSQL for Persistence

## Status

Accepted

## Date

2026-11-17

## Context

The month-one system must persist temperature events, the latest processing state for each zone, and effective air-conditioner mode transitions. The persisted data has stable relationships and invariants:

- an event has one stable event ID and belongs to one sensor and one zone;
- a repeated event ID must not repeat its business effect;
- each zone has one current processing state;
- a history record is created only when the simulated mode changes; and
- processing an event may need to record the event, update the current state, and append a transition as one consistency boundary.

The application will later exercise duplicate delivery, late arrival, and concurrent processing. The persistence choice should therefore support database-enforced uniqueness, transactions, and realistic concurrency testing. The month-one system is local and does not require a managed cloud database.

## Decision

Use PostgreSQL as the authoritative persistence store for the month-one implementation.

The database will enforce event ID uniqueness. Event processing will use a transaction when several related writes must either all succeed or all fail. Integration tests for persistence and concurrency behaviour will run against PostgreSQL rather than replacing it with a different database engine.

Domain code must not import PostgreSQL clients or persistence-library types. Application code will depend on persistence interfaces, and a PostgreSQL adapter will implement those interfaces. Database schema changes will be version-controlled as migrations.

The specific database client, query builder, or ORM is deliberately deferred until the persistence slice is designed. Choosing PostgreSQL does not require choosing that library in the same decision.

## Alternatives Considered

### SQLite

SQLite is relational, transactional, easy to run, and capable of enforcing unique constraints. It would be a reasonable choice for a small single-process prototype.

It is not selected because this project explicitly intends to practise concurrent event handling and database-backed idempotency under more realistic client-server database behaviour. Using SQLite for tests while deploying PostgreSQL would also risk testing different concurrency and SQL semantics from the real persistence adapter.

### MongoDB

MongoDB supports unique indexes and transactions and could represent the required data. It is not inherently incapable of implementing this system.

It is not selected because the current data and invariants are naturally relational: sensors, zones, processed events, current state, and transition history have explicit identities and relationships. PostgreSQL expresses these constraints directly without requiring document embedding, duplication, or a document-oriented access pattern that the current requirements do not need.

### In-Memory Persistence Only

An in-memory adapter is useful for focused application tests, but it cannot be the authoritative store. Process restarts would erase idempotency records, current state, and transition history, recreating a major weakness of the legacy architecture.

## Consequences

### Positive

- Unique constraints can make duplicate event IDs a database-enforced invariant.
- Transactions can keep related event, current-state, and history writes atomic.
- PostgreSQL provides concurrency-control behaviour suitable for the later race-condition tests.
- Relational constraints make invalid relationships harder to persist.
- Local behaviour remains reproducible without an AWS account.

### Negative

- Developers must install or run a PostgreSQL server, commonly through a container.
- Integration tests require database lifecycle and migration setup.
- Connections, transactions, isolation, and contention must be understood and configured deliberately.
- PostgreSQL is more operationally involved than an embedded SQLite file.

## Revisit Conditions

Reconsider this decision if:

- the application becomes a truly embedded, single-user program where a separate database server is unjustified;
- measured data volume or access patterns require a specialised time-series store in addition to, rather than automatically instead of, PostgreSQL;
- document-oriented aggregates become the dominant model and relational constraints no longer fit the data; or
- deployment requirements prohibit running PostgreSQL.

A future change should be recorded in a new ADR that supersedes this one. PostgreSQL should not be replaced solely to add another technology to the résumé.

## References

- [PostgreSQL: Transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html)
- [PostgreSQL: Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [PostgreSQL: Concurrency Control](https://www.postgresql.org/docs/current/mvcc-intro.html)
