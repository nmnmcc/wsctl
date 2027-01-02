/** The command `install`: it sets a new installation up, with its first administrator. */
import { Array, Config, Console, Effect, Option, Schema, String } from "effect";

import { Installation } from "#domain/Installation";
import { endonymOf, OwnLanguage } from "#domain/Language";
import { NewPassword } from "#domain/Password";
import { expects } from "#domain/Problem";
import { addressIn } from "#domain/Site";
import { CurrencyCode, Email, Line, ZoneName } from "#domain/Text";
import { calledToday } from "#domain/Zones";
import * as Installations from "#server/Installations";
import * as Migrations from "#server/Migrations";
import { everyCurrency } from "#server/Places";
import { Site } from "#server/Site";
import * as Versions from "#server/Versions";

import * as Asking from "./Asking.ts";

const ownZone = calledToday(new Intl.DateTimeFormat().resolvedOptions().timeZone);

/** A company thinks in a currency that there is. */
const Currency = CurrencyCode.check(
  Schema.makeFilter((code) => Array.contains(everyCurrency, code), expects("currency")),
);

const questions = {
  company: { name: "company", message: "Name of the company", schema: Line },
  zone: { name: "time-zone", message: "Time zone of the company", schema: ZoneName, usual: ownZone },
  code: {
    name: "currency",
    message: "Currency of the company (ISO 4217)",
    schema: Currency,
    tidied: (text: string) => String.toUpperCase(String.trim(text)),
  },
  person: { name: "name", message: "Your name", schema: Line },
  address: { name: "email", message: "Your email address", schema: Email },
  password: { variable: "WSCTL_ADMIN_PASSWORD", message: "Password", schema: NewPassword },
} as const;

/** What was given as a flag. */
interface Given {
  readonly company: Option.Option<string>;
  readonly language: Option.Option<OwnLanguage>;
  readonly zone: Option.Option<string>;
  readonly code: Option.Option<string>;
  readonly person: Option.Option<string>;
  readonly address: Option.Option<string>;
}

/** Asks for what is not given, until it fits. */
export const install = ({ address, code, company, language: spoken, person, zone }: Given) =>
  Effect.gen(function* () {
    const isDone = "There is an administrator already.";
    // The database may have no tables yet.
    const { applied } = yield* Migrations.progress;
    if (applied > 0 && (yield* Installations.isSetUp)) return yield* Console.log(isDone);
    const secret = yield* Config.option(Config.Redacted(questions.password.variable));
    const known = yield* Effect.all([
      Asking.said(company, questions.company),
      Asking.chosen(spoken, "language"),
      Asking.said(zone, questions.zone),
      Asking.said(code, questions.code),
      Asking.said(person, questions.person),
      Asking.said(address, questions.address),
      Asking.configured(secret, questions.password),
    ]);
    yield* Asking.requireAll(known);
    const companyName = yield* Asking.answer(company, questions.company);
    const language = yield* Asking.choice(
      spoken,
      { name: "language", message: "Language of the company" },
      Array.map(OwnLanguage.literals, (value) => ({ title: endonymOf(value), value })),
    );
    const timeZone = yield* Asking.answer(zone, questions.zone);
    const currency = yield* Asking.answer(code, questions.code);
    const name = yield* Asking.answer(person, questions.person);
    const email = yield* Asking.answer(address, questions.address);
    const password = yield* Asking.secret(secret, questions.password);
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
  });
