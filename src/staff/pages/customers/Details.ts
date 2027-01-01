/** All that is written down about a customer in one form, which is saved as a whole. */
import { Array, Equal, Option, Record, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { QuestionFields } from "#components/CustomFields";
import { ReceivingFields } from "#components/Electronic";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Settled } from "#components/Settled";
import { Words } from "#components/Words";
import { contactName, CustomerEdit, CustomerFacts, CustomerView, located } from "#domain/Accounts";
import { questionsOf } from "#domain/CustomFields";
import { ContactId, CustomerId } from "#domain/Ids";
import { withAnswers, withQuestions } from "#domain/Questions";
import { gatewayChoices } from "#localization/Cells";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListGroups } from "./Groups.ts";
import { ListContacts } from "./People.ts";
import { AddressInputs, billingFields, communicationFields, contactFields, GroupField } from "./ProfileInputs.ts";

class EditCustomer extends UiHttpApi.CommandService<EditCustomer>()("staff/EditCustomer", {
  ...commands,
  group: "customers",
  endpoint: "edit",
}) {}

const Facts = located(withQuestions({ ...CustomerFacts.fields, payerId: Schema.NullOr(ContactId) }));
const filled = Form.filled(Facts);
const decode = Schema.decodeUnknownOption(Facts);
const isEdit = Schema.is(Schema.toType(CustomerEdit));

/** What is different from how it was known. Nothing else is sent, so that nobody undoes what others change meanwhile. */
const changesOf = (values: typeof Facts.Type, known: typeof Facts.Encoded): CustomerEdit => {
  const all = withAnswers(values);
  const before: Readonly<Record<string, unknown>> = Option.match(decode(known), {
    onNone: () => ({}),
    onSome: withAnswers,
  });
  const changes = Record.filter(all, (value, name) => !Equal.equals(value, before[name]));
  return isEdit(changes) ? changes : all;
};

const DetailsForm = Form.about("DetailsForm", CustomerId, {
  input: Facts,
  command: EditCustomer,
  args: (values, id, known) => ({ params: { id }, payload: changesOf(values, known) }),
});

/** Short fields, two and two. */
const Pairs = <M, C extends View.Children<M>>(h: Html.H<M>, ...children: C) =>
  h.div.class("form-pairs").children(h.div.class("stack").children(...children));

export const Details = Html.component({
  name: "Details",
  props: Schema.Struct({ customer: CustomerView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    groups: { query: ListGroups, args: () => ({}) },
    contacts: { query: ListContacts, args: ({ props }) => ({ params: { id: props.customer.id } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, entrance } = words.messages;
      const { fields: own, profile } = texts.customers;
      const { customer } = h.props;
      const params = { id: customer.id };
      return Loaded(h, words, AsyncResult.all([h.queries.groups, h.queries.contacts]), ([groups, contacts]) =>
        DetailsForm(h, {
          props: {
            subject: customer.id,
            initial: filled({
              ...customer,
              payerId: customer.payer?.id ?? null,
              questions: questionsOf(customer.fields),
            }),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { set, value } = form.whole;
            const part = {
              ...form.whole,
              set: (some: Partial<typeof value>) =>
                set({
                  ...value,
                  ...some,
                  // What an hour costs is agreed in one currency, and says nothing in another.
                  ...(some.currency === undefined || some.currency === value.currency ? {} : { hourlyRate: null }),
                }),
            };
            const country = value.address?.country;
            return fields.sections(
              h.div.class("parts").children(
                h.div.class("stack stack-l").children(
                  Part(
                    h,
                    { title: profile.contact },
                    Pairs(
                      h,
                      ...contactFields(h.reads, fields, part, customer.reading),
                      Settled(h, words, {
                        name: "email",
                        label: entrance.signIn.email,
                        value: customer.email,
                        ...(visit.may("customers.access")
                          ? { change: StaffRoute.CustomerProfile.href({ params, search: { form: "email" } }) }
                          : {}),
                      }),
                    ),
                    AddressInputs(h, h.reads, fields, part),
                  ),
                  Array.isReadonlyArrayNonEmpty(customer.fields) &&
                    Part(
                      h,
                      { title: profile.questions },
                      Pairs(h, ...QuestionFields(h, words, fields, fields.cell("questions"), customer.fields)),
                    ),
                ),
                h.div.class("stack stack-l").children(
                  Part(
                    h,
                    {
                      title: profile.billing,
                      more: LinkButton(h, {
                        label:
                          customer.taxId === "" ? texts.customers.taxIds.taxes : words.messages.document.taxIds.title,
                        look: "text",
                        href: StaffRoute.CustomerProfile.href({ params, search: { form: "tax" } }),
                      }),
                    },
                    Pairs(
                      h,
                      ...billingFields(h, h.reads, fields, part, {
                        country,
                        // What an authority has said holds for the number that is kept, and for no other that somebody enters.
                        state: value.taxId === customer.taxId ? customer.taxIdState : null,
                        isCurrencyFinal: customer.isCurrencyFinal,
                      }),
                      GroupField(fields, h.reads, fields.cell("groupId"), groups),
                      fields.optionalSelect(fields.cell("gateway"), {
                        label: own.gateway,
                        options: gatewayChoices(words.naming),
                      }),
                      fields.optionalSelect(fields.cell("payerId"), {
                        label: own.payer,
                        // Both are blank for as long as somebody writes others.
                        none: value.company || value.name || customer.name,
                        // Nobody writes an invoice to somebody without an address.
                        options: Array.flatMap(contacts, (contact) =>
                          contact.address === null && !contact.isPayer
                            ? []
                            : [{ value: contact.id, label: contactName(contact) }],
                        ),
                      }),
                      fields.optionalInteger(fields.cell("chargeDay"), {
                        label: common.charging.day,
                        none: common.charging.whenDue,
                      }),
                      ...Array.map(
                        Array.filter(visit.site.currencies, ({ code }) => code === value.currency),
                        (currency) =>
                          fields.optionalAmount(fields.cell("hourlyRate"), currency, {
                            label: words.messages.vocabulary.profileField.hourlyRate,
                            none: own.usualRate,
                          }),
                      ),
                    ),
                    ReceivingFields(h, words, fields, fields.cell("receiving"), visit.site.einvoices, country),
                  ),
                  Part(
                    h,
                    { title: profile.communication },
                    Pairs(h, ...communicationFields(h, h.reads, fields, part)),
                    fields.checkbox(fields.cell("entryLinks"), { label: own.entryLinks, isSwitch: true }),
                  ),
                ),
              ),
              fields.save(),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListGroups.layer, ListContacts.layer, EditCustomer.layer]));
