/**
 * What the registries of domains ask beside the registrant. The registrar of a
 * domain says what that is, also one that is a plugin, and the operator says
 * what is asked beside it, so nothing about any extension is known here. What
 * is kept with a domain is checked by what is asked at that moment, as all of
 * it may have changed.
 */
import { Array, Effect, Equal, Option, Predicate, Record } from "effect";

import type { Answers, AskedField } from "#domain/CustomFields";
import { askedWith, parametersOf, type RegistryField, type RegistryValues, valuesOf } from "#domain/RegistryFields";
import type { InEach } from "#domain/Translated";

import { answering } from "./CustomFields.ts";
import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { saidIn } from "./modules/registrars/Fields.ts";
import { known } from "./Operation.ts";
import { registrarOf } from "./plugins/Registry.ts";
import { BroughtCatalogs, type Wording } from "./Wording.ts";

/** Where something is asked: an extension, and the registrar of a domain with it. */
type Place = Pick<typeof tables.tlds.$inferSelect, "questions" | "registrar" | "tld">;

/** The place of a domain, whose registrar may be another one than that of its extension now. */
export const placeOf = Effect.fn("RegistryFields.placeOf")(function* ({
  extension,
  registrar,
}: Pick<typeof tables.domains.$inferSelect, "extension" | "registrar">) {
  const { read } = yield* Database;
  const { questions } = yield* known(
    read.query.tlds.findFirst({ where: { tld: extension }, columns: { questions: true } }),
  );
  return { tld: extension, registrar, questions } satisfies Place;
});

/** The fields that a registrar has for an extension. Without a registrar, staff know what they have to tell. */
export const ofRegistrar = Effect.fn("RegistryFields.ofRegistrar")(function* ({
  registrar,
  tld,
}: Pick<Place, "registrar" | "tld">) {
  if (Predicate.isNull(registrar)) return [];
  const { nature } = yield* registrarOf(registrar);
  const asked = Option.getOrElse(Record.get(nature.fields, tld), (): ReadonlyArray<RegistryField> => []);
  return Array.reduce([...(yield* Effect.flatten(BroughtCatalogs))], asked, (fields, [language, { registryFields }]) =>
    Array.map(fields, saidIn(language, registryFields)),
  );
});

/** What is asked of whoever has a domain. */
export const askedAt = Effect.fn("RegistryFields.askedAt")((place: Place) =>
  Effect.map(ofRegistrar(place), (fields) => askedWith(fields, place.questions)),
);

const only = <A>({ find }: Pick<Wording, "find">, text: InEach<A>): InEach<A> => {
  const found = find(text);
  return found === undefined ? {} : Record.singleton(found.language, found.text);
};

/** A field in the one language of its reader, as nobody needs the others. */
export const readBy =
  (wording: Pick<Wording, "find">) =>
  ({ description, key, name, required, shape }: RegistryField): AskedField => ({
    key,
    required,
    name: only(wording, name),
    description: only(wording, description),
    shape:
      shape._tag === "Choice"
        ? { ...shape, choices: Array.map(shape.choices, ({ text, value }) => ({ value, text: only(wording, text) })) }
        : shape,
  });

/**
 * What a domain has once these answers are taken. The answers that are missing
 * stay as they are kept, and all of it has to be what the registry asks:
 * whoever orders a domain cannot leave it to its registrar to refuse it.
 */
export const answeredAt = Effect.fn("RegistryFields.answeredAt")(function* (
  place: Place,
  kept: RegistryValues,
  answers: Answers,
) {
  const asked = yield* askedAt(place);
  const values = valuesOf(
    yield* answering(
      Array.map(asked, (field) => [field, kept[field.key]]),
      answers,
    ),
  );
  return {
    values,
    /** What the registrar is told of the questions that only the operator asks. */
    parameters: parametersOf(place.questions, values),
    /** Whether something changes that the registry can still be told. */
    isNews: Array.some(asked, ({ isChangeable, key }) => isChangeable && !Equal.equals(kept[key], values[key])),
  };
});
