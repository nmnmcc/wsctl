/** Which code somebody types as their second step, on the page on which they sign in and in the dialog that asks again. */
import { Array, Schema } from "effect";

import type { IconName } from "#components/Icon";
import type { Wording } from "#components/Words";
import { ModuleName } from "#domain/Modules";
import type { StepService } from "#domain/SecondSteps";
import { moduleName } from "#localization/Cells";

export const Typed = Schema.TaggedUnion({
  Authenticator: {},
  /** Of something that a service knows, such as a key. */
  Service: { service: ModuleName },
  /** They have nothing else at hand. */
  Recovery: {},
});
export type Typed = typeof Typed.Type;

interface Asked {
  readonly hasAuthenticator: boolean;
  readonly hasPasskeys: boolean;
  readonly services: ReadonlyArray<StepService>;
}

/** Every code that somebody could type. */
const typable = ({ hasAuthenticator, services }: Asked): ReadonlyArray<Typed> => [
  ...(hasAuthenticator ? [Typed.cases.Authenticator.make({})] : []),
  ...Array.flatMap(services, ({ service, shape }) => (shape === "code" ? [Typed.cases.Service.make({ service })] : [])),
  Typed.cases.Recovery.make({}),
];

/** The services on whose pages somebody shows it. */
export const visited = ({ services }: Asked) =>
  Array.flatMap(services, ({ service, shape }) => (shape === "visit" ? [service] : []));

/** The code that is asked for at first. None is as long as there is something without a code. */
export const firstTyped = (asked: Asked): Typed | null => {
  const [first] = typable(asked);
  const isElsewhere = asked.hasPasskeys || Array.isReadonlyArrayNonEmpty(visited(asked));
  return first === undefined || (first._tag === "Recovery" && isElsewhere) ? null : first;
};

const isSame = Schema.toEquivalence(Typed);

/** What they can type instead. */
export const othersTyped = (asked: Asked, typed: Typed | null) =>
  Array.filter(typable(asked), (one) => typed === null || !isSame(one, typed));

export const typedLabel = ({ messages, naming }: Wording, typed: Typed): string => {
  const { second, security } = messages.entrance;
  return Typed.match(typed, {
    Authenticator: () => second.authenticator,
    Service: ({ service }) => security.steps.code(moduleName(service, naming)),
    Recovery: () => second.recoveryCode,
  });
};

export const typedIcon = ({ _tag }: Typed): IconName =>
  ({ Authenticator: "phone", Service: "key", Recovery: "note" } as const)[_tag];
