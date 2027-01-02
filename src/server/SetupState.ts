/** What is set up besides the rules of the operator, counted for the first page of the settings. */
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Array, Effect, Order, Predicate, Record, Struct } from "effect";

import { grants } from "#domain/Permission";
import { publishableIn } from "#domain/SettingsVersions";
import type { SetupState } from "#domain/SetupState";
import { languagesOf } from "#domain/Translated";

import * as Captcha from "./Captcha.ts";
import * as Connections from "./Connections.ts";
import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as MailDomains from "./MailDomains.ts";
import * as MailSending from "./MailSending.ts";
import * as Modules from "./Modules.ts";
import * as Numbers from "./Numbers.ts";
import { Office } from "./Operation.ts";
import * as Plugins from "./Plugins.ts";
import * as ReplyTimes from "./ReplyTimes.ts";
import * as Settings from "./Settings.ts";
import * as SiteClosings from "./SiteClosings.ts";
import { self } from "./Staff.ts";
import * as Stores from "./stores/Stores.ts";
import * as Ways from "./Ways.ts";

const { hooks, mailAccounts, mailTemplates } = tables;

const waiting = Effect.gen(function* () {
  const { permissions } = yield* self;
  const draft = yield* Settings.drafted;
  return {
    drafts: draft.changes.length,
    publishable: publishableIn(draft, (needed) => grants(permissions, needed)).length,
  };
});

/** Those of the staff and their keys, for whoever may see them. */
const staff = Effect.gen(function* () {
  const { permissions } = yield* self;
  if (!grants(permissions, "admins")) return null;
  const { read } = yield* Database;
  return yield* Effect.all({
    admins: read.$count(tables.admins, eq(tables.admins.disabled, false)),
    roles: read.$count(tables.roles),
    keys: read.$count(tables.apiKeys, isNotNull(tables.apiKeys.adminId)),
  });
});

export const view = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const services = yield* read.query.identityProviders.findMany({
    where: { enabled: true },
    columns: { name: true },
    orderBy: { name: "asc" },
  });
  const applications = yield* read.query.applications.findMany({ columns: { name: true }, orderBy: { name: "asc" } });
  const isChanged = and(isNotNull(mailTemplates.message), ne(mailTemplates.drafts, sql`'{}'::jsonb`));
  return {
    ...(yield* Modules.inUse),
    ...(yield* waiting),
    ...(yield* Effect.all(
      {
        hooks: read.$count(hooks, eq(hooks.enabled, true)),
        customFields: read.$count(tables.fields),
        taxRules: read.$count(tables.taxRules),
        projectStatuses: read.$count(tables.projectStatuses),
        taskLists: read.$count(tables.taskLists),
        projects: read.$count(
          tables.projects,
          inArray(
            tables.projects.status,
            read
              .select({ id: tables.projectStatuses.id })
              .from(tables.projectStatuses)
              .where(ne(tables.projectStatuses.meaning, "done")),
          ),
        ),
        blocks: read.$count(tables.blocks),
        departments: read.$count(tables.departments),
        ticketStatuses: read.$count(tables.ticketStatuses),
        ticketRules: read.$count(tables.ticketRules),
        mailFilters: read.$count(tables.mailFilters),
        imports: read.$count(tables.imports),
      },
      { concurrency: 3 },
    )),
    pages: SiteClosings.stateOf(yield* SiteClosings.standing),
    mailboxes: yield* Effect.all({
      read: read.$count(mailAccounts, isNotNull(mailAccounts.departmentId)),
      sending: Effect.map(MailSending.sending, ({ _tag }) => (_tag === "Environment" ? 0 : 1)),
    }),
    templates: yield* Effect.all({
      changed: read.$count(mailTemplates, isChanged),
      own: read.$count(mailTemplates, isNull(mailTemplates.message)),
    }),
    version: yield* Settings.newest,
    sendsMails: settings.sendMails,
    mailDomains: yield* MailDomains.names,
    replyTargets: yield* Effect.map(ReplyTimes.rules, ({ targets }) =>
      Array.sort(Array.dedupe(Array.filter(Record.values(targets), Predicate.isNotNull)), Order.Number),
    ),
    signIns: Array.map([...services, ...applications], Struct.get("name")),
    ...(yield* Connections.tally),
    ways: Array.map(yield* Ways.inUse, ({ way }) => way.gateway),
    ownWords: Array.flatMap(languagesOf(settings.ownWords), (language) =>
      Record.keys(settings.ownWords[language] ?? {}),
    ).length,
    numbers: Array.map(yield* Numbers.list(), Struct.get("written")),
    currencies: Array.map(yield* Currencies.list, Struct.get("code")),
    captcha: yield* Effect.map(Captcha.view, ({ places, service }) => ({
      isAsked: Array.isReadonlyArrayNonEmpty(places),
      service,
    })),
    plugins: yield* Plugins.counted,
    files: (yield* Stores.total).files,
    staff: yield* staff,
  } satisfies SetupState;
}).pipe(Effect.withSpan("SetupState.view"));
