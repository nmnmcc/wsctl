/** What the fields of a record say in the words of the operator, for the entries of the log about what is changed of it. */
import { Array, BigDecimal, Effect, Predicate, Struct } from "effect";
import { Hex } from "effect/encoding";

import type { Whereabouts } from "#domain/Address";
import * as Amount from "#domain/Amount";
import type * as CalendarDate from "#domain/CalendarDate";
import * as Phone from "#domain/Phone";
import { nameOf as registrantName } from "#domain/Registrant";
import type { DomainField, ProfilePart, ServiceField } from "#domain/Vocabulary";
import { moduleName } from "#localization/Cells";

import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { Account, known, officeWording } from "./Operation.ts";
import { postalOf } from "./Places.ts";
import { itemName, ofProduct } from "./Reference.ts";

/** Nothing where a field says nothing. */
type Said<Field extends string> = Readonly<Record<Field, string | null>>;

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
    before[field] === after[field]
      ? []
      : [
          Array.contains(unsaid, field)
            ? { field, from: null, to: null }
            : { field, from: before[field], to: after[field] },
        ],
  );

const words = Effect.gen(function* () {
  const wording = yield* officeWording;
  const { currency } = yield* Account;
  const modules = yield* Modules.named;
  const { format, messages, translate } = wording;
  return {
    ...wording,
    day: (on: CalendarDate.CalendarDate | null) => (on === null ? null : format.day(on)),
    money: (amount: Amount.Amount) => format.money({ amount, currency: Struct.pick(currency, ["code", "decimals"]) }),
    module: (name: string | null) => (name === null ? null : moduleName(name, { modules, translate })),
    answer: (is: boolean) => (is ? messages.report.answer.yes : messages.report.answer.no),
    text: (said: string) => (said === "" ? null : said),
  };
});

/** The answers to custom fields are kept elsewhere, and are told apart there. */
export const service = Effect.fnUntraced(function* (row: typeof tables.services.$inferSelect) {
  const { read } = yield* Database;
  const { answer, day, format, messages, module, money, text, translate } = yield* words;
  const { vocabulary } = messages;
  const { product, server } = yield* known(
    read.query.services.findFirst({
      where: { id: row.id },
      columns: { id: true },
      with: { product: ofProduct, server: { columns: { name: true } } },
    }),
  );
  return {
    product: translate(itemName({ custom: row.custom, product })),
    quantity: format.number(row.quantity),
    status: vocabulary.serviceStatus[row.status],
    price: money(Amount.Amount.make(row.recurringAmount)),
    first: money(row.firstAmount),
    cycle: vocabulary.cycle[row.cycle],
    nextDue: day(row.nextDue),
    completesOn: day(row.completesOn),
    endsOn: day(row.endsOn),
    domain: row.domain === null ? null : format.host(row.domain),
    server: server?.name ?? null,
    username: text(row.username),
    ip: text(row.ip),
    password: row.password === null ? null : Hex.encode(row.password),
    gateway: module(row.gateway),
    subscription: text(row.subscription),
    overdueExempt: answer(row.overdueExempt),
    spareUntil: day(row.spareUntil),
    notes: text(row.notes),
    answers: null,
  } satisfies Said<ServiceField>;
});

export const domain = Effect.fnUntraced(function* (row: typeof tables.domains.$inferSelect) {
  const { day, format, messages, module, money, text } = yield* words;
  const { address, email } = row.registrant;
  return {
    registrar: module(row.registrar),
    status: messages.vocabulary.domainStatus[row.status],
    price: money(Amount.Amount.make(row.recurringAmount)),
    years: format.number(row.years),
    premium:
      row.premium === null ? null : `${BigDecimal.format(row.premium.renew.amount)} ${row.premium.renew.currency}`,
    expiresOn: day(row.expiresOn),
    nextDue: day(row.nextDue),
    registrant: Array.join([registrantName(row.registrant), email, ...postalOf(address), address.country], ", "),
    language: row.language === null ? null : format.language(row.language),
    gateway: module(row.gateway),
    notes: text(row.notes),
  } satisfies Said<DomainField>;
});

export const customer = Effect.fnUntraced(function* ({
  address,
  ...row
}: Omit<Pick<typeof tables.customers.$inferSelect, Exclude<ProfilePart, "answers">>, "address"> & {
  readonly address: Whereabouts | null;
}) {
  const { format, module, text } = yield* words;
  return {
    name: text(row.name),
    reading: text(row.reading),
    company: text(row.company),
    phone: Predicate.isNull(row.phone) ? null : Phone.format(row.phone),
    address: address === null ? null : Array.join([...postalOf(address), address.country], ", "),
    taxId: text(row.taxId),
    language: format.language(row.language),
    timeZone: row.timeZone,
    currency: row.currency,
    gateway: module(row.gateway),
    answers: null,
  } satisfies Said<ProfilePart>;
});
