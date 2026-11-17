# ADR-003: Use Mosquitto for Local MQTT Messaging

## Status

Accepted

## Date

2026-11-17

## Context

The month-one system needs a local MQTT path from a simulated temperature sensor to the application. The broker should let the project practise publish/subscribe messaging, duplicate delivery, reconnect behaviour, and transport-boundary validation without requiring an active cloud account.

The broker is transport infrastructure. It does not own comfort-range rules, decide the next air-conditioner mode, or become the authoritative store for processed events and zone state. Those responsibilities remain inside the modular monolith and PostgreSQL.

The project currently has one simulated home and one zone. It does not require broker clustering, multi-protocol routing, a management dashboard, or independently operated work queues.

## Decision

Use Eclipse Mosquitto as the local MQTT broker for the month-one implementation.

The broker and its configuration will be reproducible from repository-managed local infrastructure. Secrets or generated credentials must not be committed. The application will receive MQTT messages through an ingestion adapter, validate and translate them at the boundary, and pass accepted events to the application use case. Domain logic must not depend on the Mosquitto client library.

Topic names, quality of service, retained-message behaviour, client identifiers, reconnect behaviour, and subscription policy will be made explicit when the MQTT ingestion slice is designed. This ADR chooses the broker; it does not silently choose all MQTT delivery semantics.

## Alternatives Considered

### RabbitMQ with the MQTT Plugin

RabbitMQ can accept MQTT clients through its MQTT plugin and then map MQTT concepts to RabbitMQ resources. It is a capable option when a system already operates RabbitMQ or needs MQTT and AMQP-style messaging in the same platform.

It is not selected for month one because using RabbitMQ only through its MQTT compatibility layer would add mapping and operational concepts without serving a current requirement. It would also teach less about RabbitMQ's native model of exchanges, bindings, queues, acknowledgements, prefetch, and dead-letter handling than a separate AMQP exercise would.

RabbitMQ remains a valuable post-month-one learning task. That exercise should use its native AMQP workflow with competing consumers, manual acknowledgement, redelivery, prefetch, and a dead-letter queue rather than replacing Mosquitto merely to increase the technology count.

### EMQX

EMQX is an MQTT-focused broker with broader operational and clustering capabilities. It is not selected because the current single-zone local scope does not require those capabilities, and Mosquitto provides a smaller operational surface for the first MQTT slice.

### AWS IoT Core

AWS IoT Core previously provided managed MQTT connectivity and cloud integration. It is not selected because the project must be locally reproducible without a cloud account, and the rework first needs to prove application correctness independently of vendor infrastructure.

### Direct HTTP from Simulator to Application

HTTP would simplify local transport, but it would remove the MQTT publish/subscribe and delivery-semantics learning goal inherited from the IoT project. It is therefore not a substitute for the primary sensor-ingestion path.

## Consequences

### Positive

- The complete sensor-to-application messaging path can run locally.
- The broker is focused on the MQTT concepts this slice intends to teach.
- The application remains independent of AWS account availability.
- Broker responsibilities remain separate from domain decisions and durable business state.
- RabbitMQ can later be learned through a focused exercise that exposes its native strengths.

### Negative

- The broker is another local process or container to configure and operate.
- MQTT delivery still requires explicit idempotency because reconnects and redelivery can produce duplicate messages.
- Mosquitto does not replace PostgreSQL as the authoritative application store.
- Moving to a managed or clustered broker later will require new operational decisions and testing.

## Revisit Conditions

Reconsider this decision if:

- production device management or a managed cloud IoT platform becomes a requirement;
- measured availability or throughput requirements require broker clustering;
- the system needs native AMQP work queues or advanced routing as a core requirement;
- one messaging platform must support both MQTT devices and internal AMQP consumers; or
- operating Mosquitto creates a demonstrated limitation that cannot be addressed reasonably.

Any replacement must preserve the application's transport boundary, stable event IDs, idempotent processing, and database-backed state. Changing brokers does not remove those correctness requirements.

## References

- [Eclipse Mosquitto documentation](https://mosquitto.org/documentation/)
- [RabbitMQ MQTT plugin](https://www.rabbitmq.com/docs/mqtt)
- [RabbitMQ consumer acknowledgements and publisher confirms](https://www.rabbitmq.com/docs/confirms)
