/**
 * Has the database know what the plugins bring, and nothing else. What wsctl
 * acts upon refers to its driver, so no record names one that is not there. A
 * driver that is still needed cannot go: whoever removes a plugin moves what it
 * serves elsewhere before that. And as a plugin can also be gone by mistake,
 * what was on, such as a connector that tells another system of every payment,
 * and what is kept, such as the payment methods of customers, is given up only
 * when somebody says so.
 */
import { Array, Data, Effect, Record, Schema, Struct } from "effect";
import { SqlClient, type SqlError, Statement } from "effect/sql";

import { ModuleName, ServingKind } from "#domain/Modules";
import { OpenDomainStatus } from "#domain/Vocabulary";

import { called, type Candidate, type Checked, fitting, loadable } from "./Loader.ts";

/** The kinds of drivers that records refer to, with their tables. All else is in `brought_parts`. */
const tables = {
  panel: "panels",
  registrar: "registrars",
  gateway: "gateways",
  accessPoint: "access_points",
  fileStore: "file_services",
  secondStep: "step_services",
} as const satisfies Partial<Record<ServingKind, string>>;
const Referred = ServingKind.pick(["panel", "registrar", "gateway", "accessPoint", "fileStore", "secondStep"]);
const isReferred = Schema.is(Referred);

/** A driver, or a plugin that listens for what happens by itself. */
const Kind = Schema.Literals([...ServingKind.literals, "plugin"]);
type Kind = typeof Kind.Type;

const Part = Schema.Struct({ kind: Kind, name: ModuleName, plugin: ModuleName });
type Part = typeof Part.Type;

/** The plugin that brings a driver, and the driver. */
const written = ({ kind, name, plugin }: Part) => (kind === "plugin" ? plugin : `${plugin}/${name}`);

/** All that a plugin brings that can be missed. */
const partsOf = ({ modules, plugin }: Checked): ReadonlyArray<Part> => {
  const name = ModuleName.make(plugin.name);
  return [
    ...(plugin.listens === undefined ? [] : [{ kind: "plugin" as const, name, plugin: name }]),
    ...Array.flatMap(ServingKind.literals, (kind) =>
      Array.map(modules[kind], (module): Part => ({ kind, name: module.name, plugin: name })),
    ),
  ];
};

/** What the database knows. */
const enrolled = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const referred = Array.map(
    Record.toEntries(tables),
    ([kind, table]) => sql`SELECT ${kind}::text AS kind, name, plugin FROM ${sql(table)}`,
  );
  const all = [...referred, sql`SELECT kind, name, plugin FROM brought_parts`];
  return yield* Effect.flatMap(
    sql`SELECT * FROM (${Statement.join(" UNION ALL ", false)(all)}) AS parts ORDER BY kind, name`,
    Schema.decodeUnknownEffect(Schema.Array(Part)),
  );
});

const isSame = (one: Part) => (other: Part) => one.kind === other.kind && one.name === other.name;

/** What plugins bring and the database does not know so, and what it knows and nobody brings. */
const differing = Effect.fnUntraced(function* (plugins: ReadonlyArray<Checked>) {
  const there = Array.flatMap(plugins, partsOf);
  const known = yield* enrolled;
  return {
    added: Array.filter(
      there,
      (one) => !Array.some(known, (other) => isSame(one)(other) && one.plugin === other.plugin),
    ),
    gone: Array.filter(known, (one) => !Array.some(there, isSame(one))),
  };
});

/** The drivers cannot be enrolled before somebody has done or decided what the message says. */
export class NotEnrolled extends Data.TaggedError("NotEnrolled")<{ readonly message: string }> {}

const Counts = Schema.Array(Schema.Struct({ what: Schema.String, times: Schema.Int }));

/** What there is, and how often. */
const counted = (counts: typeof Counts.Type) =>
  Array.map(
    Array.filter(counts, ({ times }) => times > 0),
    ({ times, what }) => `${what}: ${times}`,
  );

/** What would still have to be done by something that is gone. */
const needsOf = Effect.fnUntraced(function* ({ kind, name }: Part) {
  const sql = yield* SqlClient.SqlClient;
  const open = sql.in("status", OpenDomainStatus.literals);
  const records: Partial<Record<Kind, Effect.Effect<unknown, SqlError.SqlError>>> = {
    panel: sql`
      SELECT 'servers that need it' AS what, count(*)::int AS times FROM servers WHERE module = ${name}
      UNION ALL SELECT 'products that need it', count(*)::int FROM products WHERE module = ${name}`,
    registrar: sql`
      SELECT 'extensions that need it' AS what, count(*)::int AS times FROM tlds WHERE registrar = ${name}
      UNION ALL SELECT 'domains that need it', count(*)::int FROM domains
      WHERE ${name} IN (registrar, ordered_from) AND ${open}`,
    accessPoint: sql`
      SELECT 'documents on their way that need it' AS what, count(*)::int AS times FROM deliveries
      WHERE access_point = ${name} AND state = 'transit'`,
    fileStore: sql`SELECT 'stores for files that need it' AS what, count(*)::int AS times FROM stores WHERE service = ${name}`,
    theme: sql`
      SELECT 'rules that name it' AS what, count(*)::int AS times FROM settings
      WHERE key = 'settings' AND value ->> 'theme' = ${name}
      UNION ALL SELECT 'drafts of rules that name it', count(*)::int FROM setting_drafts
      WHERE rule = 'theme' AND value #>> '{}' = ${name}`,
    // Customers keep the language that they have chosen, and read that of the company until it is back.
    language: sql`
      SELECT 'rules that offer it' AS what, count(*)::int AS times FROM settings
      WHERE key = 'settings'
        AND ${name} IN (SELECT lower(one) FROM jsonb_array_elements_text(
          coalesce(value -> 'offeredLanguages', '[]') || coalesce(value -> 'language', '[]')
        ) AS one)
      UNION ALL SELECT 'drafts of rules that offer it', count(*)::int FROM setting_drafts
      WHERE rule IN ('language', 'offeredLanguages')
        AND ${name} IN (SELECT lower(one) FROM jsonb_array_elements_text('[]'::jsonb || value) AS one)`,
  };
  const found = yield* Effect.flatMap(records[kind] ?? Effect.succeed([]), Schema.decodeUnknownEffect(Counts));
  return counted(found);
});

/** Where records name a driver that they can do without. */
interface Mention {
  readonly table: string;
  readonly column: string;
  readonly what: string;
  /** Whether the record is of no use without the driver, so that it goes as a whole. */
  readonly isWhole: boolean;
}

const mentions: Partial<Record<Kind, ReadonlyArray<Mention>>> = {
  registrar: [
    { table: "domains", column: "registrar", what: "domains that it has or had", isWhole: false },
    { table: "domains", column: "ordered_from", what: "domains that were ordered there", isWhole: false },
  ],
  gateway: [
    { table: "pay_methods", column: "gateway", what: "payment methods that customers keep", isWhole: true },
    { table: "ways", column: "gateway", what: "settings of how customers see it", isWhole: true },
    { table: "customers", column: "gateway", what: "customers who chose it", isWhole: false },
    { table: "services", column: "gateway", what: "services that are paid with it", isWhole: false },
    { table: "domains", column: "gateway", what: "domains that are paid with it", isWhole: false },
    { table: "invoices", column: "gateway", what: "invoices that are paid with it", isWhole: false },
  ],
  secondStep: [{ table: "second_steps", column: "service", what: "second steps that people show", isWhole: true }],
  accessPoint: [
    { table: "deliveries", column: "access_point", what: "documents that were handed to it", isWhole: false },
  ],
};
const mentionsOf = ({ kind }: Part) => mentions[kind] ?? [];

/** Of these, something is either needed, or nothing is kept of it. */
const Needed = ServingKind.pick(["panel", "fileStore", "theme", "language"]);
const isNeeded = Schema.is(Needed);

/** Something of which there can be something to forget. */
interface Forgettable extends Part {
  readonly kind: Exclude<Kind, typeof Needed.Type>;
}
const isForgettable = (part: Part): part is Forgettable => !isNeeded(part.kind);

/** What of something would be lost with it, such as that it was on. */
const keptOf = Effect.fnUntraced(function* (part: Forgettable) {
  const { kind, name, plugin } = part;
  const sql = yield* SqlClient.SqlClient;
  // A plugin is on until somebody switches it off, and what it brings once somebody has switched it on.
  const [used] = yield* sql`
    SELECT WHERE (
      ${kind === "plugin"} OR EXISTS (SELECT FROM settings WHERE key = ${`${kind}:${name}`} AND (value ->> 'enabled')::boolean)
    ) AND NOT EXISTS (SELECT FROM settings WHERE key = ${`plugin:${plugin}`} AND NOT (value ->> 'enabled')::boolean)`;
  const found = yield* Effect.forEach(mentionsOf(part), ({ column, table, what }) =>
    Effect.flatMap(
      sql`SELECT ${what}::text AS what, count(*)::int AS times FROM ${sql(table)} WHERE ${sql(column)} = ${name}`,
      Schema.decodeUnknownEffect(Counts),
    ),
  );
  return [
    ...(used === undefined ? [] : [kind === "plugin" ? "it hears of what happens" : "it is switched on"]),
    ...counted(Array.flatten(found)),
  ];
});

/**
 * Has no record name something any more. What a plugin has brought is switched off as well, so that it asks nobody by itself
 * should it be back one day.
 */
const forget = Effect.fnUntraced(function* (part: Forgettable) {
  const { kind, name } = part;
  const sql = yield* SqlClient.SqlClient;
  yield* Effect.forEach(
    mentionsOf(part),
    ({ column, isWhole, table }) => {
      const those = sql`${sql(column)} = ${name}`;
      return isWhole
        ? sql`DELETE FROM ${sql(table)} WHERE ${those}`
        : sql`UPDATE ${sql(table)} SET ${sql(column)} = NULL WHERE ${those}`;
    },
    { discard: true },
  );
  if (kind === "plugin") return;
  yield* sql`UPDATE settings SET value = value || '{"enabled":false}' WHERE key = ${`${kind}:${name}`}`;
});

/** Lines about those of which there is something to say. */
const linesOn = <P extends Part, E, R>(
  parts: ReadonlyArray<P>,
  said: (part: P) => Effect.Effect<ReadonlyArray<string>, E, R>,
) =>
  Effect.map(
    Effect.forEach(parts, (part) => Effect.map(said(part), (all) => ({ part, all }))),
    (each) =>
      Array.map(
        Array.filter(each, ({ all }) => Array.isReadonlyArrayNonEmpty(all)),
        ({ all, part: { kind, name, plugin } }) => ({
          name,
          line: `  the ${kind === "plugin" ? `plugin ${name}` : `${called[kind]} ${name} of ${plugin}`} (${Array.join(all, ", ")})`,
        }),
      ),
  );

/**
 * Refuses to let anything go that something needs, and what is on or of which something is kept, unless it is named.
 * Answers what is to be forgotten.
 */
const dispensable = Effect.fnUntraced(function* (gone: ReadonlyArray<Part>, named: ReadonlyArray<string>) {
  const forgettable = Array.filter(gone, isForgettable);
  const forgotten = Array.filter(forgettable, ({ name }) => Array.contains(named, name));
  const strange = Array.difference(named, Array.map(forgotten, Struct.get("name")));
  const needed = yield* linesOn(gone, needsOf);
  const kept = yield* linesOn(Array.difference(forgettable, forgotten), keptOf);
  const complaints = [
    ...(Array.isReadonlyArrayEmpty(strange)
      ? []
      : [`Nothing can be forgotten of ${Array.join(strange, ", ")}: only what plugins have brought that are gone.`]),
    ...(Array.isReadonlyArrayEmpty(needed)
      ? []
      : [
          "Plugins are gone whose modules are still needed:",
          ...Array.map(needed, Struct.get("line")),
          "Install them again. Then move what needs these modules elsewhere, before you remove them.",
        ]),
    ...(Array.isReadonlyArrayEmpty(kept)
      ? []
      : [
          "Plugins are gone that were in use, and what is kept of them would be lost for good:",
          ...Array.map(kept, Struct.get("line")),
          `Install them again, or give them up: wsctl migrate ${Array.join(
            Array.map(Array.dedupe(Array.map(kept, Struct.get("name"))), (name) => `--forget ${name}`),
            " ",
          )}`,
        ]),
  ];
  if (Array.isReadonlyArrayNonEmpty(complaints)) {
    return yield* new NotEnrolled({ message: Array.join(complaints, "\n") });
  }
  return forgotten;
});

/**
 * Has the database know just what there is, as a part of a transaction. It
 * forgets what is gone and named, and answers what that was.
 */
export const run = Effect.fn("Enrolment.run")(function* (
  candidates: ReadonlyArray<Candidate>,
  named: ReadonlyArray<string> = [],
) {
  const sql = yield* SqlClient.SqlClient;
  const { added, gone } = yield* differing(yield* loadable(candidates));
  const forgotten = yield* dispensable(gone, named);
  yield* Effect.forEach(forgotten, forget, { discard: true });
  for (const { kind, name } of gone) {
    yield* isReferred(kind)
      ? sql`DELETE FROM ${sql(tables[kind])} WHERE name = ${name}`
      : sql`DELETE FROM brought_parts WHERE kind = ${kind} AND name = ${name}`;
  }
  for (const { kind, name, plugin } of added) {
    yield* isReferred(kind)
      ? sql`INSERT INTO ${sql(tables[kind])} (name, plugin) VALUES (${name}, ${plugin})
          ON CONFLICT (name) DO UPDATE SET plugin = excluded.plugin`
      : sql`INSERT INTO brought_parts (kind, name, plugin) VALUES (${kind}, ${name}, ${plugin})
          ON CONFLICT (kind, name) DO UPDATE SET plugin = excluded.plugin`;
  }
  return forgotten;
}, Effect.orDie);

/**
 * What the tables still lack of what plugins bring, and what they have that is gone. As long as there is a plugin that cannot
 * be loaded, nobody knows what it brings, so that nothing is said to be gone.
 */
export const progress = Effect.fn("Enrolment.progress")(
  function* (candidates: ReadonlyArray<Candidate>) {
    const there = fitting(candidates);
    const { added, gone } = yield* differing(there);
    return {
      added: Array.map(added, written),
      gone: there.length === candidates.length ? Array.map(gone, written) : [],
    };
  },
  Effect.catchTag("SchemaError", Effect.die),
);
