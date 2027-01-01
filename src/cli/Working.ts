/** The command `work`: it does the daily work, or some of its tasks, or only tells what there is to do. */
import { Array, Console, Effect, Match } from "effect";

import {
  type DailyDue,
  type DailyEntry,
  DailyForecast,
  type DailySubject,
  DailySummary,
  type DailyTask,
  inOrder,
} from "#domain/DailyWork";
import { resolve } from "#domain/Translated";
import { catalogs } from "#localization/Catalogs";
import { texts } from "#localization/catalogs/en/staff/index";
import { troubleText } from "#localization/Refusals";
import * as Daily from "#server/Daily";
import * as DailyHistory from "#server/DailyHistory";
import { explained } from "#server/http/Elsewhere";
import { inquiry } from "#server/Operation";

import { answer, format, table } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";

const { daily: own } = texts.logs;

/** What something is done for, in the words by which staff find it again. */
const named = Match.typeTags<DailySubject>()({
  Customer: ({ customer }) => customer.name,
  Invoice: ({ customer, invoice }) => `${invoice.number ?? catalogs.en.document.invoice} (${customer.name})`,
  Order: ({ customer, order }) => `${order.number} (${customer.name})`,
  Service: ({ customer, service: { domain, product } }) =>
    `${Array.join([resolve(product, ["en"]), ...(domain === null ? [] : [domain])], ", ")} (${customer.name})`,
  Domain: ({ customer, name }) => `${name} (${customer.name})`,
});

const forecast = Effect.fnUntraced(function* (due: ReadonlyArray<DailyDue>) {
  const { count } = yield* format;
  const some = Array.filter(due, (one) => one.count > 0);
  if (!Array.isReadonlyArrayNonEmpty(some)) return own.dueNothing;
  return Array.join(
    Array.map(some, ({ count: all, subjects, task }) =>
      Array.join(
        [
          `${task}: ${own.tasks[task]} (${count(all).text})`,
          ...Array.map(subjects, (subject) => `  ${named(subject)}`),
          ...(subjects.length > 0 && subjects.length < all ? [`  ${own.dueFirst(count(subjects.length))}`] : []),
        ],
        "\n",
      ),
    ),
    "\n",
  );
});

const report = Effect.fnUntraced(function* ({ counts }: DailySummary, failed: ReadonlyArray<DailyEntry>) {
  const { count, duration } = yield* format;
  const lines = table(
    Array.map(counts, ({ done, failed: failures, task, took }) => [
      task,
      Array.join(
        [own.doneCount(count(done)), ...(failures > 0 ? [own.failedCount(count(failures))] : []), duration(took)],
        ", ",
      ),
    ]),
  );
  return Array.join(
    [
      lines,
      ...Array.map(
        failed,
        ({ subject, task, trouble }) =>
          `✗ ${task}: ${Array.join(
            [
              ...(subject === null ? [] : [named(subject)]),
              ...(trouble === null ? [] : [troubleText(trouble, catalogs.en)]),
            ],
            ": ",
          )}`,
      ),
    ],
    "\n",
  );
});

/** Does the tasks that are named, or all of them, or only tells what each has to do. */
export const work = (asked: {
  readonly isDry: boolean;
  readonly json: boolean;
  readonly tasks: ReadonlyArray<DailyTask>;
}) =>
  Effect.gen(function* () {
    const tasks = Array.isReadonlyArrayNonEmpty(asked.tasks) ? Array.dedupe(asked.tasks) : null;
    if (asked.isDry) {
      const due = yield* Effect.forEach(inOrder(tasks), (task) => explained(inquiry(Daily.due(task))));
      return yield* asked.json
        ? answer(DailyForecast, { due })
        : Effect.flatMap(forecast(due), (text) => Console.log(text));
    }
    const id = yield* Daily.work({ tasks });
    const { entries, ...summary } = yield* inquiry(DailyHistory.report(id, { only: "failed" }));
    yield* asked.json
      ? answer(DailySummary, summary)
      : Effect.flatMap(report(summary, entries.entries), (text) => Console.log(text));
    return yield* summary.run.failed > 0 ? Effect.fail(new Ended({ code: codes.attention })) : Effect.void;
  });
