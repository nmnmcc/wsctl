/** How the words of a mail would look before anybody gets it: with made-up facts, or with those of a mail that went out. */
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Array, Effect, Option, Predicate, type Record, type Redacted, Schema, String, Struct } from "effect";

import { NotFound } from "#domain/Errors";
import type { EmailLogId, TemplateId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Destination } from "#domain/Mailings";
import { isAnswerable, isOpen, letsIn, type Purpose, Topic } from "#domain/Message";
import { companyCountry } from "#domain/Settings";
import {
  type Attempt,
  countable,
  keyed,
  type Known,
  lists,
  numbers,
  type Specimen,
  type TemplateName,
  textIn,
  type Variable,
  variablesOf,
} from "#domain/Templates";
import type { HostName } from "#domain/Text";
import { find, type Translated } from "#domain/Translated";

import * as CustomFields from "./CustomFields.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { byName, each, isList, type Listed, textOf } from "./mail/Facts.ts";
import { usualPages } from "./mail/Foot.ts";
import { compose } from "./mail/Letter.ts";
import * as Samples from "./mail/Samples.ts";
import { check, inUse } from "./mail/Template.ts";
import { addressed, sendTrial, whoAsks } from "./mail/Trial.ts";
import * as Mails from "./Mails.ts";
import { outgoing } from "./MailSending.ts";
import { asked, first, Office } from "./Operation.ts";
import * as Postman from "./Postman.ts";
import * as Sight from "./Sight.ts";
import { Site } from "./Site.ts";
import * as Templates from "./Templates.ts";
import * as Themes from "./Themes.ts";
import { catalogsBeside, wordingFor } from "./Wording.ts";

const { customers, emailLogs } = tables;

/** So many are offered. */
const offered = 10;

const isTopic = Schema.is(Topic);

/** The mails of the log that say what words are for, among those that whoever acts may read. */
const sentFor = Effect.fnUntraced(function* (purpose: Purpose) {
  const isSeen = yield* Sight.ofMails;
  return and(
    isTopic(purpose)
      ? and(eq(emailLogs.message, "Custom"), sql`${emailLogs.content} -> 'about' ->> '_tag' = ${purpose}`)
      : eq(emailLogs.message, purpose),
    eq(emailLogs.isOwn, true),
    isNotNull(emailLogs.content),
    isNotNull(emailLogs.sentAt),
    isSeen(emailLogs),
  );
});

/** The last mails to customers with whose facts words can be tried. */
export const specimens = Effect.fn("Previews.specimens")(function* (purpose: Purpose) {
  // What let somebody in is not kept.
  if (!isTopic(purpose) && letsIn(purpose)) return [];
  const { read } = yield* Database;
  const found = yield* read
    .select({ id: emailLogs.id, mailId: emailLogs.mailId, customer: customers.name, subject: emailLogs.subject })
    .from(emailLogs)
    .innerJoin(customers, eq(customers.id, emailLogs.customerId))
    .where(yield* sentFor(purpose))
    .orderBy(desc(emailLogs.sentAt), desc(emailLogs.id))
    // One mail can have gone to several people of an account.
    .limit(3 * offered);
  return Array.map(
    Array.take(
      Array.dedupeWith(found, (one, other) => one.mailId === other.mailId),
      offered,
    ),
    Struct.omit(["mailId"]),
  ) satisfies ReadonlyArray<Specimen>;
});

type Words = Omit<Attempt, "specimen">;

/** What a mail would say with these words. */
const reworded = Effect.fnUntraced(function* (mail: Postman.Draft, { draft, language }: Words) {
  const found = yield* Postman.inOtherWords(mail, { [language]: draft });
  return Option.isSome(found) ? found.value : yield* refuse("mail_without_reader");
});

/** Words with the facts of a mail that is still to be sent, for whoever gets it. */
const asPlanned = Effect.fnUntraced(function* ({ about, to }: Destination, words: Words) {
  if (about._tag !== words.purpose) return yield* new NotFound();
  const recipient = { _tag: "Chosen", customerId: yield* Mails.accountOf(about), to: [to] } as const;
  const message = { _tag: "Custom", about, draft: {}, templateId: null, kind: "notice" } as const;
  return yield* reworded({ recipient, message }, words);
});

/** Words with the facts of a mail that went out, as they are now, for its owner. */
const asSent = Effect.fnUntraced(function* (id: EmailLogId, words: Words) {
  const { read } = yield* Database;
  const { content, customerId } = yield* asked(
    first(
      read
        .select({ content: emailLogs.content, customerId: emailLogs.customerId })
        .from(emailLogs)
        .where(and(eq(emailLogs.id, id), yield* sentFor(words.purpose))),
    ),
  );
  if (content === null || customerId === null || !isOpen(content)) return yield* refuse("mail_for_one_person");
  const recipient = { _tag: "Again", customerId, to: { _tag: "Owner" }, language: words.language } as const;
  return yield* reworded({ recipient, message: content }, words);
});

/** Who reads words that are only tried. */
interface Reader {
  readonly name: string;
  readonly timeZone: string | null;
}

type Facts = Effect.Success<ReturnType<typeof Samples.factsFor>>;

const madeUp = Effect.fnUntraced(function* (
  { draft, language, purpose }: Words,
  reader: Reader,
  /** What is known to be otherwise than in the sample. */
  known: Partial<Facts> = {},
) {
  const { settings } = yield* Office;
  const { url } = yield* Site;
  const isAboutTicket = Array.contains(variablesOf(purpose), "ticket");
  const wording = yield* wordingFor(
    { language, region: companyCountry(settings), timeZone: reader.timeZone },
    settings,
  );
  return compose(
    {
      purpose,
      draft,
      facts: { ...(yield* Samples.factsFor(purpose, wording)), ...known },
      reader: reader.name,
      ticket: isAboutTicket ? Samples.ticketNumber : undefined,
      isAnswerable: isAboutTicket && isAnswerable(purpose),
      foot: yield* usualPages({ isOwner: true, isCustomer: true }),
    },
    wording,
    settings,
    url,
    yield* Themes.groundsOf(settings),
  );
});

/** Somebody made up, who reads a language. */
const somebody = Effect.fnUntraced(function* ({ language }: Pick<Attempt, "language">) {
  const { settings } = yield* Office;
  const { messages } = yield* wordingFor({ language, region: null, timeZone: null }, settings);
  return { name: messages.mail.sample.name, timeZone: null };
});

const written = Effect.fnUntraced(function* ({ specimen, ...words }: Attempt, reader: Reader) {
  yield* check(words.draft, variablesOf(words.purpose));
  if (specimen === null) return yield* madeUp(words, reader);
  return yield* Predicate.isString(specimen) ? asSent(specimen, words) : asPlanned(specimen, words);
});

/** What words would look like. */
export const preview = Effect.fn("Previews.preview")(function* (words: Attempt) {
  const { rendition } = yield* written(words, yield* somebody(words));
  return rendition;
});

/** What a mail of wsctl looks like, in the words that it has at the moment. */
export const sample = Effect.fn("Previews.sample")(function* (purpose: TemplateName, language: Language) {
  const { draft } = textIn(yield* Templates.view(purpose), language);
  const { rendition } = yield* madeUp({ purpose, language, draft }, yield* somebody({ language }));
  return rendition;
});

/** Sends words to the administrator who asks for that. */
export const sendTest = Effect.fn("Previews.sendTest")(function* (words: Attempt) {
  const admin = yield* whoAsks;
  const { rendition } = yield* written(words, admin);
  yield* sendTrial(yield* outgoing, { to: addressed(admin), language: words.language, rendition });
});

/** An account that was made for nobody, as a mail tells of it. */
export interface TriedAccount {
  readonly product: Translated;
  readonly domain: HostName;
  readonly server: string;
  readonly ip: string;
  readonly nameservers: Listed;
  readonly username: string;
  readonly password: Redacted.Redacted;
}

/** The words with which customers are told that a service of a product is set up, unless they get no such mail. */
export const welcomeOf = Effect.fn("Previews.welcomeOf")(function* (templateId: TemplateId | null) {
  const { read } = yield* Database;
  const usual = yield* read.query.mailTemplates.findFirst({
    where: { message: "ServiceWelcome" },
    columns: { disabled: true, drafts: true },
  });
  if (usual?.disabled === true) return null;
  const own =
    templateId === null
      ? undefined
      : yield* read.query.mailTemplates.findFirst({ where: { id: templateId }, columns: { drafts: true } });
  const { settings } = yield* Office;
  const catalogIn = yield* catalogsBeside(settings.language);
  return (language: Language) =>
    find(own?.drafts ?? {}, [language, settings.language])?.text ??
    inUse("ServiceWelcome", usual?.drafts ?? {}, catalogIn(language));
});

/** Sends such words to the administrator who tries a product, about the account that was made for it. */
export const sendWelcome = Effect.fn("Previews.sendWelcome")(function* (
  words: NonNullable<Effect.Success<ReturnType<typeof welcomeOf>>>,
  { domain, product, ...account }: TriedAccount,
) {
  const { settings } = yield* Office;
  const admin = yield* whoAsks;
  const { language } = admin;
  const { format, translate } = yield* wordingFor({ language, region: null, timeZone: null }, settings);
  const { rendition } = yield* madeUp({ purpose: "ServiceWelcome", language, draft: words(language) }, admin, {
    ...account,
    product: translate(product),
    domain: format.host(domain),
    // Nobody pays for it, and there is no service that has fields.
    serviceFields: {},
    renewsOn: "",
    price: "",
  });
  yield* sendTrial(yield* outgoing, { to: addressed(admin), language, rendition });
});

const entriesOf: Readonly<Record<string, ReadonlyArray<Variable>>> = lists;

/** What words can say, and what that is at the moment. */
export const known = Effect.fn("Previews.known")(function* (words: Omit<Attempt, "draft">) {
  const { settings } = yield* Office;
  const { format } = yield* wordingFor({ language: words.language, region: null, timeZone: null }, settings);
  const { facts } = yield* written({ ...words, draft: { subject: "", body: "" } }, yield* somebody(words));
  const texts = each(facts, textOf);
  const variables = variablesOf(words.purpose);
  const own = Array.contains(variables, "fields")
    ? yield* CustomFields.askedFields({ _tag: "Customers" }, "customer")
    : [];
  const all = byName(facts);
  const called = (name: string, label: Known["label"]): Known => ({ name, label, value: textOf(all[name] ?? "") });
  return [
    ...Array.map(
      Array.filter(variables, (variable) => !Array.contains(keyed, variable)),
      (name): Known => {
        const told = texts[name] ?? "";
        if (Predicate.isString(told)) return { name, label: null, value: told };
        // Of each entry of a list, what it is called comes first.
        const [title = ""] = entriesOf[name] ?? [];
        const entries = isList(told) ? Array.map(told, (entry) => entry[title] ?? "") : [];
        return { name, label: null, value: format.list(Array.filter(entries, String.isNonEmpty)) };
      },
    ),
    ...Array.map(
      Array.filter(Array.cartesian(countable, numbers), ([variable]) => Array.contains(variables, variable)),
      ([variable, number]) => called(`${number}.${variable}`, null),
    ),
    // Passwords are never in a mail.
    ...Array.map(
      Array.filter(own, ({ shape }) => shape._tag !== "Password"),
      ({ key, name }) => called(`fields.${key}`, name),
    ),
  ];
});
