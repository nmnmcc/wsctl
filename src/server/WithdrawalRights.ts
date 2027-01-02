/** Which private customers can withdraw from a contract by the rules of the operator, and what waits for them until then. */
import { Array, DateTime, Effect, Predicate, Record, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import {
  beginningOf,
  type CartWithdrawal,
  isCharged,
  isOver,
  ruleFor,
  type WithdrawalRight,
  type WithdrawalRule,
  type WithdrawalTerms,
} from "#domain/ContractWithdrawals";
import type { OrderId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import * as Markdown from "#domain/Markdown";
import { companyCountry, type Settings } from "#domain/Settings";
import type { CountryCode, HostName } from "#domain/Text";
import type { Found, Translated } from "#domain/Translated";
import type { DomainStatus, ServiceStatus, Withdrawable } from "#domain/Vocabulary";

import { Actor, asCustomer } from "./Actor.ts";
import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { Account, known, Office } from "./Operation.ts";
import * as OrderReview from "./OrderReview.ts";
import { companyLines } from "./Places.ts";
import { withdrawalPage } from "./Site.ts";
import { type Wording, languagesHere, wordingFor } from "./Wording.ts";

/** What tells whether somebody is a private customer, and where they live. */
interface Buyer {
  readonly address: { readonly country: CountryCode } | null;
  readonly company: string;
  readonly taxId: string;
}

/** The rule for a customer. As long as nobody knows where they are, they count as somebody in the country of the operator. */
export const ruleOf = (settings: Settings, { address, company, taxId }: Buyer): WithdrawalRule | null =>
  ruleFor(settings.withdrawals, { country: address?.country ?? companyCountry(settings), company, taxId });

/** What somebody orders, as far as the right to withdraw from it goes. */
interface Wanted {
  /** Whether they have asked for it to begin before the time to withdraw is over. */
  readonly beginsAtOnce?: boolean | undefined;
  /** Whether it costs nothing, now and later, so that nobody has to be asked. */
  readonly isFree: boolean;
  /** Whether it can wait. What only changes or renews something is done as soon as it is paid. */
  readonly canWait: boolean;
  /** Whether the law gives no right for any of it. */
  readonly isExempt?: boolean;
}

/** What of an order nobody can withdraw from, as the law gives no right for it, and whether that is all of it. */
export const exemptIn = <Product extends { readonly withdrawable: Withdrawable }, Domain>(
  { withdrawalOfDomains }: Pick<Settings, "withdrawalOfDomains">,
  { domains, products }: { readonly products: ReadonlyArray<Product>; readonly domains: ReadonlyArray<Domain> },
) => {
  const exempt = {
    products: Array.filter(products, ({ withdrawable }) => withdrawable === "never"),
    domains: withdrawalOfDomains === "never" ? domains : [],
  };
  return {
    ...exempt,
    isAll: exempt.products.length === products.length && exempt.domains.length === domains.length,
  };
};

/** Whether some services cost a fee for the setup of which nothing goes back once they have begun. */
export const keepsSetup = (
  services: ReadonlyArray<{
    readonly withdrawable: Withdrawable;
    readonly lines: ReadonlyArray<Pick<typeof tables.invoiceItems.$inferSelect, "amount" | "kind">>;
  }>,
): boolean =>
  Array.some(
    services,
    ({ lines, withdrawable }) =>
      withdrawable !== "never" &&
      Amount.sumAll(Array.flatMap(lines, ({ amount, kind }) => (kind === "setup" ? [amount] : []))) > 0,
  );

/** What was priced, as far as `keepsSetup` asks. */
export const sold = <Line>({
  lines,
  product: { withdrawable },
}: {
  readonly lines: ReadonlyArray<Line>;
  readonly product: { readonly withdrawable: Withdrawable };
}) => ({ lines, withdrawable });

type Named = Pick<typeof tables.domains.$inferSelect, "kind" | "name">;

/** Of some domains those that somebody else can take as long as nobody registers them here. */
export const unreservedIn = (domains: ReadonlyArray<Named>): ReadonlyArray<HostName> =>
  Array.flatMap(domains, ({ kind, name }) => (kind === "register" ? [name] : []));

/** What somebody who can withdraw is told of a cart before they order it. */
export const noticeOf = (
  rule: WithdrawalRule | null,
  { canWait, isExempt, isFree }: Required<Pick<Wanted, "canWait" | "isExempt" | "isFree">>,
  {
    domains,
    exempt,
    keepsSetup: hasSetup,
    today,
  }: Pick<CartWithdrawal, "exempt" | "keepsSetup"> & {
    readonly domains: ReadonlyArray<Named>;
    readonly today: CalendarDate.CalendarDate;
  },
): CartWithdrawal | null => {
  if (rule === null) return null;
  const { days } = rule;
  const begins = isFree || isExempt ? "free" : canWait ? "choice" : "must";
  const isAsked = begins === "choice";
  return {
    days,
    begins,
    beginsOn: isAsked ? beginningOf({ begins: "later", days }, today) : null,
    unreserved: isAsked ? unreservedIn(domains) : [],
    keepsSetup: begins !== "free" && hasSetup,
    exempt,
  };
};

/** What the customer is granted with an order. Only they can ask for a beginning, or have it wait. */
export const grant = Effect.fn("WithdrawalRights.grant")(function* ({
  beginsAtOnce = false,
  canWait,
  isExempt = false,
  isFree,
}: Wanted) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const rule = ruleOf(settings, customer);
  if (rule === null || isExempt) return null;
  const right = (begins: WithdrawalRight["begins"]): WithdrawalRight => ({
    days: rule.days,
    begins,
    waited: 0,
    domains: settings.withdrawalOfDomains,
  });
  if (beginsAtOnce) return right("asked");
  if (isFree || !asCustomer(yield* Actor)) return right("unasked");
  return canWait ? right("later") : yield* refuse("begin_not_requested");
});

/** The day on which an order was accepted, where the operator is. */
export const acceptedOn = (acceptedAt: DateTime.Utc | null, { timeZone }: Pick<Settings, "timeZone">) =>
  acceptedAt === null ? null : CalendarDate.ofInstant(DateTime.setZone(acceptedAt, timeZone));

/** What tells of an order whether something in it waits. */
export const ofWait = { columns: { acceptedAt: true, status: true, withdrawal: true } } as const;

type Waiting = Pick<typeof tables.orders.$inferSelect, keyof typeof ofWait.columns>;

/**
 * The day on which something that was ordered begins, if it waits for nothing else than that its customer cannot withdraw
 * from it any more.
 */
export const waitsUntil = (
  { order, status }: { readonly status: DomainStatus | ServiceStatus; readonly order: Waiting | null },
  settings: Settings,
) =>
  status !== "pending" || order?.status !== "active" || order.withdrawal === null
    ? null
    : beginningOf(order.withdrawal, acceptedOn(order.acceptedAt, settings));

/** Whether nothing of an order begins yet, as its customer has not asked for that and can still withdraw. */
export const isHeld = Effect.fn("WithdrawalRights.isHeld")(function* (orderId: OrderId | null) {
  if (Predicate.isNull(orderId)) return false;
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const { acceptedAt, withdrawal } = yield* known(
    read.query.orders.findFirst({ where: { id: orderId }, columns: { acceptedAt: true, withdrawal: true } }),
  );
  return withdrawal?.begins === "later" && !isOver(withdrawal, acceptedOn(acceptedAt, settings), today);
});

/** For how many days something that was ordered waits for that, as far as that is known. */
export const waitedOf = Effect.fn("WithdrawalRights.waitedOf")(function* (orderId: OrderId | null) {
  if (Predicate.isNull(orderId)) return 0;
  const { read } = yield* Database;
  const order = yield* known(read.query.orders.findFirst({ where: { id: orderId }, columns: { withdrawal: true } }));
  return order.withdrawal?.waited ?? 0;
});

/** Whether something that its customer could withdraw from costs them nothing, as they had not asked for it to begin. */
export const isWaived = Effect.fn("WithdrawalRights.isWaived")(function* (orderId: OrderId | null) {
  if (Predicate.isNull(orderId)) return false;
  const { read } = yield* Database;
  const order = yield* read.query.orders.findFirst({ where: { id: orderId }, columns: { withdrawal: true } });
  const right = order?.withdrawal ?? null;
  return right !== null && !isCharged(right);
});

/** Whether what was ordered waits for something else than its payment: for staff, or for the time to withdraw to be over. */
export const isWaiting = Effect.fn("WithdrawalRights.isWaiting")(function* (orderId: OrderId | null) {
  return (yield* OrderReview.awaitsStaff(orderId)) || (yield* isHeld(orderId));
});

/**
 * What private customers are told of their right: in the words of the operator, or else in those that the law proposes. Both
 * have the marks of Markdown.
 */
const toldOf = (
  settings: Settings,
  { days, text }: Pick<WithdrawalRule, "days" | "text">,
  { find, format, language, messages }: Wording,
  /** Where they can withdraw. */
  page: URL,
): Found =>
  find(text) ?? {
    text: messages.document.withdrawal.instructions(
      format.count(days),
      Array.join(
        Array.filter(
          [
            ...Array.map([settings.companyName, ...companyLines(settings, language)], Markdown.escaped),
            settings.companyEmail === null ? "" : `<${settings.companyEmail}>`,
            settings.companyPhone === null ? "" : Markdown.escaped(format.phone(settings.companyPhone)),
          ],
          String.isNonEmpty,
        ),
        "\n",
      ),
      page.href,
    ),
    language,
  };

const wordingIn = (language: Language, settings: Settings) =>
  wordingFor({ language, region: null, timeZone: null }, settings);

/** What visitors read of the right before they order, by the countries in which it holds. */
export const terms = Effect.fn("WithdrawalRights.terms")(function* (language: Language) {
  const { settings } = yield* Office;
  const page = yield* withdrawalPage;
  const wording = yield* wordingIn(language, settings);
  return Array.map(settings.withdrawals, (rule): WithdrawalTerms => ({
    ...Struct.pick(rule, ["countries", "days"]),
    text: toldOf(settings, rule, wording, page),
  }));
});

/**
 * What the confirmation of an order says of the right that came with it, in every language that its reader can have. The
 * customer keeps it with that, so it has all of it: what they have asked for, and what they were told before.
 */
export const confirmation = Effect.fn("WithdrawalRights.confirmation")(function* (
  customer: Buyer,
  { begins, days }: WithdrawalRight,
  { domains, keepsSetup: hasSetup }: Pick<CartWithdrawal, "keepsSetup"> & { readonly domains: ReadonlyArray<Named> },
) {
  const { settings } = yield* Office;
  const page = yield* withdrawalPage;
  const text = ruleOf(settings, customer)?.text ?? {};
  const names = unreservedIn(domains);
  const said = Effect.fnUntraced(function* (language: Language) {
    const wording = yield* wordingIn(language, settings);
    const { format } = wording;
    const { withdrawal } = wording.messages.document;
    const asked = {
      asked: [withdrawal.confirmed(withdrawal.request), ...(hasSetup ? [withdrawal.setup] : [])],
      later: [
        withdrawal.waits,
        ...(Array.isReadonlyArrayEmpty(names)
          ? []
          : [withdrawal.unreserved(format.list(Array.map(names, format.host)))]),
      ],
      waited: [],
      unasked: [],
    }[begins];
    return Array.join([...asked, toldOf(settings, { days, text }, wording, page).text], "\n\n");
  });
  const inEach = yield* Effect.forEach(yield* languagesHere, (language) =>
    Effect.map(said(language), (told) => [language, told] as const),
  );
  return Record.fromEntries(inEach) satisfies Translated;
});
