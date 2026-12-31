import { Answers, Importer } from "@nmnmcc/wsctl/plugin";
/** The promotions that can still be used, as the answers of a WHMCS tell of them. */
import { Array, Result, Schema, String } from "effect";

import { addonId, cycleNamed } from "./Catalogue.ts";

const { dayIn, isNothing, isYes, text, yes } = Answers;

const kinds: Readonly<Record<string, string>> = {
  Percentage: "percent",
  "Fixed Amount": "amount",
  "Price Override": "price",
  "Free Setup": "setup",
};

/** What it asks for besides that wsctl has no rule for. */
const further = ["requires", "requiresexisting", "applyonce", "upgrades", "lifetimepromo"];

const isCycle = Schema.is(Importer.Cycle);

/** What there is to sell, by the names that the files have for it. */
interface Sold {
  readonly products: ReadonlySet<string>;
  readonly extensions: ReadonlySet<string>;
}

const wordsIn = (entry: Answers.Entry, name: string): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(text(entry, name), ","), String.trim), String.isNonEmpty);

const promotionOf = (promotion: Answers.Entry, { extensions, products }: Sold) => {
  const wanted = wordsIn(promotion, "appliesto");
  // An add-on has an A before its ID, and an extension can have a D before its name.
  const goods = Array.filter(
    Array.map(wanted, (word) => String.replace(/^A(?=\d+$)/, addonId(""))(word)),
    (id) => products.has(id),
  );
  const names = Array.filter(
    Array.map(wanted, (word) => String.toLowerCase(String.replace(/^D(?=\.)/, "")(word))),
    (name) => extensions.has(name),
  );
  const [cycles, strange] = Array.partition(wordsIn(promotion, "cycles"), (word) => {
    const cycle = cycleNamed(word);
    return isCycle(cycle) ? Result.succeed(cycle) : Result.fail(word);
  });
  const isForBoth = Array.isReadonlyArrayNonEmpty(goods) && Array.isReadonlyArrayNonEmpty(names);
  const isUnclear = !Array.every(wanted, (word) => /^(?:A?\d+|D?\.\S+)$/.test(word));
  const beyond = Array.filter(
    [
      ...further,
      ...(isForBoth || isUnclear ? ["appliesto"] : []),
      ...(Array.isReadonlyArrayNonEmpty(strange) ? ["cycles"] : []),
    ],
    (name) => !Array.contains(["", "0"], text(promotion, name)),
  );
  const kind = kinds[text(promotion, "type")] ?? text(promotion, "type");
  const most = Number(text(promotion, "maxuses"));
  const left = most - Number(text(promotion, "uses"));
  return {
    row: {
      code: text(promotion, "code"),
      kind,
      value: kind === "setup" ? "" : text(promotion, "value"),
      recurring: yes(isYes(promotion, "recurring")),
      renewals: isNothing(text(promotion, "recurfor")) ? "" : text(promotion, "recurfor"),
      cycles: Array.join(cycles, " "),
      products: Array.join(goods, " "),
      extensions: isForBoth ? "" : Array.join(names, " "),
      startsOn: dayIn(promotion, "startdate"),
      endsOn: dayIn(promotion, "expirationdate"),
      maxUses: most > 0 ? `${left}` : "",
      oncePerCustomer: yes(isYes(promotion, "onceperclient")),
      newCustomersOnly: yes(isYes(promotion, "newsignups")),
      presentCustomersOnly: yes(isYes(promotion, "existingclient")),
      // As it says it there, for whoever decides whether it can be used here.
      notes: Array.join(
        Array.filter(
          [
            text(promotion, "notes"),
            Array.join(
              Array.map(beyond, (name) => `${name}=${text(promotion, name)}`),
              " ",
            ),
          ],
          String.isNonEmpty,
        ),
        "\n\n",
      ),
    },
    isUsedUp: most > 0 && left <= 0,
    isForNothing:
      (!isUnclear && Array.isReadonlyArrayNonEmpty(wanted) && goods.length + names.length === 0) ||
      (Array.contains(["percent", "amount"], kind) && isNothing(text(promotion, "value"))),
    isBeyond: Array.isReadonlyArrayNonEmpty(beyond),
  };
};

/** Those that can be used on a day or later, how many more there are, and how many ask for what wsctl cannot see to. */
export const promotionsOf = (promotions: ReadonlyArray<Answers.Entry>, sold: Sold, today: string) => {
  const usable = Array.filter(
    Array.map(promotions, (promotion) => promotionOf(promotion, sold)),
    ({ isForNothing, isUsedUp, row }) => !isUsedUp && !isForNothing && (row.endsOn === "" || row.endsOn >= today),
  );
  return {
    rows: Array.map(usable, ({ row }) => row),
    lapsed: promotions.length - usable.length,
    conditional: Array.filter(usable, ({ isBeyond }) => isBeyond).length,
  };
};
