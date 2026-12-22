import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { PrismaEventProcessingRepository } from '../../src/aircon/infrastructure/prisma-event-processing-repository.js';
import { 
  type CommitAcceptedEventInput,
  type EventProcessingRepository,
  type TemperatureEventInput,
  processTemperatureEvent,
 } from '../../src/aircon/application/process-temperature-event.js';
import type { ComfortRange } from '../../src/aircon/domain/decide-next-mode.js';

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
      expectedLastAcceptedObservedAt: null,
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
      expectedLastAcceptedObservedAt: null,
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
      expectedLastAcceptedObservedAt: null,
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

  // A normal flow of request will be handled as below:
  // processTemperatureEvent
  // → Find eventID
  // → Read zoneState
  // → next modeDecide
  // → writes into DB
  //
  // For this test, we want both request A and B stop right before the end of step 2 ( Find eventID & check ZoneState DB in Read zoneState)
  // A read OFF/null from zoneState ── stop ──┐
  //                                          ├─ Then both proceed (to create the concurrent event of these two)
  // B read OFF/null from zoneState ── stop ──┘
  it('keeps zone state and transition history consistent when two events read the same initial state', async () => {
    // Arrange
    const repository = new PrismaEventProcessingRepository(prisma);
    const zoneId = 'bedroom';
    const comfortRange: ComfortRange = {
      lowerC: 20,
      upperC: 24,
    };
    
    // Request A:
    const event_A: TemperatureEventInput = {
      eventId: randomUUID(),
      sensorId: 'bedroom-temperature-1',
      zoneId,
      observedAt: '2026-12-16T10:00:00.000Z',
      roomTemperatureC: 17.0,
    };

    // Request B:
    const event_B: TemperatureEventInput = {
      eventId: randomUUID(),
      sensorId: 'bedroom-temperature-1',
      zoneId,
      observedAt: '2026-12-16T10:01:00.000Z',
      roomTemperatureC: 22.0,
    };

    // ============================================================
    // SYNCHRONIZATION BARRIER
    // ============================================================
    //
    // Purpose:
    // We want to simulate a concurrency scenario where two requests
    // read the same initial zone state from the database before
    // either request is allowed to proceed to the commit phase.
    //
    // Without this barrier, Request A might finish reading and
    // updating the database before Request B reads the zone state.
    //
    // This would make the concurrency test dependent on execution
    // timing rather than deliberately reproducing the scenario
    // we want to test.
    //
    // The barrier consists of three components:
    //
    // 1. readCount    -> Tracks completed database reads.
    // 2. releaseGate  -> Provides a function to open the barrier.
    // 3. bothHaveRead -> Represents whether the barrier is open.
    //
    // ============================================================


    // A shared counter that tracks how many database reads
    // have successfully completed.
    //
    // Because this variable is declared outside
    // findCurrentZoneState(), both Request A and Request B
    // access and modify the same variable.
    //
    // It is NOT recreated every time findCurrentZoneState()
    // is called.
    //
    // Example:
    //   Initial value:          readCount = 0
    //   A completes its read:   readCount = 1
    //   B completes its read:   readCount = 2
    //
    // The second completed read will release the barrier.
    let readCount = 0;

    // Initialize releaseGate with an empty arrow function.
    //
    // This is known as a "no-op" (no operation) function.
    // Calling it at this point would do nothing.
    //
    // The purpose of initializing it here is to have an
    // accessible function variable in the outer scope.
    //
    // Since it is declared using "let", we can reassign
    // it to another function later.
    //
    // Example:
    //
    //   let action = () => {};
    //
    //   action(); // Does nothing.
    //
    //   action = () => console.log("Hello");
    //
    //   action(); // Prints "Hello".
    //
    // In our case, releaseGate will later be reassigned
    // to a function that calls the Promise's resolve().
    let releaseGate = () => {};

    // Create a shared Promise that represents a synchronization
    // condition: whether both requests have completed their reads.
    //
    // Unlike a Promise representing an HTTP request or database
    // operation, this Promise is used purely as a signaling
    // mechanism.
    //
    // The Promise has two relevant states in this scenario:
    //
    //   Pending   -> The barrier is closed.
    //   Fulfilled -> The barrier is open.
    //
    // Both requests will await this SAME Promise.
    const bothHaveRead = new Promise<void>((resolve) => {

      // IMPORTANT:
      // The callback passed to the Promise constructor is called
      // the "Promise executor".
      //
      // JavaScript executes this executor immediately and
      // synchronously when the Promise is constructed.
      //
      // It does NOT wait until someone calls:
      //
      //   await bothHaveRead;
      //
      // Therefore, the assignment below happens during the
      // Arrange phase, before either request is started.


      // Reassign releaseGate to a new arrow function.
      //
      // Notice that we are assigning a function, not invoking it.
      //
      //   releaseGate = () => resolve(); // Function assignment
      //   releaseGate();                // Function invocation
      //
      // The resolve() function is NOT called at this point.
      // Therefore, bothHaveRead remains pending.
      //
      // This arrow function captures the resolve parameter
      // through a JavaScript closure.
      //
      // A closure allows a function to retain access to its
      // surrounding lexical environment, even after the
      // outer function has finished executing.
      //
      // Although the Promise executor will finish executing,
      // releaseGate can still access and invoke resolve().
      //
      // Later, when either request calls releaseGate():
      //
      //   releaseGate()
      //       -> invokes the assigned arrow function
      //       -> calls resolve()
      //       -> fulfills bothHaveRead
      //       -> allows waiting requests to resume.
      //
      // Note that completing the Promise executor itself
      // does not automatically fulfill the Promise.
      releaseGate = () => resolve();
    });

    // At this point, the barrier has been initialized:
    //
    //   readCount    = 0
    //   releaseGate  = a function that calls resolve()
    //   bothHaveRead = a pending Promise
    //
    // The barrier is closed, but no request is waiting yet.

    /*
    * DESIGN RATIONALE
    * ============================================================
    *
    * Why use a synchronization barrier?
    *
    * Starting two asynchronous operations does not guarantee
    * that they will read the same initial database state.
    *
    * Without explicit synchronization, their execution order
    * may depend on database latency, I/O scheduling, and
    * other timing-related factors.
    *
    * The barrier allows us to deliberately reproduce the
    * read-before-commit scenario that we want to test.
    *
    *
    * Why wrap the real repository?
    *
    * We want to test actual database behavior rather than
    * simulate persistence using mocked return values.
    *
    * The wrapper introduces test-specific synchronization
    * without modifying the production implementation.
    *
    *
    * What does the barrier guarantee?
    *
    * Both initial database reads must complete before
    * either read result is returned to its caller.
    *
    *
    * What does the barrier NOT guarantee?
    *
    * - Which request completes its database read first.
    * - Which request attempts to commit first.
    * - Which request completes processing first.
    * - Whether the production code handles conflicts correctly.
    *
    *
    * Limitations:
    *
    * 1. This is a one-shot barrier.
    *
    *    Once bothHaveRead becomes fulfilled, it cannot
    *    return to the pending state.
    *
    * 2. This barrier expects two completed database reads.
    *
    *    If one request fails or returns early before reaching
    *    the barrier, the other request may wait indefinitely
    *    until the test runner times out.
    *
    * 3. The barrier controls the initial read interleaving,
    *    not the entire execution order.
    *
    *    Additional synchronization may be necessary if we
    *    need to test a specific commit ordering.
    *
    * 4. The barrier does not solve the concurrency problem.
    *
    *    Its responsibility is to reproduce the conditions
    *    under which a concurrency problem could occur.
    *
    *    Maintaining data consistency is the responsibility
    *    of the production implementation.
    *
    * ============================================================
    */

    // Prepare a specialized repository
    const gatedRepository: EventProcessingRepository = {
      findProcessedEventById: (eventId) => repository.findProcessedEventById(eventId),

      async findCurrentZoneState(zoneId) {

        // Both Request A and Request B call this same method
        // through their respective processTemperatureEvent()
        // invocations.
        //
        // However, each method invocation has its own execution
        // context and local variables.
        //
        // They only share the variables declared in the outer scope:
        //
        //   - readCount
        //   - releaseGate
        //   - bothHaveRead


        // STEP 1: READ THE CURRENT ZONE STATE
        //
        // Assume Request A reaches this method first.
        //
        // Request A calls the real repository to retrieve the
        // current zone state from the database.
        //
        // While awaiting the database operation, Request A's
        // findCurrentZoneState() invocation is suspended.
        //
        // Since JavaScript's await does not block the thread,
        // other asynchronous operations, including Request B,
        // can continue making progress.
        //
        // Once Request A's database operation completes,
        // JavaScript schedules its continuation.
        //
        // When that continuation executes, Request A stores
        // the retrieved database state in its local state variable.
        const state = await repository.findCurrentZoneState(zoneId);

        // STEP 2: INCREMENT THE SHARED COUNTER
        //
        // Assume Request A completes its database read before B.
        //
        // Request A increments readCount from 0 to 1.
        //
        // This tells us that one database read has completed,
        // but the second database read has not yet been registered.
        //
        // Because readCount belongs to the outer scope,
        // Request B will later access this same counter.
        readCount += 1;

        // STEP 3: CHECK WHETHER BOTH READS HAVE COMPLETED
        //
        // During Request A's execution:
        //
        //   readCount = 1
        //   readCount === 2 -> false
        //
        // Therefore, Request A skips the if block.
        //
        // releaseGate() is not invoked, which means resolve()
        // is not called and bothHaveRead remains pending.
        //
        // Request A then proceeds to await bothHaveRead.
        if (readCount === 2) {

          // Request A does not execute this block because
          // it is the first request to complete its read.
          //
          // Request B will execute this block when it becomes
          // the second request to complete its database read.
          //
          // At that moment:
          //
          //   readCount = 2
          //   readCount === 2 -> true
          //
          // Calling releaseGate() invokes resolve() through
          // the closure created during the Arrange phase.
          //
          // This fulfills the shared bothHaveRead Promise.
          //
          // Request A, which is suspended at await bothHaveRead,
          // can now be scheduled to resume its execution.
          //
          // IMPORTANT:
          // Request A does not immediately interrupt Request B.
          //
          // JavaScript schedules Request A's continuation
          // through the microtask queue.
          //
          // Request B continues executing its current code
          // until it reaches its own suspension point.
          releaseGate();
        }

        // STEP 4: WAIT AT THE SYNCHRONIZATION BARRIER
        //
        // This is the most important part of the mechanism.
        //
        //
        // CASE 1: REQUEST A REACHES THIS LINE
        // --------------------------------------------------
        //
        // At this point:
        //
        //   readCount    = 1
        //   bothHaveRead = Pending
        //
        // Request A awaits the pending Promise.
        //
        // JavaScript suspends Request A's current invocation
        // of findCurrentZoneState().
        //
        // Its local variables and execution progress are
        // preserved so that it can resume later.
        //
        // Request A cannot execute the next statement:
        //
        //   return state;
        //
        // As a result, Request A's processTemperatureEvent()
        // invocation is also unable to continue past its own
        // await of findCurrentZoneState().
        //
        // Although Request A has already retrieved the state
        // from the database, that state has not yet been
        // returned to processTemperatureEvent().
        //
        // This prevents Request A from proceeding to the
        // commit phase while Request B is still reading.
        //
        //
        // WHAT HAPPENS WHILE REQUEST A IS SUSPENDED?
        // --------------------------------------------------
        //
        // Awaiting bothHaveRead does NOT block the JavaScript
        // thread or the event loop.
        //
        // JavaScript is free to execute other available work.
        //
        // Request B has already been started independently
        // during the Act phase.
        //
        // Therefore, while Request A is suspended, Request B
        // can continue its own processTemperatureEvent()
        // execution.
        //
        // Request B calls the same gatedRepository method:
        //
        //   findCurrentZoneState(zoneId)
        //
        // Request B does NOT resume Request A's invocation.
        // Instead, it has its own separate invocation of
        // findCurrentZoneState(), starting from the beginning
        // of the method body.
        //
        // Request B performs the following operations:
        //
        //   1. Reads the database state using the real repository.
        //
        //   2. Stores the retrieved state in its own local variable.
        //
        //   3. Increments the shared readCount from 1 to 2.
        //
        //   4. Evaluates readCount === 2 as true.
        //
        //   5. Calls releaseGate().
        //
        //   6. releaseGate() calls resolve().
        //
        //   7. bothHaveRead becomes fulfilled.
        //
        //   8. Request A's suspended continuation is scheduled
        //      through the microtask queue.
        //
        //
        // CASE 2: REQUEST B REACHES THIS LINE
        // --------------------------------------------------
        //
        // After releasing the barrier, Request B continues
        // to this same await statement.
        //
        // However, the shared variables now contain:
        //
        //   readCount    = 2
        //   bothHaveRead = Fulfilled
        //
        // Unlike Request A, Request B does not need to wait
        // for the synchronization condition to be satisfied.
        //
        // Nevertheless, awaiting an already fulfilled Promise
        // still suspends the current async function and
        // schedules its continuation through the microtask queue.
        //
        //
        // RESUMING BOTH REQUESTS
        // --------------------------------------------------
        //
        // Both requests can now resume their respective
        // findCurrentZoneState() invocations.
        //
        // Each request resumes from its own suspension point.
        //
        // They do NOT restart the method from the beginning.
        //
        // They do NOT execute the database query again.
        //
        // They simply continue to the next statement:
        //
        //   return state;



        /*
        * HOW JAVASCRIPT SWITCHES BETWEEN REQUEST A AND REQUEST B
        * =======================================================
        *
        * Request A and Request B are two independent asynchronous
        * execution flows running within the same JavaScript runtime.
        *
        * When Request A reaches:
        *
        *     await bothHaveRead;
        *
        * JavaScript does not continuously check whether the Promise
        * has been fulfilled.
        *
        * Instead, JavaScript suspends the current async function
        * invocation and registers a continuation that can be
        * scheduled once the Promise settles.
        *
        * A continuation represents the remaining execution of
        * the async function after the await expression.
        *
        * Conceptually, Request A's remaining execution is:
        *
        *     return state;
        *
        * While Request A is suspended, JavaScript can continue
        * executing other available work, including Request B.
        *
        * Request B does not inherit Request A's execution context.
        * It has its own function invocation, parameters, local
        * variables, and execution progress.
        *
        * However, both requests share the same outer variables:
        *
        *     readCount
        *     releaseGate
        *     bothHaveRead
        *
        * When Request B increments readCount to 2, it invokes
        * releaseGate(), which fulfills bothHaveRead.
        *
        * This causes Request A's continuation to be scheduled.
        *
        * Request B is not explicitly responsible for executing
        * or resuming Request A.
        *
        * Request B is only responsible for signaling that the
        * synchronization condition has been satisfied.
        *
        * JavaScript's Promise and microtask mechanisms are
        * responsible for scheduling the suspended continuations.
        *
        * Once Request A resumes, it continues from the statement
        * after await bothHaveRead, rather than restarting the
        * entire function.
        *
        * This mechanism allows multiple asynchronous operations
        * to coordinate their execution without blocking the
        * JavaScript thread or actively polling a shared condition.
        */

        // We use a Promise-based barrier instead of a synchronous
        // waiting loop because a synchronous loop would block
        // the JavaScript thread.
        //
        // If Request A continuously checked readCount in a while
        // loop, Request B would not be able to execute the code
        // required to increment readCount and release the barrier.
        //
        // Awaiting a pending Promise allows Request A to suspend
        // without preventing Request B from making progress.
        await bothHaveRead;
        
        // STEP 5: RETURN THE PREVIOUSLY READ STATE
        //
        // Request A returns the database state that it retrieved
        // before waiting at the barrier.
        //
        // Request B returns the database state that it retrieved
        // through its own database read.
        //
        // Assuming no external operation modified the zone,
        // both requests have now observed the same initial state.
        //
        // Returning state fulfills the Promise returned by
        // each findCurrentZoneState() invocation.
        //
        // Consequently, their respective processTemperatureEvent()
        // invocations can resume and continue processing.
        //
        // Both requests can now calculate state transitions
        // and attempt to commit their changes.
        //
        // The barrier has successfully created the concurrent
        // read-before-commit scenario required by this test.
        return state;
      },
      
      // Sum-up: 
      // Request B releaseGate() => resolve() => bothHaveRead (Pending => Fullfilled)
      // => Request A - finCurrentZoneState() : resume after "await bothHaveRead"
      // => Execute "return state" : fulfills the repository method's Promise.
      // Note that after "resolve()", Request B will be at "await bothHaveRead;", then Request A continue the above steps
      // And then after Request A reach "return state", then Request B => "return state;"

      commitAcceptedEvent: (input) => repository.commitAcceptedEvent(input),
    };

    // Act
    const promise_A = processTemperatureEvent(event_A, gatedRepository, comfortRange);
    const promise_B = processTemperatureEvent(event_B, gatedRepository, comfortRange);

    // Promise.all() takes an array of all Promises (promise_a and promise_b here)
    // and returns a new Promise that make up of those promises.
    // This promise completes once every promises inside it completed.
    // Thus, "results" here is an array, where:
    // results[0] = result of promise_A
    // results[1] = result of promise_b
    // This allow two requests happened overlapping each other.
    const results = await Promise.all([promise_A, promise_B]);

    // Assertion
    expect(readCount).toBe(3);
    
    const historyRecords = await prisma.transitionHistory.findMany({
      where: { zoneId },
      orderBy: { sourceObservedAt: 'asc' },
      select: {
        sourceEventId: true,
        previousMode: true,
        nextMode: true,
      },
    });

    expect(results[1].status).toEqual('ACCEPTED');

    const storedZone = await prisma.zoneState.findUnique({
      where: { zoneId: zoneId },
    });

    expect(storedZone?.currentMode).toBe('OFF');
    expect(storedZone?.lastAcceptedObservedAt).toEqual(new Date(event_B.observedAt));

    // After that Promise.All: one of the following scenarios will happen:
    // 1. Event A processed and successfully created a business effect (& stored in transitionHistory), then Event B is processed next
    // Result of A: turn HEAT at 17°C, then, Result of B: turn OFF because temperature reading is 22°C
    // => This will lead to 2 transition history rows in "transitionHistory" table
    //
    // 2. Event B processed first but created no business effect (currentZoneState from OFF => OFF due to logic), then Event A is processed next
    // => System detect Event A is older => STALE
    // Thus, no business effect is created => No history row in "transitionHistory" table
    //
    // Syntax explain: "historyCount" must be within 0 or 2
    if (results[0].status === 'ACCEPTED') {
      expect(historyRecords).toEqual([
        {
          sourceEventId: event_A.eventId,
          previousMode: 'OFF',
          nextMode: 'HEAT',
        },
        {
          sourceEventId: event_B.eventId,
          previousMode: 'HEAT',
          nextMode: 'OFF',
        },
      ]);
    } else {
      expect(results[0].status).toBe('STALE');
      expect(historyRecords).toEqual([]);
    }
  });

  it('returns STALE for A when B commits the newer reading first', async () => {
    const repository = new PrismaEventProcessingRepository(prisma);
    const zoneId = 'bedroom';
    const comfortRange: ComfortRange = { lowerC: 20, upperC: 24 };

    const event_A: TemperatureEventInput = {
      eventId: randomUUID(),
      sensorId: 'bedroom-temperature-1',
      zoneId,
      observedAt: '2026-12-16T10:00:00.000Z',
      roomTemperatureC: 17,
    };

    const event_B: TemperatureEventInput = {
      eventId: randomUUID(),
      sensorId: 'bedroom-temperature-1',
      zoneId,
      observedAt: '2026-12-16T10:01:00.000Z',
      roomTemperatureC: 22,
    };

    // Tín hiệu từ A gửi cho test: “Tôi đã đọc state và sắp ghi.”
    let notifyAReady = () => {};
    const aReadyToCommit = new Promise<void>((resolve) => {
      notifyAReady = resolve;
    });

    // Tín hiệu từ test gửi cho A: “B đã xong, bây giờ A được thử ghi.”
    let releaseA = () => {};
    const aMayCommit = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    // Chỉ A dùng wrapper này. B dùng repository thật trực tiếp.
    const repositoryForA: EventProcessingRepository = {
      findProcessedEventById(eventId) {
        return repository.findProcessedEventById(eventId);
      },

      findCurrentZoneState(zoneId) {
        return repository.findCurrentZoneState(zoneId);
      },

      async commitAcceptedEvent(input) {
        notifyAReady();
        await aMayCommit;
        await repository.commitAcceptedEvent(input);
      },
    };

    // A bắt đầu xử lý. Giữ lại Promise để lát nữa lấy kết quả.
    const promise_A = processTemperatureEvent(event_A, repositoryForA, comfortRange);

    // Chờ đến khi A đã tính xong quyết định từ OFF/null và bị chặn trước lúc ghi.
    await aReadyToCommit;

    // B có thể đọc và ghi DB trong khi A đang chờ.
    const result_B = await processTemperatureEvent(event_B, repository, comfortRange);

    // Đến dòng này, B đã xử lý xong. Cho A thử ghi quyết định cũ.
    releaseA();
    const result_A = await promise_A;

    expect(result_B.status).toBe('ACCEPTED');
    expect(result_A.status).toBe('STALE');

    const storedZone = await prisma.zoneState.findUnique({ where: { zoneId } });
    expect(storedZone?.currentMode).toBe('OFF');
    expect(storedZone?.lastAcceptedObservedAt).toEqual(new Date(event_B.observedAt));

    const storedEventA = await repository.findProcessedEventById(event_A.eventId);
    const storedEventB = await repository.findProcessedEventById(event_B.eventId);
    expect(storedEventA).toBeNull();
    expect(storedEventB).toEqual(event_B);

    const historyCount = await prisma.transitionHistory.count({ where: { zoneId } });
    expect(historyCount).toBe(0);
  });
});
