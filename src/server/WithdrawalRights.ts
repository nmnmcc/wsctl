/** Which private customers can withdraw from a contract by the rules of the operator, and what waits for them until then. */
import { Array, DateTime, Effect, Predicate, Record, String, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import {
  type CartWithdrawal,
  isCharged,
  isOver,
  ruleFor,
  type WithdrawalRight,
  type WithdrawalRule,
  type WithdrawalTerms,
} from "#domain/ContractWithdrawals";
import type { OrderId } from "#domain/Ids";
import { Language } from "#domain/Language";
import * as Markdown from "#domain/Markdown";
import { companyCountry, type Settings } from "#domain/Settings";
import type { CountryCode } from "#domain/Text";
import type { Found, Translated } from "#domain/Translated";
import type { Withdrawable } from "#domain/Vocabulary";

import { Actor, asCustomer } from "./Actor.ts";
import { Database } from "./database/Database.ts";
import { refuse } from "./Ledger.ts";
import { Account, known, Office } from "./Operation.ts";
import * as OrderReview from "./OrderReview.ts";
import { companyLines } from "./Places.ts";
import { withdrawalPage } from "./Site.ts";
import { type Wording, wordingFor } from "./Wording.ts";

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

/** What somebody who can withdraw is told of a cart before they order it. */
export const noticeOf = (
  rule: WithdrawalRule | null,
  { canWait, isExempt, isFree }: Required<Pick<Wanted, "canWait" | "isExempt" | "isFree">>,
  exempt: ReadonlyArray<string>,
): CartWithdrawal | null =>
  rule === null ? null : { days: rule.days, begins: isFree || isExempt ? "free" : canWait ? "choice" : "must", exempt };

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
            Markdown.escaped(settings.companyPhone ?? ""),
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
  const wording = wordingIn(language, settings);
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
) {
  const { settings } = yield* Office;
  const page = yield* withdrawalPage;
  const text = ruleOf(settings, customer)?.text ?? {};
  const said = (language: Language): string => {
    const wording = wordingIn(language, settings);
    const { withdrawal } = wording.messages.document;
    const asked = {
      asked: [withdrawal.confirmed(withdrawal.request)],
      later: [withdrawal.waits],
      waited: [],
      unasked: [],
    }[begins];
    return Array.join([...asked, toldOf(settings, { days, text }, wording, page).text], "\n\n");
  };
  return Record.fromEntries(
    Array.map(Language.literals, (language) => [language, said(language)]),
  ) satisfies Translated;
});
