/** Whose a new account is at a panel where a customer is one user. */
import { Effect, Option, Result } from "effect";

import { isRefusal, type ModuleError, unreachable } from "../ModuleError.ts";
import type { Account } from "../Panel.ts";

type Finding<A> = Effect.Effect<Option.Option<A>, ModuleError>;

/** How a panel finds people. */
interface People<A> {
  /** Who has the address of the customer. */
  readonly named: Finding<A>;
  /** Who was noted as the customer's, by the name that they were noted with. They may be gone. */
  readonly known: (user: string) => Finding<A>;
  /** By what the panel knows somebody for good, which is what wsctl notes. */
  readonly name: (person: A) => string;
  /** Makes somebody new with the address. */
  readonly add: Effect.Effect<A, ModuleError>;
}

/** It may change: the customer confirms the address. */
export const notTheirs = unreachable(
  "The customer has not confirmed that the address of the account is theirs. Whoever has an address at this panel is taken for the one who confirmed it, so nobody is made or taken with it until then.",
);

/** It changes once staff give that user the address that its customer has now, or another one. */
export const someoneElses = unreachable(
  "The user who has the address of the customer at the panel is that of another customer, whose address it was. Give that user another address at the panel.",
);

/** Takes somebody for the customer's if nobody else has them. */
const taken = <A>({ claim }: Account, { name }: Pick<People<A>, "name">, person: A) =>
  Effect.flatMap(claim(name(person)), (isTheirs) => (isTheirs ? Effect.succeed(person) : someoneElses));

/**
 * Finds whoever has an account of the customer already. All that a panel lets
 * them do with their other accounts, the customer can do with this one here,
 * such as choose a new password. So it is whoever wsctl has noted as theirs.
 * Whoever has their address there is taken only if nobody noted them, as wsctl
 * did not make them, and if the address is known to be the customer's.
 */
export const personAt = Effect.fnUntraced(function* <A>(
  account: Account,
  { known, named, ...people }: Pick<People<A>, "known" | "name" | "named">,
) {
  const { owner, users } = account;
  const noted = yield* Effect.findFirstFilter(users, (user) =>
    Effect.map(
      known(user),
      Result.fromOption(() => user),
    ),
  );
  if (Option.isSome(noted) || !owner.isProven) return noted;
  const found = yield* named;
  return Option.isNone(found) ? found : Option.some(yield* taken(account, people, found.value));
});

/**
 * Finds whoever gets an account, or makes them. Somebody who was there before keeps the password that they have. Nobody
 * is made with an address that is not known to be the customer's: they would know the password of somebody whom the one
 * who has the address is taken for later.
 */
export const personFor = Effect.fnUntraced(function* <A>(account: Account, { add, ...people }: People<A>) {
  const person = yield* personAt(account, people);
  if (Option.isSome(person)) return { person: person.value, isUserKnown: true };
  if (!account.owner.isProven) return yield* notTheirs;
  const made = yield* add.pipe(
    Effect.map((one) => ({ person: one, isUserKnown: false })),
    // Another service of the same order may have come first.
    Effect.catchIf(isRefusal, (refusal) =>
      Effect.flatMap(
        people.named,
        Option.match({
          onNone: () => Effect.fail(refusal),
          onSome: (one) => Effect.succeed({ person: one, isUserKnown: true }),
        }),
      ),
    ),
  );
  yield* taken(account, people, made.person);
  return made;
});
