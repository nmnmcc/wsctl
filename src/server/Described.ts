/** What the fields of a record say, for the entries of the log about what is changed of it. */
import { Array, BigDecimal, Effect, Equal, Record, Struct } from "effect";
import { Hex } from "effect/encoding";

import type { Whereabouts } from "#domain/Address";
import * as Amount from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import { LoggedValue } from "#domain/Logged";
import type { Currency } from "#domain/Money";
import * as Phone from "#domain/Phone";
import { nameOf as registrantName } from "#domain/Registrant";
import type { HostName } from "#domain/Text";
import type { DomainField, ProfilePart, ServiceField } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { Account, known } from "./Operation.ts";
import { postalOf } from "./Places.ts";
import { itemName, ofProduct, ofService } from "./Reference.ts";

/** Nothing where a field says nothing. */
export type Said<Field extends string> = Readonly<Record<Field, LoggedValue | null>>;

const {
  Answer,
  Colleague,
  Cycle,
  Day,
  DomainStatus,
  Host,
  Language,
  Module,
  Money,
  Name,
  Number,
  ServiceStatus,
  Text,
  Texts,
} = LoggedValue.cases;

export const text = (said: string | null) => (said === null || said === "" ? null : Text.make({ text: said }));
export const colleague = (who: Omit<typeof LoggedValue.cases.Colleague.Type, "_tag"> | null) =>
  who === null ? null : Colleague.make({ id: who.id, name: who.name });
export const texts = (said: ReadonlyArray<string>) =>
  Array.isReadonlyArrayNonEmpty(said) ? Texts.make({ texts: said }) : null;
export const day = (on: CalendarDate | null) => (on === null ? null : Day.make({ day: on }));
const module = (name: string | null) => (name === null ? null : Module.make({ module: name }));
const host = (name: HostName | null) => (name === null ? null : Host.make({ host: name }));

/** What a secret or a note says is not for the log, only that it is not the same any more. */
const unsaid: ReadonlyArray<string> = ["password", "notes", "answers"] satisfies ReadonlyArray<
  DomainField | ProfilePart | ServiceField
>;

/** The fields that say something else than before. */
export const differing = <Field extends string>(
  fields: ReadonlyArray<Field>,
  before: Said<Field>,
  after: Said<Field>,
) =>
  Array.flatMap(fields, (field) =>
    Equal.equals(before[field], after[field])
      ? []
      : [
          Array.contains(unsaid, field)
            ? { field, from: null, to: null }
            : { field, from: before[field], to: after[field] },
        ],
  );

const inMoney = Effect.map(
  Account,
  ({ currency }) =>
    (amount: number) =>
      Money.make({
        money: { amount: Amount.Amount.make(amount), currency: Struct.pick(currency, ["code", "decimals"]) },
      }),
);

/** The answers to custom fields are kept elsewhere, and are told apart there. */
export const service = Effect.fnUntraced(function* (row: typeof tables.services.$inferSelect) {
  const { read } = yield* Database;
  const money = yield* inMoney;
  const { payMethod, product, server } = yield* known(
    read.query.services.findFirst({
      where: { id: row.id },
      columns: { id: true },
      with: { product: ofProduct, server: { columns: { name: true } }, payMethod: { columns: { label: true } } },
    }),
  );
  return {
    product: Name.make({ name: itemName({ custom: row.custom, product }) }),
    quantity: Number.make({ number: row.quantity }),
    status: ServiceStatus.make({ status: row.status }),
    price: money(row.recurringAmount),
    priceGuaranteedUntil: day(row.priceGuaranteedUntil),
    first: money(row.firstAmount),
    cycle: Cycle.make({ cycle: row.cycle }),
    nextDue: day(row.nextDue),
    completesOn: day(row.completesOn),
    endsOn: day(row.endsOn),
    domain: host(row.domain),
    server: text(server?.name ?? null),
    username: text(row.username),
    kept: Texts.make({ texts: Array.map(Record.toEntries(row.moduleData), ([name, value]) => `${name}: ${value}`) }),
    ip: text(row.ip),
    password: row.password === null ? null : text(Hex.encode(row.password)),
    gateway: payMethod === null ? module(row.gateway) : text(payMethod.label),
    subscription: text(row.subscription),
    overdueExempt: Answer.make({ isSo: row.overdueExempt }),
    spareUntil: day(row.spareUntil),
    notes: text(row.notes),
    answers: null,
  } satisfies Said<ServiceField>;
});

export const domain = Effect.fnUntraced(function* (row: typeof tables.domains.$inferSelect) {
  const { read } = yield* Database;
  const money = yield* inMoney;
  const including =
    row.includedIn === null
      ? undefined
      : yield* read.query.services.findFirst({ ...ofService, where: { id: row.includedIn } });
  const { premium, registrant } = row;
  const { address, email } = registrant;
  return {
    registrar: module(row.registrar),
    status: DomainStatus.make({ status: row.status }),
    price: money(row.recurringAmount),
    priceGuaranteedUntil: day(row.priceGuaranteedUntil),
    includedIn: including === undefined ? null : Name.make({ name: itemName(including) }),
    years: Number.make({ number: row.years }),
    premium: premium === null ? null : text(`${BigDecimal.format(premium.renew.amount)} ${premium.renew.currency}`),
    expiresOn: day(row.expiresOn),
    nextDue: day(row.nextDue),
    registrant: text(Array.join([registrantName(registrant), email, ...postalOf(address), address.country], ", ")),
    language: row.language === null ? null : Language.make({ language: row.language }),
    gateway: module(row.gateway),
    notes: text(row.notes),
  } satisfies Said<DomainField>;
});

export const customer = (
  {
    address,
    ...row
  }: Omit<Pick<typeof tables.customers.$inferSelect, Exclude<ProfilePart, "answers">>, "address"> & {
    readonly address: Whereabouts | null;
  },
  /** The one of the row, whose code alone says nothing of its coins. */
  currency: Currency,
) =>
  ({
    name: text(row.name),
    reading: text(row.reading),
    company: text(row.company),
    phone: row.phone === null ? null : text(Phone.format(row.phone)),
    address: address === null ? null : text(Array.join([...postalOf(address), address.country], ", ")),
    taxId: text(row.taxId),
    language: Language.make({ language: row.language }),
    timeZone: text(row.timeZone),
    currency: text(row.currency),
    gateway: module(row.gateway),
    chargeDay: row.chargeDay === null ? null : Number.make({ number: row.chargeDay }),
    hourlyRate: row.hourlyRate === null ? null : Money.make({ money: { amount: row.hourlyRate, currency } }),
    answers: null,
  }) satisfies Said<ProfilePart>;
