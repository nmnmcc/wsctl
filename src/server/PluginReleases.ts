/**
 * Whether newer versions of the plugins from npm are out, as its registry tells. It is asked once a day by each process
 * that serves, as for releases of wsctl: never while someone waits, only while the operator wants it, and only by the
 * names of the packages. Installing one is left to whoever runs the installation.
 */
import {
  Array,
  Context,
  DateTime,
  Duration,
  Effect,
  HashMap,
  Layer,
  Option,
  Ref,
  Result,
  Schedule,
  Schema,
  SemVer,
  Struct,
} from "effect";
import { HttpClientRequest } from "effect/http";

import * as Outgoing from "#domain/Outgoing";

import { exchange, Http, isSuccess, json } from "./modules/Http.ts";
import { unreachable } from "./modules/ModuleError.ts";
import { office } from "./Operation.ts";
import { Peers, unfit } from "./plugins/Fit.ts";
import { Plugins } from "./plugins/Loader.ts";

const Latest = Schema.Struct({ version: Schema.String, ...Peers.fields });

/** The packages that npm can be asked about. */
export const names = Effect.map(Plugins, (plugins) =>
  Array.dedupe(
    Array.map(
      Array.filter(plugins, ({ source }) => source === "npm"),
      Struct.get("origin"),
    ),
  ),
);

/** The version of a package that npm gives to whoever names none, unless there is no such package. */
export const asked = Effect.fn("PluginReleases.asked")(function* (name: string) {
  const { verifying } = yield* Http;
  const answer = yield* exchange(
    verifying,
    HttpClientRequest.get(new URL(`/${encodeURIComponent(name)}/latest`, Outgoing.plugins)).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeader("user-agent", "wsctl"),
    ),
  );
  if (answer.status === 404) return Option.none();
  if (!isSuccess(answer)) return yield* unreachable(`npm answered with status ${answer.status}.`);
  const latest = yield* json(Latest)(answer);
  return Option.some({ version: latest.version, isFit: Option.isNone(unfit(latest)) });
});

/** The newest version of a package, and whether it takes this version of wsctl. */
type Newer = Option.Option.Value<Effect.Success<ReturnType<typeof asked>>>;
type Newest = HashMap.HashMap<string, Newer>;

/** Asks for each package if the operator wants it, which is looked at each time. What could not be asked is left out. */
export const look = Effect.gen(function* () {
  const { settings } = yield* office;
  const found = yield* Effect.forEach(settings.askForPlugins ? yield* names : [], (name) =>
    Effect.matchEffect(asked(name), {
      onFailure: ({ detail }) => Effect.as(Effect.logWarning("npm could not tell of a plugin", { name, detail }), []),
      onSuccess: (latest) =>
        Effect.succeed(Array.map(Option.toArray(latest), (newer): readonly [string, Newer] => [name, newer])),
    }),
  );
  return HashMap.fromIterable(Array.flatten(found));
});

export class PluginReleases extends Context.Service<
  PluginReleases,
  {
    readonly newest: Effect.Effect<Newest>;
    /** When this process has asked last. */
    readonly askedAt: Effect.Effect<DateTime.Utc | null>;
  }
>()("wsctl/server/PluginReleases") {
  /** Looks at once and then every day. */
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const newest = yield* Ref.make<Newest>(HashMap.empty<string, Newer>());
      const askedAt = yield* Ref.make<DateTime.Utc | null>(null);
      yield* Effect.gen(function* () {
        const { settings } = yield* office;
        yield* Ref.set(newest, yield* look);
        if (settings.askForPlugins && (yield* names).length > 0) yield* Ref.set(askedAt, yield* DateTime.now);
      }).pipe(Effect.repeat(Schedule.spaced(Duration.days(1))), Effect.forkScoped);
      return { newest: Ref.get(newest), askedAt: Ref.get(askedAt) };
    }),
  );

  /** Where nothing outside is asked. */
  static readonly none = Layer.succeed(this, {
    newest: Effect.succeed(HashMap.empty()),
    askedAt: Effect.succeed(null),
  });
}

const parsed = (version: string) => Result.getSuccess(SemVer.parse(version));

/** The newest version of a plugin, if it is newer than the one that is loaded. */
export const newerOf = (newest: Newest, { origin, version }: { readonly origin: string; readonly version: string }) =>
  Option.getOrNull(
    Option.filter(HashMap.get(newest, origin), (latest) =>
      Option.exists(Option.all([parsed(latest.version), parsed(version)]), ([one, other]) =>
        SemVer.isGreaterThan(one, other),
      ),
    ),
  );
