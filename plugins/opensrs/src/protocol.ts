/**
 * How OpenSRS is spoken to: a document in XML, in which everything is a text,
 * a list, or things by their names, and a signature of it with the key.
 */
import { Failure, Http } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Predicate, Record, Redacted, Result, Schema, Stream } from "effect";
import { Digest } from "effect/crypto";
import { Xml } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

/** What can be said in a request. What is not known is left out. */
export type Said = string | number | Redacted.Redacted | ReadonlyArray<Said> | Things | undefined;
export interface Things {
  readonly [name: string]: Said;
}

const isList = (said: Said): said is ReadonlyArray<Said> => Array.isArray(said);

const item = (key: string, said: Said): Xml.Element => ({
  name: "item",
  attributes: { key },
  children: childrenOf(said),
});

const structure = (name: string, items: ReadonlyArray<Xml.Element>): Xml.Element => ({
  name,
  attributes: {},
  children: items,
});

const assoc = (things: Things): Xml.Element =>
  structure(
    "dt_assoc",
    Array.flatMap(Record.toEntries(things), ([key, said]) => (said === undefined ? [] : [item(key, said)])),
  );

const childrenOf = (said: Said): Xml.Element["children"] => {
  if (Predicate.isString(said) || Predicate.isNumber(said)) return [`${said}`];
  if (said === undefined) return [];
  if (Redacted.isRedacted(said)) return [Redacted.value(said)];
  if (isList(said)) {
    return [
      structure(
        "dt_array",
        Array.map(said, (one, index) => item(`${index}`, one)),
      ),
    ];
  }
  return [assoc(said)];
};

/** What came back. */
type Heard = string | ReadonlyArray<Heard> | { readonly [name: string]: Heard };

const entriesOf = (parent: Xml.Element): ReadonlyArray<readonly [string, Heard]> =>
  Array.map(Xml.children("item")(parent), (child) => [child.attributes["key"] ?? "", heardOf(child)] as const);

const heardOf = (found: Xml.Element): Heard => {
  const things = Option.map(Xml.child("dt_assoc")(found), (one) => Record.fromEntries(entriesOf(one)));
  const list = Option.map(Xml.child("dt_array")(found), (one) => Array.map(entriesOf(one), ([, heard]) => heard));
  return Option.getOrElse(
    Option.orElse<Heard, Heard>(things, () => list),
    () => Xml.text(found),
  );
};

const Reply = Schema.Struct({
  is_success: Schema.Literals(["0", "1"]),
  response_code: Schema.String,
  response_text: Schema.optionalKey(Schema.String),
  attributes: Schema.optionalKey(Schema.Unknown),
});
export type Reply = typeof Reply.Type;

const read = (text: string): Option.Option<Reply> =>
  Result.getSuccess(Xml.parse(text)).pipe(
    Option.flatMap(Xml.child("body")),
    Option.flatMap(Xml.child("data_block")),
    Option.flatMap((block) => Schema.decodeUnknownOption(Reply)(heardOf(block))),
  );

/**
 * OpenSRS or a registry has trouble, still works on an earlier request, or is asked too often, or OpenSRS does not
 * understand what the registry said, so that it may have been done.
 */
const passing = ["300", "310", "350", "404", "436", "437", "486", "702", "703", "704", "705", "720"];
/** The same under a code that stands for anything. */
const passes = /internal (server )?error|retry/i;
/** All is as it was asked for already. */
const nothingToDo = "220";

/** The code and the words with which a request failed. */
export const saidBy = ({ response_code, response_text = "" }: Reply): string => `${response_text} (${response_code})`;

/** What a request that may concern several domains did to each of them. */
const Details = Schema.Struct({
  details: Schema.Record(
    Schema.String,
    Schema.Struct({ ...Reply.fields, is_success: Schema.optionalKey(Reply.fields.is_success) }),
  ),
});

/** What of a reply is not a success, if anything is. */
const failureIn = (reply: Reply): Option.Option<Reply> => {
  if (reply.is_success === "0" && reply.response_code !== nothingToDo) return Option.some(reply);
  const each = Option.match(Schema.decodeUnknownOption(Details)(reply.attributes), {
    onNone: () => [],
    onSome: ({ details }) => Record.values(details),
  });
  return Option.map(
    Array.findFirst(each, ({ is_success, response_code }) => is_success === "0" && response_code !== nothingToDo),
    (one) => ({ ...one, is_success: "0" }),
  );
};

/** Lets a success pass. */
export const succeeded = (reply: Reply): Effect.Effect<Reply, Failure.ModuleError> =>
  Option.match(failureIn(reply), {
    onNone: () => Effect.succeed(reply),
    onSome: (failure) =>
      Array.contains(passing, failure.response_code) ||
      (failure.response_code === "400" && passes.test(failure.response_text ?? ""))
        ? Failure.unreachable(saidBy(failure))
        : Failure.refused(saidBy(failure)),
  });

/** What a reply says beside its success. */
export const attributesIn =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  ({ attributes }: Reply): Effect.Effect<S["Type"], Failure.ModuleError> =>
    Effect.catch(Schema.decodeUnknownEffect(schema)(attributes), () => Failure.undocumented);

export interface Account {
  readonly address: string;
  readonly username: string;
  readonly key: Redacted.Redacted;
}

export interface Request {
  readonly action: string;
  readonly object?: string;
  readonly attributes?: Things;
  /** Where the documentation has the domain beside the attributes. */
  readonly domain?: string;
}

const encoder = new TextEncoder();

/** Sends a request, and reads the reply, whether it is a success or not. */
export const exchange = Effect.fn("OpenSRS.exchange")(function* (
  http: Http.Http["Service"],
  digest: Digest.Digest["Service"],
  { address, key, username }: Account,
  { action, attributes = {}, domain, object = "DOMAIN" }: Request,
) {
  const envelope = structure("OPS_envelope", [
    structure("header", [{ name: "version", attributes: {}, children: ["0.9"] }]),
    structure("body", [structure("data_block", [assoc({ protocol: "XCP", action, object, domain, attributes })])]),
  ]);
  const document = yield* Stream.make<ReadonlyArray<Xml.Event>>(
    { _tag: "Declaration", version: "1.0", encoding: "UTF-8", standalone: false },
    { _tag: "Doctype", name: "OPS_envelope", systemId: "ops.dtd" },
    ...Xml.toEvents(envelope),
  ).pipe(
    Stream.pipeThroughChannel(Xml.encodeString()),
    Stream.mkString,
    Effect.catchTag("XmlError", () => Failure.refused("OpenSRS cannot be told of a character in this request.")),
  );
  const hashed = (text: string) =>
    Effect.orDie(digest.digestHex(Digest.md5, encoder.encode(`${text}${Redacted.value(key)}`)));
  const signature = yield* Effect.flatMap(hashed(document), hashed);
  const answer = yield* Http.exchange(
    http.verifying,
    HttpClientRequest.post(address, {
      headers: { "X-Username": username, "X-Signature": signature },
    }).pipe(HttpClientRequest.bodyText(document, "text/xml")),
  );
  return yield* Option.match(read(answer.text), {
    onNone: () => Http.unreadable("XML")(answer),
    onSome: Effect.succeed,
  });
});
