import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { PrismaEventProcessingRepository } from '../../src/aircon/infrastructure/prisma-event-processing-repository.js';
import type { CommitAcceptedEventInput } from '../../src/aircon/application/process-temperature-event.js';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

afterAll(async () => {
  await prisma.$disconnect();
});

// This setup will delete data in aircon_test before every new integration test and create bedroom
// The deleting order is in reverse order of foreign kets: history → events → zone
beforeEach(async () => {
  await prisma.transitionHistory.deleteMany();
  await prisma.processedEvent.deleteMany();
  await prisma.zoneState.deleteMany();

  await prisma.zoneState.create({
    data: {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: null,
    },
  });
});

describe('PrismaEventProcessingRepository', () => {
  it('returns null when the eventId does not exist', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const eventId = randomUUID();

    // Act
    const result = await repository.findProcessedEventById(eventId);

    // Assert
    expect(result).toBeNull();
  });

  it('returns the stored event with all application fields', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const eventId = randomUUID();

    await prisma.processedEvent.create({
      data: {
        eventId,
        sensorId: 'bedroom-temperature-1',
        zoneId: 'bedroom',
        observedAt: new Date('2026-12-08T00:00:00.000Z'),
        roomTemperatureC: 17.2,
      },
    });

    // Act
    const result = await repository.findProcessedEventById(eventId);

    // Assert
    expect(result).toEqual({
      eventId: eventId,
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-12-08T00:00:00.000Z',
      roomTemperatureC: 17.2,
    });
  });

  it('returns null when the zone is not existed yet', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const zoneId = randomUUID();

    // Act
    const result = await repository.findCurrentZoneState(zoneId);

    // Assert
    expect(result).toBeNull();
  });

  it('retuns the stored zone with all application fields', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const zoneId = randomUUID();

    await prisma.zoneState.create({
      data: {
        zoneId,
        currentMode: 'OFF',
        lastAcceptedObservedAt: null,
      },
    });

    // Act
    const result = await repository.findCurrentZoneState(zoneId);

    // Assert
    expect(result).toEqual({
      zoneId: zoneId,
      currentMode: 'OFF',
      lastAcceptedObservedAt: null,
    });
  });

  it('retuns an active zone with its observation timestamp as a UTC string', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const zoneId = randomUUID();

    await prisma.zoneState.create({
      data: {
        zoneId,
        currentMode: 'HEAT',
        lastAcceptedObservedAt: new Date('2026-12-08T01:02:03.456Z'),
      },
    });

    // Act
    const result = await repository.findCurrentZoneState(zoneId);

    // Assert
    expect(result).toEqual({
      zoneId: zoneId,
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-12-08T01:02:03.456Z',
    });
  });

  it('persists a no-change event and advances the zone timestamp without history', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const eventId = randomUUID();
    const zoneId = 'bedroom';

    const input: CommitAcceptedEventInput = {
      processedEvent: {
        eventId,
        sensorId: 'bedroom-temperature-1',
        zoneId,
        observedAt: '2026-12-11T00:00:00.000Z',
        roomTemperatureC: 22.0,
      },
      updatedZoneState: {
        zoneId,
        currentMode: 'OFF',
        lastAcceptedObservedAt: '2026-12-11T00:00:00.000Z',
      },
      historyRecord: null,
    };

    // Act
    await repository.commitAcceptedEvent(input);

    // Assert
    const storedEvent = await prisma.processedEvent.findUnique({
      where: { eventId: eventId },
    });

    const storedZone = await prisma.zoneState.findUnique({
      where: { zoneId: zoneId },
    });

    const historyCount = await prisma.transitionHistory.count();

    expect(storedEvent).toEqual({
      eventId: eventId,
      sensorId: 'bedroom-temperature-1',
      zoneId: zoneId,
      observedAt: new Date('2026-12-11T00:00:00.000Z'),
      roomTemperatureC: 22,
    });

    expect(storedZone).toEqual({
      zoneId: zoneId,
      currentMode: 'OFF',
      lastAcceptedObservedAt: new Date('2026-12-11T00:00:00.000Z'),
    });

    expect(historyCount).toBe(0);
  });

  it('persist an event, updated state and transition history', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const eventId = randomUUID();
    const zoneId = 'bedroom';

    const input: CommitAcceptedEventInput = {
      processedEvent: {
        eventId,
        sensorId: 'bedroom-temperature-1',
        zoneId,
        observedAt: '2026-12-11T00:00:00.000Z',
        roomTemperatureC: 17.0,
      },
      updatedZoneState: {
        zoneId,
        currentMode: 'HEAT',
        lastAcceptedObservedAt: '2026-12-11T00:00:00.000Z',
      },
      historyRecord: {
        previousMode: 'OFF',
        nextMode: 'HEAT',
        zoneId: zoneId,
        sourceEventId: eventId,
        sourceObservedAt: '2026-12-11T00:00:00.000Z',
        reason: 'TEST_TRANSITION_REASON',
      },
    };

    // Act
    await repository.commitAcceptedEvent(input);

    // Assert
    const storedEvent = await prisma.processedEvent.findUnique({
      where: { eventId: eventId },
    });

    const storedZone = await prisma.zoneState.findUnique({
      where: { zoneId: zoneId },
    });

    const historyCount = await prisma.transitionHistory.count();

    const storedHistory = await prisma.transitionHistory.findUnique({
      where: { sourceEventId: eventId },
    });

    expect(storedEvent).toEqual({
      eventId: eventId,
      sensorId: 'bedroom-temperature-1',
      zoneId: zoneId,
      observedAt: new Date('2026-12-11T00:00:00.000Z'),
      roomTemperatureC: 17.0,
    });

    expect(storedZone).toEqual({
      zoneId: zoneId,
      currentMode: 'HEAT',
      lastAcceptedObservedAt: new Date('2026-12-11T00:00:00.000Z'),
    });

    expect(historyCount).toBe(1);

    expect(storedHistory).toEqual({
      previousMode: 'OFF',
      nextMode: 'HEAT',
      zoneId: zoneId,
      sourceEventId: eventId,
      sourceObservedAt: new Date('2026-12-11T00:00:00.000Z'),
      reason: 'TEST_TRANSITION_REASON',
    });
  });

  it('rolls back the event and zone update when history insertion fails', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const eventId = randomUUID();
    const missingEventId = randomUUID();
    const zoneId = 'bedroom';

    const input: CommitAcceptedEventInput = {
      processedEvent: {
        eventId,
        sensorId: 'bedroom-temperature-1',
        zoneId,
        observedAt: '2026-12-11T00:00:00.000Z',
        roomTemperatureC: 17.0,
      },
      updatedZoneState: {
        zoneId,
        currentMode: 'HEAT',
        lastAcceptedObservedAt: '2026-12-11T00:00:00.000Z',
      },
      historyRecord: {
        previousMode: 'OFF',
        nextMode: 'HEAT',
        zoneId,
        sourceEventId: missingEventId,
        sourceObservedAt: '2026-12-11T00:00:00.000Z',
        reason: 'TEST_TRANSITION_REASON',
      },
    };

    // Act + Assert:
    // await: wait for Vitest done checking before moving further
    // expect(...): give this Promise to Vitest for checking
    // repository.commitAcceptedEvent(input): calling method, receive a Promise
    // .rejects: request this Promise to be failed
    // .toMatchObject({ code: 'p2003' }): check if the error match this code
    // Explain: this is expected to be failed because due to wrong foreign key being used here
    // In schema.prisma:
    // We defined as `FORGEIN KEY ("source_event_id", "zone_id")
    //                REFERENCES "processed_events" ("event_id", "zone_id")`
    // This requests every transitionHistory row must find a pair of eventId + zoneID correponding to that in processedEvents table.
    // In this rollback test, we purposely make it wrong by:
    // Insert processed event with (eventId, bedroom)
    // Input (missingEventId, bedroom) for transitionHistory => Fail happened because this combination have not existed in processedEvents table
    // Thus, PostgreSQL reject INSERT command for new entity to be inserted into transitionHistory table.
    // Prisma receives this fail error and present this as code p2003
    await expect(repository.commitAcceptedEvent(input)).rejects.toMatchObject({
      code: 'P2003',
    });

    // Assert - DB Check
    const countStoredEvent = await prisma.processedEvent.count();
    const storedEvent = await prisma.processedEvent.findUnique({
      where: { eventId: eventId },
    });

    const storedZone = await prisma.zoneState.findUnique({
      where: { zoneId: zoneId },
    });

    const historyCount = await prisma.transitionHistory.count();

    expect(countStoredEvent).toBe(0);
    expect(storedEvent).toBeNull();

    expect(storedZone).toEqual({
      zoneId: zoneId,
      currentMode: 'OFF',
      lastAcceptedObservedAt: null,
    });

    expect(historyCount).toBe(0);
  });
});
