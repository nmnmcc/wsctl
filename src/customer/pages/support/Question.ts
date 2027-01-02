/** What somebody asks the operator: how it is sent, and where its sender goes then. */
import { Redacted, Schema, Struct } from "effect";
import { Command, Router, UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Fields } from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { languageOptions } from "#components/Profile";
import type { Wording } from "#components/Words";
import type { Language } from "#domain/Language";
import { withAnswers, withQuestions } from "#domain/Questions";
import type { CustomerVisit } from "#domain/Site";
import { CopiesInput, GuestTicketInput, type OpenedTicket, TicketInput } from "#domain/Support";
import type { Priority } from "#domain/Vocabulary";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";

export class ListDepartments extends UiHttpApi.QueryService<ListDepartments>()("customer/ListDepartments", {
  ...queries,
  group: "guestTickets",
  endpoint: "departments",
}) {}
const packQuestion = packing(TicketInput);
const packQuestionOfGuest = packing(GuestTicketInput);

export class OpenTicket extends UiHttpApi.CommandService<OpenTicket>()("customer/OpenTicket", {
  ...commands,
  group: "tickets",
  endpoint: "open",
  args: { input: TicketInput, files: Files },
  request: ({ files, input }) => ({ payload: packQuestion(input, files) }),
}) {}
export class OpenTicketAsGuest extends UiHttpApi.CommandService<OpenTicketAsGuest>()("customer/OpenTicketAsGuest", {
  ...commands,
  group: "guestTickets",
  endpoint: "open",
  args: { input: GuestTicketInput, files: Files },
  request: ({ files, input }) => ({ payload: packQuestionOfGuest(input, files) }),
}) {}

/** The question of a customer, or of a guest, who says as well who they are, with what their department asks. */
export const Question = withQuestions({
  ...TicketInput.fields,
  ...CopiesInput.fields,
  enclosures: Enclosures,
  guest: Schema.NullOr(Schema.Struct(Struct.pick(GuestTicketInput.fields, ["name", "email", "language"]))),
});

export const Open: Form.Sender<typeof Question.Type, OpenedTicket, OpenTicket | OpenTicketAsGuest> = {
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

/** How urgent it is where nobody has said so. */
export const usualPriority: Priority = "medium";

/** Who asks, if that is not known by the account. */
export const unnamed = (language: Language, { session }: Pick<CustomerVisit, "session">) =>
  session === null ? { name: "", email: "", language } : null;

const { Ticket: address } = Router.navigable(CustomerRoute);

/** Leads whoever has asked to their question. */
export const following = ({ key, number }: OpenedTicket) =>
  (key === null
    ? address.push({ params: { number } })
    : // The scripts of other makers that run here by now do not learn the address with the key.
      Leave.make({ to: CustomerRoute.Ticket.href({ params: { number }, search: { key: Redacted.value(key) } }) })
  ).pipe(Command.asNoop);

type Asked = typeof Question.Encoded;

/** Asks who they are of those who have no account. */
export const SenderFields = <M, Whole extends object>(
  h: Html.H<M>,
  { language, messages: { common, entrance } }: Wording,
  texts: CustomerTexts,
  { site }: Pick<CustomerVisit, "site">,
  fields: Fields<M, Whole>,
  sender: Form.Cell<NonNullable<Asked["guest"]>, Whole>,
) => {
  const languages = languageOptions(site.languages, [language]);
  return h.div.class("stack").children(
    fields.text(Form.at(sender, "name"), { label: texts.account.profile.name, autocomplete: "name" }),
    fields.text(Form.at(sender, "email"), { label: entrance.signIn.email, type: "email", autocomplete: "email" }),
    // The answers come in it, whatever the language of the page is by then.
    languages.length > 1 && fields.select(Form.at(sender, "language"), { label: common.language, options: languages }),
  );
};
