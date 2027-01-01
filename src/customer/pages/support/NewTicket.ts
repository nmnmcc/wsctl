/** Where customers and visitors write to the operator. Visitors say who they are, and get the answer by mail. */
import { Array, Function, Option, Predicate, Record, Redacted, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { QuestionFields } from "#components/CustomFields";
import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { Arriving, Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { languageOptions } from "#components/Profile";
import { Head } from "#components/Record";
import { serviceChoice, serviceChoices } from "#components/ServiceChoices";
import { Notice } from "#components/Show";
import { keptOf, Unsent } from "#components/Unsent";
import { Words } from "#components/Words";
import { type CustomerSession, mayAccess } from "#domain/Access";
import { questionOf } from "#domain/CustomFields";
import { withAnswers, withQuestions } from "#domain/Questions";
import { askedBy, CopiesInput, GuestTicketInput, OpenedTicket, TicketInput } from "#domain/Support";
import { Priority } from "#domain/Vocabulary";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { unsentAt, Visit } from "../../Visit.ts";
import { ListContacts } from "../account/ListContacts.ts";
import { Hours } from "../content/Hours.ts";
import { GetService } from "../services/Queries.ts";
import { CopyFields } from "./CopyFields.ts";
import { RelatedArticles } from "./RelatedArticles.ts";

class ListDepartments extends UiHttpApi.QueryService<ListDepartments>()("customer/ListDepartments", {
  ...queries,
  group: "guestTickets",
  endpoint: "departments",
}) {}
class ListOwnServices extends UiHttpApi.QueryService<ListOwnServices>()("customer/ListOwnServices", {
  ...queries,
  group: "services",
  endpoint: "list",
}) {}

const packQuestion = packing(TicketInput);
const packQuestionOfGuest = packing(GuestTicketInput);

class OpenTicket extends UiHttpApi.CommandService<OpenTicket>()("customer/OpenTicket", {
  ...commands,
  group: "tickets",
  endpoint: "open",
  args: { input: TicketInput, files: Files },
  request: ({ files, input }) => ({ payload: packQuestion(input, files) }),
}) {}
class OpenTicketAsGuest extends UiHttpApi.CommandService<OpenTicketAsGuest>()("customer/OpenTicketAsGuest", {
  ...commands,
  group: "guestTickets",
  endpoint: "open",
  args: { input: GuestTicketInput, files: Files },
  request: ({ files, input }) => ({ payload: packQuestionOfGuest(input, files) }),
}) {}

const { email, language, name } = GuestTicketInput.fields;

/** The question of a customer, or of a guest, who says as well who they are, with what their department asks. */
const Question = withQuestions({
  ...TicketInput.fields,
  ...CopiesInput.fields,
  enclosures: Enclosures,
  guest: Schema.NullOr(Schema.Struct({ name, email, language })),
});

const Open: Form.Sender<typeof Question.Type, OpenedTicket, OpenTicket | OpenTicketAsGuest> = {
  success: OpenTicket.success,
  make: ({ enclosures: { files }, guest, ...question }) => {
    const input = withAnswers(question);
    return guest === null
      ? OpenTicket.make({ input, files })
      : OpenTicketAsGuest.make({
          input: { ...Struct.omit(input, ["copies", "priority", "serviceId"]), ...guest },
          files,
        });
  },
};

const readPriority = Schema.decodeUnknownOption(Priority);
const usualPriority: Priority = "medium";

/** Who somebody without an account says that they are. */
const guestIn = <Whole extends Pick<typeof Question.Encoded, "guest">>(whole: Form.Cell<Whole, Whole>) => {
  const guest = Form.at(whole, "guest");
  const { value } = guest;
  return value === null ? [] : Array.map(["name", "email"] as const, (part) => Form.at({ ...guest, value }, part));
};

const QuestionForm = Form.make("QuestionForm", {
  input: Question,
  command: Open,
  args: Function.identity,
  // What a department asks may be a secret, so nothing of that is kept.
  keeps: (whole) => [
    Form.at(whole, "departmentId"),
    Form.inNotation(Form.at(whole, "serviceId"), Form.orNone),
    Form.inNotation(Form.at(whole, "priority"), {
      show: (priority) => priority,
      read: (text): Priority => Option.getOrElse(readPriority(text), () => usualPriority),
    }),
    Form.at(whole, "subject"),
    Form.at(whole, "message"),
    ...guestIn(whole),
  ],
});

/** Whether whoever writes sees the services of the account, and can say which one they mean. */
const seesServices = (session: CustomerSession | null) => session !== null && mayAccess(session, "services");

const Message = UiSchema.TaggedEnum({ Opened: { ticket: OpenedTicket } });

const { Ticket: address } = Router.navigable(CustomerRoute);

export const NewTicket = Html.component({
  name: "NewTicket",
  props: Schema.Struct({ route: CustomerRoute.subset(["NewTicket"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, unsent: Unsent },
  queries: {
    departments: { query: ListDepartments, args: () => ({}) },
    services: {
      query: ListOwnServices,
      args: ({ reads: { visit } }) => (seesServices(visit.session) ? { query: {} } : undefined),
    },
    contacts: {
      query: ListContacts,
      args: ({ reads: { visit } }) => (visit.session !== null && mayAccess(visit.session, "contacts") ? {} : undefined),
    },
    /** The one that led here. It may have ended, or not be among the first ones. */
    about: {
      query: GetService,
      args: ({ props: { route }, reads: { visit } }) => {
        const { service } = route.search;
        return service !== undefined && seesServices(visit.session) ? { params: { id: service } } : undefined;
      },
    },
  },
})
  .make({
    init: () => null,
    update: {
      Opened: ($, { ticket: { key, number } }) =>
        $.run(
          (key === null
            ? address.push({ params: { number } })
            : // The scripts of other makers that run here by now do not learn the address with the key.
              Leave.make({
                to: CustomerRoute.Ticket.href({ params: { number }, search: { key: Redacted.value(key) } }),
              })
          ).pipe(Command.asNoop),
        ),
    },
    view: (h) => {
      const { texts, unsent, visit, words } = h.reads;
      const { search } = h.props.route;
      const { messages } = words;
      const { common, vocabulary } = messages;
      const { question: own } = texts.support;
      const { session, site } = visit;
      const languages = languageOptions(site.languages, [words.language]);
      const leaving = search.leaving === undefined ? null : own.leaving(words.format.host(search.leaving));
      const about = Option.map(AsyncResult.value(h.queries.about), (service) => serviceChoice(words, service));
      const isAsking = search.service !== undefined && seesServices(session) && AsyncResult.isInitial(h.queries.about);
      const services = [
        ...Option.toArray(about),
        ...Option.match(AsyncResult.value(h.queries.services), {
          onNone: () => [],
          onSome: ({ entries }) =>
            Array.filter(serviceChoices(words, entries), ({ value }) => value !== search.service),
        }),
      ];
      const contacts = Option.getOrElse(AsyncResult.value(h.queries.contacts), Array.empty);
      const unsentHere = keptOf(unsent, unsentAt(visit, CustomerRoute.NewTicket.href({ search })));

      return Page(h, {
        props: { title: texts.titles.NewTicket },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions:
                session === null
                  ? [
                      LinkButton(h, {
                        label: common.signIn,
                        href: CustomerRoute.SignIn.href({ search: { next: CustomerRoute.NewTicket.href({ search }) } }),
                      }),
                      LinkButton(h, { label: texts.support.lost.earlier, href: CustomerRoute.LostTicket.href() }),
                    ]
                  : [],
            }),
            isAsking
              ? Arriving(h, words)
              : Loaded(h, words, h.queries.departments, (departments) =>
                  Option.match(Array.head(departments), {
                    onNone: () => Notice(h, "info", own.nobody),
                    onSome: (first) => {
                      const isOnly = departments.length === 1;
                      const only = isOnly ? first.id : "";
                      // A department or a service may be gone since it was chosen.
                      const isThere = (text: string, path: string): boolean =>
                        path === "departmentId"
                          ? text === only || Array.some(departments, ({ id }) => id === text)
                          : path !== "serviceId" || text === "" || Array.some(services, ({ value }) => value === text);
                      const kept =
                        unsentHere === null || unsentHere.texts === null
                          ? unsentHere
                          : { ...unsentHere, texts: Record.filter(unsentHere.texts, isThere) };
                      const questionsIn = (id: string) =>
                        Array.map(askedBy(departments, id), (field) => questionOf(field));
                      return QuestionForm(h, {
                        props: {
                          success: texts.support.ticket.sent,
                          subject: null,
                          kept,
                          initial: {
                            departmentId: only,
                            questions: questionsIn(kept?.texts?.["departmentId"] ?? only),
                            subject: leaving?.subject ?? search.subject ?? "",
                            message: leaving?.message ?? "",
                            priority: usualPriority,
                            copies: [],
                            serviceId: Option.getOrNull(Option.map(about, ({ value }) => value)),
                            enclosures: { files: [], limits: site.files.messages },
                            guest: session === null ? { name: "", email: "", language: words.language } : null,
                          },
                        },
                        onEmit: { Sent: ({ result }) => Message.Opened({ ticket: result }) },
                        view: (form) => {
                          const fields = Fields.of(h, words, form);
                          const department = fields.cell("departmentId");
                          const guest = fields.cell("guest");
                          const sender = guest.value === null ? null : { ...guest, value: guest.value };
                          const chosen = Array.findFirst(departments, ({ id }) => id === department.value);
                          const answersBy = Option.getOrNull(Option.map(chosen, Struct.get("answersBy")));
                          const description = Option.match(chosen, {
                            onNone: () => "",
                            onSome: (found) => words.translate(found.description),
                          });
                          const finish = fields.finish(
                            own.send,
                            session === null ? CustomerRoute.Help.href() : CustomerRoute.Tickets.href(),
                          );
                          return fields.beside(
                            h.div.class("form").children(
                              sender !== null &&
                                h.div.class("form-pairs").children(
                                  h.div.class("stack").children(
                                    fields.text(Form.at(sender, "name"), {
                                      label: texts.account.profile.name,
                                      autocomplete: "name",
                                    }),
                                    fields.text(Form.at(sender, "email"), {
                                      label: messages.entrance.signIn.email,
                                      type: "email",
                                      autocomplete: "email",
                                    }),
                                    // The answers come in it, whatever the language of the page is by then.
                                    languages.length > 1 &&
                                      fields.select(Form.at(sender, "language"), {
                                        label: common.language,
                                        options: languages,
                                      }),
                                  ),
                                ),
                              isOnly && description !== "" && h.p.children(description),
                              h.div.class("form-pairs").children(
                                h.div.class("stack").children(
                                  !isOnly &&
                                    fields.select(
                                      {
                                        ...department,
                                        // Another department asks other questions.
                                        set: (id) => ({
                                          ...form.whole.value,
                                          departmentId: id,
                                          questions: questionsIn(id),
                                        }),
                                      },
                                      {
                                        label: own.department,
                                        isDemanded: true,
                                        hint: description === "" ? undefined : description,
                                        options: Array.map(departments, ({ id, name: called }) => ({
                                          value: id,
                                          label: words.translate(called),
                                        })),
                                      },
                                    ),
                                  Array.isReadonlyArrayNonEmpty(services) &&
                                    fields.optionalSelect(fields.cell("serviceId"), {
                                      label: own.service,
                                      none: own.noService,
                                      options: services,
                                    }),
                                ),
                              ),
                              h.div
                                .class("stack stack-s")
                                .children(
                                  fields.text(fields.cell("subject"), { label: own.subject }),
                                  RelatedArticles(h, { props: { subject: form.whole.value.subject } }),
                                ),
                              fields.writing(fields.cell("message"), {
                                label: own.message,
                                rows: 8,
                                isOwn: false,
                                hint: kept === null ? undefined : common.writing.kept,
                                enclosures: fields.cell("enclosures"),
                              }),
                              ...QuestionFields(
                                h,
                                words,
                                fields,
                                fields.cell("questions"),
                                askedBy(departments, department.value),
                              ),
                              session === null && finish,
                            ),
                            // How urgent it is and who else hears of it, only a customer says.
                            session !== null &&
                              h.div.class("stack").children(
                                h.section.children(
                                  fields.radios(fields.cell("priority"), {
                                    label: own.priority,
                                    ends:
                                      answersBy !== null && Record.some(answersBy, Predicate.isNotNull)
                                        ? own.answerBy
                                        : undefined,
                                    options: Array.map(Array.reverse(Priority.literals), (value) => {
                                      const by = answersBy?.[value] ?? null;
                                      return {
                                        value,
                                        label: vocabulary.priority[value],
                                        ...(by === null ? {} : { end: words.format.instant(by) }),
                                      };
                                    }),
                                  }),
                                ),
                                h.section
                                  .class("stack")
                                  .children(
                                    h.h2(texts.support.ticket.copies.title),
                                    CopyFields(h, words, texts, fields, fields.cell("copies"), contacts, []),
                                  ),
                                Hours(h, {}),
                              ),
                            session !== null && finish,
                          );
                        },
                      });
                    },
                  }),
                ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListDepartments.layer,
      ListOwnServices.layer,
      GetService.layer,
      ListContacts.layer,
      OpenTicket.layer,
      OpenTicketAsGuest.layer,
    ]),
  );
