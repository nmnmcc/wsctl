/**
 * wsctl as the payment provider of debits that the operator collects through their own bank. A plugin says only who takes
 * the money. Customers give their mandate on a page of wsctl, what is charged with it waits here until staff make a file for
 * the bank, and all the rest of wsctl sees a provider like any other.
 */
import { and, eq, isNull } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Redacted, Result, Schema, String, Struct } from "effect";
import type { SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import * as Amount from "#domain/Amount";
import { bankDay } from "#domain/BankDays";
import { addDays, type CalendarDate, max } from "#domain/CalendarDate";
import { type Creditor, debitCurrency } from "#domain/Debits";
import { Refused } from "#domain/Errors";
import { CustomerId, type DebitId, MandateId, type PayableId } from "#domain/Ids";
import { Language } from "#domain/Language";
import { GatewayName } from "#domain/Modules";
import { inDecimals, Money } from "#domain/Money";

import { debitIn } from "./bank/Returns.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import type { ByDebit, DebitTerms, Opened, OwnProcessor, Payable } from "./modules/Gateway.ts";
import { refused } from "./modules/ModuleError.ts";
import { first, type Herald, type Inquirer, inquiry, known, Office, operation } from "./Operation.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import * as Site from "./Site.ts";

const { debits, mandates } = tables;

/** Banks count in cents, whatever the operator has chosen for the currency. */
const cents = 2;
export const inEuros = (amount: Amount.Amount): Money => ({
  amount,
  currency: { code: debitCurrency, decimals: cents },
});

/** What both banks call a debit. They take fewer characters than its ID has. */
export const referenceOf = (id: DebitId): string => String.replaceAll("-", "")(id);

/** So many bank days before money is taken its file is made, so that there is a day to hand it in. */
export const madeAhead = 2;

/**
 * The day on which a debit is taken of which its payer is told today. The work of the next day makes the file, as that of
 * today may be over.
 */
export const dueAfter = (today: CalendarDate, noticeDays: number): CalendarDate =>
  max(bankDay(addDays(today, noticeDays), 0), bankDay(addDays(today, 1), madeAhead));

/** For what somebody is on the page where a mandate is given, and where they go on. The address of the page is all that knows it. */
const Visit = Schema.Struct({
  gateway: GatewayName,
  customerId: CustomerId,
  /** What the mandate will be called. */
  reference: Schema.String,
  language: Language,
  /** What is paid with it at once. */
  first: Schema.NullOr(Schema.Struct({ number: Schema.String, amount: Money })),
  returnUrl: Schema.URLFromString,
  cancelUrl: Schema.URLFromString,
});
export type Visit = typeof Visit.Type;

const Note = Schema.fromJsonString(Schema.Struct({ ...Visit.fields, until: Schema.DateTimeUtcFromString }));

/** Who takes the money, if wsctl collects it through the bank of the operator. */
export const termsOf = (gateway: Opened): Effect.Effect<DebitTerms, Refused> =>
  "debits" in gateway ? Effect.succeed(gateway.debits) : Effect.fail(new Refused({ rule: "gateway_disabled" }));

/** The page where a mandate is given. Its address is good for an hour, for this customer alone. */
const pageFor = Effect.fnUntraced(function* (visit: Omit<Visit, "reference">) {
  const reference = String.toUpperCase(yield* Tokens.text(12, Tokens.lettersAndDigits));
  const until = DateTime.addDuration(yield* DateTime.now, Duration.hours(1));
  const text = yield* Effect.orDie(Schema.encodeEffect(Note)({ ...visit, reference, until }));
  const sealed = yield* Vault.use((vault) => vault.seal("mandate", Redacted.make(text)));
  return { _tag: "Redirect", url: yield* Site.mandatePage(Base64Url.encode(sealed)) } as const;
});

/** What the address of such a page says, as long as it is good. */
export const visitIn = Effect.fn("Debits.visitIn")(function* (token: Redacted.Redacted) {
  const sealed = Result.getSuccess(Base64Url.decode(Redacted.value(token)));
  if (Option.isNone(sealed)) return Option.none();
  const opened = yield* Vault.use((vault) => vault.tryOpen("mandate", sealed.value));
  const now = yield* DateTime.now;
  return Option.filter(
    Option.flatMap(opened, (text) => Schema.decodeOption(Note)(Redacted.value(text))),
    ({ until }) => DateTime.isGreaterThan(until, now),
  );
});

/** Mandates that nobody has used for so many months are over, by the rules of the banks. */
export const unusedMonths = 36;

/** A mandate with which money can be taken by somebody, or nothing. */
const usable = Effect.fnUntraced(function* (id: MandateId, gateway: GatewayName, creditor: Creditor) {
  const { read } = yield* Database;
  const mandate = yield* read.query.mandates.findFirst({ where: { id, gateway, endedAt: { isNull: true } } });
  // Whoever has another identifier now is somebody else for the bank.
  return mandate?.creditor.identifier === creditor.identifier ? mandate : undefined;
});

const isMandateId = Schema.is(MandateId);

/** The mandate that somebody has just given, as the address says to which they come back. */
const given = Effect.fnUntraced(function* (
  gateway: GatewayName,
  creditor: Creditor,
  customerId: CustomerId,
  { mandate: id = "" }: Readonly<Record<string, string>>,
) {
  const mandate = isMandateId(id) ? yield* inquiry(usable(id, gateway, creditor)) : undefined;
  return mandate?.customerId === customerId ? Option.some(mandate) : Option.none();
});

const keptOf = ({ ending, id }: Pick<typeof mandates.$inferSelect, "ending" | "id">) => ({
  token: Redacted.make(id),
  label: ending,
  expires: null,
});

/** Notes what is to be taken with a mandate. What is under way for the same is not taken a second time. */
const order = Effect.fnUntraced(function* (
  gateway: GatewayName,
  { creditor, noticeDays }: DebitTerms,
  { amount, description, payableId }: Payable,
  mandateId: MandateId,
) {
  const writer = yield* Writer;
  const { now, today } = yield* Office;
  const mandate = yield* usable(mandateId, gateway, creditor);
  if (mandate === undefined || mandate.customerId === null) return Option.none();
  const taken = inDecimals(amount, cents);
  if (Option.isNone(taken) || amount.currency.code !== debitCurrency) return Option.none();
  const made = yield* first(
    writer
      .insert(debits)
      .values({
        customerId: mandate.customerId,
        gateway,
        mandateId,
        payableId,
        text: description,
        amount: taken.value,
        dueOn: dueAfter(today, noticeDays),
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning(),
  );
  return Option.some(
    made ??
      (yield* known(writer.query.debits.findFirst({ where: { payableId, state: { in: ["waiting", "filed"] } } }))),
  );
});

/** So many days after the money was taken it is clear that it stays, for most of what comes back. */
export const settlesIn = 5;

/** What the bank sends to the account of the operator: the sum of each file that was handed in. */
const sentSince = Effect.fnUntraced(function* (gateway: GatewayName, since: CalendarDate) {
  const { read } = yield* Database;
  const files = yield* read.query.debitFiles.findMany({
    where: { gateway, day: { gte: since }, handedInAt: { isNotNull: true } },
    with: { debits: { columns: { id: true, amount: true } } },
  });
  return Array.map(files, ({ day, debits: those, name }) => ({
    reference: name,
    statement: name,
    day,
    amount: inEuros(Amount.sumAll(Array.map(those, Struct.get("amount")))),
    payments: Array.map(those, ({ id }) => referenceOf(id)),
  }));
});

/** What it takes to keep mandates and debits. */
type Services = Database | Herald | Inquirer | SecureRandom.SecureRandom | Site.Site | Vault;

const isRefused = Schema.is(Refused);

const isOther = <E>(error: E): error is Exclude<E, Refused> => !isRefused(error);

/** Nothing of what is done here is refused by the rules of the operator, so that would be a defect. */
const unrefused = <E>(error: E): Effect.Effect<never, Exclude<E, Refused>> =>
  isOther(error) ? Effect.fail(error) : Effect.die(error);

const noMandate = refused("There is no mandate for this account any more.", "closed");

/** The provider that wsctl is for an operator who has told only who they are. */
export const processorOf = Effect.fn("Debits.processorOf")(function* (
  gateway: GatewayName,
  { debits: terms }: ByDebit,
) {
  const services = yield* Effect.context<Services>();
  const { creditor } = terms;

  const asProvider = <A, E>(effect: Effect.Effect<A, E, Services>) =>
    Effect.provide(Effect.catch(effect, unrefused), services);

  const collect = Effect.fnUntraced(function* (payable: Payable, id: MandateId) {
    const debit = yield* operation(order(gateway, terms, payable, id));
    if (Option.isNone(debit)) return yield* noMandate;
    return {
      _tag: "Pending",
      payableId: payable.payableId,
      reference: referenceOf(debit.value.id),
      until: addDays(debit.value.dueOn, settlesIn),
    } as const;
  });

  const processor: OwnProcessor = {
    debits: terms,
    currencies: [debitCurrency],
    paysFromKept: true,
    keepsFromHolder: true,
    checkout: ({ amount, cancelUrl, holder, number, payer: { language }, returnUrl }) =>
      holder === null
        ? refused("Only the customer can give a mandate.")
        : asProvider(
            pageFor({
              gateway,
              customerId: holder.id,
              language,
              first: { number, amount },
              returnUrl,
              cancelUrl,
            }),
          ),
    keep: ({ cancelUrl, customer: { id: customerId, language }, returnUrl }) =>
      asProvider(pageFor({ gateway, customerId, language, first: null, returnUrl, cancelUrl })),
    kept: (customer, parameters) =>
      asProvider(
        Effect.map(
          given(gateway, creditor, customer.id, parameters),
          Option.match({
            onNone: () => [],
            onSome: (mandate) => [{ _tag: "Kept" as const, customerId: customer.id, kept: keptOf(mandate) }],
          }),
        ),
      ),
    returned: (payable, parameters) =>
      asProvider(
        Effect.gen(function* () {
          const { holder } = payable;
          const mandate = holder === null ? Option.none() : yield* given(gateway, creditor, holder.id, parameters);
          if (holder === null || Option.isNone(mandate)) return [];
          return [
            { _tag: "Kept" as const, customerId: holder.id, kept: keptOf(mandate.value) },
            yield* collect(payable, mandate.value.id),
          ];
        }),
      ),
    charge: (payable, token) => {
      const id = Redacted.value(token);
      return isMandateId(id) ? asProvider(Effect.map(collect(payable, id), Array.of)) : noMandate;
    },
    forget: (token) => {
      const id = Redacted.value(token);
      return isMandateId(id) ? asProvider(operation(end(id))) : Effect.void;
    },
    settlements: (since) => asProvider(inquiry(sentSince(gateway, since))),
  };
  return processor;
});

/** What is to be taken next for something, with the mandate for it, if anything is. */
export const underWay = Effect.fn("Debits.underWay")(function* (payableId: PayableId) {
  const { read } = yield* Database;
  const debit = yield* read.query.debits.findFirst({
    where: { payableId, state: { in: ["waiting", "filed"] } },
    columns: { dueOn: true },
    with: {
      file: { columns: { day: true } },
      mandate: { columns: { creditor: true, ending: true, reference: true } },
    },
  });
  if (debit === undefined || debit.mandate === null) return null;
  const { creditor, ending, reference } = debit.mandate;
  return { day: debit.file?.day ?? debit.dueOn, account: ending, mandate: reference, creditorId: creditor.identifier };
});

/** The day on which the debit that a payment is waited for with is taken, if it is one. */
export const dayOf = Effect.fn("Debits.dayOf")(function* (reference: string) {
  const { read } = yield* Database;
  const id = debitIn(reference);
  if (Option.isNone(id)) return null;
  const debit = yield* read.query.debits.findFirst({
    where: { id: id.value },
    columns: { dueOn: true },
    with: { file: { columns: { day: true } } },
  });
  return debit === undefined ? null : (debit.file?.day ?? debit.dueOn);
});

/** Has nothing more taken with a mandate. What waits for a file is left out of it. */
export const end = Effect.fn("Debits.end")(function* (id: MandateId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(mandates)
    .set({ endedAt: now })
    .where(and(eq(mandates.id, id), isNull(mandates.endedAt)));
});
