# Home Air-Conditioning Controller - Month One Task List

Complete tasks in order. Work on only one task at a time. Do not mark a task complete until its acceptance criteria, verification, explain-back, and focused commit are complete.

Commands marked `TBD` are chosen after the implementation stack is recorded in an ADR.

Month-one scope is one simulated home and one temperature-controlled zone. Commands change simulated operating mode only; this is not a controller for physical HVAC equipment. Occupancy, schedules, live forecasts, multiple zones, and buildings are deferred.

## Task 1: Establish repository hygiene

**Description:** Create the minimum repository structure and safeguards required to work without committing generated output or secrets.

**Acceptance criteria:**

- [x] Repository contains an appropriate `.gitignore` and a safe configuration example where needed.
- [x] Credentials, certificates, local databases, dependency folders, and `.env` files are excluded.
- [x] The working tree contains only intentional project files.

**Verification:**

- [x] Inspect ignored and tracked files with Git.
- [x] Inspect the staged diff before committing.
- [x] Explain why an ignored secret that was previously committed is still compromised.

**Dependencies:** None

**Estimated scope:** Small

## Task 2: Write the month-one problem statement

**Description:** Describe the homeowner's comfort/energy problem, the single-zone simulated outcome, non-goals, and measurable meaning of correctness. Define any workload measurement without claiming building-scale performance.

**Acceptance criteria:**

- [x] Functional requirements describe observable behaviour without prescribing frameworks.
- [x] Non-functional requirements contain measurable or explicitly bounded expectations.
- [x] Month-one non-goals prevent real hardware, live forecasts, multiple zones, Kubernetes, cloud, UI, and service-splitting scope creep.

**Verification:**

- [x] Review `documents/requirements.md` against the plan.
- [x] Explain the difference between a requirement and an implementation choice.

**Dependencies:** Task 1

**Estimated scope:** Small

## Task 3: Reconstruct the legacy architecture

**Description:** Analyse the old lighting submissions as historical evidence. Extract reusable event-processing lessons without treating the lighting rules or architecture as requirements for the new climate controller.

**Acceptance criteria:**

- [x] Diagram identifies publishers, broker, subscribers, synchronous calls, state owners, and persistence writes.
- [x] Analysis explains MQTT fan-out, duplicate effects, the old light-state race, and limitations of CPU-only scaling; it states which lessons transfer to the climate controller.
- [x] Claims distinguish observed evidence from hypotheses.

**Verification:**

- [x] Walk through one legacy sensor event from publication to command history, then explain how the new domain differs.
- [x] Explain why adding replicas may increase work instead of distributing it.

**Dependencies:** Task 2

**Estimated scope:** Medium

## Checkpoint A: Problem understanding

- [x] Tasks 1-3 satisfy their acceptance criteria.
- [x] Plan deviation recorded: the NestJS scaffold and first pure-domain decision slice were implemented before Checkpoint A was closed; no MQTT, persistence, or other infrastructure implementation began.
- [x] Developer can explain what was wrong with the old system without reading the report.
- [x] Review with mentor before proceeding.

## Task 4: Define the event contract and invariants

**Description:** Specify the sensor-event fields, validation rules, identity, ordering assumptions, and business invariants.

**Acceptance criteria:**

- [x] Event contract includes event ID, sensor ID, zone ID, timestamp, and room temperature with units.
- [x] Structural and semantic validation rules are distinguishable.
- [x] Idempotency, timestamp-ordering policy, mutually exclusive HEAT/COOL modes, and transition-history invariants are explicit.

**Verification:**

- [x] Review examples of valid, structurally invalid, and semantically invalid events.
- [x] Explain why a sensor ID is not necessarily a unique event ID.

**Dependencies:** Task 3

**Estimated scope:** Small

## Task 5: Record initial architecture decisions

**Description:** Record why TypeScript/Node.js serves the learning goal and select the month-one architecture, persistence technology, and local MQTT broker.

**Acceptance criteria:**

- [x] Each ADR records context, options, decision, consequences, and revisit conditions.
- [x] Modular monolith versus microservices is explicitly considered.
- [x] Choices are justified by current requirements rather than resume keywords.

**Verification:**

- [x] Mentor reviews ADRs.
- [x] Developer explains one rejected alternative fairly.

**Dependencies:** Task 4

**Estimated scope:** Medium

## Task 6: Scaffold the smallest testable application

**Description:** Create only enough project structure to build, run static checks, and execute one failing domain test.

**Acceptance criteria:**

- [x] Build and test commands are documented.
- [x] One intentionally failing automation-rule test demonstrates the test harness.
- [x] No MQTT or database dependency is required for the test.

**Verification:**

- [x] Tests initially fail for the expected reason.
- [x] Build succeeds: npm run build.
- [x] Tests run: npm test.

**Dependencies:** Task 5

**Estimated scope:** Small

## Task 7: Implement automation decisions with TDD

**Description:** Implement pure business logic for deciding the desired simulated operating mode from a validated room-temperature reading, comfort range, and current mode.

**Acceptance criteria:**

- [x] Crossing the documented heating entry threshold requests HEAT.
- [x] Crossing the documented cooling entry threshold requests COOL.
- [x] Returning across the documented exit threshold requests OFF without rapid mode toggling.
- [x] Boundary values and direct HEAT-to-COOL behaviour are intentional and tested.

**Verification:**

- [x] Focused unit tests pass: `npm test -- src/aircon/domain/decide-next-mode.spec.ts`.
- [x] Mutation of input is absent; the function reads its input and returns a mode value.
- [x] Explain why this logic belongs outside the MQTT consumer.

**Dependencies:** Task 6

**Estimated scope:** Medium

## Checkpoint B: Pure domain behaviour

- [x] Tasks 4-7 satisfy their acceptance criteria.
- [x] Domain tests run without infrastructure.
- [x] Naming and boundaries have been reviewed.
- [x] Review with mentor before persistence work.

## Task 8: Model state transitions

**Description:** Convert a desired mode into either a simulated mode transition with history or a no-change result.

**Acceptance criteria:**

- [x] The initial-state policy is explicit: a new zone starts in `OFF`; missing state for an existing zone is an error rather than an implicit fallback. `OFF`, `HEAT`, and `COOL` transitions are handled intentionally.
- [x] A history record is produced only for an effective mode change.
- [x] Transition reason and source event ID are retained.

**Verification:**

- [x] Unit tests cover `OFF`-to-`HEAT`, `HEAT`-to-`OFF`, `OFF`-to-`COOL`, `COOL`-to-`OFF`, unchanged mode, and both forbidden direct reversals. New-zone initialisation is deliberately handled by the `OFF` initial-state policy rather than an unknown-to-mode transition.
- [x] Explain the difference between a temperature reading, decision, and simulated command.

**Dependencies:** Task 7

**Estimated scope:** Medium

## Task 9: Design idempotent event processing

**Description:** Define and test how duplicate delivery is detected without repeating a state transition or history entry.

**Acceptance criteria:**

- [x] Processed event identity has a single authoritative location.
- [x] Repeating an event produces no repeated mode change or history entry.
- [x] The atomicity requirement covering event, state, and history is documented.

**Verification:**

- [x] Duplicate-event unit or component test passes.
- [x] Explain why an in-memory set is insufficient after restart or with multiple instances.

**Dependencies:** Task 8

**Estimated scope:** Medium

## Task 10: Implement the persistence adapter

**Description:** Persist processed events, current operating mode, and transition history using the selected database behind explicit application interfaces.

**Acceptance criteria:**

- [x] Schema enforces important uniqueness and relationship constraints.
- [x] Application/domain code does not depend directly on database-specific types.
- [x] One transaction or atomic operation protects the documented consistency boundary.

**Verification:**

- [x] Integration tests run against an isolated database.
- [x] Inspect stored current mode and transition history for one scenario.
- [x] Explain what happens if persistence fails halfway through processing.

**Verification evidence (2026-12-11):** The developer ran 8 integration tests against the separate local PostgreSQL database `aircon_test`, with database-name guards in the test configurations. Tests inspect persisted event/state/history for accepted readings with and without a mode change. A history insert using a nonexistent source event rejects with `P2003`; the test confirms no processed event remains, bedroom retains its initial `OFF`/null-timestamp state, and history is empty. All three writes use the same Prisma transaction client. The developer also confirmed 31 unit tests, lint, build, and focused formatting checks pass.

**Scope and closure:** Task 10 completed the PostgreSQL adapter, transaction rollback verification, setup instructions, and canonical millisecond timestamp contract. Concurrent processing is covered in Task 11.

- [x] Create the reviewed, focused Task 10 commit: `f7e73f3` (`feat: add PostgreSQL persistence adapter`).

**Dependencies:** Task 9

**Estimated scope:** Medium

## Task 11: Prove concurrent behaviour

**Description:** Reproduce simultaneous processing for the same home unit and prove the persistence design maintains its invariants.

**Acceptance criteria:**

- [x] Test starts concurrent operations rather than merely executing quickly in sequence.
- [x] Final current mode and history remain internally consistent; HEAT and COOL cannot both be active.
- [x] The policy for out-of-order readings is documented in the [event contract](../event-contract.md).

**Verification:**

- [x] Concurrent integration test passes repeatedly.
- [x] Evidence from the failing implementation is retained in notes if a race was discovered.
- [x] Explain why read-then-write can race.

**PostgreSQL test evidence:**

- Before the fix, two events with different IDs both read the bedroom state as `OFF` with no accepted timestamp. Both were accepted. A (10:00, 17°C) recorded `OFF → HEAT`. B (10:01, 22°C) had already read `OFF`, so it recorded no transition. The test expected two history rows and received one.
- The zone update now checks the timestamp read by the use case. If the update matches no row, the transaction rolls back and the use case retries once from the identity and zone reads.
- When A committed first, B read `HEAT/10:00` on retry and recorded `HEAT → OFF`. A second test forced B to commit first: A then returned `STALE` and history stayed empty. Both orders left the bedroom at `OFF/10:01`.
- All 10 PostgreSQL integration tests passed in three consecutive runs. All 31 unit tests passed, and lint reported zero warnings and errors.

**Dependencies:** Task 10

**Estimated scope:** Medium

## Checkpoint C: Correct state processing

- [x] Tasks 8-11 satisfy their acceptance criteria. Task 11 was committed in `d54e5bd`.
- [x] All 31 unit tests passed. All 10 PostgreSQL integration tests passed in three consecutive runs against `aircon_test`.
- [x] Tests cover sequential redelivery of the same event ID and concurrent processing of two distinct event IDs for one zone. Concurrent deliveries sharing an event ID remain unverified.
- [x] Mentor review completed before MQTT work. The developer explained the stale read, observed the retry in the debugger, and verified the older event returns `STALE` when the newer reading commits first.

## Task 12: Add a local MQTT broker

**Description:** Configure a reproducible local broker and document the messaging contract without changing domain behaviour.

**Acceptance criteria:**

- [x] Broker starts through a documented local-development command.
- [x] Topic naming, QoS, retained-message policy, and client-ID policy are documented.
- [x] No credentials are committed.

**Verification:**

- [x] Manually published and received `manual-bedroom-001` on `aircon/bedroom/temperature` using the terminal clients.
- [x] Stopped and restarted the broker while `mosquitto_sub` ran in a separate container. The client reconnected, resubscribed at QoS 1, then received and acknowledged the newly published `manual-bedroom-006`.
- [x] Explained the QoS 1 trade-off. Each hop acknowledges receipt with `PUBACK`, adding traffic even on a successful delivery. A lost acknowledgement can lead to redelivery. Retries reuse the original `eventId` and payload so the application can recognise a committed reading on sequential retry and avoid repeating its business effect.

**Dependencies:** Checkpoint C

**Estimated scope:** Small

## Task 13: Build a deterministic simulator

**Description:** Create a repeatable sensor workload rather than an uncontrolled random script.

**Acceptance criteria:**

- [ ] Event interval, duration, and random seed are configurable for one simulated zone.
- [ ] Events have unique IDs and valid timestamps.
- [ ] The same seed and configuration reproduce the same logical sequence.

**Verification:**

- [ ] Automated tests cover deterministic generation.
- [ ] Two runs with the same seed are compared.
- [ ] Explain why reproducibility matters when diagnosing performance or correctness.

**Dependencies:** Task 12

**Estimated scope:** Medium

## Task 14: Implement the MQTT consumer adapter

**Description:** Translate incoming MQTT payloads into the existing application boundary while isolating transport-specific concerns.

**Acceptance criteria:**

- [ ] Valid payload reaches the processing use case.
- [ ] Malformed and semantically invalid payloads are rejected without state mutation.
- [ ] Consumer failure does not terminate the process without an intentional policy.

**Verification:**

- [ ] Adapter/component tests pass.
- [ ] Manual invalid-message check is recorded.
- [ ] Explain where parsing ends and business processing begins.

**Dependencies:** Tasks 12-13

**Estimated scope:** Medium

## Task 15: Define reconnection and graceful shutdown

**Description:** Make process lifecycle behaviour explicit for broker interruption and application termination.

**Acceptance criteria:**

- [ ] Reconnection policy is bounded or otherwise documented.
- [ ] New work stops during shutdown and resources close cleanly.
- [ ] In-flight event behaviour is consistent with the documented delivery guarantee.

**Verification:**

- [ ] Broker interruption and recovery are tested manually or automatically.
- [ ] Shutdown check confirms the process exits cleanly.
- [ ] Explain one event-loss or duplicate-delivery window that may remain.

**Dependencies:** Task 14

**Estimated scope:** Medium

## Task 16: Automate one end-to-end event flow

**Description:** Prove the complete simulator-to-persistence path using a reproducible integration scenario.

**Acceptance criteria:**

- [ ] One command starts required local dependencies.
- [ ] Test observes persisted state and expected transition history.
- [ ] Scenario includes at least one duplicate and one invalid event.

**Verification:**

- [ ] End-to-end test or scripted verification passes repeatedly.
- [ ] Counts for accepted, rejected, duplicate, and transitioned events match expectations.
- [ ] Explain the boundaries not covered by this test.

**Dependencies:** Task 15

**Estimated scope:** Medium

## Checkpoint D: Complete event path

- [ ] Tasks 12-16 satisfy their acceptance criteria.
- [ ] Full local flow is reproducible.
- [ ] Failure and lifecycle behaviour are documented.
- [ ] Review with mentor before performance work.

## Task 17: Add focused structured instrumentation

**Description:** Expose enough information to answer correctness and performance questions without installing an excessive monitoring stack.

**Acceptance criteria:**

- [ ] Logs carry event ID, sensor ID, zone ID, outcome, and elapsed time where relevant.
- [ ] Counters distinguish attempted, accepted, rejected, duplicate, failed, and transitioned events.
- [ ] Sensitive payloads and credentials are not logged.

**Verification:**

- [ ] Trace one event through logs using its event ID.
- [ ] Counter totals match a controlled test scenario.
- [ ] Explain the difference between logs, metrics, and traces.

**Dependencies:** Checkpoint D

**Estimated scope:** Medium

## Task 18: Specify the load test before running it

**Description:** Write a falsifiable hypothesis, workload model, environment description, and success criteria.

**Acceptance criteria:**

- [ ] Plan defines event rate, ramp, duration, and payload mix for the single-zone simulation.
- [ ] Measurements include throughput, latency percentiles, errors, duplicates, and resource use.
- [ ] Machine and local-environment limitations are documented.

**Verification:**

- [ ] Mentor reviews the experiment before execution.
- [ ] Explain why connected-client count alone is insufficient and why this test does not prove building-scale performance.

**Dependencies:** Task 17

**Estimated scope:** Small

## Task 19: Run and analyse controlled workloads

**Description:** Execute repeatable tests, change one independent variable at a time, and identify the first evidence-supported bottleneck.

**Acceptance criteria:**

- [ ] At least three workloads are executed with recorded configuration.
- [ ] Raw results and a concise interpretation are retained.
- [ ] Conclusions distinguish correlation, observation, and unverified explanation.

**Verification:**

- [ ] Re-run one workload and compare variance.
- [ ] Verify database counts against application counters.
- [ ] Explain what the experiment did not prove.

**Dependencies:** Task 18

**Estimated scope:** Medium

## Task 20: Package the complete local system

**Description:** Make application, broker, and database startup reproducible through Docker Compose while preserving the tested boundaries.

**Acceptance criteria:**

- [ ] Clean setup follows documented commands.
- [ ] Health checks reflect dependency readiness but do not claim business correctness.
- [ ] Configuration is injected without tracked secrets.

**Verification:**

- [ ] Build succeeds from documented commands.
- [ ] Smoke test passes after starting from a clean local state.
- [ ] Explain the difference between liveness, readiness, and functional correctness.

**Dependencies:** Task 19

**Estimated scope:** Medium

## Task 21: Complete repository and interview review

**Description:** Review the project as a public portfolio artifact and confirm that every claim is supported and explainable.

**Acceptance criteria:**

- [ ] README explains purpose, architecture, setup, testing, measurements, and limitations.
- [ ] ADR index and architecture diagram reflect the implementation.
- [ ] Repository contains no secret, claim of safe physical HVAC control or building-scale performance, dead generated code, or unexplained dependency.

**Verification:**

- [ ] Full quality gate passes: build, tests, static checks, clean setup, and secret inspection.
- [ ] Developer completes an explain-back covering architecture, invariants, failure modes, trade-offs, and results.
- [ ] Resume bullets are written only from verified evidence.

**Dependencies:** Task 20

**Estimated scope:** Medium

## Final Checkpoint: Month-One Complete

- [ ] All required tasks and checkpoints are complete.
- [ ] All tests and static checks pass.
- [ ] Setup is reproducible from the README.
- [ ] Measurements include honest limitations.
- [ ] Git history and current tree contain no secrets.
- [ ] Developer can defend each architecture decision and resume claim.
- [ ] Mentor and developer decide whether to proceed to service extraction and Kubernetes.

## Post-Month-One Parking Lot

Add ideas here without expanding the active month-one scope:

- [ ] Add occupancy detection and time-of-day schedules with explicit stale-signal behaviour.
- [ ] Evaluate live weather data only after the local control rule is stable.
- [ ] Extend the model to multiple rooms, then consider building-level coordination.
- [ ] Investigate real HVAC safety constraints with domain expertise before any hardware integration.
- [ ] Evaluate service extraction using measured scaling/failure-isolation needs.
- [ ] Compare shared MQTT subscriptions with a queue/consumer-group architecture.
- [ ] Add bounded work queues, retry policy, and dead-letter handling.
- [ ] Add Kubernetes only after defining what behaviour it should improve.
- [ ] Compare workload-driven autoscaling with CPU-based HPA.
- [ ] Evaluate AWS IoT Core after local correctness and workload modelling are stable.
