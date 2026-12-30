/** The parts of what is on record about a customer, with how much there is in each. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Within } from "#components/Views";
import { Words } from "#components/Words";
import { CustomerId } from "#domain/Ids";
import { HistoryPart, type RecordPart } from "#domain/Logs";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class CountRecords extends UiHttpApi.QueryService<CountRecords>()("staff/CountRecords", {
  ...queries,
  group: "customers",
  endpoint: "recordCounts",
}) {}

/** What each part of the records is called. */
export const partNames = ({ customers, titles }: StaffTexts): Readonly<Record<RecordPart, string>> => ({
  tickets: titles.Tickets,
  billing: customers.views.billing,
  access: customers.signInsAndChanges,
  mails: titles.CustomerMails,
  notes: titles.CustomerNotes,
  files: titles.CustomerFiles,
});

/** What of the records has a page of its own. */
export const Kept = Schema.Literals(["CustomerMails", "CustomerNotes", "CustomerFiles"]);
const partOfPage = { CustomerMails: "mails", CustomerNotes: "notes", CustomerFiles: "files" } as const;

export const RecordViews = Html.component({
  name: "RecordViews",
  props: Schema.Struct({
    customerId: CustomerId,
    /** The part that is open: one of the history, or a page of its own. It is `null` if the whole history is. */
    current: Schema.NullOr(Schema.Union([HistoryPart, Kept])),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { counts: { query: CountRecords, args: ({ props }) => ({ params: { id: props.customerId } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { current, customerId } = h.props;
      const params = { id: customerId };
      const names = partNames(texts);
      const countOf = (name: RecordPart | "all") =>
        Option.getOrUndefined(
          Option.map(AsyncResult.value(h.queries.counts), (counts) => words.format.number(counts[name])),
        );
      const parts = Array.map(HistoryPart.literals, (part) => ({
        label: names[part],
        count: countOf(part),
        href: StaffRoute.CustomerHistory.href({ params, search: { part } }),
        isCurrent: current === part,
      }));
      const pages = Array.map(Kept.literals, (tag) => ({
        label: names[partOfPage[tag]],
        count: countOf(partOfPage[tag]),
        href: StaffRoute[tag].href({ params }),
        isCurrent: current === tag,
      }));
      return Within(h, texts.customers.views.records, [
        {
          label: words.messages.common.all,
          count: countOf("all"),
          href: StaffRoute.CustomerHistory.href({ params }),
          isCurrent: current === null,
        },
        ...parts,
        ...pages,
      ]);
    },
  })
  .pipe(Component.provide([CountRecords.layer]));
