/** What a customer keeps, to be invoiced before its time. */
import { Array, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Empty, Facts } from "#components/Show";
import { Words } from "#components/Words";
import { CustomerId } from "#domain/Ids";
import { RenewalChoice } from "#domain/Renewals";
import type { HostName } from "#domain/Text";

import { commands, queries } from "../../Client.ts";
import { ChosenCustomer, customerQueries } from "../../CustomerField.ts";
import { CustomerLink, InvoiceLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DueInvoices } from "./DueInvoices.ts";

class ListRenewals extends UiHttpApi.QueryService<ListRenewals>()("staff/ListRenewals", {
  ...queries,
  group: "staffBilling",
  endpoint: "renewals",
}) {}
class InvoiceAhead extends UiHttpApi.CommandService<InvoiceAhead>()("staff/InvoiceAhead", {
  ...commands,
  group: "staffBilling",
  endpoint: "invoiceAhead",
}) {}

const AheadForm = Form.about("InvoiceAheadForm", CustomerId, {
  input: RenewalChoice,
  command: InvoiceAhead,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Invoiced: {} });

const { Invoices: address } = Router.navigable(StaffRoute);

export const Renewals = Html.component({
  name: "Renewals",
  props: Schema.Struct({ route: StaffRoute.subset(["Renewals"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { upcoming: { query: ListRenewals, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: {
      Invoiced: ($) => $.run(address.push({ search: { customerId: $.props.route.params.id } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, translate } = words;
      const { billing, sales, titles } = texts;
      const own = billing.ahead;
      const { id } = h.props.route.params;

      return ChosenCustomer(h, {
        props: { chosen: id },
        view: ({ card }) =>
          LoadedPage(
            h,
            words,
            AsyncResult.all({ customer: card, upcoming: h.queries.upcoming }),
            ({ customer, upcoming: { billables, domains, services } }) => {
              const all = [...services, ...domains];
              const isFree = ({ unpaid }: (typeof all)[number]) => unpaid === null;
              const nameOf = (one: (typeof all)[number]) =>
                "product" in one
                  ? label(translate(one.product), one.domain, one)
                  : label(format.host(one.name), null, one);
              const label = (what: string, domain: HostName | null, { begins, price }: (typeof all)[number]) =>
                own.next(
                  domain === null ? what : sales.named(what, format.host(domain)),
                  format.money(price),
                  format.day(begins),
                );
              return Page(h, {
                props: { title: titles.Renewals },
                view: (page) =>
                  h.section.class("stack").children(
                    page.title(h.h1),
                    Facts(h, [[titles.Customer, CustomerLink(h, words, visit, customer)]]),
                    Array.some(all, isFree) || Array.isReadonlyArrayNonEmpty(billables)
                      ? AheadForm(h, {
                          props: { subject: id, initial: { services: [], domains: [], billables: [] } },
                          onEmit: { Sent: () => Message.Invoiced() },
                          view: (form) => {
                            const fields = Fields.of(h, words, form);
                            const offered = {
                              services: Array.map(Array.filter(services, isFree), (service) => ({
                                value: service.id,
                                label: nameOf(service),
                              })),
                              domains: Array.map(Array.filter(domains, isFree), (domain) => ({
                                value: domain.id,
                                label: nameOf(domain),
                              })),
                            };
                            return fields.form(
                              offered.services.length > 0 &&
                                fields.checks(fields.cell("services"), {
                                  label: titles.Services,
                                  options: offered.services,
                                }),
                              offered.domains.length > 0 &&
                                fields.checks(fields.cell("domains"), {
                                  label: titles.Domains,
                                  options: offered.domains,
                                }),
                              billables.length > 0 &&
                                fields.checks(fields.cell("billables"), {
                                  label: titles.Billables,
                                  options: Array.map(billables, ({ cost, description, id: value }) => ({
                                    value,
                                    label: own.other(description, format.money(cost)),
                                  })),
                                }),
                              fields.finish(own.submit, StaffRoute.Customer.href({ params: { id } })),
                            );
                          },
                        })
                      : Empty(h, { text: own.none }),
                    !Array.every(all, isFree) &&
                      h.section.class("stack").children(
                        h.h2(own.owed),
                        h.ul.class("lines").children(
                          ...Array.flatMap(all, (one) =>
                            one.unpaid === null
                              ? []
                              : [
                                  h.li
                                    .key(one.id)
                                    .class("row-apart")
                                    .children(h.span(nameOf(one)), InvoiceLink(h, words, visit, one.unpaid)),
                                ],
                          ),
                        ),
                      ),
                    visit.may("billing.change") &&
                      h.section.class("stack").children(h.h2(own.due), DueInvoices(h, { props: { id } })),
                  ),
              });
            },
          ),
      });
    },
  })
  .pipe(Component.provide([customerQueries, ListRenewals.layer, InvoiceAhead.layer]));
