import { assert, layer } from "@effect/vitest";
import { Array, Deferred, Duration, Effect, Fiber, Layer, Option, Predicate, Queue, Redacted, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import { CustomerId, HookDeliveryId, MailId, UserId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import * as JobQueue from "#server/database/Queue";
import { Jobs, maxAttempts, nextTries, tell, tellNow, type Turn, Unsettled } from "#server/Jobs";

import * as World from "../support/world.ts";

const job: Job = {
  _tag: "Mail",
  id: MailId.make("01948a3e-0000-7000-8000-000000000003"),
  recipient: {
    _tag: "Person",
    person: { _tag: "User", id: UserId.make("01948a3e-0000-7000-8000-000000000000") },
  },
  message: {
    _tag: "ResetPassword",
    link: Redacted.make("https://my.example/reset/one-time-secret"),
    until: World.soon,
    from: null,
  },
};

/** Everything that the queue has written down about its jobs. */
const stored = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ element: string; lastFailure: string | null }>`
    select element, last_failure as "lastFailure" from jobs
  `;
  return Array.join(
    Array.flatMap(rows, ({ element, lastFailure }) => [element, lastFailure ?? ""]),
    "\n",
  );
});

/** What comes next while the time goes on, as the queue looks for new jobs once a second. */
const nextOf = <A>(queue: Queue.Dequeue<A>) =>
  Effect.raceFirst(
    Queue.take(queue),
    Effect.forever(Effect.andThen(TestClock.withLive(Effect.sleep("20 millis")), TestClock.adjust("1 second"))),
  );

const checkOf = (customerId: CustomerId, number: string): Job => ({ _tag: "TaxId", customerId, number });

layer(World.layer, { buildPerTest: true })("The queue of jobs", (test) => {
  // What tests use in place of the queue writes nothing down, so these take the real one.
  test.layer(Layer.provide(Jobs.layer, JobQueue.layer))((real) => {
    real.effect("writes down only what is sealed, and opens it for whoever does the job", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        yield* jobs.offer(job);
        assert.notInclude(yield* stored, "one-time-secret");
        const received = yield* Ref.make<ReadonlyArray<Job>>([]);
        yield* jobs.take("mail")((found) => Ref.update(received, Array.append(found)));
        assert.deepStrictEqual(yield* Ref.get(received), [job]);
      }),
    );

    real.effect("is only told that a job is to be tried again, and never why", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        yield* jobs.offer(job);
        assert.instanceOf(yield* Effect.flip(jobs.take("mail")(() => new Unsettled())), Unsettled);
        assert.include(yield* stored, "The log says why.");
      }),
    );

    real.effect("knows when a job is tried again, and does it at once if somebody asks for that", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        const ids = Array.map(["1", "2"], (one) => HookDeliveryId.make(`01948a3e-0000-7000-8000-00000000000${one}`));
        yield* Effect.forEach(ids, tell);
        assert.deepStrictEqual(Array.map(ids, yield* nextTries(ids)), [null, null], "their turn is now");
        const done = yield* Ref.make<ReadonlyArray<Job>>([]);
        const fails = Effect.flip(jobs.take("news")(() => new Unsettled()));
        yield* fails;
        yield* fails;
        const next = yield* nextTries(ids);
        assert.lengthOf(Array.filter(Array.map(ids, next), Predicate.isNotNull), 2);

        yield* tellNow(Array.reverse(ids));
        const take = jobs.take("news")((found) => Ref.update(done, Array.append(found)));
        yield* take;
        yield* take;
        assert.deepStrictEqual(
          yield* Ref.get(done),
          Array.map(Array.reverse(ids), (deliveryId) => ({ _tag: "Tell" as const, deliveryId })),
        );
        assert.deepStrictEqual(Array.map(ids, yield* nextTries(ids)), [null, null]);
      }),
    );

    real.effect("begins with a job after its delay, and gives it back as long as nobody has begun", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        const { id } = job;
        const orders = jobs.offer(job, { id, delay: Duration.seconds(30) });
        const begun = yield* Queue.unbounded<Job>();
        const end = yield* Queue.unbounded<void>();
        const worker = yield* Effect.forkChild(
          jobs.take("mail")((found) => Effect.andThen(Queue.offer(begun, found), Queue.take(end))),
        );
        yield* orders;
        yield* TestClock.withLive(Effect.sleep("50 millis"));
        assert.isTrue(Option.isNone(yield* Queue.poll(begun)));
        assert.deepStrictEqual(yield* jobs.withdraw(id), Option.some(job));
        assert.deepStrictEqual(yield* jobs.withdraw(id), Option.none());

        yield* jobs.offer(job, { id });
        assert.deepStrictEqual(yield* nextOf(begun), job);
        assert.deepStrictEqual(yield* jobs.withdraw(id), Option.none());
        yield* Queue.offer(end, undefined);
        yield* Fiber.join(worker);
      }),
    );

    real.effect("does a job once more that was ordered while it was under way, but never both at once", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        const offer = jobs.offer({ _tag: "Costs", registrar: "names" }, { id: "costs:names" });
        const begun = yield* Queue.unbounded<string>();
        const end = yield* Queue.unbounded<void>();
        const does = Effect.fnUntraced(function* (_: Job, { id }: Turn) {
          yield* Queue.offer(begun, id);
          yield* Queue.take(end);
        });
        const worker = Effect.forkChild(Effect.forever(jobs.take("upkeep")(does)));
        const workers = [yield* worker, yield* worker];
        const isQuiet = Effect.gen(function* () {
          yield* TestClock.adjust("1 minute");
          return Option.isNone(yield* Queue.poll(begun));
        });

        yield* offer;
        const first = yield* Queue.take(begun);
        // What is ordered now may be about something that the first has not seen. Of several one is enough.
        yield* offer;
        yield* offer;
        assert.isTrue(yield* isQuiet);
        yield* Queue.offer(end, undefined);
        const again = yield* nextOf(begun);
        assert.notStrictEqual(again, first);

        // It goes on like that, and ends if nobody has ordered it since.
        yield* offer;
        assert.isTrue(yield* isQuiet);
        yield* Queue.offer(end, undefined);
        assert.strictEqual(yield* nextOf(begun), first);
        yield* Queue.offer(end, undefined);
        assert.isTrue(yield* isQuiet);
        yield* Fiber.interruptAll(workers);
      }),
    );

    real.effect("does not begin a job before what it was ordered for is complete, also if it waited already", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        const { withTransaction } = yield* SqlClient.SqlClient;
        const offer = jobs.offer({ _tag: "Costs", registrar: "names" }, { id: "costs:names" });
        yield* offer;
        const isOrdered = yield* Deferred.make<void>();
        const isComplete = yield* Ref.make(false);
        const ordering = withTransaction(
          Effect.gen(function* () {
            yield* offer;
            yield* Deferred.succeed(isOrdered, undefined);
            yield* TestClock.withLive(Effect.sleep("300 millis"));
            yield* Ref.set(isComplete, true);
          }),
        );
        const taking = Effect.andThen(
          Deferred.await(isOrdered),
          jobs.take("upkeep")(() => Ref.get(isComplete)),
        );
        const ticking = Effect.forever(
          Effect.andThen(TestClock.withLive(Effect.sleep("50 millis")), TestClock.adjust("1 second")),
        );
        const [sawIt] = yield* Effect.all([taking, ordering], { concurrency: "unbounded" }).pipe(
          Effect.raceFirst(ticking),
        );
        assert.isTrue(sawIt);
      }),
    );

    real.effect("gives out a job once more after its last try has ended wsctl, so that somebody hears of it", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        const sql = yield* SqlClient.SqlClient;
        yield* sql`delete from jobs`;
        yield* jobs.offer(job);
        yield* sql`update jobs set attempts = ${maxAttempts}, acquired_at = now() - interval '1 hour', acquired_by = gen_random_uuid()`;
        const attempt = yield* jobs.take("mail")((_, turn) => Effect.succeed(turn.attempt));
        assert.strictEqual(attempt, maxAttempts + 1);
      }),
    );

    real.effect("can forget the jobs that name something, though they are sealed, or have them name another", () =>
      Effect.gen(function* () {
        const jobs = yield* Jobs;
        yield* (yield* SqlClient.SqlClient)`delete from jobs`;
        const one = CustomerId.make("01948a3e-0000-7000-8000-000000000001");
        const other = CustomerId.make("01948a3e-0000-7000-8000-000000000002");
        yield* jobs.offer(checkOf(one, "XI123456789"));
        yield* jobs.offer(checkOf(other, "XI987654321"));
        yield* jobs.offer(job);
        yield* jobs.redirect(one, other);
        assert.notInclude(yield* stored, one);
        const received = yield* Ref.make<ReadonlyArray<Job>>([]);
        yield* jobs.take("work")((found) => Ref.update(received, Array.append(found)));
        assert.deepStrictEqual(yield* Ref.get(received), [checkOf(other, "XI123456789")]);

        yield* jobs.drop([one]);
        assert.include(yield* stored, other);
        // What is done is forgotten too.
        yield* jobs.drop([other]);
        assert.notInclude(yield* stored, other);
        assert.include(yield* stored, "01948a3e-0000-7000-8000-000000000003");
      }),
    );
  });
});
