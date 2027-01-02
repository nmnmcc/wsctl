/** Who a customer is, and what tells whether it is them: the facts beside everything that they have. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { keptFactsWith } from "#components/CustomFields";
import * as Revealed from "#components/Revealed";
import { Breaking, Facts, Status } from "#components/Show";
import { TermsAccepted } from "#components/TermsAccepted";
import { Words } from "#components/Words";
import { CustomerView } from "#domain/Accounts";
import { FieldKey } from "#domain/CustomFields";
import { CustomerId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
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

export const AboutCustomer = Html.component({
  name: "AboutCustomer",
  props: Schema.Struct({ customer: CustomerView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { fields: labels, people } = texts.customers;
      const { customer } = h.props;
      const { address, fields, id, owner, postal, taxId, taxIdState, unwanted } = customer;
      return Facts(h, [
        [
          people.owner,
          h.div(
            Breaking(h, owner.email),
            owner.isVerified ? Status(h, "good", people.verified) : Status(h, "warn", people.unverified),
          ),
        ],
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
                  h.a
                    .attr("href", StaffRoute.CustomerProfile.href({ params: { id }, search: { form: "tax" } }))
                    .children(taxId),
                  TaxIdBadge(h, words, taxIdState),
                ),
        ],
        [labels.language, endonymOf(customer.language)],
        ...keptFactsWith(words, fields, ({ key, name }) =>
          FieldPassword(h, {
            props: { id: { id, key }, label: texts.sales.service.showPassword, object: words.translate(name) },
          }),
        ),
        [labels.payer, customer.payer?.name ?? null],
        [messages.terms.title, TermsAccepted(h, words, customer.acceptedTerms)],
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
