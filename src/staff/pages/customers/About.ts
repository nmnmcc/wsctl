/** Who a customer is, and what tells whether it is them: the facts beside everything that they have. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { keptFactsWith } from "#components/CustomFields";
import * as Revealed from "#components/Revealed";
import { Breaking, Day, Facts, Moment, Status } from "#components/Show";
import { type Wording, Words } from "#components/Words";
import { CustomerView } from "#domain/Accounts";
import { FieldKey } from "#domain/CustomFields";
import { CustomerId } from "#domain/Ids";
import { endonyms } from "#domain/Language";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { commands } from "../../Client.ts";
import { UserLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { TaxIdBadge } from "./TaxIdBadge.ts";

class ShowPassword extends UiHttpApi.CommandService<ShowPassword>()("staff/ShowCustomerPassword", {
  ...commands,
  invalidates: () => [],
  group: "customers",
  endpoint: "showPassword",
}) {}

const FieldPassword = Revealed.make("CustomerFieldPassword", Schema.Struct({ id: CustomerId, key: FieldKey }), {
  command: ShowPassword,
  needs: "customers.access",
  args: (params) => ({ params }),
  secretOf: ({ password }) => password,
});

/** How somebody pays, when they were here last and since when: figures on their own page, and facts on that of another thing. */
export const standingOf = <M>(
  h: Html.H<M>,
  { texts: { customers }, words }: { readonly texts: StaffTexts; readonly words: Wording },
  { createdAt, gateway, lastLoginAt }: Pick<typeof CustomerView.Type, "createdAt" | "gateway" | "lastLoginAt">,
) =>
  [
    [customers.fields.gateway, gateway === null ? null : moduleName(gateway, words.naming)],
    [customers.fields.lastLogin, lastLoginAt === null ? customers.fields.never : Moment(h, words, lastLoginAt)],
    [customers.fields.since, Day(h, words, words.format.dayOf(createdAt))],
  ] as const;

export const AboutCustomer = Html.component({
  name: "AboutCustomer",
  props: Schema.Struct({ customer: CustomerView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { fields: labels, people } = texts.customers;
      const { customer } = h.props;
      const { address, email, fields, id, owner, postal, taxId, taxIdState, unwanted } = customer;
      return Facts(h, [
        [
          people.owner,
          h.div(
            UserLink(h, visit, owner),
            owner.email !== email && h.div.class("faint small").children(Breaking(h, owner.email)),
          ),
        ],
        [people.twoStep, owner.isTwoStep ? Status(h, "good", people.on) : Status(h, "quiet", people.off)],
        [labels.reading, customer.reading],
        [
          labels.company,
          customer.company === "" ? null : Copyable(h, { props: { text: customer.company, isName: true } }),
        ],
        [
          labels.address,
          address === null
            ? null
            : h.div(
                ...Array.map([...postal, format.country(address.country)], (line, index) =>
                  h.div.key(`${index}`).children(line),
                ),
              ),
        ],
        [
          labels.taxId,
          taxIdState === null
            ? taxId
            : h.div
                .class("row")
                .children(
                  h.a.attr("href", StaffRoute.CustomerTaxId.href({ params: { id } })).children(taxId),
                  TaxIdBadge(h, texts, taxIdState),
                ),
        ],
        [labels.language, endonyms[customer.language]],
        ...keptFactsWith(words, fields, ({ key }) =>
          FieldPassword(h, {
            props: { id: { id, key }, label: texts.sales.service.showPassword },
          }),
        ),
        [labels.payer, customer.payer?.name ?? null],
        [
          labels.unwanted,
          Array.isReadonlyArrayEmpty(unwanted)
            ? null
            : format.list(Array.map(unwanted, (kind) => messages.vocabulary.mailKind[kind])),
        ],
      ]);
    },
  })
  .pipe(Component.provide(ShowPassword.layer));
