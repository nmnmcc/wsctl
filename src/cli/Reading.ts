/** The commands that read another system into a folder, and say which ones can be read. They need no installation. */
import {
  Array,
  Config,
  Console,
  DateTime,
  Effect,
  Layer,
  Number,
  Option,
  Record,
  Redacted,
  type Schema,
  String,
  Struct,
} from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { ImportPlan } from "#domain/Imports";
import { blankSettings, type Field } from "#domain/Modules";
import type { ReaderServices } from "#plugin/Kinds";
import { filesOf } from "#server/imports/Taken";
import { barring } from "#server/modules/Guard";
import type { ImporterModule, Told } from "#server/modules/Importer";
import { isRefusal } from "#server/modules/ModuleError";
import * as Outages from "#server/Outages";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import { Reach } from "#server/security/Reach";
import * as Variables from "#server/Variables";

import { format, tally } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";
import { writeEnclosures, writeInto } from "./Folder.ts";
import { outward } from "./Outward.ts";

/** The ways to the other system. The command ends when it does not answer. */
export const web = Layer.merge(outward, Layer.succeed(Outages.GoesOn, false));

/** The readers of the plugins, which need no installation: people read another system before they set this one up. */
const readers = Effect.flatMap(Installed.all, Loader.readers);
type Reader = ImporterModule<ReaderServices>;

/** The variable of the environment that has what a reader asks for. That for `accessKey` ends with `ACCESS_KEY`. */
const variableOf = (name: string): string => `${Variables.ofReaders}${String.toUpperCase(String.camelToSnake(name))}`;

const isSecret = ({ input }: Field): boolean => input._tag === "Secret";

/** What a reader asks for, and how somebody gives it. */
const askedFor = (field: Field): string => {
  const { hint, isRequired, label, name } = field;
  const ways = isSecret(field) ? variableOf(name) : `--with ${name}=… or ${variableOf(name)}`;
  return `${label.en}${hint === null ? "" : ` (${hint.en})`}: ${ways}${isRequired ? "" : ", if there is one"}`;
};

export const systems = Effect.gen(function* () {
  const all = yield* readers;
  yield* Effect.forEach(all, ({ about, fields, label, name }) =>
    Console.log(
      Array.join([`${name}: ${label.en}. ${about.en}.`, ...Array.map(fields, (field) => `  ${askedFor(field)}`)], "\n"),
    ),
  );
});

/** What somebody has given for a setting, as settings are written down. What is no number stays what it is, and is refused. */
const writtenAs = ({ input }: Field, given: string): Schema.Json =>
  input._tag === "Flag"
    ? given === "yes" || (given === "no" ? false : given)
    : input._tag === "Number"
      ? Option.getOrElse(Number.parse(given), () => given)
      : given;

/** What a reader is told. Whatever is missing is named at once. */
const settingsFor = Effect.fnUntraced(function* (
  { fields, label, name }: Reader,
  given: Readonly<Record<string, string>>,
) {
  const strange = Array.difference(Record.keys(given), Array.map(fields, Struct.get("name")));
  if (Array.isReadonlyArrayNonEmpty(strange)) {
    return yield* new Ended({
      code: codes.usage,
      says: `${label.en} does not ask for ${Array.join(strange, ", ")}. \`wsctl import systems\` says what it does.`,
    });
  }
  const open = Array.findFirst(fields, (field) => isSecret(field) && given[field.name] !== undefined);
  if (Option.isSome(open)) {
    return yield* new Ended({
      code: codes.usage,
      says: `Everyone on the machine could read ${open.value.name} in the list of programs. Set ${variableOf(open.value.name)} instead.`,
    });
  }
  const found = yield* Effect.forEach(fields, (field) =>
    Effect.map(Config.option(Config.Redacted(variableOf(field.name))), (variable) => ({
      field,
      value: Option.orElse(Option.fromUndefinedOr(given[field.name]), () => Option.map(variable, Redacted.value)),
    })),
  );
  const missing = Array.filter(
    found,
    ({ field, value }) => field.isRequired && !Option.exists(value, String.isNonEmpty),
  );
  if (Array.isReadonlyArrayNonEmpty(missing)) {
    return yield* new Ended({
      code: codes.configuration,
      says: Array.join([`${name} asks for more:`, ...Array.map(missing, ({ field }) => `  ${askedFor(field)}`)], "\n"),
    });
  }
  const { hindranceOf } = yield* Reach;
  yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ field: { input, name: setting }, value }) {
      const address = input._tag === "Address" ? URL.parse(Option.getOrElse(value, () => "")) : null;
      const hindrance = address === null ? null : yield* hindranceOf(address);
      if (hindrance === null) return undefined;
      return yield* new Ended({
        code: codes.usage,
        says: `Nothing is asked at the ${setting} that you name: ${barring[hindrance]}.`,
      });
    }),
    { discard: true },
  );
  return {
    ...blankSettings(fields),
    ...Record.fromEntries(
      Array.flatMap(found, ({ field, value }) =>
        Option.toArray(Option.map(value, (text) => [field.name, writtenAs(field, text)] as const)),
      ),
    ),
  };
});

/** What the files do not have. The texts that were HTML are counted here, whichever system they come from. */
const toldText: Readonly<Record<Told | "marked", string>> = {
  drafts: "drafts of invoices, left there",
  accepted: "quotes that were accepted, left there, as their invoices come",
  returns: "invoices that reverse another one, which comes as refunded",
  attachments: "files of tickets that it does not give away, or has no more",
  fields: "values of custom fields, left there",
  kept: "cards and bank accounts that no payment provider has: customers keep them here with their next payment, or by a link that you send them",
  options: "configurable options of services, left there",
  extras: "extras of domains, such as the protection of their owner, left there",
  unnamed:
    "groups of products or custom fields whose names it does not tell: name those that are called “Group 1” or “Field 1”",
  guessed:
    "custom fields whose kinds are guesses, and which only staff see unless they are asked with an order: look at fields.csv",
  addons:
    "add-ons made of those that customers have, with what most of them pay, as it does not tell which there are: look at products.csv",
  unpriced: "domain extensions with extras such as ID protection, whose prices it does not tell: enter them here",
  people:
    "people who sign in beside the owner of an account, without what they may do there: invite those who still need access",
  passwords: "accounts of which no password came, whose owners have to choose a new one",
  uninvoiced: "services that are not invoiced there, and will be here",
  lapsed: "promotions that are over, used up, worth nothing or for what is gone, left there",
  conditional:
    "promotions with conditions that wsctl cannot see to, which stand in their notes: look at them before you let them run",
  reduced: "services with a promotion that ends with one of their renewals: raise their price here when it does",
  translations: "translations of news, left there",
  marked: "texts that were written as HTML, now plain ones",
};

/** The day that it is where the other system is. */
const dayIn = ({ timeZone = "UTC" }: typeof ImportPlan.Encoded, now: DateTime.Utc) =>
  CalendarDate.ofInstant(
    Option.getOrElse(DateTime.setZoneNamed(now, timeZone), () => DateTime.setZone(now, DateTime.zoneMakeOffset(0))),
  );

/** Reads another system into a new folder, and says what somebody has to know of besides. */
export const from = Effect.fnUntraced(function* ({
  folder: into,
  given,
  system,
}: {
  readonly folder: string;
  readonly given: Readonly<Record<string, string>>;
  readonly system: string;
}) {
  const all = yield* readers;
  const reader = Array.findFirst(all, ({ name }) => name === system);
  if (Option.isNone(reader)) {
    return yield* new Ended({
      code: codes.usage,
      says: `No plugin reads ${system}. There are ${Array.join(Array.map(all, Struct.get("name")), ", ")}.`,
    });
  }
  const { about, label, read } = reader.value;
  const settings = yield* settingsFor(reader.value, given);
  const begun = yield* DateTime.now;
  yield* Console.log(`Reading all of ${label.en} takes a while. ${about.en}.`);
  const { missing, told } = yield* read(settings).pipe(
    Effect.flatMap(filesOf),
    Effect.flatMap(({ enclosures, files, plan, told: counts }) =>
      writeInto(into, { ...plan, readOn: dayIn(plan, begun) }, files).pipe(
        Effect.andThen(writeEnclosures(into, enclosures)),
        Effect.map((lost) => ({ missing: lost, told: counts })),
      ),
    ),
    Effect.catchTag("ModuleError", (error) =>
      Effect.fail(new Ended({ code: isRefusal(error) ? codes.refused : codes.unavailable, says: error.detail })),
    ),
  );
  const counted = tally(
    [
      ...Array.map(Struct.keys(toldText), (what) => [told[what] ?? 0, toldText[what]] as const),
      [missing, "files that it did not give away: the trial says which records name them"],
    ],
    yield* format,
    "\n",
  );
  return yield* Console.log(
    Array.join(
      [
        ...(counted === "" ? [] : [counted]),
        `${into} has what was read. See what would come of it with \`wsctl import try ${into}\`.`,
      ],
      "\n",
    ),
  );
});
