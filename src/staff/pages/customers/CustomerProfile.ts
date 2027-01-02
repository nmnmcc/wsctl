/** The people of an account and all that is written down about its customer, with what they have agreed to. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";
import { activityText } from "#localization/ActivityText";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { doerOf } from "../logs/EntryTexts.ts";
import { Days, LogLine } from "../logs/LogParts.ts";
import { CustomerKeys } from "./CustomerKeys.ts";
import { DataCopy } from "./DataCopy.ts";
import { Details } from "./Details.ts";
import { CustomerPage, GetCustomer } from "./Frame.ts";
import { MovingAddress } from "./MovingAddress.ts";
import { People } from "./People.ts";
import { ListDataRequests, RequestsTable } from "./RequestsTable.ts";
import { TaxIdRecord } from "./TaxIdRecord.ts";

class ListConsents extends UiHttpApi.QueryService<ListConsents>()("staff/ListConsents", {
  ...queries,
  group: "customers",
  endpoint: "consents",
}) {}

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { CustomerProfile: address } = Router.navigable(StaffRoute);

export const CustomerProfile = Html.component({
  name: "CustomerProfile",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerProfile"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    customer: { query: GetCustomer, args: ({ props }) => ({ params: props.route.params }) },
    consents: { query: ListConsents, args: ({ props }) => ({ params: props.route.params }) },
    requests: {
      query: ListDataRequests,
      args: ({ props, reads: { visit } }) =>
        visit.may("customers.close") ? { query: { customerId: props.route.params.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { data, email, fields, profile, state } = texts.customers;
      const { params, search } = h.props.route;
      const { before, form, way = "link", ...chosen } = search;
      const opened = (which: typeof form, title: string, isAllowed: boolean) => ({
        name: "form",
        title: form === which && isAllowed ? title : null,
      });
      const mayCopy = visit.may("customers.close");

      return CustomerPage(h, h.reads, h.queries.customer, "CustomerProfile", (customer) =>
        h.div.class("stack-l stack").children(
          People(h, { props: { customer, edit: form ?? null } }),
          CustomerKeys(h, { props: { id: customer.id } }),
          Details(h, { key: customer.id, props: { customer } }),
          mayCopy &&
            Part(
              h,
              { title: profile.account },
              h.div.class("row").children(
                LinkButton(h, {
                  label: data.title,
                  href: StaffRoute.CustomerProfile.href({ params, search: { form: "data" } }),
                }),
                (customer.status === "active" || customer.status === "inactive") &&
                  LinkButton(h, { label: state.close, href: StaffRoute.EndCustomer.href({ params }) }),
              ),
            ),
          mayCopy &&
            Loaded(h, words, h.queries.requests, ({ entries }) =>
              Array.isReadonlyArrayEmpty(entries)
                ? h.div
                : Part(h, { title: texts.titles.DataRequests }, RequestsTable(h, h.reads, entries, true)),
            ),
          Part(
            h,
            { title: fields.consents },
            Loaded(h, words, h.queries.consents, (entries) =>
              Array.isReadonlyArrayNonEmpty(entries)
                ? Days(h, h.reads, entries, (entry) =>
                    LogLine(h, words, {
                      id: entry.id,
                      title: activityText(words, entry.activity),
                      about: [doerOf(h.reads, entry), entry.ip],
                      createdAt: entry.createdAt,
                      icon: "customer",
                    }),
                  )
                : Empty(h, { text: fields.noConsents }),
            ),
          ),
          Front(h, {
            key: "email",
            props: opened("email", email.open, visit.may("customers.access")),
            slots: {
              form: MovingAddress(h, {
                props: { id: customer.id, email: customer.email },
                onEmit: { Saved: () => Message.Saved() },
              }),
            },
          }),
          Front(h, {
            key: "tax",
            props: opened("tax", customer.taxId === "" ? texts.customers.taxIds.taxes : customer.taxId, true),
            slots: {
              form: TaxIdRecord(h, { props: { customer, ...(before === undefined ? {} : { before }) } }),
            },
          }),
          Front(h, {
            key: "data",
            props: opened("data", data.title, mayCopy),
            slots: {
              form: DataCopy(h, { props: { id: customer.id, chosen, way, isClosed: customer.status === "closed" } }),
            },
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([ListConsents.layer, ListDataRequests.layer, GetCustomer.layer]));
