/**
 * The people of domains, who are objects of their own at a registry (RFC 5733). Whoever makes one gives it its ID. It is made
 * here of everything that is told of them, so the same person has the same ID each time: a repeated order finds the contact
 * that the first one has made, and all domains of a person share one. Who changes is somebody else for the registry.
 */
import { Domain, Failure, Random, Registrar, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Record, Redacted, String } from "effect";
import { Digest } from "effect/crypto";
import { Hex } from "effect/encoding";

import { childrenOf, type Element, element, having, rooted, textIn, textOf, unlessEmpty, within } from "./Elements.ts";
import { done, type Session } from "./Session.ts";

/** In which letters addresses go: in those of ASCII, in any, or both. */
export const Forms = ["int", "loc", "both"] as const;
type Form = (typeof Forms)[number];

/** Letters that are not made of another one and a mark. */
const spelled: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ð: "d",
  Ð: "D",
  þ: "th",
  Þ: "Th",
  ı: "i",
  "’": "'",
  "‘": "'",
  "–": "-",
};

/** The same in the letters of ASCII, as far as they can be told from it. */
const inAscii = (text: string): string =>
  pipe(
    Domain.normalized("NFKD")(text),
    String.replaceAll(/\p{M}/gu, ""),
    String.split(""),
    Array.map((letter) => spelled[letter] ?? letter),
    Array.join(""),
  );

type Person = Registrar.Contacts[Registrar.Role];

/** What a registry is told of somebody, line by line. Nothing is filled in that it can do without. */
const linesOf = (person: Person) => {
  const { city, country, organization, postcode, state, street, streetMore } = Registrar.contactOf(person);
  return {
    name: Domain.nameOf(person),
    organization,
    street: Array.filter([street, streetMore], String.isNonEmpty),
    city,
    state: person.address.area === "" ? "" : state,
    postcode: person.address.postcode === "" ? "" : postcode,
    country,
  };
};
type Lines = ReturnType<typeof linesOf>;

const some = (name: string, text: string) => unlessEmpty(name, text === "" ? [] : [text]);

const postalInfo = (form: "int" | "loc", lines: Lines): Element =>
  having(
    { type: form },
    element(
      "contact:postalInfo",
      element("contact:name", lines.name),
      ...some("contact:org", lines.organization),
      element(
        "contact:addr",
        ...Array.map(lines.street, (line) => element("contact:street", line)),
        element("contact:city", lines.city),
        ...some("contact:sp", lines.state),
        ...some("contact:pc", lines.postcode),
        element("contact:cc", lines.country),
      ),
    ),
  );

const postalInfos = Effect.fnUntraced(function* (form: Form, person: Person) {
  const lines = linesOf(person);
  if (form === "loc") return [postalInfo("loc", lines)];
  const ascii: Lines = {
    name: inAscii(lines.name),
    organization: inAscii(lines.organization),
    street: Array.map(lines.street, inAscii),
    city: inAscii(lines.city),
    state: inAscii(lines.state),
    postcode: inAscii(lines.postcode),
    country: lines.country,
  };
  if (
    /\P{ASCII}/u.test(
      Array.join(
        Array.flatMap(Record.values(ascii), (one) => Array.ensure(one)),
        "",
      ),
    )
  ) {
    return yield* Failure.refused(
      "The registry wants the name and the address of each contact in the letters a to z. Enter them as they are written in these.",
    );
  }
  return form === "int" ? [postalInfo("int", ascii)] : [postalInfo("int", ascii), postalInfo("loc", lines)];
});

const lower = "abcdefghijkmnopqrstuvwxyz";
const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const digits = "23456789";

/** A code for an object. It has a letter of each kind, a digit and a sign, as many registries demand, in 16 characters. */
export const newCode = Effect.gen(function* () {
  const parts = [yield* Random.text(6, lower), yield* Random.text(5, upper), "-", yield* Random.text(4, digits)];
  return Redacted.make(Array.join(parts, ""));
});

export const authInfo = (prefix: "contact" | "domain", code: Redacted.Redacted): Element =>
  element(`${prefix}:authInfo`, element(`${prefix}:pw`, Redacted.value(code)));

/** An ID that was made here. Registries take 3 to 16 characters. */
const own = /^W[0-9A-F]{15}$/;

const encoder = new TextEncoder();

/** The ID of a contact: one letter, and the beginning of the digest of all that is told. */
const idOf = Effect.fnUntraced(function* (registrarId: string, told: ReadonlyArray<Element>) {
  const { digest } = yield* Digest.Digest;
  const all = yield* Effect.orDie(Xml.write(element("told", registrarId, ...told)));
  const bytes = yield* Effect.orDie(digest(Digest.sha256, encoder.encode(all)));
  return `W${pipe(Hex.encode(bytes), String.toUpperCase, String.takeLeft(15))}`;
});

/** Has the registry know somebody, and answers under which ID. */
export const introduced = Effect.fnUntraced(function* (
  { ask, isOurs }: Session,
  registrarId: string,
  {
    extensions,
    form,
    person,
  }: { readonly person: Person; readonly form: Form; readonly extensions: ReadonlyArray<Element> },
) {
  const { email, phone } = Registrar.contactOf(person);
  const told = [
    ...(yield* postalInfos(form, person)),
    element("contact:voice", phone),
    element("contact:email", email),
  ];
  const id = yield* idOf(registrarId, [...told, ...extensions]);
  const made = yield* ask(
    element(
      "create",
      rooted("contact", "create", element("contact:id", id), ...told, authInfo("contact", yield* newCode)),
    ),
    ...extensions,
  );
  if (made.code !== 2302) {
    const { data } = yield* done(made);
    // Some registries give an ID of their own, whatever they are told.
    return Option.getOrElse(
      Option.map(
        Option.flatMap(data, (one) => within(one, "contact", "creData", "id")),
        textOf,
      ),
      () => id,
    );
  }
  // It is there already.
  const { data } = yield* Effect.flatMap(ask(asking(id)), done);
  const owner = Effect.flatMap(Effect.fromOption(data), (found) =>
    Effect.fromOption(within(found, "contact", "infData", "clID")),
  );
  return yield* Effect.matchEffect(owner, {
    onFailure: () => Failure.undocumented,
    onSuccess: (one) =>
      isOurs(textOf(one)) ? Effect.succeed(id) : Failure.refused(`The contact ${id} belongs to another registrar.`),
  });
});

const asking = (id: string): Element => element("info", rooted("contact", "info", element("contact:id", id)));

/** Somebody of whom the registry says nothing. */
export const unknown = Registrar.recordedOf({
  givenName: "",
  familyName: "",
  organization: "",
  email: "",
  phone: "",
  street: "",
  streetMore: "",
  city: "",
  state: "",
  postcode: "",
  country: "",
});

/** What a registrar is told that asks for a contact of another one, as a domain keeps its contacts when it moves. */
const foreign: ReadonlyArray<number> = [2201, 2202];

/** Somebody as the registry has them, in their own letters if it has those. It may leave out most of it. */
export const recorded = Effect.fnUntraced(function* ({ ask }: Session, id: string) {
  const answer = yield* ask(asking(id));
  if (Array.contains(foreign, answer.code)) return unknown;
  const { data } = yield* done(answer);
  const found = yield* Effect.catch(
    Effect.fromOption(data).pipe(Effect.flatMap((one) => Effect.fromOption(within(one, "contact", "infData")))),
    () => Failure.undocumented,
  );
  const forms = childrenOf(found, "contact", "postalInfo");
  const info = Array.findFirst(forms, ({ attributes }) => attributes["type"] === "loc").pipe(
    Option.orElse(() => Array.head(forms)),
    Option.getOrUndefined,
  );
  if (info === undefined) return yield* Failure.undocumented;
  const at = (...path: ReadonlyArray<string>) => textIn(info, "contact", ...path) ?? "";
  const country = String.toUpperCase(at("addr", "cc"));
  const streets = Array.flatMap(Array.fromOption(within(info, "contact", "addr")), (address) =>
    Array.map(childrenOf(address, "contact", "street"), textOf),
  );
  const city = at("addr", "city");
  return Registrar.recordedOf({
    ...Domain.namesOf(at("name"), country),
    organization: at("org"),
    email: textIn(found, "contact", "email") ?? "",
    phone: textIn(found, "contact", "voice") ?? "",
    street: streets[0] ?? "",
    streetMore: Array.join(Array.filter(Array.drop(streets, 1), String.isNonEmpty), ", "),
    city,
    state: at("addr", "sp") || city,
    postcode: at("addr", "pc"),
    country,
  });
});

/**
 * Has the registry forget contacts that were made here and that a domain has no longer. One that other domains still have it
 * keeps by itself, and one that it keeps for another reason does no harm.
 */
export const forgotten = ({ ask }: Session, ids: ReadonlyArray<string>) =>
  Effect.forEach(
    Array.filter(ids, (id) => own.test(id)),
    (id) => ask(element("delete", rooted("contact", "delete", element("contact:id", id)))),
    { discard: true },
  ).pipe(Effect.ignore);
