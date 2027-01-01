/** An account that staff make for a customer. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { blankAddress } from "#components/Address";
import { QuestionFields } from "#components/CustomFields";
import { FormatField, ReceivingFields } from "#components/Electronic";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { saying } from "#components/Saying";
import { Words } from "#components/Words";
import { questionOf } from "#domain/CustomFields";
import { receivesAsUsual } from "#domain/Electronic";
import { CustomerId, type UserId } from "#domain/Ids";
import { withAnswers } from "#domain/Questions";
import * as TaxId from "#domain/TaxId";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { FindTaxId } from "./FindTaxId.ts";
import { ListGroups } from "./Groups.ts";
import {
  AddressInputs,
  billingFields,
  communicationFields,
  contactFields,
  GroupField,
  StaffProfile,
} from "./ProfileInputs.ts";
import { FoundAccounts, KnownNotice, KnownUser, ListUsers } from "./UserAccounts.ts";

class AddCustomer extends UiHttpApi.CommandService<AddCustomer>()("staff/AddCustomer", {
  ...commands,
  group: "customers",
  endpoint: "add",
}) {}

class ListFields extends UiHttpApi.QueryService<ListFields>()("staff/ListCustomerQuestions", {
  ...queries,
  group: "customers",
  endpoint: "fields",
}) {}

const AddForm = Form.make("AddForm", {
  input: StaffProfile,
  command: AddCustomer,
  args: (values) => ({ payload: withAnswers(values) }),
});

/** By what a tax authority finds a company, and where the customer is said to be, once somebody has changed that. */
const Said = Schema.Struct({ taxId: Schema.String, country: Schema.String });
const Saying = saying(Said);

const Message = UiSchema.TaggedEnum({ Added: { id: CustomerId }, Said: { said: Said } });

const { Customer: address } = Router.navigable(StaffRoute);

export const NewCustomer = Html.component({
  name: "NewCustomer",
  props: Schema.Struct({ route: StaffRoute.subset(["NewCustomer"]) }),
  model: Said,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    fields: { query: ListFields, args: () => ({}) },
    groups: { query: ListGroups, args: () => ({}) },
    /** Nobody is asked about a number before all of it is there. */
    registered: {
      query: FindTaxId,
      args: ({ model: { country, taxId } }) =>
        TaxId.isWhole(taxId, country)
          ? Option.getOrUndefined(Option.map(TaxId.read(taxId, country), ({ text }) => ({ params: { number: text } })))
          : undefined,
    },
  },
})
  .make({
    init: () => ({ taxId: "", country: "" }),
    update: {
      Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
      Said: (_, { said }) => said,
    },
    view: (h, { country, taxId }) => {
      const { texts, visit, words } = h.reads;
      const { common, entrance } = words.messages;
      const { add, profile } = texts.customers;
      const { companyCountry, currencies, einvoices, language } = visit.site;
      const registered = pipe(
        AsyncResult.value(h.queries.registered),
        Option.flatMap(Option.fromNullOr),
        // The answer to the number before stays until there is another one.
        Option.filter(({ number }) => Option.exists(TaxId.read(taxId, country), ({ text }) => text === number)),
        Option.getOrNull,
      );
      const theirs = registered?.address ?? null;
      const isThere = theirs !== null && Array.contains(["", companyCountry, theirs.country], country);
      return Page(h, {
        props: { title: texts.titles.NewCustomer },
        view: (page) =>
          h.section.class("stack stack-l").children(
            page.title(h.h1),
            Loaded(
              h,
              words,
              AsyncResult.all({ asked: h.queries.fields, groups: h.queries.groups }),
              ({ asked, groups }) =>
                AddForm(h, {
                  props: {
                    subject: null,
                    initial: {
                      questions: Array.map(asked, (field) => questionOf(field)),
                      name: "",
                      reading: "",
                      company: registered?.name ?? "",
                      address: isThere ? theirs : blankAddress(companyCountry),
                      phone: null,
                      taxId: "",
                      language,
                      timeZone: null,
                      marketing: "none",
                      email: h.props.route.search.email ?? "",
                      currency: Option.match(Array.head(currencies), { onNone: () => "", onSome: ({ code }) => code }),
                      groupId: null,
                      receiving: receivesAsUsual,
                      isTold: true,
                    },
                  },
                  onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    const { value } = form.whole;
                    const all = { ...form.whole, set: (part: Partial<typeof value>) => ({ ...value, ...part }) };
                    const where = value.address?.country;
                    const receiving = {
                      ...fields.cell("receiving"),
                      value: value.receiving ?? receivesAsUsual,
                    };
                    const receivesMore = receiving.value.format !== null || einvoices.national?.isAddressed === true;
                    const isKnown = value.isKnown === true;
                    const body = (known: UserId | null) =>
                      fields.sheet(
                        h.div.class("parts").children(
                          h.div.class("stack stack-l").children(
                            Part(
                              h,
                              { title: profile.contact },
                              h.div.class("columns columns-s").children(
                                fields.text(fields.cell("email"), {
                                  label: entrance.signIn.email,
                                  type: "email",
                                }),
                                ...contactFields(h.reads, fields, all),
                              ),
                              known !== null && KnownNotice(h, h.reads),
                              known !== null &&
                                fields.checkbox({ ...fields.cell("isKnown"), value: isKnown }, { label: add.link }),
                            ),
                            Part(h, { title: texts.customers.fields.address }, AddressInputs(h, h.reads, fields, all)),
                            Array.isReadonlyArrayNonEmpty(asked) &&
                              Part(
                                h,
                                { title: profile.questions },
                                h.div
                                  .class("columns columns-s")
                                  .children(...QuestionFields(h, words, fields, fields.cell("questions"), asked)),
                              ),
                          ),
                          h.div.class("stack stack-l").children(
                            known !== null && FoundAccounts(h, { key: known, props: { id: known } }),
                            Part(
                              h,
                              { title: profile.billing },
                              h.div.class("columns columns-s").children(
                                ...billingFields(h, h.reads, fields, all, {
                                  country: where,
                                  state: registered?.state ?? null,
                                  isCurrencyFinal: false,
                                }),
                                GroupField(
                                  fields,
                                  h.reads,
                                  { ...fields.cell("groupId"), value: value.groupId ?? null },
                                  groups,
                                ),
                                !receivesMore && FormatField(words, fields, receiving, einvoices),
                              ),
                              // What else a format needs of its recipient is asked once there is one.
                              receivesMore && ReceivingFields(h, words, fields, receiving, einvoices, where),
                            ),
                            Part(
                              h,
                              { title: profile.communication },
                              h.div
                                .class("columns columns-s")
                                .children(...communicationFields(h, h.reads, fields, all)),
                            ),
                            Part(
                              h,
                              { title: add.signIn },
                              fields.checkbox(
                                { ...fields.cell("isTold"), value: value.isTold === true },
                                { label: isKnown ? add.welcome : add.invite, isSwitch: true },
                              ),
                            ),
                          ),
                        ),
                        fields.finish(common.save, StaffRoute.Customers.href()),
                      );
                    return Saying(h, {
                      props: { said: { taxId: value.taxId, country: where ?? "" } },
                      onEmit: { Said: ({ said }) => Message.Said({ said }) },
                      view: () => KnownUser(h, { props: { email: value.email }, view: ({ known }) => body(known) }),
                    });
                  },
                }),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([AddCustomer.layer, ListFields.layer, ListGroups.layer, ListUsers.layer, FindTaxId.layer]));
