/** How a customer ends a service: when, what becomes of its domain, and what follows from it. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { type Effect, Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Day } from "#components/Show";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { addDays } from "#domain/CalendarDate";
import { ServiceId } from "#domain/Ids";
import { Cancellation, OwnServiceView } from "#domain/Services";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { priceName, Prices } from "../products/Cells.ts";
import { Running } from "../withdrawals/Running.ts";
import { hrefOf, visit as going } from "./Address.ts";
import { EndService } from "./Ending.ts";
import { planOf, titleOf } from "./Frame.ts";
import { GetMail } from "./Queries.ts";
import { rightsOf } from "./Rights.ts";

const CancelForm = Form.about("CancelForm", ServiceId, {
  input: Cancellation,
  command: EndService,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Cancelled: {} });

export const Cancel = Html.component({
  name: "Cancel",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    mail: {
      query: GetMail,
      args: ({ props: { service }, reads: { visit } }) =>
        rightsOf(visit, service).mail ? { params: { id: service.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: { Cancelled: ($) => $.run(going($.props.service).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { cancel: own, list, service: common, times } = texts.services;
      const { service } = h.props;
      const { domain, id, nextDue, owed, registration } = service;
      const { may } = rightsOf(visit, service);
      const name = titleOf(words, service);
      const isLeaving = registration !== null && registration.autoRenew && may("domains.change");
      // The panel says how many there are. Until it has, nothing is said of them.
      const mailboxes = Option.match(AsyncResult.value(h.queries.mail), {
        onNone: () => 0,
        onSome: ({ mailboxes: all }) => all.length,
      });

      const effects = ({ kind, stopDomain }: typeof Cancellation.Encoded): ReadonlyArray<Effect> => [
        ...(owed === null || owed.number === null
          ? []
          : [
              owed.isWaived
                ? {
                    icon: "invoice" as const,
                    name: own.withdrawsInvoice(owed.number),
                    end: format.money({ ...owed.balance, amount: Amount.negate(owed.balance.amount) }),
                  }
                : { icon: "invoice" as const, name: own.reducesInvoice(owed.number) },
            ]),
        // The domain is no part of the service, and goes on or ends by itself.
        ...(registration === null
          ? []
          : registration.autoRenew && !stopDomain
            ? [
                {
                  icon: "domain" as const,
                  // What the service includes costs something once it has ended.
                  name: own.keepsDomain(
                    format.host(registration.name),
                    format.money(registration.inclusion?.usual ?? registration.recurring),
                  ),
                  end: format.day(registration.nextDue),
                },
              ]
            : [
                {
                  icon: "domain" as const,
                  name: times.domainEnds,
                  end: format.day(registration.expiresOn ?? registration.nextDue),
                },
              ]),
        ...Array.map(
          Array.filter(service.includedDomains, ({ id: one, isIncluded }) => isIncluded && one !== registration?.id),
          (one) => ({
            icon: "domain" as const,
            name: own.keepsDomain(format.host(one.name), format.money(one.usual)),
            end: format.day(one.from),
          }),
        ),
        service.isShared
          ? { icon: "server", name: own.stays }
          : {
              icon: "delete",
              name: common.deletion,
              end: format.day(
                addDays(kind === "immediate" || nextDue === null ? today : nextDue, service.keptFor ?? 0),
              ),
            },
        ...(mailboxes === 0
          ? []
          : [
              {
                icon: "mail" as const,
                name: own.endsMail(format.count(mailboxes)),
                end: format.day(kind === "immediate" || nextDue === null ? today : nextDue),
              },
            ]),
      ];

      return Page(h, {
        // Whoever is about to delete something reads what.
        props: { title: own.of(name), isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Figures(h, [
              [domain === null ? list.service : texts.home.plan, planOf(words, service)],
              [texts.home.renewal, nextDue === null ? null : Day(h, words, nextDue)],
              [
                own.unpaid,
                owed === null
                  ? null
                  : may("billing")
                    ? h.a.attr("href", CustomerRoute.Invoice.href({ params: { id: owed.id } })).children(owed.number)
                    : owed.number,
              ],
              [priceName(texts, visit), Prices(h, words, texts, service)],
            ]),
            Running(h, { props: { about: id } }),
            CancelForm(h, {
              props: {
                success: null,
                subject: id,
                initial: { kind: nextDue === null ? "immediate" : "end_of_period", reason: "", stopDomain: false },
              },
              onEmit: { Sent: () => Message.Cancelled() },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                const stopping = fields.cell("stopDomain");
                return fields.beside(
                  h.div.class("form").children(
                    fields.radios(fields.cell("kind"), {
                      label: own.end,
                      hint: own.noRefund,
                      options: [
                        // What has no term ends only at once.
                        ...(nextDue === null
                          ? []
                          : [
                              {
                                value: "end_of_period" as const,
                                label: own.endOfTerm(format.day(nextDue)),
                              },
                            ]),
                        { value: "immediate", label: own.atOnce(format.day(today)) },
                      ],
                    }),
                    isLeaving &&
                      fields.select(
                        {
                          path: stopping.path,
                          value: stopping.value ? "expires" : "renews",
                          set: (next) => stopping.set(next === "expires"),
                        },
                        {
                          label: messages.common.about(own.renewal, format.host(registration.name)),
                          options: [
                            { value: "renews", label: own.renews },
                            { value: "expires", label: own.expires },
                          ],
                        },
                      ),
                    fields.area(fields.cell("reason"), { label: own.reason }),
                  ),
                  h.div
                    .class("stack")
                    .children(
                      Effects(h, words, effects(form.whole.value)),
                      fields.finish(own.title, hrefOf(service), "bad"),
                    ),
                );
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([EndService.layer, GetMail.layer]));
