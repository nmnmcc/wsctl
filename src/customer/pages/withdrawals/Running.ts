/** Says at a service, a domain or an order that its customer can still withdraw from the contract, and leads there. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { OrderId } from "#domain/Ids";

import { commands } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { listing, ListWithdrawals } from "./Queries.ts";
import { Unreserved } from "./Told.ts";

class BeginNow extends UiHttpApi.CommandService<BeginNow>()("customer/BeginNow", {
  ...commands,
  group: "orders",
  endpoint: "beginNow",
}) {}

const Begin = Action.make("BeginNow", OrderId, { command: BeginNow, args: (id) => ({ params: { id } }) });

export const Running = Html.component({
  name: "RunningWithdrawal",
  /** Of the service, the domain or the order. */
  props: Schema.Struct({ about: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { all: { query: ListWithdrawals, args: ({ reads: { visit } }) => listing(visit) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const {
        texts: { withdrawals: own },
        visit: { session },
        words: { format, messages },
      } = h.reads;
      const { about } = h.props;
      const found = Option.flatMap(AsyncResult.value(h.queries.all), ({ open }) =>
        Array.findFirst(open, ({ order, parts }) => order.id === about || Array.some(parts, ({ id }) => id === about)),
      );
      return Option.match(found, {
        onNone: () => h.div.attr("hidden", ""),
        onSome: ({ begins, beginsOn, keepsSetup, order: { id }, unreserved, until }) => {
          const isWaiting = begins === "later";
          return Notice(
            h,
            "info",
            h.div.class("stack").children(
              h.p(
                h.strong(own.right),
                until !== null && ` · ${own.until} ${format.day(until)}`,
                isWaiting && ` · ${beginsOn === null ? own.waiting : own.starts(format.day(beginsOn))}`,
              ),
              isWaiting && Unreserved(h, h.reads.words, unreserved),
              isWaiting && keepsSetup && h.p.class("small").children(messages.document.withdrawal.setup),
              session !== null &&
                mayAccess(session, "orders") &&
                h.div.class("row").children(
                  LinkButton(h, { label: own.link, href: CustomerRoute.Withdrawal.href({ params: { id } }) }),
                  isWaiting &&
                    Begin(h, {
                      props: {
                        subject: id,
                        label: own.beginNow,
                        // They ask for it with the same words as with the order.
                        doubt: { question: own.beginNow, consequence: messages.document.withdrawal.request },
                        success: own.begun,
                      },
                    }),
                ),
            ),
          );
        },
      });
    },
  })
  .pipe(Component.provide([ListWithdrawals.layer, BeginNow.layer]));
