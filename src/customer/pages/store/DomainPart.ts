/** The domains of an order: for whom they are registered, for how long, and what each of them can have besides. */
import { Array, Option, Struct } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { SelectField } from "#components/Control";
import type { Wording } from "#components/Words";
import type { KeptDomain } from "#domain/Cart";
import type { CartQuote, Look } from "#domain/Store";
import type { HostName } from "#domain/Text";

import { TermChoice } from "./Domains.ts";
import { OrderPart } from "./OrderPart.ts";
import type { StoreTexts } from "./Shelf.ts";

/** For whom they are: who the order is from, or somebody else who was named. */
export interface ForWhom {
  /** Nothing if the account does not say enough for a registry. */
  readonly usual: string | null;
  readonly other: string | null;
}

export const DomainPart = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  look: Look,
  {
    domains,
    forWhom,
    hrefOf,
    onPick,
    onYears,
    pointing,
    quoted,
  }: {
    readonly domains: Array.NonEmptyReadonlyArray<KeptDomain>;
    readonly forWhom: ForWhom;
    /** Where there is more to choose for one of them. */
    readonly hrefOf: (name: HostName) => string;
    readonly onPick: (who: "usual" | "other" | "another") => M;
    readonly onYears: (domain: KeptDomain, years: number) => M;
    /** To which website of the customer they point, for whoever has one. */
    readonly pointing: C;
    /** What is known of the price of one. */
    readonly quoted: (name: HostName) => Option.Option<CartQuote["domains"][number]>;
  },
) => {
  const {
    cart,
    checkout: { registrant },
    domain: own,
  } = texts;
  const { other, usual } = forWhom;
  const isOnly = domains.length === 1;
  const value = other !== null ? "other" : usual !== null ? "usual" : null;
  return OrderPart(
    h,
    { title: own.title },
    h.div.class("halves").children(
      SelectField<M, "another" | "other" | "usual">(h, words, {
        id: "registrant",
        name: "registrant",
        label: registrant.title,
        isRequired: true,
        value,
        options: [
          ...(usual === null ? [] : [{ value: "usual" as const, label: usual }]),
          ...(other === null ? [] : [{ value: "other" as const, label: other }]),
          { value: "another", label: registrant.other },
        ],
        onPick,
      }),
      pointing,
      ...Array.map(domains, (domain) => {
        const known = quoted(domain.name);
        return h.div
          .key(domain.name)
          .class("stack stack-s")
          .children(
            // What the registry wants more for can only be had year by year.
            !Option.exists(known, ({ premium }) => premium) &&
              // A bundle says for how long its domains are, or its page asks that.
              domain.bundled === undefined &&
              TermChoice(
                h,
                words,
                texts,
                look,
                { ...domain, includedYears: Option.getOrNull(Option.map(known, Struct.get("includedYears"))) },
                isOnly ? own.years : own.yearsOf(words.format.host(domain.name)),
                (years) => onYears(domain, years),
              ),
            h.a
              .attr("href", hrefOf(domain.name))
              .children(isOnly ? cart.more : cart.moreOf(words.format.host(domain.name))),
          );
      }),
    ),
  );
};
