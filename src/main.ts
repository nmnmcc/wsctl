#!/usr/bin/env node
/** The program `wsctl`: it serves the installation, and does what only whoever runs it may do. */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeDns from "@effect/platform-node/NodeDns";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  Array,
  Config,
  Console,
  Effect,
  Layer,
  Logger,
  Option,
  Path,
  Record,
  Redacted,
  Schema,
  Stdio,
  String,
  Struct,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

import * as Asking from "#cli/Asking";
import { compare } from "#cli/Comparing";
import * as Ending from "#cli/Ending";
import { doctor, status } from "#cli/Examining";
import * as Importing from "#cli/Importing";
import * as PluginReport from "#cli/Plugins";
import { reseal } from "#cli/Resealing";
import { migrate, rollback } from "#cli/Updating";
import { work } from "#cli/Working";
import { Installation } from "#domain/Installation";
import { endonymOf, OwnLanguage } from "#domain/Language";
import { ModuleName } from "#domain/Modules";
import { notice } from "#domain/Notice";
import { NewPassword } from "#domain/Password";
import { expects } from "#domain/Problem";
import { addressIn } from "#domain/Site";
import { CurrencyCode, Email, Line, ZoneName } from "#domain/Text";
import { calledToday } from "#domain/Zones";
import { Actor, system } from "#server/Actor";
import * as Credentials from "#server/Credentials";
import { Dumper } from "#server/database/Dumper";
import * as Postgres from "#server/database/Postgres";
import * as Thread from "#server/documents/Thread";
import * as Ground from "#server/Ground";
import * as Pages from "#server/http/Pages";
import * as Server from "#server/http/Server";
import * as Identities from "#server/Identities";
import * as Inbound from "#server/Inbound";
import * as Installations from "#server/Installations";
import * as Correspondence from "#server/mail/Correspondence";
import * as Imap from "#server/mail/Imap";
import * as Smtp from "#server/mail/Smtp";
import * as Migrations from "#server/Migrations";
import * as Antivirus from "#server/modules/Antivirus";
import * as Drivers from "#server/modules/Drivers";
import * as Internet from "#server/modules/Internet";
import * as Undici from "#server/modules/Undici";
import * as Wiring from "#server/modules/Wiring";
import * as Observability from "#server/Observability";
import { operation } from "#server/Operation";
import * as Outages from "#server/Outages";
import { everyCurrency } from "#server/Places";
import { PluginReleases } from "#server/PluginReleases";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import * as Scaffold from "#server/plugins/Scaffold";
import * as Program from "#server/Program";
import { Releases } from "#server/Releases";
import * as Requirements from "#server/Requirements";
import * as SealedSecrets from "#server/SealedSecrets";
import { Leaks } from "#server/security/Leaks";
import { OpenId } from "#server/security/OpenId";
import { Passwords } from "#server/security/Passwords";
import { Reach } from "#server/security/Reach";
import * as Settings from "#server/Settings";
import { Site } from "#server/Site";
import * as Ssh from "#server/stores/Ssh";
import { Storage } from "#server/stores/Storage";
import * as Tries from "#server/Tries";
import * as Versions from "#server/Versions";

import packageJson from "../package.json" with { type: "json" };

/** The ways to other systems, each of which looks at where it leads. */
const outward = Layer.mergeAll(Undici.layer, Wiring.layer, Layer.provide(Correspondence.layer, NodeDns.layer)).pipe(
  Layer.provideMerge(Layer.provide(Reach.layer, NodeDns.layer)),
);

/** What every command works with that touches the installation. Files may lie in stores elsewhere. */
const core = Program.core.pipe(
  Layer.provideMerge(Installed.layer),
  Layer.provideMerge(
    Layer.mergeAll(
      Passwords.layer,
      Leaks.layer,
      OpenId.layer,
      Storage.layer,
      Antivirus.layer,
      Ssh.layer,
      Dumper.layer,
      Postgres.layer,
      Tries.layer,
    ),
  ),
  Layer.provideMerge(outward),
  Layer.provideMerge(Postgres.layerClient),
);

/** What every command works with that may store something which has to be read again, by itself or by whoever serves. */
const storing = Layer.provideMerge(Layer.effectDiscard(Requirements.sealing), core);

/** What only the server does: it speaks to other systems, prints documents, and fetches and sends mails. */
const outside = Layer.mergeAll(Program.mails, Drivers.layer, Ground.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Imap.layer,
      Smtp.outgoing,
      Thread.layer,
      Layer.provideMerge(Internet.layer, NodeDns.layer),
      Releases.layer,
      PluginReleases.layer,
    ),
  ),
  Layer.provideMerge(storing),
);

const serve = Command.make("serve", {}, () =>
  Layer.mergeAll(Server.layer, Program.background, Postgres.returning).pipe(
    Layer.provideMerge(outside),
    // Before anything connects.
    Layer.provideMerge(Layer.provide(Pages.loaded, Site.layer)),
    // Nobody can have the same happen again to see where it was, as with the other commands.
    Layer.tapCause((cause) => (Ending.isMistake(cause) ? Effect.logError("wsctl ends", cause) : Effect.void)),
    (all) => Requirements.after([], all),
    Layer.provideMerge(Observability.layer),
    Layer.build,
    Effect.flatMap((running) =>
      Effect.provideContext(
        Effect.andThen(
          Effect.andThen(
            Effect.logInfo(notice),
            // Whoever serves goes on while the database is away, from the first moment on.
            Effect.forkScoped(
              Effect.andThen(Postgres.awaiting(SealedSecrets.told), Postgres.awaiting(Installations.invite)),
            ),
          ),
          Requirements.overtaken,
        ),
        running,
      ),
    ),
    Ending.inTime,
  ),
).pipe(Command.withDescription("Serve the installation, and do its work in the background"));

/** The answer is all that stands in the output, so that programs can read it. */
const atWork = Layer.merge(outside, Layer.succeed(Actor, system)).pipe(
  Layer.provideMerge(Layer.succeed(Logger.LogToStderr, true)),
);

/** Asks for what is not given as a flag, until it fits. */
const ownZone = calledToday(new Intl.DateTimeFormat().resolvedOptions().timeZone);

/** A company thinks in a currency that there is. */
const Currency = CurrencyCode.check(
  Schema.makeFilter((code) => Array.contains(everyCurrency, code), expects("currency")),
);

const install = Command.make(
  "install",
  {
    company: Asking.flag("company", "Name of the company"),
    language: Flag.Literals("language", OwnLanguage.literals).pipe(
      Flag.withDescription("Language of the company, for visitors whose language wsctl does not speak"),
      Flag.optional,
    ),
    zone: Asking.flag("time-zone", "Time zone that decides when a day begins, such as Asia/Tokyo"),
    code: Asking.flag("currency", "Currency of the company, as a code of ISO 4217 such as BRL"),
    person: Asking.flag("name", "Name of the first administrator"),
    address: Asking.flag("email", "Email address to sign in with"),
  },
  ({ address, code, company, language: spoken, person, zone }) =>
    Effect.gen(function* () {
      const isDone = "There is an administrator already.";
      // The database may have no tables yet.
      const { applied } = yield* Migrations.progress;
      if (applied > 0 && (yield* Installations.isSetUp)) return yield* Console.log(isDone);
      const secret = yield* Config.option(Config.Redacted("WSCTL_ADMIN_PASSWORD"));
      const asked = {
        "--company": company,
        "--language": spoken,
        "--time-zone": zone,
        "--currency": code,
        "--name": person,
        "--email": address,
        WSCTL_ADMIN_PASSWORD: secret,
      };
      yield* Asking.canAsk(Struct.keys(Record.filter<string, Option.Option<unknown>>(asked, Option.isNone)));
      const companyName = yield* Asking.answer(company, Line, { name: "company", message: "Name of the company" });
      const language = yield* Asking.choice(
        spoken,
        { name: "language", message: "Language of the company" },
        Array.map(OwnLanguage.literals, (value) => ({ title: endonymOf(value), value })),
      );
      const timeZone = yield* Asking.answer(zone, ZoneName, {
        name: "time-zone",
        message: "Time zone of the company",
        usual: ownZone,
      });
      const currency = yield* Asking.answer(code, Currency, {
        name: "currency",
        message: "Currency of the company (ISO 4217)",
        tidied: (text) => String.toUpperCase(String.trim(text)),
      });
      const name = yield* Asking.answer(person, Line, { name: "name", message: "Your name" });
      const email = yield* Asking.answer(address, Email, { name: "email", message: "Your email address" });
      const password = yield* Asking.secret(secret, NewPassword, {
        message: "Password",
        variable: "WSCTL_ADMIN_PASSWORD",
      });
      yield* Versions.upgrade([]);
      const administrator = { name, email, language, password };
      const isNew = Option.isSome(
        yield* Installations.install(
          Installation.make({ companyName, language, timeZone, currency, companyTaxId: "", administrator }),
        ),
      );
      const { url } = yield* Site;
      // What there is to do next is on the page after the sign-in.
      return yield* Console.log(
        isNew
          ? `Done. As soon as \`wsctl serve\` runs, sign in at ${addressIn({ url: url.href }, "/admin/first-steps")}`
          : isDone,
      );
    }),
).pipe(
  Command.withDescription(
    "Set up a new installation, with its first administrator. The password is that in WSCTL_ADMIN_PASSWORD, or is asked for",
  ),
  Command.provide(Requirements.after(Requirements.beforeMigration, core)),
);

const recover = Command.make(
  "recover",
  {
    email: Argument.String("email").pipe(
      Argument.withDescription("The email address with which the administrator signs in"),
      Argument.withSchema(Email),
    ),
  },
  ({ email }) =>
    operation(Credentials.recover(email)).pipe(
      Effect.flatMap(({ hadSecondSteps, link }) =>
        Console.log(
          Array.join(
            [
              `Choose a new password within an hour: ${Redacted.value(link)}`,
              ...(hadSecondSteps
                ? ["Two-step sign-in and all passkeys are removed. Set them up again after that."]
                : []),
            ],
            "\n",
          ),
        ),
      ),
      Effect.catchTags({
        NotFound: () =>
          Effect.fail(new Ending.Ended({ code: Ending.codes.refused, says: "No administrator has this address." })),
        Refused: (refused) =>
          Effect.fail(
            refused.rule === "admins_emergency_account"
              ? new Ending.Ended({
                  code: Ending.codes.refused,
                  says: "This is the last emergency account, and staff need a sign-in service. Lift that first with: wsctl unlock",
                })
              : refused,
          ),
      }),
    ),
).pipe(
  Command.withDescription(
    "Let an administrator back in who has lost the password or the authenticator. Their two-step sign-in and passkeys are removed",
  ),
  Command.provide(Requirements.after(Requirements.withoutPages, Layer.merge(storing, Layer.succeed(Actor, system)))),
);

const unlock = Command.make("unlock", {}, () =>
  operation(Effect.andThen(Settings.save({ staffNetworks: [] }), Identities.demandNone())).pipe(
    Effect.andThen(Console.log("Staff get in from every network again, and without a sign-in service.")),
  ),
).pipe(
  Command.withDescription(
    "Let staff in from every network again, and without a sign-in service, if they cannot get in otherwise",
  ),
  Command.provide(Requirements.after(Requirements.withoutPages, Layer.merge(storing, Layer.succeed(Actor, system)))),
);

const receive = Command.make("receive", {}, () =>
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- A mail server has to be told as well that this failed.
  Stdio.Stdio.use(({ stdin }) => Inbound.receive(stdin).pipe(Effect.provide(storing), Inbound.forMailServers)),
).pipe(Command.withDescription("Take in a message for the support departments, as mail servers hand one over"));

/** Says of each plugin whether it loads, and why not. With one that does not, wsctl would not start. */
const pluginsReport = Effect.gen(function* () {
  const found = Loader.found(yield* Installed.all);
  yield* Effect.forEach(PluginReport.reportOf(found), (line) => Console.log(line));
  return Array.some(found, ({ problems }) => Array.isReadonlyArrayNonEmpty(problems))
    ? yield* new Ending.Ended({ code: Ending.codes.configuration })
    : undefined;
});

const plugins = Command.make("plugins", {}, () => pluginsReport).pipe(
  Command.withDescription("Say of each plugin whether it loads, and why not"),
  Command.withSubcommands([
    Command.make("install", {}, () => Effect.andThen(Installed.install, pluginsReport)).pipe(
      Command.withDescription("Install the npm packages that WSCTL_PLUGINS names, without running their scripts"),
    ),
    Command.make(
      "new",
      {
        name: Argument.String("name").pipe(Argument.withSchema(ModuleName)),
        authority: Flag.Boolean("authority").pipe(
          Flag.withDefault(false),
          Flag.withDescription("One that brings a tax authority"),
        ),
        connector: Flag.Boolean("connector").pipe(
          Flag.withDefault(false),
          Flag.withDescription("One that tells another system, such as a CRM, of what happens"),
        ),
        gateway: Flag.Boolean("gateway").pipe(
          Flag.withDefault(false),
          Flag.withDescription("One that brings a payment provider"),
        ),
        panel: Flag.Boolean("panel").pipe(
          Flag.withDefault(false),
          Flag.withDescription("One that brings a panel or a hypervisor"),
        ),
        registrar: Flag.Boolean("registrar").pipe(
          Flag.withDefault(false),
          Flag.withDescription("One that brings a registrar"),
        ),
      },
      ({ name, ...brings }) =>
        Effect.gen(function* () {
          const [kind, ...others] = Array.filter(Scaffold.kinds, (one) => brings[one]);
          if (kind === undefined || Array.isReadonlyArrayNonEmpty(others)) {
            return yield* new Ending.Ended({
              code: Ending.codes.usage,
              says: "Say what it is to bring: one of --authority, --connector, --gateway, --panel and --registrar.",
            });
          }
          const taken = Array.flatMap(Loader.found(yield* Installed.all), (plugin) => [
            plugin.name,
            ...Array.map(plugin.modules, (module): string => module.name),
          ]);
          if (Array.contains(taken, name)) {
            return yield* new Ending.Ended({
              code: Ending.codes.refused,
              says: `The name ${name} is taken by a plugin that is here already. No two can have the same.`,
            });
          }
          const path = yield* Path.Path;
          const into = yield* Scaffold.make(name, kind, path.resolve(".")).pipe(
            Effect.catchReason("PlatformError", "AlreadyExists", () =>
              Effect.fail(
                new Ending.Ended({
                  code: Ending.codes.refused,
                  says: `There is something called ${name} here already.`,
                }),
              ),
            ),
          );
          return yield* Console.log(`${into} has a plugin to go on from. Run pnpm test there.`);
        }),
    ).pipe(Command.withDescription("Write a plugin to go on from into a new folder, with a test that passes")),
  ]),
);

const installed = Requirements.after(Requirements.withoutPages, atWork);

/** What a command needs that reads another system without an installation. It ends when that system does not answer. */
const web = Layer.merge(outward, Layer.succeed(Outages.GoesOn, false));

const importing = Command.make("import").pipe(
  Command.withDescription("Import the customers of another system, with all that belongs to them"),
  Command.withSubcommands([
    Importing.systems,
    Command.provide(Importing.from, web),
    Importing.sample,
    Command.provide(Importing.tried, installed),
    Command.provide(Importing.run, installed),
    Command.provide(compare, installed),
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
    Command.provide(migrate, Requirements.after(Requirements.beforeMigration, core)),
    Command.provide(rollback, Requirements.after(Requirements.withAnyTables, core)),
    install,
    doctor,
    status,
    Command.provide(work, installed),
    importing,
    recover,
    unlock,
    Command.provide(
      reseal,
      Requirements.after(Requirements.withAnyKey, Layer.merge(core, Layer.succeed(Actor, system))),
    ),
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
