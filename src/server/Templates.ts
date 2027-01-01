/**
 * The templates of the mails. Those of wsctl have words that operators replace
 * in any language, and they can have others of their own.
 */
import { and, count, desc, eq, gte, inArray, isNull, max, notInArray, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Equal, Function, Option, pipe, Record, Schema, String, Struct } from "effect";

import { NotFound } from "#domain/Errors";
import type { TemplateId } from "#domain/Ids";
import { inOrder, type Language } from "#domain/Language";
import { type Draft, type Drafts, kinds, letsIn, type MessageName, type Topic } from "#domain/Message";
import { languagesOffered } from "#domain/Settings";
import { maxAttachments } from "#domain/Support";
import {
  actionOf,
  type Beginning,
  countedDays,
  type DeliveryInput,
  facts,
  type Lately,
  type OwnTemplateEdit,
  type OwnTemplateInput,
  type OwnTemplateView,
  type TemplateEntry,
  type TemplateKey,
  TemplateName,
  type TemplatesChange,
  type TemplateText,
  type TemplateVersion,
  type TemplateView,
  usualDelivery,
  variablesOf,
} from "#domain/Templates";
import { languagesOf } from "#domain/Translated";
import type { MailKind } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import type { StoredFile } from "./Attachments.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import { refuse } from "./Ledger.ts";
import { check, checkAll, inUse } from "./mail/Template.ts";
import { asked, audit, first, known, Office, officeWording } from "./Operation.ts";
import { catalogFor, catalogsBeside, languagesWritten } from "./Wording.ts";

const { admins, emailLogs, mailTemplates, templateFiles, templateVersions } = tables;

type Row = typeof mailTemplates.$inferSelect;
const unchanged: Pick<Row, "delivery" | "disabled" | "drafts"> = {
  delivery: usualDelivery,
  disabled: false,
  drafts: {},
};

const files = { columns: { id: true, name: true, size: true }, orderBy: { id: "asc" } } as const;

const unused: Lately = { sent: 0, lastAt: null };

/** How many mails went out lately, by what is said to tell them apart. */
const sentLately = Effect.fnUntraced(function* <Key extends typeof emailLogs.message | typeof emailLogs.templateId>(
  key: Key,
  which: SQL | undefined,
) {
  const { read } = yield* Database;
  const from = DateTime.subtract(yield* DateTime.now, { days: countedDays });
  const counted = yield* read
    .select({ key, sent: count(), lastAt: max(emailLogs.sentAt) })
    .from(emailLogs)
    .where(and(which, gte(emailLogs.sentAt, from)))
    .groupBy(key);
  return (wanted: MessageName | TemplateId): Lately =>
    Option.match(
      Array.findFirst(counted, (one) => one.key === wanted),
      { onNone: () => unused, onSome: Struct.pick(["sent", "lastAt"]) },
    );
});

/**
 * In which languages a mail lacks words of the operator, of those in which it is read: those that customers can choose,
 * or those of the administrators.
 */
const lacking = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const staff = yield* read
    .selectDistinct({ language: admins.language })
    .from(admins)
    .where(eq(admins.disabled, false));
  const languages = { customers: languagesOffered(settings), staff: Array.map(staff, Struct.get("language")) };
  return (kind: MailKind, written: ReadonlyArray<Language>) => {
    const readIn = kind === "staff" ? languages.staff : languages.customers;
    return Array.filter(inOrder(readIn), (one) => !Array.contains(written, one));
  };
});

/** What there is to say of messages in a list: which words wsctl has changed since, and how many mails went out. */
const entries = Effect.fnUntraced(function* (messages: ReadonlyArray<TemplateName>) {
  const { read } = yield* Database;
  const changed = yield* read
    .select()
    .from(mailTemplates)
    .where(inArray(mailTemplates.message, [...messages]));
  const looked = yield* read
    .selectDistinctOn(
      [templateVersions.templateId, templateVersions.language],
      Struct.pick(templateVersions, ["templateId", "language", "original"]),
    )
    .from(templateVersions)
    .where(
      inArray(
        templateVersions.templateId,
        Array.map(changed, ({ id }) => id),
      ),
    )
    .orderBy(templateVersions.templateId, templateVersions.language, desc(templateVersions.id));
  // What a template of the operator said in its place counts there.
  const lately = yield* sentLately(
    emailLogs.message,
    and(inArray(emailLogs.message, [...messages]), isNull(emailLogs.templateId)),
  );
  const lacks = yield* lacking;
  const { settings } = yield* Office;
  const catalogIn = yield* catalogsBeside(settings.language);
  return Array.map(messages, (message): TemplateEntry => {
    const template = Array.findFirst(changed, (one) => one.message === message);
    const { disabled, drafts } = Option.getOrElse(template, () => unchanged);
    const replaced = languagesOf(drafts);
    const isBehind = (language: Language) =>
      Array.some(
        looked,
        ({ original, ...one }) =>
          one.language === language &&
          Option.exists(template, ({ id }) => id === one.templateId) &&
          original !== null &&
          !Equal.equals(original, catalogIn(language).messages.mail.draft[message]),
      );
    return {
      message,
      kind: kinds[message],
      replaced,
      behind: Array.filter(replaced, isBehind),
      missing: Array.isReadonlyArrayEmpty(replaced) ? [] : lacks(kinds[message], replaced),
      disabled,
      lately: lately(message),
    };
  });
});

/** The messages of wsctl. */
export const list = entries(TemplateName.literals);

/** The words of a message as they are used now, in every language. */
export const view = Effect.fn("Templates.view")(function* (message: TemplateName) {
  const { read } = yield* Database;
  const changed = yield* read.query.mailTemplates.findFirst({ where: { message }, with: { files } });
  const { delivery, drafts } = changed ?? unchanged;
  const action = actionOf(message);
  const { settings } = yield* Office;
  const catalogIn = yield* catalogsBeside(settings.language);
  return {
    ...(yield* known(first(entries([message])))),
    variables: variablesOf(message),
    texts: pipe(
      yield* languagesWritten(settings),
      Array.map(catalogIn),
      Array.map((spoken): TemplateText => ({
        language: spoken.language,
        draft: inUse(message, drafts, spoken),
        original: spoken.messages.mail.draft[message],
        button: Option.match(action, { onNone: () => null, onSome: (one) => spoken.messages.mail.action[one] }),
      })),
    ),
    delivery,
    files: changed?.files ?? [],
  } satisfies TemplateView;
});

/**
 * The messages of wsctl whose words can begin a mail about a topic: they say
 * nothing that the topic lacks, are not for staff, and let nobody in.
 */
export const beginnings = Effect.fn("Templates.beginnings")(function* (topic: Topic) {
  const variables = variablesOf(topic);
  const fitting = Array.filter(
    TemplateName.literals,
    (name) =>
      kinds[name] !== "staff" &&
      !letsIn(name) &&
      Array.every(facts[name], (variable) => Array.contains(variables, variable)),
  );
  return yield* Effect.forEach(fitting, (name) =>
    Effect.map(view(name), ({ message, texts }): Beginning => ({
      message,
      drafts: Record.fromEntries(Array.map(texts, ({ draft, language }) => [language, draft] as const)),
    })),
  );
});

const titleOf = (message: TemplateName) => Effect.map(officeWording, ({ messages }) => messages.mail.title[message]);

const auditTemplate = (name: string) => audit({ _tag: "RecordSaved", record: "template", name });

/**
 * Keeps the words of a template from now on, in the languages in which they are others than before. Those of a message
 * are kept as well if wsctl says something else than when somebody last looked at them, as somebody has just done so.
 */
const keepVersions = Effect.fnUntraced(function* (
  templateId: TemplateId,
  drafts: Drafts,
  originalIn: (language: Language) => Draft | null,
) {
  const writer = yield* Writer;
  const adminId = yield* actingAdmin;
  yield* Effect.forEach(
    languagesOf(drafts),
    Effect.fnUntraced(function* (language) {
      const draft = drafts[language];
      const original = originalIn(language);
      const last = yield* writer.query.templateVersions.findFirst({
        where: { templateId, language },
        columns: { draft: true, original: true },
        orderBy: { id: "desc" },
      });
      if (draft === undefined || Equal.equals(last, { draft, original })) return;
      yield* writer.insert(templateVersions).values({ templateId, language, draft, original, adminId });
    }),
    { discard: true },
  );
});

/** Replaces the words of a message in one language. */
export const save = Effect.fn("Templates.save")(function* (message: TemplateName, language: Language, draft: Draft) {
  const writer = yield* Writer;
  const { settings } = yield* Office;
  yield* check(draft, variablesOf(message));
  const { id } = yield* known(
    first(
      writer
        .insert(mailTemplates)
        .values({ message, drafts: { [language]: draft } })
        .onConflictDoUpdate({
          target: mailTemplates.message,
          set: { drafts: sql`${mailTemplates.drafts} || excluded.drafts` },
        })
        .returning({ id: mailTemplates.id }),
    ),
  );
  const { messages } = yield* catalogFor(language, settings.language);
  yield* keepVersions(id, { [language]: draft }, () => messages.mail.draft[message]);
  yield* auditTemplate(yield* titleOf(message));
});

/** Goes back to the words of wsctl. */
export const reset = Effect.fn("Templates.reset")(function* (message: TemplateName, language: Language) {
  const writer = yield* Writer;
  yield* writer
    .update(mailTemplates)
    .set({ drafts: sql`${mailTemplates.drafts} - ${language}::text` })
    .where(eq(mailTemplates.message, message));
  yield* auditTemplate(yield* titleOf(message));
});

/** Has a message sent, or not any more. */
const mark = Effect.fn("Templates.mark")(function* (message: TemplateName, disabled: boolean) {
  const writer = yield* Writer;
  yield* writer
    .insert(mailTemplates)
    .values({ message, disabled })
    .onConflictDoUpdate({ target: mailTemplates.message, set: { disabled } });
  yield* auditTemplate(yield* titleOf(message));
});

/** Has messages sent or not, or say again in every language what wsctl says. */
export const change = Effect.fn("Templates.change")(function* ({ change: wanted, messages }: TemplatesChange) {
  const writer = yield* Writer;
  if (wanted !== "restore") {
    yield* Effect.forEach(messages, (message) => mark(message, wanted === "off"), { discard: true });
    return;
  }
  const isChanged = and(inArray(mailTemplates.message, [...messages]), sql`${mailTemplates.drafts} <> '{}'`);
  const restored = yield* writer
    .update(mailTemplates)
    .set({ drafts: {} })
    .where(isChanged)
    .returning({ message: mailTemplates.message });
  yield* Effect.forEach(
    Array.flatMap(restored, ({ message }) => Array.fromNullishOr(message)),
    (message) => Effect.flatMap(titleOf(message), auditTemplate),
    { discard: true },
  );
});

/** A template of the operator's own. */
const ownRecord = Effect.fnUntraced(function* (id: TemplateId) {
  const { read } = yield* Database;
  const { name, topic } = yield* asked(read.query.mailTemplates.findFirst({ where: { id } }));
  if (name === null || topic === null) return yield* new NotFound();
  return { id, name, topic };
});

const isMessage = Schema.is(TemplateName);

/** The record of a template, and what it is called. That of a message is only there once something about it is changed. */
const recordOf = Effect.fnUntraced(function* (template: TemplateKey) {
  if (!isMessage(template)) return yield* ownRecord(template);
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(mailTemplates)
        .values({ message: template })
        .onConflictDoUpdate({ target: mailTemplates.message, set: { message: template } })
        .returning({ id: mailTemplates.id }),
    ),
  );
  return { id, name: yield* titleOf(template) };
});

/** Decides who sends the mails of a template, who gets them besides, and which files go along. */
export const deliver = Effect.fn("Templates.deliver")(function* (
  template: TemplateKey,
  { files: kept, ...delivery }: DeliveryInput,
  added: ReadonlyArray<StoredFile>,
) {
  const writer = yield* Writer;
  const { id, name } = yield* recordOf(template);
  yield* writer.update(mailTemplates).set({ delivery }).where(eq(mailTemplates.id, id));
  yield* writer
    .delete(templateFiles)
    .where(and(eq(templateFiles.templateId, id), notInArray(templateFiles.id, [...kept])));
  if (Array.isReadonlyArrayNonEmpty(added)) {
    yield* writer.insert(templateFiles).values(Array.map(added, (file) => ({ ...file, templateId: id })));
  }
  const all = yield* writer.$count(templateFiles, eq(templateFiles.templateId, id));
  if (all > maxAttachments) return yield* refuse("attachments_too_many");
  return yield* auditTemplate(name);
});

/** The templates that say something, in any language. */
export const saying = Effect.fn("Templates.saying")(function* (text: string) {
  const { read } = yield* Database;
  const kept = yield* read.query.mailTemplates.findMany({ columns: { id: true, message: true, drafts: true } });
  const wanted = String.toLowerCase(text);
  const { settings } = yield* Office;
  const catalogIn = yield* catalogsBeside(settings.language);
  const written = yield* languagesWritten(settings);
  const isSaid = (draftIn: (language: Language) => Draft | undefined) =>
    Array.some(written, (language) => {
      const { body = "", subject = "" } = draftIn(language) ?? {};
      return String.includes(wanted)(String.toLowerCase(`${subject}\n${body}`));
    });
  const messages = Array.filter(TemplateName.literals, (name) => {
    const { drafts } = Array.findFirst(kept, ({ message }) => message === name).pipe(Option.getOrElse(() => unchanged));
    return isSaid((language) => inUse(name, drafts, catalogIn(language)));
  });
  const ownOnes = Array.filter(
    kept,
    ({ drafts, message }) => message === null && isSaid((language) => drafts[language]),
  );
  return [...messages, ...Array.map(ownOnes, ({ id }): TemplateKey => id)];
});

/** How many of the versions of a template are shown. */
const shownVersions = 100;

/** What a template has said in each language, the newest first. */
export const versions = Effect.fn("Templates.versions")(function* (template: TemplateKey) {
  const { read } = yield* Database;
  const isMeant = isMessage(template) ? { message: template } : { id: template };
  const found = yield* read.query.mailTemplates.findFirst({ where: isMeant, columns: { id: true } });
  if (found === undefined) return isMessage(template) ? [] : yield* new NotFound();
  const kept = yield* read.query.templateVersions.findMany({
    where: { templateId: found.id },
    columns: { id: true, language: true, draft: true, createdAt: true },
    with: { admin: { columns: { name: true } } },
    orderBy: { id: "desc" },
    limit: shownVersions,
  });
  return Array.map(kept, ({ admin, ...version }): TemplateVersion => ({ ...version, admin: admin?.name ?? null }));
});

/** The products that use a template of the operator's own. */
const used = { columns: { id: true, name: true }, orderBy: { position: "asc" } } as const;

const owned = Effect.fnUntraced(function* (wanted: { readonly id?: TemplateId; readonly topic?: Topic | undefined }) {
  const { read } = yield* Database;
  const found = yield* read.query.mailTemplates.findMany({
    where: { id: given(wanted.id), name: { isNotNull: true }, topic: given(wanted.topic) },
    with: { files, welcomes: used, farewells: used },
    orderBy: { name: "asc" },
  });
  const ids = Array.map(found, ({ id }) => id);
  const lately = yield* sentLately(emailLogs.templateId, inArray(emailLogs.templateId, ids));
  const lacks = yield* lacking;
  return Array.flatMap(
    found,
    ({ delivery, drafts, farewells, files: along, id, name, topic, welcomes }): ReadonlyArray<OwnTemplateView> =>
      name === null || topic === null
        ? []
        : [
            {
              id,
              name,
              topic,
              drafts,
              delivery,
              files: along,
              lately: lately(id),
              missing: lacks(kinds[topic], Struct.keys(drafts)),
              products: [
                ...Array.map(welcomes, (product) => ({ ...product, use: "welcome" as const })),
                ...Array.map(farewells, (product) => ({ ...product, use: "farewell" as const })),
              ],
            },
          ],
  );
});

/** The templates of the operator's own, or only those about one topic. */
export const own = Effect.fn("Templates.own")((topic?: Topic) => owned({ topic }));

export const viewOwn = Effect.fn("Templates.viewOwn")((id: TemplateId) => asked(first(owned({ id }))));

/** Whether some words need no more than what a message tells. */
const fits = (drafts: Drafts, message: TemplateName) => Effect.isSuccess(checkAll(drafts, variablesOf(message)));

/** The templates of the operator's own about a topic whose words a message can have in the place of its own. */
export const wordingFor = Effect.fn("Templates.wordingFor")(function* (topic: Topic, message: TemplateName) {
  const { read } = yield* Database;
  const found = yield* read.query.mailTemplates.findMany({ where: { topic }, orderBy: { name: "asc", id: "asc" } });
  return yield* Effect.filter(
    Array.flatMap(found, ({ drafts, id, name }) => (name === null ? [] : [{ id, name, drafts }])),
    ({ drafts }) => fits(drafts, message),
  );
});

/** Makes sure that a template whose words a message shall have is there and is fit for it, if one was chosen. */
export const checkWording = Effect.fn("Templates.checkWording")(function* (
  chosen: TemplateId | null,
  topic: Topic,
  message: TemplateName,
) {
  const isThere = chosen === null || Array.some(yield* wordingFor(topic, message), ({ id }) => id === chosen);
  return isThere ? undefined : yield* new NotFound();
});

/** Makes sure that a template of the operator's own is about a topic. */
export const ownTemplate = Effect.fn("Templates.ownTemplate")(function* (id: TemplateId, topic: Topic) {
  const found = yield* ownRecord(id);
  yield* found.topic === topic ? Effect.void : new NotFound();
});

export const add = Effect.fn("Templates.add")(function* (input: OwnTemplateInput) {
  const writer = yield* Writer;
  yield* checkAll(input.drafts, variablesOf(input.topic));
  const { id } = yield* known(first(writer.insert(mailTemplates).values(input).returning({ id: mailTemplates.id })));
  yield* keepVersions(id, input.drafts, Function.constNull);
  yield* auditTemplate(input.name);
  return id;
});

export const edit = Effect.fn("Templates.edit")(function* (id: TemplateId, input: OwnTemplateEdit) {
  const writer = yield* Writer;
  const { topic } = yield* ownRecord(id);
  yield* checkAll(input.drafts, variablesOf(topic));
  yield* writer.update(mailTemplates).set(input).where(eq(mailTemplates.id, id));
  yield* keepVersions(id, input.drafts, Function.constNull);
  yield* auditTemplate(input.name);
});

/** Removes a template with which no product welcomes anybody. */
export const remove = Effect.fn("Templates.remove")(function* (id: TemplateId) {
  const writer = yield* Writer;
  const { name } = yield* ownRecord(id);
  yield* writer.delete(mailTemplates).where(eq(mailTemplates.id, id));
  yield* audit({ _tag: "RecordDeleted", record: "template", name });
});
