import type { PrismaClient } from '../../generated/prisma/client.js';
import {
  CommitAcceptedEventInput,
  EventProcessingRepository,
  TemperatureEventInput,
  ZoneState,
  ZoneStateChangedError,
} from '../application/process-temperature-event.js';

export class PrismaEventProcessingRepository implements EventProcessingRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async findProcessedEventById(
    eventId: string,
  ): Promise<TemperatureEventInput | null> {
    // Retrieving the stored event
    const storedEvent = await this.prisma.processedEvent.findUnique({
      where: {
        eventId: eventId,
      },
    });

    // Validity Check
    if (storedEvent === null) {
      return null;
    }

    return {
      eventId: storedEvent.eventId,
      sensorId: storedEvent.sensorId,
      zoneId: storedEvent.zoneId,
      observedAt: storedEvent.observedAt.toISOString(),
      roomTemperatureC: storedEvent.roomTemperatureC,
    };
  }

  async findCurrentZoneState(zoneId: string): Promise<ZoneState | null> {
    // Retrieving the stored zone state
    const storedZoneState = await this.prisma.zoneState.findUnique({
      where: {
        zoneId: zoneId,
      },
    });

    // Validity Check
    if (storedZoneState === null) {
      return null;
    }

    // Check if storedZoneState.currentMode value is AirconMode or not
    const currentMode = storedZoneState.currentMode;

    if (
      currentMode !== 'OFF' &&
      currentMode !== 'HEAT' &&
      currentMode !== 'COOL'
    ) {
      throw new Error('Stored zone state has an invalid mode.');
    }

    // Check to make sure that lastAcceptedObservedAt is in string | null but not other like string | undefined (output from lastAcceptedObservedAt?)
    let lastAcceptedObservedAt: string | null;

    if (storedZoneState.lastAcceptedObservedAt === null) {
      lastAcceptedObservedAt = null;
    } else {
      lastAcceptedObservedAt =
        storedZoneState.lastAcceptedObservedAt.toISOString();
    }

    return {
      zoneId: storedZoneState.zoneId,
      currentMode: currentMode,
      lastAcceptedObservedAt: lastAcceptedObservedAt,
    };
  }

  async commitAcceptedEvent(input: CommitAcceptedEventInput): Promise<void> {
    let lastAcceptedObservedAt: Date | null;

    if (input.updatedZoneState.lastAcceptedObservedAt === null) {
      lastAcceptedObservedAt = null;
    } else {
      lastAcceptedObservedAt = new Date(
        input.updatedZoneState.lastAcceptedObservedAt,
      );
    }

    let expectedLastAcceptedObservedAt: Date | null;

    if (input.expectedLastAcceptedObservedAt === null) {
      expectedLastAcceptedObservedAt = null;
    } else {
      expectedLastAcceptedObservedAt = new Date(input.expectedLastAcceptedObservedAt);
    }

    await this.prisma.$transaction(async (tx) => {
      // Insert processed event
      await tx.processedEvent.create({
        data: {
          eventId: input.processedEvent.eventId,
          sensorId: input.processedEvent.sensorId,
          zoneId: input.processedEvent.zoneId,
          observedAt: new Date(input.processedEvent.observedAt),
          roomTemperatureC: input.processedEvent.roomTemperatureC,
        },
      });

      // Update zone state
      const updateResult = await tx.zoneState.updateMany({
        where: {
          zoneId: input.updatedZoneState.zoneId,
          lastAcceptedObservedAt: expectedLastAcceptedObservedAt,
        },
        data: {
          currentMode: input.updatedZoneState.currentMode,
          lastAcceptedObservedAt: lastAcceptedObservedAt,
        },
      });

      if (updateResult.count === 0) {
        throw new ZoneStateChangedError('Zone state changed since it was read');
      }

      // Insert transition history
      if (input.historyRecord !== null) {
        await tx.transitionHistory.create({
          data: {
            previousMode: input.historyRecord.previousMode,
            nextMode: input.historyRecord.nextMode,
            zoneId: input.historyRecord.zoneId,
            sourceEventId: input.historyRecord.sourceEventId,
            sourceObservedAt: new Date(input.historyRecord.sourceObservedAt),
            reason: input.historyRecord.reason,
          },
        });
      }
    });
  }
}
