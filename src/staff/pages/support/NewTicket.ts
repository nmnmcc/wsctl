/**
 * Where staff begin a conversation with a customer or with someone who has no account, or write down what somebody has said
 * on the telephone. Beside it is what one asks a caller, and what one tells them.
 */
import { Array, Function, Option, pipe, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { QuestionFields } from "#components/CustomFields";
import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { languageOptions } from "#components/Profile";
import { Beside } from "#components/Record";
import { serviceChoices } from "#components/ServiceChoices";
import { Words } from "#components/Words";
import { contactName } from "#domain/Accounts";
import { questionOf, type Shape } from "#domain/CustomFields";
import { AdminId, CannedReplyId, ContactId, CustomerId, InvoiceId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { withAnswers, withQuestions } from "#domain/Questions";
import {
  askedBy,
  CannedFile,
  MadeTicket,
  TicketFiling,
  TicketForCustomerInput,
  TicketForGuestInput,
  TicketInput,
  TicketToBe,
} from "#domain/Support";
import { Priority, StaffSource } from "#domain/Vocabulary";

import { commands } from "../../Client.ts";
import { Sticking } from "../../CustomerBar.ts";
import { CustomerField, customerQueries } from "../../CustomerField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetCustomer } from "../customers/Frame.ts";
import { ListContacts } from "../customers/People.ts";
import { ListCustomerInvoices, ListCustomerServices } from "../customers/Records.ts";
import {
  colleaguesIn,
  departmentsIn,
  isSeenBy,
  ListColleagues,
  ListDepartments,
  ListPlaceholders,
  placeholdersIn,
  readersOf,
  thoseAt,
} from "./Desk.ts";
import { GetInvoiceNamed, InvoicesOf } from "./InvoicesOf.ts";
import { Chosen, Extended, factsLayers, Filling, nextChosen, Place, ReadyButton } from "./ReadyTexts.ts";
import { TicketCustomer } from "./TicketCustomer.ts";

const packForCustomer = packing(TicketForCustomerInput);
const packForGuest = packing(TicketForGuestInput);

class OpenTicketFor extends UiHttpApi.CommandService<OpenTicketFor>()("staff/OpenTicketFor", {
  ...commands,
  group: "staffTickets",
  endpoint: "openFor",
  args: { params: Schema.Struct({ id: CustomerId }), input: TicketForCustomerInput, files: Files },
  request: ({ files, input, params }) => ({ params, payload: packForCustomer(input, files) }),
}) {}
class OpenTicketForGuest extends UiHttpApi.CommandService<OpenTicketForGuest>()("staff/OpenTicketForGuest", {
  ...commands,
  group: "staffTickets",
  endpoint: "openForGuest",
  args: { input: TicketForGuestInput, files: Files },
  request: ({ files, input }) => ({ payload: packForGuest(input, files) }),
}) {}

const { email, language, name } = TicketForGuestInput.fields;
const { serviceId, ...question } = TicketInput.fields;
const { invoiceId } = TicketFiling.fields;

const Opening = withQuestions({
  ...question,
  source: StaffSource,
  assigneeId: Schema.NullOr(AdminId),
  /** Whether whoever it is for gets the message. Otherwise it is a note. */
  isMailed: Schema.Boolean,
  enclosures: Enclosures,
  /** The canned replies that were put in, and the files that go along with them. */
  canned: Schema.Array(CannedReplyId),
  cannedFiles: Schema.Array(CannedFile),
  to: Schema.TaggedUnion({
    Customer: { id: CustomerId, serviceId, invoiceId, contactId: Schema.NullOr(ContactId) },
    Guest: { name, email, language },
  }),
});

const Open: Form.Sender<typeof Opening.Type, MadeTicket, OpenTicketFor | OpenTicketForGuest> = {
  success: OpenTicketFor.success,
  make: ({ cannedFiles, enclosures: { files }, isMailed, to, ...rest }) => {
    const asked = {
      ...withAnswers(rest),
      cannedFiles: Array.map(cannedFiles, Struct.get("id")),
      internal: !isMailed,
    };
    if (to._tag === "Customer") {
      const { _tag, id, ...about } = to;
      return OpenTicketFor.make({
        params: { id },
        input: { ...asked, ...about },
        files,
      });
    }
    const { _tag, ...guest } = to;
    return OpenTicketForGuest.make({ input: { ...asked, ...guest }, files });
  },
};

const OpeningForm = Form.make("OpeningForm", { input: Opening, command: Open, args: Function.identity });

type To = (typeof Opening.Encoded)["to"];
const toCustomer = (id: string, invoice: string | null = null): To => ({
  _tag: "Customer",
  id,
  serviceId: null,
  invoiceId: invoice,
  contactId: null,
});
const toGuest = (read: Language): To => ({ _tag: "Guest", name: "", email: "", language: read });

/** What is known of the ticket so far. What is not chosen yet is left out. */
const toBe = (departmentId: string, to: To): TicketToBe =>
  pipe(
    { departmentId, ...(to._tag === "Customer" ? { ...Struct.omit(to, ["_tag", "id"]), customerId: to.id } : to) },
    Record.filter((value) => value !== null && value !== ""),
    Schema.decodeOption(TicketToBe),
    Option.getOrElse((): TicketToBe => ({})),
  );

/** A choice and a country read otherwise in a message than the form holds them. */
const hasWords = ({ _tag }: Pick<Shape, "_tag">): boolean => _tag !== "Choice" && _tag !== "Country";

/** What the custom fields say by now, by their keys. Of one that is empty the customer may have a value. */
const told = (questions: (typeof Opening.Encoded)["questions"]) =>
  Record.fromEntries(
    Array.flatMap(questions, (one) =>
      one._tag === "Text" && hasWords(one.shape) && one.value !== "" ? [[one.key, one.value] as const] : [],
    ),
  );

const decode = Schema.decodeOption(CustomerId);
const named = Schema.decodeUnknownOption(InvoiceId);

/** All that the form needs of the customer whom it is for, as soon as one is chosen: who calls for them, and about what. */
const Asker = Html.component({
  name: "Asker",
  props: Schema.Struct({ chosen: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { visit: Visit },
  queries: {
    customer: {
      query: GetCustomer,
      args: ({ props: { chosen }, reads: { visit } }) =>
        visit.sees("Customer")
          ? Option.getOrUndefined(Option.map(decode(chosen), (id) => ({ params: { id } })))
          : undefined,
    },
    contacts: {
      query: ListContacts,
      args: ({ props: { chosen }, reads: { visit } }) =>
        visit.sees("Customer")
          ? Option.getOrUndefined(Option.map(decode(chosen), (id) => ({ params: { id } })))
          : undefined,
    },
    services: {
      query: ListCustomerServices,
      args: ({ props: { chosen }, reads: { visit } }) =>
        visit.may("services")
          ? Option.getOrUndefined(Option.map(decode(chosen), (customerId) => ({ query: { customerId } })))
          : undefined,
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ props: { chosen }, queries: { contacts, customer, services } }) => ({
    // The one before stays until the next is there, and is not whom somebody has chosen now.
    customer: Option.getOrNull(Option.filter(AsyncResult.value(customer), ({ id }) => id === chosen)),
    contacts: Option.getOrElse(AsyncResult.value(contacts), Array.empty),
    services: Option.match(AsyncResult.value(services), { onNone: () => [], onSome: ({ entries }) => entries }),
  }),
});

const Message = UiSchema.TaggedEnum({
  Opened: { ticket: MadeTicket },
  Chose: { choice: Schema.Struct(Struct.omit(Chosen.fields, ["number"])) },
});

const { Ticket: address } = Router.navigable(StaffRoute);

export const NewTicket = Html.component({
  name: "NewTicket",
  props: Schema.Struct({ route: StaffRoute.subset(["NewTicket"]) }),
  /** The text that was ready and that they have chosen last. */
  model: Schema.Struct({ chosen: Schema.NullOr(Chosen) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    departments: { query: ListDepartments, args: () => ({}) },
    colleagues: { query: ListColleagues, args: () => ({}) },
    placeholders: { query: ListPlaceholders, args: () => ({}) },
  },
})
  .make({
    init: () => ({ chosen: null }),
    update: {
      Opened: ($, { ticket: { id } }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
      Chose: ($, { choice }) => ({ chosen: nextChosen(choice, $.model.chosen) }),
    },
    view: (h, { chosen }) => {
      const { texts, visit, words } = h.reads;
      const { common, vocabulary } = words.messages;
      const { newTicket: own, ticket, tickets } = texts.support;
      const { customer: customerId, invoice = null, source = "staff" } = h.props.route.search;
      const placeholders = Option.getOrElse(AsyncResult.value(h.queries.placeholders), Array.empty);
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), Array.empty);
      const back = StaffRoute.Tickets.href();
      return Page(h, {
        props: { title: texts.titles.NewTicket },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Loaded(h, words, h.queries.departments, (departments) => {
              // Who writes it down mostly goes on with it, where they help.
              const near = Option.match(
                Array.findFirst(departments, ({ id }) => isSeenBy(visit.session, departments, id)),
                { onNone: () => "", onSome: Struct.get("id") },
              );
              const questionsIn = (id: string) => Array.map(askedBy(departments, id), (field) => questionOf(field));
              return OpeningForm(h, {
                props: {
                  success: null,
                  subject: null,
                  initial: {
                    source,
                    departmentId: near,
                    questions: questionsIn(near),
                    subject: "",
                    message: "",
                    priority: "medium",
                    assigneeId: null,
                    // What was said on the telephone is known to who said it.
                    isMailed: source !== "phone",
                    enclosures: { files: [], limits: visit.site.files.messages },
                    canned: [],
                    cannedFiles: [],
                    to: toCustomer(customerId ?? "", invoice),
                  },
                },
                onEmit: { Sent: ({ result }) => Message.Opened({ ticket: result }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const { value } = form.whole;
                  const department = fields.cell("departmentId");
                  const origin = fields.cell("source");
                  const to = fields.cell("to");
                  const customer = to.value._tag === "Customer" ? { ...to, value: to.value } : null;
                  const place = Place.cases.ToBe.make({ ticket: toBe(department.value, to.value) });
                  const guest = to.value._tag === "Guest" ? { ...to, value: to.value } : null;
                  return Asker(h, {
                    props: { chosen: customer?.value.id ?? "" },
                    view: ({ contacts, customer: found, services }) => {
                      const caller = Array.findFirst(contacts, ({ id }) => id === customer?.value.contactId);
                      const recipient =
                        guest?.value.email ??
                        Option.match(caller, { onNone: () => found?.email, onSome: (contact) => contact.email }) ??
                        "";
                      const pair = h.div.class("columns");
                      const sheet = fields.form(
                        pair.children(
                          fields.select(
                            { ...origin, set: (next) => ({ ...value, source: next, isMailed: next !== "phone" }) },
                            {
                              label: ticket.source,
                              options: Array.map(StaffSource.literals, (one) => ({
                                value: one,
                                label: ticket.sources[one],
                              })),
                            },
                          ),
                          fields.select(
                            {
                              ...department,
                              // Another department asks other questions.
                              set: (id) => ({ ...value, departmentId: id, questions: questionsIn(id) }),
                            },
                            { label: tickets.department, options: departmentsIn(words, departments) },
                          ),
                        ),
                        pair.children(
                          fields.select(
                            {
                              path: to.path,
                              value: to.value._tag,
                              set: (tag) => to.set(tag === "Customer" ? toCustomer("") : toGuest(words.house)),
                            },
                            {
                              label: own.whom,
                              options: [
                                { value: "Customer", label: ticket.customer },
                                { value: "Guest", label: ticket.guest },
                              ],
                            },
                          ),
                          customer !== null &&
                            CustomerField(
                              h,
                              h.reads,
                              form,
                              // Who asks for another customer, and about what, is another question.
                              { ...Form.at(customer, "id"), set: (id) => to.set(toCustomer(id)) },
                              { label: ticket.customer },
                            ),
                          guest !== null &&
                            fields.select(Form.at(guest, "language"), {
                              label: own.language,
                              options: languageOptions(words.languages),
                            }),
                        ),
                        customer !== null &&
                          (Array.isReadonlyArrayNonEmpty(contacts) || Array.isReadonlyArrayNonEmpty(services)) &&
                          pair.children(
                            Array.isReadonlyArrayNonEmpty(contacts) &&
                              fields.optionalSelect(Form.at(customer, "contactId"), {
                                label: ticket.contact,
                                none: found?.owner.name ?? common.none,
                                options: Array.map(contacts, (contact) => ({
                                  value: contact.id,
                                  label: contactName(contact),
                                })),
                              }),
                            Array.isReadonlyArrayNonEmpty(services) &&
                              fields.optionalSelect(Form.at(customer, "serviceId"), {
                                label: own.service,
                                none: common.none,
                                options: serviceChoices(words, services),
                              }),
                          ),
                        customer !== null &&
                          InvoicesOf(h, {
                            props: {
                              chosen: customer.value.id,
                              named: Option.getOrNull(named(customer.value.invoiceId)),
                            },
                            view: ({ options }) =>
                              h.div.children(
                                Array.isReadonlyArrayNonEmpty(options) &&
                                  fields.optionalSelect(Form.at(customer, "invoiceId"), {
                                    label: vocabulary.ticketField.invoice,
                                    none: common.none,
                                    options,
                                  }),
                              ),
                          }),
                        guest !== null &&
                          pair.children(
                            fields.text(Form.at(guest, "name"), { label: own.name }),
                            fields.text(Form.at(guest, "email"), { label: own.email, type: "email" }),
                          ),
                        pair.children(
                          fields.select(fields.cell("priority"), {
                            label: own.priority,
                            options: Array.map(Priority.literals, (one) => ({
                              value: one,
                              label: vocabulary.priority[one],
                            })),
                          }),
                          fields.optionalSelect(fields.cell("assigneeId"), {
                            label: tickets.assignee,
                            none: tickets.nobody,
                            options: colleaguesIn(thoseAt(colleagues, department.value), visit.session, tickets.me),
                          }),
                        ),
                        ...QuestionFields(
                          h,
                          words,
                          fields,
                          fields.cell("questions"),
                          askedBy(departments, department.value),
                        ),
                        fields.text(fields.cell("subject"), { label: tickets.subject }),
                        Filling(h, {
                          props: { place, text: value.isMailed ? value.message : "" },
                          view: ({ facts }) =>
                            h.div.class("stack").children(
                              Extended(h, form, chosen),
                              fields.writing(fields.cell("message"), {
                                label: own.message,
                                rows: 6,
                                isOwn: true,
                                isNamed: true,
                                facts:
                                  value.isMailed && facts !== null
                                    ? {
                                        ...facts,
                                        subject: value.subject,
                                        fields: { ...facts.fields, ...told(value.questions) },
                                      }
                                    : null,
                                ready: [
                                  // What goes to nobody else is a note.
                                  value.isMailed
                                    ? placeholdersIn(words, texts, placeholders)
                                    : readersOf(
                                        texts,
                                        colleagues,
                                        { assigneeId: value.assigneeId, departmentId: department.value },
                                        visit.session,
                                      ),
                                ],
                                enclosures: fields.cell("enclosures"),
                                tools: ({ files, lists, preview }) =>
                                  value.isMailed
                                    ? [
                                        ReadyButton(h, texts, {
                                          place,
                                          text: value.message,
                                          onChosen: (choice) => Message.Chose({ choice }),
                                        }),
                                        files,
                                        ...lists,
                                        preview,
                                      ]
                                    : [...lists, files, preview],
                              }),
                              fields.keptFiles(fields.cell("cannedFiles")),
                            ),
                        }),
                        // Who gets a mail is said before one goes out.
                        fields.checkbox(fields.cell("isMailed"), {
                          label: own.isMailed,
                          hint: value.isMailed ? recipient : ticket.noteHint,
                        }),
                        fields.finish(value.isMailed ? own.send : common.save, back),
                      );
                      return h.div.class("stack").children(
                        Sticking(h, found?.id ?? null),
                        Beside(
                          h,
                          [
                            found !== null &&
                              TicketCustomer(h, {
                                key: found.id,
                                props: {
                                  customer: Struct.pick(found, ["id", "name"]),
                                  contact: Option.getOrNull(Option.map(caller, contactName)),
                                  email: Option.match(caller, {
                                    onNone: () => found.email,
                                    onSome: (contact) => contact.email,
                                  }),
                                  userId: Option.match(caller, {
                                    onNone: () => found.owner.id,
                                    onSome: (contact) => contact.userId,
                                  }),
                                  ticketId: null,
                                  isBrief: false,
                                },
                              }),
                          ],
                          sheet,
                        ),
                      );
                    },
                  });
                },
              });
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListDepartments.layer,
      ListPlaceholders.layer,
      ListCustomerServices.layer,
      ListCustomerInvoices.layer,
      GetInvoiceNamed.layer,
      ListColleagues.layer,
      ListContacts.layer,
      GetCustomer.layer,
      customerQueries,
      OpenTicketFor.layer,
      OpenTicketForGuest.layer,
      ...factsLayers,
    ]),
  );
