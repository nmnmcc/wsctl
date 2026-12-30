/** How a product is ordered: the form for it, and what becomes of it in the cart. */
import { Array, Number, Option, pipe, Record, Result, Schema, String, Struct } from "effect";

import { choicesOf, Settings } from "#components/Choices";
import { type KeptCart, KeptDomain, type KeptProduct, CartProduct, languageFor, Quantity } from "#domain/Cart";
import { Cycle } from "#domain/Cycle";
import { domainIn } from "#domain/DomainIdeas";
import { ProductId, StockWaitId } from "#domain/Ids";
import { isWithin } from "#domain/Options";
import { NewItem } from "#domain/OwnCart";
import { expects } from "#domain/Problem";
import type { PromotionCode } from "#domain/Promotions";
import { SshKey } from "#domain/SshKey";
import { type KeptStock, mostAwaited } from "#domain/StockWaits";
import { DomainSource, Look, type StoreProduct } from "#domain/Store";
import { HostName, toLetters } from "#domain/Text";

import type { ProductWish } from "../../routes.ts";
import type { Wanted } from "./Trial.ts";

const { authCode, extras, language, name, years } = KeptDomain.fields;

/** How a domain is come by, and what there is to say of it. */
export const DomainWritten = Schema.Struct({
  source: DomainSource,
  /** What is looked for to find a new name. */
  wanted: Schema.String,
  name,
  years,
  authCode,
  extras,
  language,
});

/** How many of each add-on. None of it means that it is not wanted. */
const Extras = Schema.Record(ProductId, Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 })));

/** So many servers can be configured at once, each by its name. As many can be waited for. */
export const mostServers = mostAwaited;

const Hosts = Schema.Array(HostName).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(mostServers),
  Schema.makeFilter((hosts) => Array.dedupe(hosts).length === hosts.length, expects("unique")),
);

export const Configuration = Schema.Struct({
  quantity: Quantity,
  cycle: Cycle,
  options: Settings,
  addons: Extras,
  /** Nothing if the product has no domain. */
  domain: Schema.NullOr(DomainWritten),
  /** The names of the servers, each of which is ordered by itself. Nothing if the product is none that has such a name. */
  hosts: Schema.NullOr(Hosts),
  /** The key that gets into them. Nothing if it is the password alone. */
  sshKey: Schema.NullOr(SshKey),
  /** Where whoever has configured it goes on. */
  leadsTo: Schema.Literals(["checkout", "cart"]),
});
export type Configuration = typeof Configuration.Type;
export type Written = typeof Configuration.Encoded;

/** What the configuration is about. */
export const Subject = Schema.Struct({
  productId: CartProduct.fields.productId,
  shelf: NewItem.fields.shelf,
  name: NewItem.fields.name,
  look: Look,
  /** The wait at whose end it was kept, if it was sold out. */
  waitId: Schema.NullOr(StockWaitId),
});
export type Subject = typeof Subject.Type;

/** What somebody wanted who has waited for it. */
type Kept = Pick<KeptStock, "choices" | "quantity">;

/** So many of something with an ID. */
interface Counted {
  readonly id: string;
  readonly quantity: number;
}

/** So many of something as an address says it: `id`, or `id:3`. */
const readCounted = (said: string): Counted => {
  const [id, count = "1"] = String.split(said, ":");
  return { id, quantity: Option.getOrElse(Number.parse(count), () => 1) };
};

const printCounted = ({ id, quantity }: Counted): string => (quantity === 1 ? id : `${id}:${quantity}`);

/** What is ordered, for whom it has its price, and with which code. */
interface Ordered extends Omit<Subject, "name" | "shelf"> {
  readonly promotion?: PromotionCode | null;
}

/** What is known of a product before anybody has chosen anything. */
type Offered = Pick<
  StoreProduct,
  "addons" | "naming" | "offers" | "options" | "quantities" | "sources" | "takesKey" | "temporaryUnder"
>;

/** Only what stands to choose from a list is there once. */
const mayBe = ({ kind, ...range }: Offered["options"][number], quantity: number): boolean =>
  kind === "quantity" ? isWithin(range, quantity) : quantity === 1;

/**
 * The product as it is offered at first: as a link wants it or else for the shortest time, with as little as possible. What
 * somebody has waited for counts more than the link. It is for the domain in the cart that nothing is ordered for yet, if
 * there is one.
 */
export const usual = (
  { addons, naming, offers, options, quantities, sources, takesKey }: Offered,
  wish: ProductWish,
  kept: Kept | null = null,
  inCart: string | null = null,
): Written => {
  const { cycle } = Option.getOrElse(
    Array.findFirst(offers, (offer) => offer.cycle === wish.cycle),
    () => offers[0],
  );
  const wishedFor = quantities === "one" ? 1 : (wish.quantity ?? 1);
  const quantity = kept === null ? wishedFor : kept.quantity;
  const choices =
    kept === null
      ? Array.map(wish.choice ?? [], readCounted)
      : Array.map(kept.choices, (choice) => ({ id: choice.value, quantity: choice.quantity }));
  const wanted = Array.map(wish.addon ?? [], readCounted);
  const called = wish.name ?? "";
  return {
    ...(naming === "hostname" && quantities === "several"
      ? { quantity: 1, hosts: Array.makeBy(Math.min(quantity, mostServers), (index) => (index === 0 ? called : "")) }
      : { quantity, hosts: naming === "hostname" ? [called] : null }),
    // A key is safer than a password, so it is what they are asked for.
    sshKey: takesKey ? "" : null,
    leadsTo: "checkout",
    cycle,
    options: Record.fromEntries(
      Array.map(options, (option) => [
        option.id,
        pipe(
          choices,
          Array.findFirst((choice) =>
            Array.some(option.values, ({ id }) => id === choice.id && mayBe(option, choice.quantity)),
          ),
          Option.match({
            onNone: () => ({
              value: option.values[0].id,
              quantity: { select: 1, toggle: 0, quantity: option.minimum }[option.kind],
            }),
            onSome: (choice) => ({ value: choice.id, quantity: choice.quantity }),
          }),
        ),
      ]),
    ),
    addons: Record.fromEntries(
      Array.map(addons, (addon) => [
        addon.id,
        pipe(
          wanted,
          Array.findFirst(
            (one) =>
              one.id === addon.id &&
              (addon.quantities !== "one" || one.quantity === 1) &&
              Array.some(addon.offers, (offer) => offer.with === cycle),
          ),
          Option.match({ onNone: () => 0, onSome: Struct.get("quantity") }),
        ),
      ]),
    ),
    domain: pipe(
      Array.findFirst(
        sources,
        (source) => source === (wish.domain ?? (inCart === null || called !== "" ? undefined : "own")),
      ),
      Option.orElse(() => Array.head(sources)),
      Option.match({
        onNone: () => null,
        onSome: (source) => ({
          source,
          // One that is new is looked for as well, which tells whether somebody can have it.
          wanted: source === "register" ? called : "",
          name: called === "" && source === "own" ? (inCart ?? "") : domainIn(called),
          years: 1,
          authCode: null,
          extras: wish.extra ?? [],
          language: null,
        }),
      }),
    ),
  };
};

/** How the domain of something in the cart is come by. One that is not ordered along with it is there already. */
const sourceOf = (
  host: HostName,
  domains: ReadonlyArray<KeptDomain>,
  { sources, temporaryUnder }: Pick<Offered, "sources" | "temporaryUnder">,
): DomainSource =>
  pipe(
    Array.findFirst(domains, (one) => one.name === host),
    Option.map(({ kind }) => kind),
    Option.filter((kind) => Array.contains(sources, kind)),
    Option.getOrElse(() =>
      temporaryUnder !== null && String.endsWith(`.${temporaryUnder}`)(host) ? "temporary" : "own",
    ),
  );

/** What is in the cart as it was configured. What is offered no longer is as it is at first. */
export const again = (
  offered: Offered,
  { addons, choices, cycle, domain: host, quantity, sshKey }: typeof KeptProduct.Type,
  domains: ReadonlyArray<KeptDomain>,
): Written => {
  const wish = {
    cycle,
    addon: Array.map(addons, (addon) => printCounted({ id: addon.productId, quantity: addon.quantity })),
    ...(host === null
      ? {}
      : { domain: sourceOf(host, domains, offered), name: Option.getOrElse(toLetters(host), () => host) }),
  };
  const { domain, ...written } = usual(offered, wish, { choices, quantity });
  return {
    ...written,
    sshKey: offered.takesKey ? (sshKey ?? null) : null,
    domain:
      domain === null
        ? null
        : {
            ...domain,
            ...pipe(
              Array.findFirst(domains, (one) => one.name === host && one.kind === domain.source),
              Option.match({
                onNone: () => ({}),
                onSome: Struct.pick(["authCode", "extras", "language", "years"]),
              }),
            ),
          },
  };
};

/** How many there are of everything that is chosen. */
const countsOf = ({ addons, hosts, options, quantity }: Written) => ({
  quantity: hosts === null ? quantity : hosts.length,
  choices: Array.flatMap(Record.values(options), (choice): ReadonlyArray<Counted> =>
    choice.quantity === 0 ? [] : [{ id: choice.value, quantity: choice.quantity }],
  ),
  addons: Array.flatMap(Record.toEntries(addons), ([id, count]): ReadonlyArray<Counted> =>
    count === 0 ? [] : [{ id, quantity: count }],
  ),
});

const isIn = (chosen: ReadonlyArray<Counted>, { id, quantity }: Counted): boolean =>
  Array.some(chosen, (one) => one.id === id && one.quantity === quantity);

const lacks = (wanted: ReadonlyArray<string> | undefined, chosen: ReadonlyArray<Counted>): boolean =>
  Array.some(wanted ?? [], (one) => !isIn(chosen, readCounted(one)));

/** The parts of the form in which something is not as the link wants it, as it is offered no longer. */
export const lackingOf = (wish: ProductWish, written: Written) => {
  const { addons, choices, quantity } = countsOf(written);
  const isLacking = {
    domain: wish.domain !== undefined && wish.domain !== written.domain?.source,
    specifications: (wish.quantity ?? quantity) !== quantity || lacks(wish.choice, choices),
    cycle: (wish.cycle ?? written.cycle) !== written.cycle,
    addons: lacks(wish.addon, addons),
  };
  return Array.filter(Struct.keys(isLacking), (part) => isLacking[part]);
};

/**
 * What the address of the product has to say so that whoever opens it finds what is chosen here. What they find there
 * anyway is left out, and so is what is only about whoever has written it, such as the names and the key of servers.
 */
export const wishFor = (product: Offered, written: Written): ProductWish => {
  const first = usual(product, {});
  const before = countsOf(first);
  const { addons, choices, quantity } = countsOf(written);
  const { domain } = written;
  const choice = Array.filterMap(choices, (one) =>
    isIn(before.choices, one) ? Result.failVoid : Result.succeed(printCounted(one)),
  );
  // Only one that is new is still looked for, and an address below a name of the operator is somebody's own.
  const called =
    domain === null || domain.source === "temporary" ? "" : domain.name === "" ? domain.wanted : domain.name;
  return {
    ...(written.cycle === first.cycle ? {} : { cycle: written.cycle }),
    ...(quantity === 1 || !Schema.is(Quantity)(quantity) ? {} : { quantity }),
    ...(Array.isReadonlyArrayEmpty(choice) ? {} : { choice }),
    ...(Array.isReadonlyArrayEmpty(addons) ? {} : { addon: Array.map(addons, printCounted) }),
    ...(domain === null || domain.source === first.domain?.source ? {} : { domain: domain.source }),
    ...(called === "" ? {} : { name: called }),
    ...(domain === null || Array.isReadonlyArrayEmpty(domain.extras) ? {} : { extra: domain.extras }),
  };
};

/** The same in another cycle. An add-on that cannot be had in that goes. */
export const inCycle = (written: Written, { addons }: Pick<StoreProduct, "addons">, cycle: Cycle): Written => ({
  ...written,
  cycle,
  addons: Record.map(written.addons, (count, wanted) =>
    Array.some(addons, ({ id, offers }) => id === wanted && Array.some(offers, (offer) => offer.with === cycle))
      ? count
      : 0,
  ),
});

/** What is configured comes to one entry of a cart, or to one for each server. */
export const productsOf = (
  { addons, cycle, options, quantity, sshKey }: Configuration,
  { productId, waitId }: Pick<Subject, "productId" | "waitId">,
  names: ReadonlyArray<HostName | null>,
): ReadonlyArray<CartProduct> =>
  Array.map(names, (domain) => ({
    ...(waitId === null ? {} : { waitId }),
    ...(sshKey === null ? {} : { sshKey }),
    productId,
    parentId: null,
    quantity,
    cycle,
    domain,
    choices: choicesOf(options),
    addons: Array.flatMap(Record.toEntries(addons), ([id, count]) =>
      count === 0 ? [] : [{ productId: ProductId.make(id), quantity: count }],
    ),
  }));

export const namesOf = ({ domain, hosts }: Configuration): ReadonlyArray<HostName | null> =>
  hosts ?? [domain?.name ?? null];

/** The domain that is ordered with something, if there is one that is not there already. */
export const domainsOf = (domain: Configuration["domain"], { language: reader }: Look): ReadonlyArray<KeptDomain> => {
  if (domain === null) return [];
  const { source: kind, wanted: _, ...terms } = domain;
  // Any other name is there already, or is one of the operator's.
  if (kind !== "register" && kind !== "transfer") return [];
  return [{ ...terms, kind, nameservers: [], language: languageFor(kind, terms.name, terms.language, reader) }];
};

export const wantedOf = (configuration: Configuration, { look, name: called, shelf, ...which }: Subject): Wanted => ({
  items: Array.map(productsOf(configuration, which, namesOf(configuration)), (product) => ({
    product,
    shelf,
    name: called,
  })),
  domains: domainsOf(configuration.domain, look),
});

/** A cart with what is configured and nothing else but the code of a promotion. */
export const cartWith = (
  configuration: Configuration,
  { look, promotion = null, ...which }: Ordered,
  names = namesOf(configuration),
): KeptCart => ({
  products: productsOf(configuration, which, names),
  domains: domainsOf(configuration.domain, look),
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion,
});

/** As much of a configuration as a price can be asked for while it is written. */
export const pricedOf = (written: Written, which: Ordered): Option.Option<KeptCart> =>
  pipe(
    Schema.decodeOption(Configuration)({ ...written, domain: null, hosts: null, sshKey: null }),
    Option.map((configuration) => {
      const chosen = {
        ...configuration,
        domain: Option.getOrNull(Schema.decodeUnknownOption(DomainWritten)(written.domain)),
      };
      const { hosts } = written;
      // A name that is half written is that of a server as well.
      return hosts !== null && Array.isReadonlyArrayNonEmpty(hosts)
        ? cartWith(
            chosen,
            which,
            Array.map(hosts, (host) => Option.getOrNull(Schema.decodeOption(HostName)(host))),
          )
        : cartWith(chosen, which);
    }),
  );
