/** What customers do with the programs of their websites and what these need, without going to the panel that keeps it. */
import { Array, Effect, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import type {
  FtpAccounts,
  NewDatabase,
  NewFtpAccount,
  NewSiteTask,
  NewWordPress,
  SiteDatabases,
  SiteTasks,
  SiteTool,
  WordPressSites,
} from "#domain/SiteTools";

import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { logged } from "./Modules.ts";
import type { Panel } from "./modules/Panel.ts";
import { auditAccount, operation, withAccount } from "./Operation.ts";
import { about, type Errand, heldOf, running, type Subject } from "./Provisioning.ts";
import * as Services from "./Services.ts";

/** One of the tools of a service that runs, if its panel has it. */
const toolOf = Effect.fnUntraced(function* <T extends SiteTool>(subject: Subject, errand: Errand, tool: T) {
  const { module, panel, serverId, service } = yield* running(subject, errand);
  const { domain } = service;
  const found: NonNullable<Panel["tools"]>[T] | undefined = panel.tools?.[tool];
  if (found === undefined || domain === null) return yield* refuse("module_unavailable");
  const held = { ...heldOf(service), domain };
  const concern = about(subject.customerId, subject.id, serverId);
  return {
    held,
    keeping: (action: string, request = held.username) => logged(module, action, request, concern),
    service,
    tool: found,
  };
});

type Kept = {
  readonly _tag: Extract<Activity["_tag"], `SiteThing${string}`>;
  readonly tool: SiteTool;
  readonly name: string;
};

/** Writes into the log of the account what was done. */
const note = ({ customerId }: Subject, service: Services.Service, kept: Kept) =>
  operation(
    withAccount(customerId)(
      Effect.flatMap(Services.reference(service), (reference) => auditAccount({ ...kept, ...reference })),
    ),
  );

const often: Limits.Limit = { limit: 30, window: "1 hour" };

/** One of the tools, of which something is to be changed now. */
const changing = <T extends SiteTool>(subject: Subject, tool: T) =>
  Effect.tap(toolOf(subject, "change", tool), () => Limits.allow(["site tool", subject.id], often));

const requireThere = <A>(all: ReadonlyArray<A>, is: (one: A) => boolean) =>
  Effect.fromOption(Array.findFirst(all, is), () => new NotFound());

/** Each WordPress of a website. */
export const wordPress = Effect.fn("SiteTools.wordPress")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "wordpress");
  const sites = yield* tool.all(held).pipe(keeping("wordpress"));
  return { sites, signsIn: tool.signIn !== undefined, updates: tool.update !== undefined } satisfies WordPressSites;
});

/** Has the panel install a WordPress. */
export const installWordPress = Effect.fn("SiteTools.installWordPress")(function* (
  subject: Subject,
  wanted: NewWordPress,
) {
  const { held, keeping, service, tool } = yield* changing(subject, "wordpress");
  yield* tool.install(held, wanted).pipe(keeping("installWordPress", `/${wanted.folder}`));
  return yield* note(subject, service, {
    _tag: "SiteThingMade",
    tool: "wordpress",
    name: `${held.domain}/${wanted.folder}`,
  });
});

/** One that the panel lists for this very account. */
const oneWordPress = Effect.fnUntraced(function* (
  { held, keeping, tool }: Effect.Success<ReturnType<typeof toolOf<"wordpress">>>,
  id: string,
) {
  const sites = yield* tool.all(held).pipe(keeping("wordpress"));
  return yield* requireThere(sites, (site) => site.id === id);
});

/** A link that signs someone in to a WordPress as the one who looks after it. */
export const enterWordPress = Effect.fn("SiteTools.enterWordPress")(function* (subject: Subject, id: string) {
  const place = yield* changing(subject, "wordpress");
  const { signIn } = place.tool;
  if (signIn === undefined) return yield* refuse("module_unavailable");
  const { url } = yield* oneWordPress(place, id);
  const link = yield* signIn(place.held, id).pipe(place.keeping("enterWordPress", id));
  yield* note(subject, place.service, { _tag: "SiteThingEntered", tool: "wordpress", name: url.href });
  return link;
});

/** Brings the newest version of a WordPress. */
export const updateWordPress = Effect.fn("SiteTools.updateWordPress")(function* (subject: Subject, id: string) {
  const place = yield* changing(subject, "wordpress");
  const { update } = place.tool;
  if (update === undefined) return yield* refuse("module_unavailable");
  const { url } = yield* oneWordPress(place, id);
  yield* update(place.held, id).pipe(place.keeping("updateWordPress", id));
  return yield* note(subject, place.service, { _tag: "SiteThingChanged", tool: "wordpress", name: url.href });
});

/** The databases of a website. */
export const databases = Effect.fn("SiteTools.databases")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "databases");
  return (yield* tool.all(held).pipe(keeping("databases"))) satisfies SiteDatabases;
});

/** Makes a database with a user of its own. */
export const addDatabase = Effect.fn("SiteTools.addDatabase")(function* (subject: Subject, wanted: NewDatabase) {
  const { held, keeping, service, tool } = yield* changing(subject, "databases");
  yield* tool.add(held, wanted).pipe(keeping("addDatabase", wanted.name));
  return yield* note(subject, service, { _tag: "SiteThingMade", tool: "databases", name: wanted.name });
});

/** Deletes a database with all that is in it, and the users that get into no other one. */
export const removeDatabase = Effect.fn("SiteTools.removeDatabase")(function* (subject: Subject, name: string) {
  const { held, keeping, service, tool } = yield* changing(subject, "databases");
  const { databases: all } = yield* tool.all(held).pipe(keeping("databases"));
  const { users } = yield* requireThere(all, (one) => one.name === name);
  const elsewhere = Array.flatMap(all, (one) => (one.name === name ? [] : one.users));
  const own = Array.filter(users, (user) => !Array.contains(elsewhere, user));
  yield* tool.remove(held, name, own).pipe(keeping("removeDatabase", name));
  return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "databases", name });
});

/** Gives a user of databases another password. */
export const setDatabasePassword = Effect.fn("SiteTools.setDatabasePassword")(function* (
  subject: Subject,
  user: string,
  { password }: Pick<NewDatabase, "password">,
) {
  const { held, keeping, service, tool } = yield* changing(subject, "databases");
  const { databases: all } = yield* tool.all(held).pipe(keeping("databases"));
  yield* requireThere(Array.flatMap(all, Struct.get("users")), (one) => one === user);
  yield* tool.setPassword(held, user, password).pipe(keeping("setDatabasePassword", user));
  return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "databases", name: user });
});

/** Who gets to the files of a website by FTP. */
export const ftp = Effect.fn("SiteTools.ftp")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "ftp");
  return (yield* tool.all(held).pipe(keeping("ftp"))) satisfies FtpAccounts;
});

export const addFtp = Effect.fn("SiteTools.addFtp")(function* (subject: Subject, wanted: NewFtpAccount) {
  const { held, keeping, service, tool } = yield* changing(subject, "ftp");
  yield* tool.add(held, wanted).pipe(keeping("addFtp", wanted.name));
  return yield* note(subject, service, { _tag: "SiteThingMade", tool: "ftp", name: wanted.name });
});

/** Takes an account for FTP away, and leaves the files where they are. */
export const removeFtp = Effect.fn("SiteTools.removeFtp")(function* (subject: Subject, username: string) {
  const { held, keeping, service, tool } = yield* changing(subject, "ftp");
  const { accounts } = yield* tool.all(held).pipe(keeping("ftp"));
  yield* requireThere(accounts, (one) => one.username === username);
  yield* tool.remove(held, username).pipe(keeping("removeFtp", username));
  return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "ftp", name: username });
});

export const setFtpPassword = Effect.fn("SiteTools.setFtpPassword")(function* (
  subject: Subject,
  username: string,
  { password }: Pick<NewFtpAccount, "password">,
) {
  const { held, keeping, service, tool } = yield* changing(subject, "ftp");
  const { accounts } = yield* tool.all(held).pipe(keeping("ftp"));
  yield* requireThere(accounts, (one) => one.username === username);
  yield* tool.setPassword(held, username, password).pipe(keeping("setFtpPassword", username));
  return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "ftp", name: username });
});

/** With which PHP a website runs, and with which others it could. */
export const php = Effect.fn("SiteTools.php")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "php");
  return yield* tool.read(held).pipe(keeping("php"));
});

/** Has a website run with another PHP that its panel offers it. */
export const choosePhp = Effect.fn("SiteTools.choosePhp")(function* (subject: Subject, version: string) {
  const { held, keeping, service, tool } = yield* changing(subject, "php");
  const { versions } = yield* tool.read(held).pipe(keeping("php"));
  const { name } = yield* requireThere(versions, ({ id }) => id === version);
  yield* tool.choose(held, version).pipe(keeping("choosePhp", version));
  return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "php", name });
});

/** What the server does for a website again and again. */
export const tasks = Effect.fn("SiteTools.tasks")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "schedule");
  return { tasks: yield* tool.all(held).pipe(keeping("tasks")) } satisfies SiteTasks;
});

export const addTask = Effect.fn("SiteTools.addTask")(function* (subject: Subject, wanted: NewSiteTask) {
  const { held, keeping, service, tool } = yield* changing(subject, "schedule");
  // Commands can have passwords in them, so no log has one.
  yield* tool.add(held, wanted).pipe(keeping("addTask", wanted.schedule));
  return yield* note(subject, service, { _tag: "SiteThingMade", tool: "schedule", name: wanted.schedule });
});

export const removeTask = Effect.fn("SiteTools.removeTask")(function* (subject: Subject, id: string) {
  const { held, keeping, service, tool } = yield* changing(subject, "schedule");
  const all = yield* tool.all(held).pipe(keeping("tasks"));
  const { schedule } = yield* requireThere(all, (one) => one.id === id);
  yield* tool.remove(held, id).pipe(keeping("removeTask", id));
  return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "schedule", name: schedule });
});
