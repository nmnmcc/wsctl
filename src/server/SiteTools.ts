/** What customers do with the programs of their websites and what these need, without going to the panel that keeps it. */
import { Array, Effect, Redacted, Struct } from "effect";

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
import { about, type Errand, heldOf, running, singly, type Subject } from "./Provisioning.ts";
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

type Place<T extends SiteTool> = Effect.Success<ReturnType<typeof toolOf<T>>>;

/** Changes something with one of the tools, as the only one who does something at the panel of the service then. */
const changing = <T extends SiteTool, A, E, R>(
  subject: Subject,
  tool: T,
  change: (place: Place<T>) => Effect.Effect<A, E, R>,
) =>
  toolOf(subject, "change", tool).pipe(
    Effect.tap(() => Limits.allow(["site tool", subject.id], often)),
    Effect.flatMap(change),
    singly(subject),
  );

const requireThere = <A>(all: ReadonlyArray<A>, is: (one: A) => boolean) =>
  Effect.fromOption(Array.findFirst(all, is), () => new NotFound());

/** Each WordPress of a website. */
export const wordPress = Effect.fn("SiteTools.wordPress")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "wordpress");
  const sites = yield* tool.all(held).pipe(keeping("wordpress"));
  return { sites, signsIn: tool.signIn !== undefined, updates: tool.update !== undefined } satisfies WordPressSites;
});

/** Has the panel install a WordPress. */
export const installWordPress = Effect.fn("SiteTools.installWordPress")((subject: Subject, wanted: NewWordPress) =>
  changing(
    subject,
    "wordpress",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      yield* tool.install(held, wanted).pipe(keeping("installWordPress", `/${wanted.folder}`));
      return yield* note(subject, service, {
        _tag: "SiteThingMade",
        tool: "wordpress",
        name: `${held.domain}/${wanted.folder}`,
      });
    }),
  ),
);

/** One that the panel lists for this very account. */
const oneWordPress = Effect.fnUntraced(function* ({ held, keeping, tool }: Place<"wordpress">, id: string) {
  const sites = yield* tool.all(held).pipe(keeping("wordpress"));
  return yield* requireThere(sites, (site) => site.id === id);
});

/** A link that signs someone in to a WordPress as the one who looks after it. */
export const enterWordPress = Effect.fn("SiteTools.enterWordPress")((subject: Subject, id: string) =>
  changing(
    subject,
    "wordpress",
    Effect.fnUntraced(function* (place) {
      const { signIn } = place.tool;
      if (signIn === undefined) return yield* refuse("module_unavailable");
      const { url } = yield* oneWordPress(place, id);
      const link = yield* signIn(place.held, id).pipe(place.keeping("enterWordPress", id));
      yield* note(subject, place.service, { _tag: "SiteThingEntered", tool: "wordpress", name: url.href });
      return link;
    }),
  ),
);

/** Brings the newest version of a WordPress. */
export const updateWordPress = Effect.fn("SiteTools.updateWordPress")((subject: Subject, id: string) =>
  changing(
    subject,
    "wordpress",
    Effect.fnUntraced(function* (place) {
      const { update } = place.tool;
      if (update === undefined) return yield* refuse("module_unavailable");
      const { url } = yield* oneWordPress(place, id);
      yield* update(place.held, id).pipe(place.keeping("updateWordPress", id));
      return yield* note(subject, place.service, { _tag: "SiteThingChanged", tool: "wordpress", name: url.href });
    }),
  ),
);

/** The databases of a website. */
export const databases = Effect.fn("SiteTools.databases")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "databases");
  return (yield* tool.all(held).pipe(keeping("databases"))) satisfies SiteDatabases;
});

/** Makes a database with a user of its own. */
export const addDatabase = Effect.fn("SiteTools.addDatabase")((subject: Subject, wanted: NewDatabase) =>
  changing(
    subject,
    "databases",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      yield* tool.add(held, wanted).pipe(keeping("addDatabase", wanted.name));
      return yield* note(subject, service, { _tag: "SiteThingMade", tool: "databases", name: wanted.name });
    }),
  ),
);

/** Deletes a database with all that is in it, and the users that get into no other one. */
export const removeDatabase = Effect.fn("SiteTools.removeDatabase")((subject: Subject, name: string) =>
  changing(
    subject,
    "databases",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      const { databases: all } = yield* tool.all(held).pipe(keeping("databases"));
      const { users } = yield* requireThere(all, (one) => one.name === name);
      const elsewhere = Array.flatMap(all, (one) => (one.name === name ? [] : one.users));
      const own = Array.filter(users, (user) => !Array.contains(elsewhere, user));
      yield* tool.remove(held, name, own).pipe(keeping("removeDatabase", name));
      return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "databases", name });
    }),
  ),
);

/** Gives a user of databases another password. */
export const setDatabasePassword = Effect.fn("SiteTools.setDatabasePassword")(
  (subject: Subject, user: string, { password }: Pick<NewDatabase, "password">) =>
    changing(
      subject,
      "databases",
      Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
        const { databases: all } = yield* tool.all(held).pipe(keeping("databases"));
        yield* requireThere(Array.flatMap(all, Struct.get("users")), (one) => one === user);
        yield* tool.setPassword(held, user, password).pipe(keeping("setDatabasePassword", user));
        return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "databases", name: user });
      }),
    ),
);

/** Who gets to the files of a website by FTP. */
export const ftp = Effect.fn("SiteTools.ftp")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "ftp");
  return (yield* tool.all(held).pipe(keeping("ftp"))) satisfies FtpAccounts;
});

export const addFtp = Effect.fn("SiteTools.addFtp")((subject: Subject, wanted: NewFtpAccount) =>
  changing(
    subject,
    "ftp",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      yield* tool.add(held, wanted).pipe(keeping("addFtp", wanted.name));
      return yield* note(subject, service, { _tag: "SiteThingMade", tool: "ftp", name: wanted.name });
    }),
  ),
);

/** Takes an account for FTP away, and leaves the files where they are. */
export const removeFtp = Effect.fn("SiteTools.removeFtp")((subject: Subject, username: string) =>
  changing(
    subject,
    "ftp",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      const { accounts } = yield* tool.all(held).pipe(keeping("ftp"));
      yield* requireThere(accounts, (one) => one.username === username);
      yield* tool.remove(held, username).pipe(keeping("removeFtp", username));
      return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "ftp", name: username });
    }),
  ),
);

export const setFtpPassword = Effect.fn("SiteTools.setFtpPassword")(
  (subject: Subject, username: string, { password }: Pick<NewFtpAccount, "password">) =>
    changing(
      subject,
      "ftp",
      Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
        const { accounts } = yield* tool.all(held).pipe(keeping("ftp"));
        yield* requireThere(accounts, (one) => one.username === username);
        yield* tool.setPassword(held, username, password).pipe(keeping("setFtpPassword", username));
        return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "ftp", name: username });
      }),
    ),
);

/** With which PHP a website runs, and with which others it could. */
export const php = Effect.fn("SiteTools.php")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "php");
  return yield* tool.read(held).pipe(keeping("php"));
});

/** Has a website run with another PHP that its panel offers it. */
export const choosePhp = Effect.fn("SiteTools.choosePhp")((subject: Subject, version: string) =>
  changing(
    subject,
    "php",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      const { versions } = yield* tool.read(held).pipe(keeping("php"));
      const { name } = yield* requireThere(versions, ({ id }) => id === version);
      yield* tool.choose(held, version).pipe(keeping("choosePhp", version));
      return yield* note(subject, service, { _tag: "SiteThingChanged", tool: "php", name });
    }),
  ),
);

/** What the server does for a website again and again. */
export const tasks = Effect.fn("SiteTools.tasks")(function* (subject: Subject) {
  const { held, keeping, tool } = yield* toolOf(subject, "look", "schedule");
  return { tasks: yield* tool.all(held).pipe(keeping("tasks")) } satisfies SiteTasks;
});

export const addTask = Effect.fn("SiteTools.addTask")((subject: Subject, wanted: NewSiteTask) =>
  changing(
    subject,
    "schedule",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      // Commands can have passwords in them, so no log has one, and no panel repeats one that it does not like.
      const { command, schedule } = wanted;
      yield* tool.add(held, { schedule, command: Redacted.make(command) }).pipe(keeping("addTask", schedule));
      return yield* note(subject, service, { _tag: "SiteThingMade", tool: "schedule", name: wanted.schedule });
    }),
  ),
);

export const removeTask = Effect.fn("SiteTools.removeTask")((subject: Subject, id: string) =>
  changing(
    subject,
    "schedule",
    Effect.fnUntraced(function* ({ held, keeping, service, tool }) {
      const all = yield* tool.all(held).pipe(keeping("tasks"));
      const { schedule } = yield* requireThere(all, (one) => one.id === id);
      yield* tool.remove(held, id).pipe(keeping("removeTask", id));
      return yield* note(subject, service, { _tag: "SiteThingRemoved", tool: "schedule", name: schedule });
    }),
  ),
);
