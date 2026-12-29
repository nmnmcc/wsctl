/** Whose a new account is at a panel that knows people by their address. */
import { Effect, Option, Result } from "effect";

import { isRefusal, type ModuleError, unreachable } from "../ModuleError.ts";
import type { Account } from "../Panel.ts";

type Finding<A> = Effect.Effect<Option.Option<A>, ModuleError>;

/** How a panel finds people. */
interface People<A> {
  /** Who has the address of the customer. */
  readonly named: Finding<A>;
  /** Who has an account of the customer already, by what was kept of that. They may be gone. */
  readonly known: (data: Account["data"]) => Finding<A>;
  /** Makes somebody new with the address. */
  readonly add: Effect.Effect<A, ModuleError>;
}

/** It may change: the customer confirms the address. */
export const notTheirs = unreachable(
  "The customer has not confirmed that the address of the account is theirs. Whoever has an address at this panel is taken for the one who confirmed it, so nobody is made or taken with it until then.",
);

/**
 * Finds whoever has an account of the customer already. All that a panel lets
 * them do with their other accounts, the customer can do with this one here,
 * such as choose a new password. So whoever has the address there is taken only
 * if it is known to be the customer's.
 */
export const personAt = Effect.fnUntraced(function* <A>(
  { others, owner }: Account,
  { known, named }: Pick<People<A>, "known" | "named">,
) {
  const found = owner.isProven ? yield* named : Option.none();
  if (Option.isSome(found)) return found;
  return yield* Effect.findFirstFilter(others, (data) =>
    Effect.map(
      known(data),
      Result.fromOption(() => data),
    ),
  );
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
  return yield* add.pipe(
    Effect.map((made) => ({ person: made, isUserKnown: false })),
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
});
