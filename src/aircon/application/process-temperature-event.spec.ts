import {
  type EventProcessingRepository,
  type TemperatureEventInput,
  processTemperatureEvent,
  type ZoneState,
} from './process-temperature-event.js';

import { type ComfortRange } from '../domain/decide-next-mode.js';
import { ModeTransition } from '../domain/model-mode-transition.js';

describe('processTemperatureEvent', () => {
  it('classifies an existing event ID with identical validated fields as duplicate', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-101',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:15:00.000Z',
      roomTemperatureC: 17,
    };

    const existing: TemperatureEventInput = {
      eventId: 'event-101',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:15:00.000Z',
      roomTemperatureC: 17,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async (eventId) =>
        eventId === existing.eventId ? existing : null,

      findCurrentZoneState: async () => null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'DUPLICATE',
      eventId: 'event-101',
    });
  });

  it('classifies an existing event ID with different validated fields as conflict', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-102',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 20,
    };

    const existing: TemperatureEventInput = {
      eventId: 'event-102',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 17,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async (eventId) =>
        eventId === existing.eventId ? existing : null,

      findCurrentZoneState: async () => null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'CONFLICT',
      eventId: 'event-102',
    });
  });

  it('classifies a new event older than the zone last accepted observation as stale', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-103',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-19T16:25:00.000Z',
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'STALE',
      eventId: 'event-103',
    });
  });

  it('classifies a new event with the same observedAt as the zone state as non-newer', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-104',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-19T16:20:00.000Z',
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'NON_NEWER',
      eventId: 'event-104',
    });
  });

  it('accepts a new event with an observedAt later than the zone state', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-105',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:30:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: '2026-11-19T16:20:00.000Z',
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'ACCEPTED',
      eventId: 'event-105',
      desiredMode: 'HEAT',
      modeTransition: {
        changed: true,
        transition: {
          nextMode: 'HEAT',
          previousMode: 'OFF',
          reason: 'TEMPERATURE_READING_EVALUATED',
          sourceEventId: 'event-105',
          sourceObservedAt: '2026-11-19T16:30:00.000Z',
          zoneId: 'bedroom',
        },
      },
    });
  });

  it('rejects processing when the zone current state is missing', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-106',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:30:00.000Z',
      roomTemperatureC: 17,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async () => null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act & Assert
    await expect(
      processTemperatureEvent(input, repository, comfortRange),
    ).rejects.toThrow('Current state is missing for zone bedroom.');
  });

  it('classifies a repeated event as duplicate before evaluating its older observedAt', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-107',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 17,
    };

    const existing: TemperatureEventInput = {
      eventId: 'event-107',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-19T16:20:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: '2026-11-19T16:30:00.000Z',
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async (eventId) =>
        eventId === existing.eventId ? existing : null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'DUPLICATE',
      eventId: 'event-107',
    });
  });

  it('returns HEAT as the desired mode for an accepted cold reading while OFF', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-108',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: '2026-11-26T16:00:00.000Z',
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'ACCEPTED',
      eventId: 'event-108',
      desiredMode: 'HEAT',
      modeTransition: {
        changed: true,
        transition: {
          previousMode: 'OFF',
          nextMode: 'HEAT',
          zoneId: 'bedroom',
          sourceEventId: 'event-108',
          sourceObservedAt: '2026-11-26T16:05:00.000Z',
          reason: 'TEMPERATURE_READING_EVALUATED',
        },
      },
    });
  });

  it('accepts the first observation for an initialized zone and calculates HEAT', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-109',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: null,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const result = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(result).toEqual({
      status: 'ACCEPTED',
      eventId: 'event-109',
      desiredMode: 'HEAT',
      modeTransition: {
        changed: true,
        transition: {
          previousMode: 'OFF',
          nextMode: 'HEAT',
          zoneId: 'bedroom',
          sourceEventId: 'event-109',
          sourceObservedAt: '2026-11-26T16:05:00.000Z',
          reason: 'TEMPERATURE_READING_EVALUATED',
        },
      },
    });
  });

  it('accepts the new event that does not change the current mode', async () => {
    // Arrange
    const input: TemperatureEventInput = {
      eventId: 'event-110',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    const currentZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-26T16:00:00.000Z',
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async () => null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === currentZoneState.zoneId ? currentZoneState : null,

      commitAcceptedEvent: async () => {},
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const processTemperatureEventResult = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(processTemperatureEventResult).toEqual({
      status: 'ACCEPTED',
      eventId: 'event-110',
      desiredMode: 'HEAT',
      modeTransition: {
        changed: false,
        currentMode: 'HEAT',
      },
    });
  });

  it('persists an accepted no-change event and advances observation time without adding history', async () => {
    // Arrange
    const processedEvents: TemperatureEventInput[] = [];
    let storedZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-26T16:00:00.000Z',
    };
    const transitionHistory: ModeTransition[] = [];

    const input: TemperatureEventInput = {
      eventId: 'event-111',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async (eventId) =>
        processedEvents.find((event) => event.eventId === eventId) ?? null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === storedZoneState.zoneId ? storedZoneState : null,

      commitAcceptedEvent: async (commitInput) => {
        processedEvents.push(commitInput.processedEvent);

        storedZoneState = commitInput.updatedZoneState;

        if (commitInput.historyRecord !== null) {
          transitionHistory.push(commitInput.historyRecord);
        }
      },
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    // Act
    const processedTemperatureEvent = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    // Assert
    expect(processedTemperatureEvent.status).toBe('ACCEPTED');

    expect(processedEvents).toEqual([input]);

    expect(storedZoneState).toEqual({
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-26T16:05:00.000Z',
    });

    expect(transitionHistory).toEqual([]);
  });

  it('Retry without causing any business effect', async () => {
    // Arrange
    const processedEvents: TemperatureEventInput[] = [];
    let storedZoneState: ZoneState = {
      zoneId: 'bedroom',
      currentMode: 'OFF',
      lastAcceptedObservedAt: '2026-11-26T16:00:00.000Z',
    };
    const transitionHistory: ModeTransition[] = [];

    const input: TemperatureEventInput = {
      eventId: 'event-112',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    const repository: EventProcessingRepository = {
      findProcessedEventById: async (eventId) =>
        processedEvents.find((event) => event.eventId === eventId) ?? null,

      findCurrentZoneState: async (zoneId) =>
        zoneId === storedZoneState.zoneId ? storedZoneState : null,

      commitAcceptedEvent: async (commitInput) => {
        processedEvents.push(commitInput.processedEvent);

        storedZoneState = commitInput.updatedZoneState;

        if (commitInput.historyRecord !== null) {
          transitionHistory.push(commitInput.historyRecord);
        }
      },
    };

    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };

    const processedTemperatureEvent_1 = await processTemperatureEvent(
      input,
      repository,
      comfortRange,
    );

    const input_2: TemperatureEventInput = {
      eventId: 'event-112',
      sensorId: 'bedroom-temperature-1',
      zoneId: 'bedroom',
      observedAt: '2026-11-26T16:05:00.000Z',
      roomTemperatureC: 17,
    };

    // For input_1 - to confirmed this input does cause business effect
    expect(processedTemperatureEvent_1.status).toBe('ACCEPTED');

    expect(processedEvents).toEqual([input]);

    expect(storedZoneState).toEqual({
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-26T16:05:00.000Z',
    });

    expect(transitionHistory).toEqual([
      {
        previousMode: 'OFF',
        nextMode: 'HEAT',
        zoneId: 'bedroom',
        sourceEventId: 'event-112',
        sourceObservedAt: '2026-11-26T16:05:00.000Z',
        reason: 'TEMPERATURE_READING_EVALUATED',
      },
    ]);

    // Act
    const processedTemperatureEvent_2 = await processTemperatureEvent(
      input_2,
      repository,
      comfortRange,
    );

    // Assert
    // For input_2 - to confirmed this input will be flagged as 'DUPLICATE'
    expect(processedTemperatureEvent_2.status).toBe('DUPLICATE');

    expect(processedEvents).toEqual([input]);

    expect(storedZoneState).toEqual({
      zoneId: 'bedroom',
      currentMode: 'HEAT',
      lastAcceptedObservedAt: '2026-11-26T16:05:00.000Z',
    });

    expect(transitionHistory).toEqual([
      {
        previousMode: 'OFF',
        nextMode: 'HEAT',
        zoneId: 'bedroom',
        sourceEventId: 'event-112',
        sourceObservedAt: '2026-11-26T16:05:00.000Z',
        reason: 'TEMPERATURE_READING_EVALUATED',
      },
    ]);
  });
});
