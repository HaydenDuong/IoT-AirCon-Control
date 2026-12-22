import {
  type AirconMode,
  type ComfortRange,
  type DecideNextModeInput,
  decideNextMode,
} from '../domain/decide-next-mode.js';

import {
  type ModeTransition,
  type ModelModeTransitionInput,
  type ModelModeTransitionResult,
  modelModeTransition,
} from '../domain/model-mode-transition.js';

export interface TemperatureEventInput {
  eventId: string;
  sensorId: string;
  zoneId: string;
  observedAt: string;
  roomTemperatureC: number;
}

export interface ZoneState {
  zoneId: string;
  currentMode: AirconMode;
  lastAcceptedObservedAt: string | null;
}

export interface CommitAcceptedEventInput {
  processedEvent: TemperatureEventInput;
  updatedZoneState: ZoneState;
  historyRecord: ModeTransition | null;
  expectedLastAcceptedObservedAt: string | null;
}

export interface EventProcessingRepository {
  findProcessedEventById(
    eventId: string,
  ): Promise<TemperatureEventInput | null>;

  findCurrentZoneState(zoneId: string): Promise<ZoneState | null>;

  /**
   * Atomically persists the processed event, updated zone state,
   * and optional transition history. Rejects if the commit fails.
   */
  commitAcceptedEvent(input: CommitAcceptedEventInput): Promise<void>;
}

export class ZoneStateChangedError extends Error {}

function sameValidatedFields(
  existing: TemperatureEventInput,
  incoming: TemperatureEventInput,
): boolean {
  return (
    existing.eventId === incoming.eventId &&
    existing.sensorId === incoming.sensorId &&
    existing.zoneId === incoming.zoneId &&
    existing.observedAt === incoming.observedAt &&
    existing.roomTemperatureC === incoming.roomTemperatureC
  );
}

export type ProcessTemperatureEventResult =
  | {
      status: 'ACCEPTED';
      eventId: string;
      desiredMode: AirconMode;
      modeTransition: ModelModeTransitionResult;
    }
  | {
      status: 'STALE';
      eventId: string;
    }
  | {
      status: 'NON_NEWER';
      eventId: string;
    }
  | {
      status: 'DUPLICATE';
      eventId: string;
    }
  | {
      status: 'CONFLICT';
      eventId: string;
    };

async function processTemperatureEventOnce(
  event: TemperatureEventInput,
  repository: EventProcessingRepository,
  comfortRange: ComfortRange,
): Promise<ProcessTemperatureEventResult> {
  // Event Checking
  const existing = await repository.findProcessedEventById(event.eventId);

  if (existing !== null) {
    if (sameValidatedFields(existing, event)) {
      return {
        status: 'DUPLICATE',
        eventId: event.eventId,
      };
    }

    return {
      status: 'CONFLICT',
      eventId: event.eventId,
    };
  }

  // Zone Identity Checking
  const existingZone = await repository.findCurrentZoneState(event.zoneId);

  if (existingZone === null) {
    throw new Error('Current state is missing for zone bedroom.');
  }

  // Event Ordering Checking
  if (existingZone.lastAcceptedObservedAt !== null) {
    const incomingObservedAtMs = Date.parse(event.observedAt);
    const lastAcceptedObservedAtMs = Date.parse(
      existingZone.lastAcceptedObservedAt,
    );

    if (lastAcceptedObservedAtMs > incomingObservedAtMs) {
      return {
        status: 'STALE',
        eventId: event.eventId,
      };
    }

    if (lastAcceptedObservedAtMs === incomingObservedAtMs) {
      return {
        status: 'NON_NEWER',
        eventId: event.eventId,
      };
    }
  }

  // Mode Decision (decideNextMode())
  const input: DecideNextModeInput = {
    currentMode: existingZone.currentMode,
    roomTemperatureC: event.roomTemperatureC,
    comfortRange: comfortRange,
  };

  const desiredMode = decideNextMode(input);

  // Transition State (modelModeTransition())
  const transitionInput: ModelModeTransitionInput = {
    currentMode: existingZone.currentMode,
    nextMode: desiredMode,
    zoneId: existingZone.zoneId,
    sourceEventId: event.eventId,
    sourceObservedAt: event.observedAt,
    reason: 'TEMPERATURE_READING_EVALUATED',
  };

  const transitionOutput = modelModeTransition(transitionInput);

  let currentMode: AirconMode;
  let newHistoryRecord: ModeTransition | null;

  if (transitionOutput.changed === true) {
    currentMode = transitionOutput.transition.nextMode;
    newHistoryRecord = transitionOutput.transition;
  } else {
    currentMode = existingZone.currentMode;
    newHistoryRecord = null;
  }

  const updatedZoneState: ZoneState = {
    zoneId: existingZone.zoneId,
    currentMode: currentMode,
    lastAcceptedObservedAt: event.observedAt,
  };

  const commitAcceptedEventInput: CommitAcceptedEventInput = {
    processedEvent: event,
    updatedZoneState: updatedZoneState,
    historyRecord: newHistoryRecord,
    expectedLastAcceptedObservedAt: existingZone.lastAcceptedObservedAt,
  };

  await repository.commitAcceptedEvent(commitAcceptedEventInput);

  return {
    status: 'ACCEPTED',
    eventId: event.eventId,
    desiredMode: desiredMode,
    modeTransition: transitionOutput,
  };
}

export async function processTemperatureEvent(
  event: TemperatureEventInput,
  repository: EventProcessingRepository,
  comfortRange: ComfortRange,
): Promise<ProcessTemperatureEventResult> {
  try
  {
    return await processTemperatureEventOnce(event, repository, comfortRange);
  } catch (error) {
    if (error instanceof ZoneStateChangedError) {
      return await processTemperatureEventOnce(event, repository, comfortRange);
    }

    throw error;
  }
}