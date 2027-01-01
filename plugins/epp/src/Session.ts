/**
 * A session at a registry, as RFC 5730 and RFC 5734 describe it: the server greets, and says which objects and extensions it
 * knows; the driver logs in with those of them that it knows as well; each command gets one answer. Every document follows a
 * number that says how long both are together.
 *
 * Registries count the sessions of a registrar. So there is one for each thing that wsctl asks for, and none is kept.
 */
import { Failure, type Http, Random, type Registrar, type Wires } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, HashSet, Option, pipe, Redacted, Schema, String } from "effect";
import type { SecureRandom } from "effect/crypto";

import {
  childrenOf,
  type Element,
  element,
  having,
  namespaces,
  type Prefix,
  read,
  textIn,
  textsIn,
  within,
  written,
} from "./Elements.ts";

export interface Account {
  readonly hostname: Registrar.HostName;
  readonly port: number;
  readonly identity: Http.Identity | null;
  readonly authority: string | null;
  readonly user: string;
  readonly password: Redacted.Redacted;
  /** What the registry calls the operator where it says whose a domain is. */
  readonly registrarId: string;
}

/** What the server answers to a command. */
export interface Answer {
  readonly code: number;
  /** Its own words, with the code by which one finds more. */
  readonly said: string;
  /** What it tells of an object. */
  readonly data: Option.Option<Element>;
  readonly extension: Option.Option<Element>;
}

export interface Session {
  /** Whether the operator is meant where the registry names a registrar. */
  readonly isOurs: (registrarId: string | undefined) => boolean;
  /** Whether both sides know of these objects, or of this extension. */
  readonly knows: (prefix: Prefix) => boolean;
  /** The namespace of an extension of the registry itself, by the end of it. */
  readonly namespaceOf: (extension: string) => Effect.Effect<string, Failure.ModuleError>;
  /** Gives a command, and answers also what the registry refuses. */
  readonly ask: (verb: Element, ...extensions: ReadonlyArray<Element>) => Effect.Effect<Answer, Failure.ModuleError>;
}

/** In bytes. No answer that is understood here comes near it. */
const longest = 1024 * 1024;

const objects = ["domain", "contact", "host"] as const satisfies ReadonlyArray<Prefix>;
const extensions = ["rgp", "secDNS", "fee"] as const satisfies ReadonlyArray<Prefix>;

/** The codes of RFC 5730 for what has nothing to do with the command: the server failed, or has too many sessions. */
const passing: ReadonlyArray<number> = [2400, 2500, 2502];

const Code = Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1000, maximum: 2999 }));

/** A document after the length of both, in four bytes. */
const framed = (document: Uint8Array): Uint8Array => {
  const frame = new Uint8Array(4 + document.length);
  new DataView(frame.buffer).setUint32(0, frame.length);
  frame.set(document, 4);
  return frame;
};

const received = Effect.fnUntraced(function* (wire: Wires.Wire) {
  const header = yield* wire.receive(4);
  const length = new DataView(header.buffer, header.byteOffset).getUint32(0) - 4;
  if (length <= 0) return yield* Failure.undocumented;
  if (length > longest) return yield* Failure.unreachable("The answer is too long.");
  return yield* Effect.flatMap(wire.receive(length), read);
});

/** What is said of each thing that is wrong. What it was told is left out, as that may be a password. */
const wordsOf = (result: Element): ReadonlyArray<string> => [
  ...textsIn(result, "epp", "msg"),
  ...Array.flatMap(childrenOf(result, "epp", "extValue"), (value) => textsIn(value, "epp", "reason")),
];

const answerIn = Effect.fnUntraced(function* (document: Element, transaction: string) {
  const response = yield* Effect.catch(
    Effect.fromOption(within(document, "epp", "response")),
    () => Failure.undocumented,
  );
  const told = textIn(response, "epp", "trID", "clTRID");
  if (told !== undefined && told !== transaction) return yield* Failure.undocumented;
  const results = childrenOf(response, "epp", "result");
  const code = pipe(
    Array.head(results),
    Option.flatMap(({ attributes }) => Schema.decodeUnknownOption(Code)(attributes["code"])),
  );
  if (Option.isNone(code)) return yield* Failure.undocumented;
  const said = pipe(Array.flatMap(results, wordsOf), Array.filter(String.isNonEmpty), Array.dedupe, Array.join(" "));
  return {
    code: code.value,
    said: `${said} (${code.value})`,
    data: within(response, "epp", "resData"),
    extension: within(response, "epp", "extension"),
  } satisfies Answer;
});

/** The passwords and codes in a command. */
const secretsIn = ({ children }: Element): ReadonlyArray<string> =>
  Array.flatMap(children, (child) => {
    if (String.isString(child)) return [];
    return /(?:^|:)pw$/.test(child.name) ? Array.filter(child.children, String.isString) : secretsIn(child);
  });

/** A secret that the server repeats in its words is not repeated here. */
const without = (secrets: ReadonlyArray<string>, said: string): string =>
  Array.reduce(secrets, said, (text, secret) => String.replaceAll(secret, "…")(text));

export const isDone = ({ code }: Answer): boolean => code < 2000;

/** What was answered, if the registry did what it was asked to. */
export const done = (answer: Answer): Effect.Effect<Answer, Failure.ModuleError> =>
  isDone(answer) ? Effect.succeed(answer) : Failure.refused(answer.said);

const transactionLetters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Gives commands over a wire, one after the other. */
const commanding = (wire: Wires.Wire, password: Redacted.Redacted) =>
  Effect.fnUntraced(function* (verb: Element, ...extending: ReadonlyArray<Element>) {
    const transaction = yield* Random.text(20, transactionLetters);
    const command = element(
      "command",
      verb,
      ...(Array.isReadonlyArrayNonEmpty(extending) ? [element("extension", ...extending)] : []),
      element("clTRID", transaction),
    );
    yield* Effect.flatMap(written(command), (document) => wire.send(framed(document)));
    const answer = yield* Effect.flatMap(received(wire), (document) => answerIn(document, transaction));
    const said = without([Redacted.value(password), ...secretsIn(verb)], answer.said);
    return Array.contains(passing, answer.code) ? yield* Failure.unreachable(said) : { ...answer, said };
  });

/** The last part of the name of an extension, such as `idn-1.0`. */
const endOf = (uri: string): string => Array.lastNonEmpty(String.split(/[:/]/)(uri));

/** Whether a registrar is the one with this ID. */
const isSame =
  (registrarId: string) =>
  (one: string | undefined): boolean =>
    one !== undefined && String.toLowerCase(one) === String.toLowerCase(registrarId);

/** Learns what the server knows. */
const greeted = Effect.fnUntraced(function* (wire: Wires.Wire) {
  const menu = yield* Effect.flatMap(received(wire), (document) =>
    Effect.catch(Effect.fromOption(within(document, "epp", "greeting", "svcMenu")), () => Failure.undocumented),
  );
  if (!Array.contains(textsIn(menu, "epp", "version"), "1.0")) {
    return yield* Failure.refused("The server speaks no version of EPP that wsctl knows.");
  }
  const offered = pipe(
    within(menu, "epp", "svcExtension"),
    Option.match({ onNone: () => [], onSome: (some) => textsIn(some, "epp", "extURI") }),
  );
  const languages = textsIn(menu, "epp", "lang");
  const language = Array.findFirst(languages, (one) => /^en\b/i.test(one));
  return {
    language: Option.getOrElse(language, () => languages[0] ?? "en"),
    objects: textsIn(menu, "epp", "objURI"),
    offered,
  };
});

/**
 * Logs in at a registry, does something there, and leaves. Of the extensions of the registry itself those are spoken that
 * `named` has, by the ends of their names.
 */
export const conversing = <A, R>(
  { open }: Wires.Wires["Service"],
  { hostname, identity, authority, password, port, registrarId, user }: Account,
  named: ReadonlyArray<string>,
  work: (session: Session) => Effect.Effect<A, Failure.ModuleError, R>,
) =>
  Effect.gen(function* () {
    const wire = yield* open({ hostname, port, identity, authority });
    const greeting = yield* greeted(wire);
    const spoken = HashSet.fromIterable<string>([...greeting.objects, ...greeting.offered]);
    const knows = (prefix: Prefix) => HashSet.has(spoken, namespaces[prefix]);
    if (!knows("domain")) return yield* Failure.refused("The server has no domains.");

    const namespaceOf = (extension: string) => {
      const alike = Array.filter(greeting.offered, (uri) => endOf(uri) === extension);
      const [only] = alike;
      return alike.length === 1 && only !== undefined
        ? Effect.succeed(only)
        : Failure.refused(`The registry does not offer the extension ${extension}.`);
    };
    const own = yield* Effect.forEach(named, namespaceOf);
    const uris = (name: string, prefixes: ReadonlyArray<Prefix>, others: ReadonlyArray<string>) =>
      pipe(
        [...Array.map(Array.filter(prefixes, knows), (prefix) => namespaces[prefix]), ...others],
        Array.dedupe,
        Array.map((uri) => element(name, uri)),
      );
    const spokenExtensions = uris("extURI", extensions, own);

    const random = yield* Effect.context<SecureRandom.SecureRandom>();
    const command = commanding(wire, password);
    const ask: Session["ask"] = (...asked) => Effect.provide(command(...asked), random);
    yield* Effect.flatMap(
      ask(
        element(
          "login",
          element("clID", user),
          element("pw", Redacted.value(password)),
          element("options", element("version", "1.0"), element("lang", greeting.language)),
          element(
            "svcs",
            ...uris("objURI", objects, []),
            ...(Array.isReadonlyArrayNonEmpty(spokenExtensions) ? [element("svcExtension", ...spokenExtensions)] : []),
          ),
        ),
      ),
      done,
    );
    return yield* work({ isOurs: isSame(registrarId), knows, namespaceOf, ask }).pipe(
      // What was asked for is done by now, or is not. Whoever goes without a word may be counted for a while longer.
      Effect.ensuring(Effect.ignore(Effect.timeout(ask(element("logout")), "5 seconds"))),
    );
  }).pipe(Effect.scoped);

/** What is asked of a transfer. */
export const transferring = (operation: "cancel" | "query" | "request", object: Element): Element =>
  having({ op: operation }, element("transfer", object));
