/** Looks for staff which of some names are free, what they cost the operator, and what they cost customers. */
import { Array, Effect, HashMap, Option, pipe, Predicate, Result, Schema, Stream, String, Struct } from "effect";

import type { Amount } from "#domain/Amount";
import { nameWith, WantedDomain, wholeName } from "#domain/DomainIdeas";
import { entriesIn } from "#domain/DomainList";
import { type DomainLookup, type DomainLookupFilter, type LookedUp, mostLookedUp } from "#domain/DomainLookups";
import type { Money } from "#domain/Money";
import { Extension, extensionOf, type HostName } from "#domain/Text";
import { ComingDomainStatus, LiveDomainStatus } from "#domain/Vocabulary";

import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import * as ExtensionPrices from "./ExtensionPrices.ts";
import { inquiry, Office } from "./Operation.ts";
import { ofCustomer } from "./Reference.ts";
import * as Registration from "./Registration.ts";
import * as Store from "./Store.ts";
import * as Whois from "./Whois.ts";

/** How many extensions are tried if nobody says which. */
const usually = 4;

/** The extensions that somebody has written with spaces or commas between them. */
const extensionsIn = (text: string): ReadonlyArray<Extension> =>
  pipe(
    text,
    String.split(/[\s,;]+/u),
    Array.filter(String.isNonEmpty),
    Array.map((entry) => Schema.decodeOption(Extension)(entry)),
    Array.getSomes,
    Array.dedupe,
  );

/** What is known here of some names: who has one, and what a year of each extension costs. */
const knownOf = (names: ReadonlyArray<HostName>) =>
  inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const ours = yield* read.query.domains.findMany({
        columns: { id: true, name: true },
        with: { customer: ofCustomer },
        where: {
          name: { in: [...names] },
          status: { in: [...LiveDomainStatus.literals, ...ComingDomainStatus.literals] },
        },
      });
      const own = yield* Currencies.standard;
      const exchange = Currencies.exchange(yield* Currencies.list);
      const costs = yield* ExtensionPrices.firstYears(Array.dedupe(Array.getSomes(Array.map(names, extensionOf))));
      return { ours, own, exchange, costs };
    }),
  );

export const lookUp = Effect.fn("DomainLookups.lookUp")(function* (asked: DomainLookupFilter) {
  const { settings } = yield* inquiry(Office);
  const visitor = { customerId: null, language: settings.language } as const;
  const counter = yield* Store.counterFor(visitor);
  const chosen = extensionsIn(asked.extensions ?? "");
  const sold = Array.map(counter.offered, Struct.get("extension"));
  const extensions = Array.isReadonlyArrayNonEmpty(chosen)
    ? chosen
    : Array.take(Array.union(Array.intersection(settings.spotlight, sold), sold), usually);

  const [wanted, others] = Array.partition(entriesIn(asked.names), (entry) =>
    Option.match(Schema.decodeOption(WantedDomain)(entry), {
      onNone: () => Result.fail(entry),
      onSome: (wish) => Result.succeed(wish),
    }),
  );
  const names = pipe(
    Array.flatMap(wanted, (wish) =>
      Option.match(wholeName(wish), {
        onNone: () => Array.getSomes(Array.map(extensions, (extension) => nameWith(wish, extension))),
        onSome: Array.of,
      }),
    ),
    Array.dedupe,
    Array.take(mostLookedUp),
  );
  const { costs, exchange, ours, own } = yield* knownOf(names);

  // Registrars are asked about what is sold here. The registries of other extensions tell as well whether a name is free.
  const told = yield* Registration.check(names);
  const untold = Array.difference(names, Array.map(told, Struct.get("name")));
  const further = yield* Stream.runCollect(Whois.availability(untold));
  const answers = HashMap.fromIterable(Array.map([...told, ...further], (answer) => [answer.name, answer] as const));

  const priced = (amount: Amount | null): Money | null =>
    amount === null ? null : { amount, currency: counter.listed.currency };
  return {
    extensions,
    others,
    names: Array.map(names, (name): LookedUp => {
      const answer = Option.getOrElse(HashMap.get(answers, name), () => ({
        status: "unknown" as const,
        costs: null,
      }));
      const { extension, premium, state } = counter.domainOf(name, answer);
      const first = Option.flatMap(extensionOf(name), (one) => HashMap.get(costs, one));
      const usual = pipe(
        Array.findFirst(extension?.prices ?? [], ({ register }) => Predicate.isNotNull(register)),
        Option.match({ onNone: () => null, onSome: Struct.get("register") }),
      );
      const isPremium = answer.status === "premium";
      const cost = isPremium ? exchange(answer.costs?.register ?? null, own) : Option.getOrNull(first);
      const price = isPremium ? (premium?.register ?? null) : usual;
      return {
        name,
        state: answer.status,
        isOffered: Array.contains(["available", "premium", "unknown"], state) && price !== null,
        cost: answer.status === "taken" || cost === null ? null : { amount: cost, currency: own },
        price: answer.status === "taken" ? null : priced(price),
        domain: pipe(
          Array.findFirst(ours, (one) => one.name === name),
          Option.match({
            onNone: () => null,
            onSome: ({ customer, id }) => ({ id, customer: Struct.pick(customer, ["id", "name"]) }),
          }),
        ),
      };
    }),
  } satisfies DomainLookup;
});
