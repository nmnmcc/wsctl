#!/usr/bin/env node
/**
 * The program `wsctl`: it serves the installation, and does what only whoever runs it may do. Here stands what can be
 * typed. What a command does and works with is loaded once it is called, as all of it together takes seconds, and nobody
 * should wait for that who asks for help or has made a mistake.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Array, Console, Effect, Layer } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

import { table } from "#cli/Answering";
import * as Ending from "#cli/Ending";
import { CalendarDate } from "#domain/CalendarDate";
import { DailyTask } from "#domain/DailyWork";
import { OwnLanguage } from "#domain/Language";
import { ModuleName } from "#domain/Modules";
import { notice } from "#domain/Notice";
import { Email } from "#domain/Text";
import { logs } from "#localization/catalogs/en/staff/logs";

import packageJson from "../package.json" with { type: "json" };

/** Does what a file says, which is loaded for that. */
const later = <File, A, E, R>(file: () => Promise<File>, does: (loaded: File) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.promise(file), does);

/** What a command works with, which is loaded for it. */
const equipped = <File, A, E, R>(file: () => Promise<File>, from: (loaded: File) => Layer.Layer<A, E, R>) =>
  Layer.unwrap(Effect.map(Effect.promise(file), from));

const updating = equipped(
  () => import("#cli/Equipping"),
  (file) => file.updating,
);
const acting = equipped(
  () => import("#cli/Equipping"),
  (file) => file.acting,
);
const working = equipped(
  () => import("#cli/Outside"),
  (file) => file.working,
);

const json = Flag.Boolean("json").pipe(Flag.withDescription("Answer in JSON, for programs"), Flag.withDefault(false));

const serve = Command.make("serve", {}, () =>
  later(
    () => import("#cli/Serving"),
    (file) => file.serve,
  ),
).pipe(Command.withDescription("Serve the installation, and do its work in the background"));

const migrate = Command.make(
  "migrate",
  {
    forgotten: Flag.String("forget").pipe(
      Flag.withDescription(
        "A plugin that is gone for good, or a module of one. What is kept of it is forgotten, such as the payment methods of customers. Can be given several times",
      ),
      Flag.atLeast(0),
    ),
  },
  (asked) =>
    later(
      () => import("#cli/Updating"),
      (file) => file.migrate(asked),
    ),
).pipe(
  Command.withDescription(
    "Bring the database up to date, with a backup before, as is needed before each new version of wsctl or of a plugin is served",
  ),
  Command.provide(updating),
);

const rollback = Command.make(
  "rollback",
  { yes: Flag.Boolean("yes").pipe(Flag.withDescription("Do not ask first"), Flag.withDefault(false)) },
  (asked) =>
    later(
      () => import("#cli/Updating"),
      (file) => file.rollback(asked),
    ),
).pipe(
  Command.withDescription("Go back to the version before the last update, with the data of the moment before it"),
  Command.provide(
    equipped(
      () => import("#cli/Equipping"),
      (file) => file.returning,
    ),
  ),
);

const restore = Command.make(
  "restore",
  {
    backup: Argument.String("backup").pipe(
      Argument.withDescription("The file of the backup, or - for one that is piped in"),
    ),
    key: Flag.File("key", { mustExist: true }).pipe(
      Flag.withDescription("The file with the private key of age, if the backup is sealed"),
      Flag.optional,
    ),
  },
  (asked) =>
    later(
      () => import("#cli/Restoring"),
      (file) => file.restore(asked),
    ),
).pipe(
  Command.withDescription("Bring back everything from a backup that wsctl made, into an empty database"),
  Command.provide(
    equipped(
      () => import("#cli/Equipping"),
      (file) => file.returning,
    ),
  ),
);

/** What is asked for if it is not given. */
const answerable = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const install = Command.make(
  "install",
  {
    company: answerable("company", "Name of the company"),
    language: Flag.Literals("language", OwnLanguage.literals).pipe(
      Flag.withDescription("Language of the company, for visitors whose language wsctl does not speak"),
      Flag.optional,
    ),
    zone: answerable("time-zone", "Time zone that decides when a day begins, such as Asia/Tokyo"),
    code: answerable("currency", "Currency of the company, as a code of ISO 4217 such as BRL"),
    person: answerable("name", "Name of the first administrator"),
    address: answerable("email", "Email address to sign in with"),
  },
  (given) =>
    later(
      () => import("#cli/Installing"),
      (file) => file.install(given),
    ),
).pipe(
  Command.withDescription(
    "Set up a new installation, with its first administrator. The password is that in WSCTL_ADMIN_PASSWORD, or is asked for",
  ),
  Command.provide(updating),
);

const doctor = Command.make("doctor", { json }, (asked) =>
  later(
    () => import("#cli/Examining"),
    (file) => file.doctor(asked),
  ),
).pipe(Command.withDescription("Find out what is missing or not well, and what to do about it"));

const status = Command.make("status", { json }, (asked) =>
  later(
    () => import("#cli/Examining"),
    (file) => file.status(asked),
  ),
).pipe(
  Command.withDescription("Tell which version runs, whether the tables are up to date, and what is not well"),
  Command.provide(
    equipped(
      () => import("#cli/Examining"),
      (file) => file.glancing,
    ),
  ),
);

/** Every task by its name, with what it does. */
const tasks = table(Array.map(DailyTask.literals, (task) => [`  ${task}`, logs.daily.tasks[task]]));

const work = Command.make(
  "work",
  {
    tasks: Argument.withSchema(Argument.String("task"), DailyTask.annotate({ expected: "the name of a task" })).pipe(
      Argument.withDescription("Which tasks to do. Without any, all of them are done, in this order"),
      Argument.variadic(),
    ),
    isDry: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Only tell what there is to do, and do nothing"),
      Flag.withDefault(false),
    ),
    json,
  },
  (asked) =>
    later(
      () => import("#cli/Working"),
      (file) => file.work(asked),
    ),
).pipe(
  Command.withDescription(
    `Do the daily work at once, all of it or some tasks, or tell what there is to do. The tasks:\n\n${tasks}`,
  ),
  Command.withShortDescription("Do the daily work at once, all of it or some tasks, or tell what there is to do"),
  Command.provide(working),
);

const existing = (name: string, description: string) =>
  Argument.Directory(name, { mustExist: true }).pipe(Argument.withDescription(description));

const created = Argument.String("folder").pipe(Argument.withDescription("A new folder for the files"));

/** What an import is made from, and how it tells what came of it. */
const taken = {
  folder: existing("folder", "The folder with the CSV files and the plan, import.json"),
  report: Flag.String("report").pipe(
    Flag.withDescription("Write what became of every record into this new folder, and what was rejected to go on from"),
    Flag.optional,
  ),
  json,
};

const day = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withSchema(CalendarDate), Flag.withDescription(description), Flag.optional);

const importing = Command.make("import").pipe(
  Command.withDescription("Import the customers of another system, with all that belongs to them"),
  Command.withSubcommands([
    Command.make("systems", {}, () =>
      later(
        () => import("#cli/Reading"),
        (file) => file.systems,
      ),
    ).pipe(Command.withDescription("Say which other systems can be read, and what each asks for")),
    Command.make(
      "from",
      {
        system: Argument.String("system").pipe(
          Argument.withDescription("The system that is there, by a name that `wsctl import systems` says"),
        ),
        folder: created,
        given: Flag.KeyValuePair("with").pipe(
          Flag.withDescription(
            "What it asks for, such as address=https://billing.example.com. Secrets stand in variables of the environment",
          ),
          Flag.withDefault({}),
        ),
      },
      (asked) =>
        later(
          () => import("#cli/Reading"),
          (file) => file.from(asked),
        ),
    ).pipe(
      Command.withDescription("Read everything from another system into such files, and change nothing there"),
      Command.provide(
        equipped(
          () => import("#cli/Reading"),
          (file) => file.web,
        ),
      ),
    ),
    Command.make("sample", { folder: created }, (asked) =>
      later(
        () => import("#cli/Folder"),
        (file) => file.sample(asked),
      ),
    ).pipe(Command.withDescription("Write files to go on from, with every column that they can have")),
    Command.make("try", taken, (asked) =>
      later(
        () => import("#cli/Importing"),
        (file) => file.tried(asked),
      ),
    ).pipe(
      Command.withDescription("Check the files as a whole and say what would come of each record, and change nothing"),
      Command.provide(working),
    ),
    Command.make(
      "run",
      {
        ...taken,
        isPartial: Flag.Boolean("leave-out").pipe(
          Flag.withDescription("Leave out what is rejected, with all that belongs to it, instead of importing nothing"),
          Flag.withDefault(false),
        ),
      },
      (asked) =>
        later(
          () => import("#cli/Importing"),
          (file) => file.run(asked),
        ),
    ).pipe(
      Command.withDescription("Import everything at once, or nothing if something is rejected"),
      Command.provide(working),
    ),
    Command.make(
      "compare",
      {
        first: existing("first", "The folder with everything as it was on the first day, and the plan, import.json"),
        later: existing("later", "The folder with the invoices as they were on the last day"),
        from: day("from", "The day on which the first folder was written, if its plan does not say so"),
        until: day("until", "The day on which the later folder was written, if its plan does not say so"),
        json,
      },
      (asked) =>
        later(
          () => import("#cli/Comparing"),
          (file) => file.compare(asked),
        ),
    ).pipe(
      Command.withDescription(
        "Let wsctl invoice the days between two readings of another system, and say where the two differ",
      ),
      Command.provide(working),
    ),
  ]),
);

const recover = Command.make(
  "recover",
  {
    email: Argument.String("email").pipe(
      Argument.withDescription("The email address with which the administrator signs in"),
      Argument.withSchema(Email),
    ),
  },
  (asked) =>
    later(
      () => import("#cli/Admitting"),
      (file) => file.recover(asked),
    ),
).pipe(
  Command.withDescription(
    "Let an administrator back in who has lost the password or the authenticator. Their two-step sign-in and passkeys are removed",
  ),
  Command.provide(acting),
);

const unlock = Command.make("unlock", {}, () =>
  later(
    () => import("#cli/Admitting"),
    (file) => file.unlock,
  ),
).pipe(
  Command.withDescription(
    "Let staff in from every network again, and without a sign-in service, if they cannot get in otherwise",
  ),
  Command.provide(acting),
);

const reseal = Command.make("reseal", { json }, (asked) =>
  later(
    () => import("#cli/Resealing"),
    (file) => file.reseal(asked),
  ),
).pipe(
  Command.withDescription("Seal all stored secrets with the first key in WSCTL_SECRET_KEY, so that the others can go"),
  Command.provide(
    equipped(
      () => import("#cli/Equipping"),
      (file) => file.resealing,
    ),
  ),
);

const receive = Command.make(
  "receive",
  {
    isRehearsed: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Say which ticket the message would be in, or why in none, and take nothing in"),
      Flag.withDefault(false),
    ),
  },
  (asked) =>
    later(
      () => import("#cli/Receiving"),
      (file) => file.receive(asked),
    ),
).pipe(Command.withDescription("Take in a message for the support departments, as mail servers hand one over"));

const kind = (name: string, description: string) =>
  Flag.Boolean(name).pipe(Flag.withDefault(false), Flag.withDescription(description));

const plugins = Command.make("plugins", {}, () =>
  later(
    () => import("#cli/Plugins"),
    (file) => file.report,
  ),
).pipe(
  Command.withDescription("Say of each plugin whether it loads, and why not. Settings → Plugins says which are on"),
  Command.withSubcommands([
    Command.make("install", {}, () =>
      later(
        () => import("#cli/Plugins"),
        (file) => file.install,
      ),
    ).pipe(Command.withDescription("Install the npm packages that WSCTL_PLUGINS names, without running their scripts")),
    Command.make(
      "new",
      {
        name: Argument.String("name").pipe(Argument.withSchema(ModuleName)),
        authority: kind("authority", "One that brings a tax authority"),
        connector: kind("connector", "One that tells another system, such as a CRM, of what happens"),
        gateway: kind("gateway", "One that brings a payment provider"),
        page: kind("page", "One that brings pages, a section, a command and a table, as the first guide makes it"),
        panel: kind("panel", "One that brings a panel or a hypervisor"),
        registrar: kind("registrar", "One that brings a registrar"),
      },
      (asked) =>
        later(
          () => import("#cli/Plugins"),
          (file) => file.make(asked),
        ),
    ).pipe(Command.withDescription("Write a plugin to go on from into a new folder, with a test that passes")),
    Command.make("commands", {}, () =>
      later(
        () => import("#cli/Plugins"),
        (file) => file.commands,
      ),
    ).pipe(
      Command.withDescription("Say which commands the plugins add, and what each of them asks for"),
      Command.provide(acting),
    ),
    Command.make(
      "run",
      {
        plugin: Argument.String("plugin").pipe(Argument.withSchema(ModuleName)),
        command: Argument.String("command").pipe(Argument.withSchema(ModuleName)),
        given: Flag.KeyValuePair("with").pipe(
          Flag.withDescription("What it asks for, such as days=30. Can be given several times"),
          Flag.withDefault({}),
        ),
      },
      (asked) =>
        later(
          () => import("#cli/Plugins"),
          (file) => file.run(asked),
        ),
    ).pipe(
      Command.withDescription("Run a command of a plugin, by the names that `wsctl plugins commands` says"),
      Command.provide(acting),
    ),
  ]),
);

const keygen = Command.make("keygen", {}, () =>
  SecureRandom.SecureRandom.use((random) => random.randomBytes(32)).pipe(
    Effect.flatMap((key) => Console.log(Base64.encode(key))),
  ),
).pipe(Command.withDescription("Make a key for WSCTL_SECRET_KEY"));

Command.make("wsctl").pipe(
  Command.withDescription(`${packageJson.description} ${notice}`),
  Command.withSubcommands([
    serve,
    migrate,
    rollback,
    restore,
    install,
    doctor,
    status,
    work,
    importing,
    recover,
    unlock,
    reseal,
    receive,
    plugins,
    keygen,
  ]),
  Command.provide(Ending.traces),
  Command.run({ version: packageJson.version }),
  Ending.plainly,
  Effect.provide(Layer.mergeAll(Ending.layer, NodeServices.layer, NodeCrypto.layer)),
  NodeRuntime.runMain,
);
