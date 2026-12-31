/**
 * What a portal is told of a document: form GST INV-01 in version 1.1, in JSON. Whatever the document is written in, its amounts are
 * in rupees there. None of them is below zero: what is taken off lowers the items that it is taken off from.
 *
 * @see https://einvoice.gst.gov.in
 */
import { Domain, Failure, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Order, pipe, Record, Schema, String, Struct } from "effect";

const { Amount } = Money;
type Amount = Money.Amount.Amount;

type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];

const india = Domain.CountryCode.make("IN");
const rupee = Domain.CurrencyCode.make("INR");

export const types = { invoice: "INV", credit_note: "CRN", debit_note: "DBN" } as const;

/** A tax number without the blanks and signs that people write into it. */
export const bare = (taxId: string): string => String.replace(/[^\dA-Z]/gu, "")(String.toUpperCase(taxId));

/** Two digits for the state, the PAN of the company, and three more signs. */
export const gstinForm = /^\d{2}[\dA-Z]{13}$/u;
const stateOf = String.slice(0, 2);
/** Whoever has no more than a PAN pays income tax, and is not registered for this one. */
const panForm = /^[A-Z]{5}\d{4}[A-Z]$/u;

/** A day as the portals write it. */
export const written = (day: Domain.CalendarDate): string =>
  pipe(day, String.split("-"), Array.reverse, Array.join("/"));

/** The year of the tax begins on 1 April, and is written with both years that it lies in. */
export const financialYearOf = (day: Domain.CalendarDate): string => {
  const [year, month = 0] = Array.map(String.split("-")(day), globalThis.Number);
  const first = month < 4 ? year - 1 : year;
  return `${first}-${String.padStart(2, "0")(`${(first + 1) % 100}`)}`;
};

/** A document that has none of these numbers cannot be registered. The portals make the letters large by themselves. */
const numberForm = /^[1-9A-Z][\dA-Z/-]{0,15}$/u;
/** An invoice that a note names has two characters at least. */
const correctedForm = /^[1-9A-Z][\dA-Z/-]{1,15}$/u;
export const numberOf = ({ number }: Pick<Document, "number">): string => String.toUpperCase(number);

/**
 * A text in one line, without the two signs that the form forbids. What is not in the first plane of Unicode becomes a
 * blank, so that nothing is cut in half.
 */
const plain = (value: string): string =>
  pipe(
    value,
    String.replace(/[^\u{20}-\u{7E}\u{A0}-\u{D7FF}\u{E000}-\u{FFFD}]/gu, " "),
    String.replaceAll('"', "'"),
    String.replaceAll("\\", "/"),
    String.replace(/\s+/gu, " "),
    String.trim,
  );
/** The same, as long as the form wants it. */
const text = (value: string, most: number, least = 1): string =>
  pipe(plain(value), String.slice(0, most), String.trim, String.padEnd(least, "."));

/** What can be done if something on the document itself is wrong. Notes say of their invoice what that says. */
const remedyOf = ({ kind }: Document, change: string): string =>
  kind === "invoice" ? ` Take the invoice back with a credit note, and issue another one once ${change}.` : "";

const pinOf = Effect.fnUntraced(function* (document: Document, whose: "company" | "customer", postcode: string) {
  const digits = String.replace(/\s/gu, "")(postcode);
  return /^[1-9]\d{5}$/u.test(digits)
    ? globalThis.Number(digits)
    : yield* Failure.refused(
        `The address of the ${whose} has no PIN code of six digits.${remedyOf(document, "it has one")}`,
      );
});

/** The lines of an address. Some places have no city, and are then known by their area or their country. */
const addressOf = (
  { area, country, district, lines, locality }: Document["seller"]["address"],
  longestCity: number,
) => {
  const [first = "", ...others] = Array.filter(Array.map([...lines, district], plain), String.isNonEmpty);
  const rest = text(Array.join(others, ", "), 100);
  return {
    Addr1: text(first, 100),
    ...(rest.length < 3 ? {} : { Addr2: rest }),
    Loc: text(plain(locality) || plain(area) || country, longestCity, 3),
  };
};

/** By which names wsctl divides the tax, and which part of it each is. The form has no field for that of a territory. */
type Part = "central" | "integrated" | "state";
const parts: Readonly<Record<string, Part>> = { CGST: "central", SGST: "state", UTGST: "state", IGST: "integrated" };

/** An item in hundredths of a rupee. */
interface Item {
  /** Where it stands on the document. */
  readonly at: number;
  readonly description: string;
  readonly code: string;
  /** What is taxed alike has the same. */
  readonly kind: string;
  /** In thousandths of a percent, of all parts together. */
  readonly rate: number;
  readonly net: Amount;
  readonly discount: Amount;
  readonly central: Amount;
  readonly state: Amount;
  readonly integrated: Amount;
  /** What one half of the tax is more than the other on the document. */
  readonly rounded: Amount;
}

const asOnDocument = Order.mapInput(Order.Number, ({ at }: Item) => at);
const totalOf = (items: ReadonlyArray<Item>, name: Part | "discount" | "net" | "rounded"): Amount =>
  Amount.sumAll(Array.map(items, Struct.get(name)));
const taxableOf = ({ discount, net }: Pick<Item, "discount" | "net">): Amount => Amount.subtract(net, discount);

/** Exchange rates are counted in as many decimals. */
const rateScale = 10 ** 9;

/** Each amount is rounded once, and every sum in the form adds up what stands above it, so that all of them agree. */
const inRupees = ({ currency, exchange }: Pick<Document, "currency" | "exchange">) => {
  const rate = 100n * BigInt(Math.round(exchange.rate * rateScale));
  const whole = 10n ** BigInt(currency.decimals) * BigInt(rateScale);
  return (amount: Amount): Amount => Amount.quotient(BigInt(amount) * rate, whole);
};

const partOf = (name: string): Option.Option<Part> => Record.get(parts, String.toUpperCase(String.trim(name)));

const itemOf = Effect.fnUntraced(function* (
  document: Document,
  amountOf: (amount: Amount) => Amount,
  line: Line,
  at: number,
) {
  const taxes = Array.filter(line.taxes, ({ rate }) => rate > 0);
  const unknown = Array.findFirst(taxes, ({ name }) => Option.isNone(partOf(name)));
  if (Option.isSome(unknown)) {
    return yield* Failure.refused(
      `The portal knows CGST, SGST, UTGST and IGST, and not the tax “${unknown.value.name}”. Choose “GST, divided by state” for India in Settings → Taxes.${remedyOf(document, "the rule is changed")}`,
    );
  }
  const taxOf = (part: Part) => {
    const own = Array.filter(taxes, ({ name }) => Option.contains(partOf(name), part));
    return {
      rate: Number.sumAll(Array.map(own, Struct.get("rate"))),
      amount: amountOf(Amount.sumAll(Array.map(own, Struct.get("amount")))),
    };
  };
  const [central, state] = [taxOf("central"), taxOf("state")];
  if (central.rate !== state.rate) {
    return yield* Failure.refused(
      `CGST and SGST are the same halves of a rate, and not ${central.rate / 1000} % and ${state.rate / 1000} %. Change the tax rule in Settings → Taxes.${remedyOf(document, "it is changed")}`,
    );
  }
  // Where a price contains the tax, or a part of it is taken back, one half can have got more. The portal takes none that differ.
  const half = Amount.min(central.amount, state.amount);
  return {
    at,
    description: line.description,
    code: String.replace(/[\s.]/gu, "")(line.code),
    kind: Array.join([line.category, ...Array.map(taxes, ({ name, rate }) => `${name} ${rate}`)], "\n"),
    rate: Number.sumAll(Array.map(taxes, Struct.get("rate"))),
    net: amountOf(line.net),
    discount: Amount.zero,
    central: half,
    state: half,
    integrated: taxOf("integrated").amount,
    rounded: Amount.subtract(Amount.sum(central.amount, state.amount), Amount.times(half, 2)),
  } satisfies Item;
});

/**
 * Takes what is below zero off from what is taxed alike. What is more than that is left for the end of the form, and what
 * costs nothing is left out.
 */
const lowered = (alike: ReadonlyArray<Item>): { readonly items: ReadonlyArray<Item>; readonly left: Amount } => {
  const charged = Array.filter(alike, ({ net }) => net > 0);
  const whole = Amount.subtract(totalOf(charged, "net"), totalOf(alike, "net"));
  const fitting = Amount.min(whole, totalOf(charged, "net"));
  const discounts = Amount.allocate(fitting, Array.map(charged, Struct.get("net")));
  const items = Array.map(charged, (item, at) => ({ ...item, discount: discounts[at] ?? Amount.zero }));
  const sharesOf = (part: Part) => Amount.allocate(totalOf(alike, part), Array.map(items, taxableOf));
  const [central, state, integrated] = [sharesOf("central"), sharesOf("state"), sharesOf("integrated")];
  return {
    items: Array.map(items, (item, at) => ({
      ...item,
      central: central[at] ?? Amount.zero,
      state: state[at] ?? Amount.zero,
      integrated: integrated[at] ?? Amount.zero,
    })),
    left: Amount.subtract(whole, fitting),
  };
};

/** What the form calls a supply, and by which number it knows the buyer. */
interface Supply {
  readonly kind: "B2B" | "EXPWOP" | "EXPWP" | "SEZWOP";
  readonly gstin: string;
}

const isTaxed = ({ taxes }: Line): boolean => Array.some(taxes, ({ rate }) => rate > 0);

/**
 * What a document is to the portal, or nothing if it wants none of that kind: what is sold in India to somebody who is not
 * registered for the tax, or what is exempt from it. Whether a note belongs there is seen by its invoice.
 */
const supplyOf = Effect.fnUntraced(function* (
  document: Document,
  lines: ReadonlyArray<Line>,
): Effect.fn.Return<Supply | null, Failure.ModuleError> {
  const { buyer } = document;
  if (buyer.address.country !== india) {
    return { kind: Array.some(lines, isTaxed) ? "EXPWP" : "EXPWOP", gstin: "URP" };
  }
  const gstin = bare(buyer.taxId);
  if (gstin === "" || panForm.test(gstin)) return null;
  if (!gstinForm.test(gstin)) {
    return yield* Failure.refused(
      `The tax ID ${buyer.taxId} of the customer is no GSTIN.${remedyOf(document, "the customer has corrected it")}`,
    );
  }
  const categories = Array.map(lines, Struct.get("category"));
  if (Array.contains(categories, "AE")) {
    return yield* Failure.refused(
      "A customer in India owes the tax on this document, which wsctl cannot tell the portal.",
    );
  }
  if (Array.contains(categories, "S")) return { kind: "B2B", gstin };
  // Nothing else that is sold within India is taxed with zero, and still a supply that the portal wants to know of.
  return Array.contains(categories, "Z") ? { kind: "SEZWOP", gstin } : null;
});

/** Both numbers begin with a state, and the tax has to be that between these two. */
const checkStates = (document: Document, { gstin, kind }: Supply, items: ReadonlyArray<Item>) => {
  const isDivided = Array.some(items, ({ central, state }) => central > 0 || state > 0);
  if (kind !== "B2B") {
    return isDivided
      ? Failure.refused(
          `What is sold abroad is taxed with IGST or not at all, and this document has CGST.${remedyOf(document, "the tax rule is changed")}`,
        )
      : Effect.void;
  }
  const isWithin = stateOf(gstin) === stateOf(bare(document.seller.taxId));
  const isIntegrated = Array.some(items, ({ integrated }) => integrated > 0);
  return (isWithin && isIntegrated) || (!isWithin && isDivided)
    ? Failure.refused(
        `The GSTIN ${gstin} of the customer is of ${isWithin ? "the same state as" : "another state than"} that of the company, and the document has ${isWithin ? "IGST" : "CGST and SGST"}, as the address of the customer is elsewhere.${remedyOf(document, "the customer has corrected the address or the tax ID")}`,
      )
    : Effect.void;
};

/** What the form wants instead of a state and a PIN code for a buyer abroad. */
const abroad = { state: "96", pin: 999_999 };

const buyerOf = Effect.fnUntraced(function* (document: Document, { gstin }: Supply) {
  const { address, name } = document.buyer;
  if (address.lines === undefined) {
    return yield* Failure.refused(
      `Only the country of the customer is known, and the portal wants the address.${remedyOf(document, "the customer has entered it")}`,
    );
  }
  const isAbroad = address.country !== india;
  const state = isAbroad ? abroad.state : stateOf(gstin);
  return {
    Gstin: gstin,
    LglNm: text(name, 100, 3),
    Pos: state,
    ...addressOf(address, 100),
    Pin: isAbroad ? abroad.pin : yield* pinOf(document, "customer", address.postcode),
    Stcd: state,
  };
});

/** Codes of services begin so. */
const services = "99";
const codeForm = /^\d{4}(?:\d{2}){0,2}$/u;

const checkCodes = (document: Document, items: ReadonlyArray<Item>) =>
  Option.match(
    Array.findFirst(items, ({ code }) => !codeForm.test(code)),
    {
      onNone: () => Effect.void,
      onSome: ({ code, description }) =>
        Failure.refused(
          `“${text(description, 100)}” ${code === "" ? "has no HSN/SAC" : `has the HSN/SAC ${code}, which does not have 4, 6 or 8 digits`}. It is the classification code of a tax class in Settings → Taxes, such as 998315 for hosting.${remedyOf(document, "everything on it has a tax class with a code")}`,
        ),
    },
  );

/** An amount as a number in JSON, which is written with these decimals again. */
const inForm = (amount: Amount): number => amount / 100;

const elementOf = (item: Item, at: number) => {
  const taxes = Amount.sumAll([item.central, item.state, item.integrated]);
  return {
    SlNo: `${at + 1}`,
    PrdDesc: text(item.description, 300, 3),
    IsServc: String.startsWith(services)(item.code) ? "Y" : "N",
    HsnCd: item.code,
    // Goods need a quantity and a unit, and a document says of neither what it is.
    Qty: 1,
    Unit: "OTH",
    UnitPrice: inForm(item.net),
    TotAmt: inForm(item.net),
    Discount: inForm(item.discount),
    AssAmt: inForm(taxableOf(item)),
    GstRt: item.rate / 1000,
    IgstAmt: inForm(item.integrated),
    CgstAmt: inForm(item.central),
    SgstAmt: inForm(item.state),
    TotItemVal: inForm(Amount.sum(taxableOf(item), taxes)),
  };
};

/** The form in JSON for a company with a GSTIN, or nothing if the portal does not want to know of the document. */
export const fill = Effect.fnUntraced(function* (document: Document, { taken }: InvoiceSystem.Before, company: string) {
  const { buyer, corrects, currency, issuedOn, kind, lines, seller, total } = document;
  const { document: invoice } = Option.getOrElse(
    Array.findFirst(taken, (one) => one.document.kind === "invoice"),
    () => ({ document }),
  );
  const supply = yield* supplyOf(document, invoice.lines);
  if (supply === null) return null;
  if (bare(seller.taxId) !== company) {
    return yield* Failure.refused(
      `The tax ID ${seller.taxId} of the company is not the GSTIN ${company} for which wsctl is connected to the portal.`,
    );
  }
  const number = numberOf(document);
  if (!numberForm.test(number)) {
    return yield* Failure.refused(
      `The number ${document.number} is none that the portal takes: 16 characters at most, which are letters, digits, - and /, and the first is neither 0 nor a sign. Change how numbers look in Settings → Document numbers.${remedyOf(document, "they do")}`,
    );
  }

  // What is taken back was worth in rupees what the invoice said.
  const amountOf = inRupees({ currency, exchange: invoice.exchange });
  const told = yield* Effect.forEach(lines, (line, at) => itemOf(document, amountOf, line, at));
  const groups = Array.map(Record.values(Array.groupBy(told, Struct.get("kind"))), lowered);
  const items = Array.sort(Array.flatMap(groups, Struct.get("items")), asOnDocument);
  // Where nothing is charged there is nothing to register, and the portal takes no form without an item.
  if (Array.isReadonlyArrayEmpty(items)) return null;
  yield* checkCodes(document, items);
  yield* checkStates(document, supply, items);

  const discount = Amount.sumAll(Array.map(groups, Struct.get("left")));
  const taxable = Amount.sumAll(Array.map(items, taxableOf));
  const [central, state, integrated] = [
    totalOf(items, "central"),
    totalOf(items, "state"),
    totalOf(items, "integrated"),
  ];
  const rounded = totalOf(told, "rounded");
  const isAbroad = buyer.address.country !== india;
  const isForeign = isAbroad && currency.code !== rupee;
  return yield* Effect.orDie(
    Schema.encodeEffect(Schema.fromJsonString(Schema.Json))({
      Version: "1.1",
      TranDtls: { TaxSch: "GST", SupTyp: supply.kind, RegRev: "N" },
      DocDtls: { Typ: types[kind], No: number, Dt: written(issuedOn) },
      SellerDtls: {
        Gstin: company,
        LglNm: text(seller.name, 100, 3),
        ...addressOf(seller.address, 50),
        Pin: yield* pinOf(document, "company", seller.address.postcode),
        Stcd: stateOf(company),
      },
      BuyerDtls: yield* buyerOf(document, supply),
      ItemList: Array.map(items, elementOf),
      ValDtls: {
        AssVal: inForm(taxable),
        CgstVal: inForm(central),
        SgstVal: inForm(state),
        IgstVal: inForm(integrated),
        Discount: inForm(discount),
        RndOffAmt: inForm(rounded),
        TotInvVal: inForm(Amount.subtract(Amount.sumAll([taxable, central, state, integrated, rounded]), discount)),
        ...(isForeign
          ? { TotInvValFc: inForm(Amount.quotient(100n * BigInt(total), 10n ** BigInt(currency.decimals))) }
          : {}),
      },
      // The portal does not ask for it, and an invoice from before may have a number that the form has no room for.
      ...(corrects !== null && correctedForm.test(numberOf(corrects))
        ? { RefDtls: { PrecDocDtls: [{ InvNo: numberOf(corrects), InvDt: written(corrects.issuedOn) }] } }
        : {}),
      ...(isAbroad
        ? { ExpDtls: { CntCode: buyer.address.country, ...(isForeign ? { ForCur: currency.code } : {}) } }
        : {}),
    }),
  );
});
