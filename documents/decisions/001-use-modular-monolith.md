# ADR-001: Use a TypeScript/NestJS Modular Monolith for Month One

## Status

Accepted

## Date

2026-11-17

## Context

The month-one system models one simulated home, one temperature sensor, and one temperature-controlled zone. It receives room-temperature events, combines them with a user-configured comfort range, decides the next simulated operating mode, and records effective mode transitions.

The system does not control physical HVAC equipment. Occupancy rules, weather forecasts, multiple zones, building-level coordination, cloud deployment, and Kubernetes are outside the month-one scope.

The expected home workload is small because one sensor produces readings for one zone. The exact event capacity has not yet been measured. Controlled workloads will be specified and executed later, so there is currently no evidence that different parts of the system require independent scaling or deployment.

The previous lighting projects used distributed AWS components and, later, independently deployed services. Those architectures demonstrated useful messaging and deployment concepts, but they also introduced process-local state, duplicate processing, state races, inconsistent configuration, partial writes, and operational complexity. The rework should preserve clear responsibility boundaries without reproducing that distributed-system complexity before it is justified.

TypeScript and Node.js are selected to rebuild practical familiarity with their type system, asynchronous runtime, testing ecosystem, and event-driven application patterns. NestJS provides a structured module and dependency-injection model that is familiar to a developer with ASP.NET Core experience.

## Decision

Use a TypeScript/NestJS modular monolith for the month-one implementation.

The system will be one deployable application with explicit internal boundaries for:

- domain rules, including mode decisions and transition invariants;
- application use cases that coordinate event processing;
- MQTT ingestion and other transport adapters;
- persistence interfaces and adapters; and
- HTTP endpoints where required.

Domain logic must not depend on NestJS controllers, MQTT clients, database libraries, or cloud services. Internal modules will initially communicate through typed function or interface calls rather than network requests.

Starting as a modular monolith does not prevent later service extraction. Clear module boundaries should make extraction possible if measured or organisational requirements justify it.

## Alternatives Considered

### Independently Deployed Microservices

Microservices can provide independent deployment, scaling, team ownership, technology choice, and failure isolation when those properties are required.

They are not selected for month one because the current scope does not demonstrate those needs. Introducing microservices now would add:

- inter-service network failures and timeouts;
- API or message contracts between deployment units;
- distributed state and transaction coordination;
- retry and idempotency requirements across service boundaries;
- multiple deployment pipelines and runtime configurations; and
- additional logging, tracing, testing, and operational work.

Microservices do not automatically provide fault tolerance. A different service cannot replace a failed service because it performs a different responsibility. High availability requires multiple replicas of the same service together with health checks, load balancing, durable shared state, idempotency, and explicit failure policies. A modular monolith can also run multiple replicas if the complete application later requires horizontal scaling.

### Reproducing the Legacy AWS Architecture

Reusing AWS IoT Core, Node-RED, API Gateway, Lambda, DynamoDB, or Kubernetes could demonstrate cloud tooling, but it would make local reproduction harder and would risk repeating the legacy architecture without first proving correctness. Cloud deployment can be reconsidered after the local event-processing behaviour is complete, tested, and measurable.

## Consequences

### Positive

- One application is simpler to run, debug, test, and deploy locally.
- Internal calls avoid unnecessary network failure modes.
- Related persistent changes can use one database transaction.
- Pure domain behaviour can be tested without MQTT, a database, containers, or cloud services.
- Repository-managed modules and configuration make the system easier to reproduce.
- Explicit boundaries retain a path to later service extraction.

### Negative

- All modules are initially deployed together.
- One module cannot initially scale independently from the rest of the application.
- A failure that terminates the application process can affect all modules in that replica.
- Weakly enforced module boundaries could allow the codebase to become tightly coupled.
- Independent service deployment would require later extraction work if evidence justifies it.

## Revisit Conditions

Reconsider extracting a module into an independently deployed service only when evidence demonstrates at least one of the following:

- one module has a substantially different measured scaling profile;
- independent deployment frequency is required;
- separate team ownership creates a meaningful boundary;
- a specific failure-isolation requirement cannot be met reasonably inside the modular monolith;
- a security or regulatory boundary requires process or deployment separation;
- a measured bottleneck cannot be addressed reasonably by optimisation or horizontal scaling of the modular monolith; or
- a component requires a different runtime or technology for a concrete technical reason.

Higher request or event volume alone does not require microservices. The modular monolith should first be measured and, where appropriate, scaled horizontally as a complete application. Any later extraction decision must be supported by workload, failure-isolation, deployment, or ownership evidence rather than resume keywords.
