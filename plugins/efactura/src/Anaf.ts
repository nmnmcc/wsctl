/**
 * How ANAF is spoken to: what it is asked, and what its answers say. It has no codes for what goes wrong, only sentences in
 * Romanian, so those are told apart by their stable words.
 *
 * @see https://mfinante.gov.ro/ro/web/efactura/informatii-tehnice
 */
import { Failure, Http, Xml as Elements } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  ByteSize,
  DateTime,
  Effect,
  Match,
  Option,
  pipe,
  Record,
  type Redacted,
  Result,
  Schema,
  Stream,
  String,
} from "effect";
import { Xml, Zip } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

import { type Credentials, granting } from "./Grants.ts";

/** Where ANAF takes invoices. What the test environment is told has no effect in law. */
const environments = {
  production: "https://api.anaf.ro/prod/FCTEL/rest",
  test: "https://api.anaf.ro/test/FCTEL/rest",
};
export type Environment = keyof typeof environments;

/** An invoice of a company and one of a person have addresses of their own. */
export const Way = Schema.Literals(["upload", "uploadb2c"]);
export type Way = typeof Way.Type;

/** What became of a file that was sent. */
export type Uploaded =
  /** ANAF has it, under this number. */
  | { readonly _tag: "Taken"; readonly number: string }
  /** ANAF does not have it, and does not want it. */
  | { readonly _tag: "Rejected"; readonly words: string }
  /** ANAF does not have it, and wants it later. */
  | { readonly _tag: "Later" }
  /** Nobody knows whether ANAF has it. */
  | { readonly _tag: "Unheard" };

/** How far ANAF is with a file that it has. */
export type Progress =
  | { readonly _tag: "Sealed" }
  | { readonly _tag: "Working" }
  /** The reasons are in a message, if it names one. */
  | { readonly _tag: "Rejected"; readonly words: string; readonly message: string | null };

/** A name that ANAF gives something. The documentation has them as text, and all examples are digits. */
const Name = Schema.Union([Schema.String, Schema.Int]).check(
  Schema.makeFilter((name) => /^\d{1,30}$/u.test(`${name}`), { expected: "digits" }),
);

/** The most pages that are read of a list. Each has 500 entries. */
const mostPages = 200;
const Page = Schema.Struct({
  mesaje: Schema.Array(Schema.Struct({ id: Name, id_solicitare: Name })),
  numar_total_pagini: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: mostPages })),
});
/** What ANAF answers with the status 200 when there is nothing, or something is wrong. */
const Trouble = Schema.Struct({ eroare: Schema.NonEmptyString });
const Listed = Schema.Union([Page, Trouble]);
const Problem = Schema.fromJsonString(Schema.Struct({ message: Schema.NonEmptyString }));

/** An invoice that ANAF has taken for the company, whoever has sent it. */
export interface Message {
  readonly id: string;
  /** The number that the upload got. */
  readonly number: string;
}

/** ANAF takes no larger file, and what it packs is not much more than that. */
const largest = ByteSize.mebibytes(12);
/** An archive has two files. */
const mostFiles = 4;

const said = (words: string) => `ANAF says: ${words}`;

/** What is wrong with the rights of whoever has signed in, or with the settings. That is so for every document. */
const isAboutRights = (words: string): boolean => /\bdrept|^CIF introdus/iu.test(words);
const isTechnical = String.startsWith("A aparut o eroare tehnica");
const isLimit = String.startsWith("S-au facut deja");
const isEmpty = String.startsWith("Nu exista mesaje");

/** Fails with what ANAF says. What another try does not change is for the staff. */
const failing = (words: string): Effect.Effect<never, Failure.ModuleError> =>
  isAboutRights(words) ? Failure.refused(said(words)) : Failure.unreachable(said(words));

/** Fails with an answer that is no result. */
const turnedAway = (answer: Http.Answer): Effect.Effect<never, Failure.ModuleError> =>
  answer.status === 401 || answer.status === 403
    ? Failure.refused(
        `ANAF does not let wsctl in (${answer.status}). Whoever has signed in there needs a role for the company in SPV, and the application the service E-Factura.`,
      )
    : answer.status === 429
      ? Failure.unreachable("ANAF wants no more requests for a minute.")
      : Option.match(Schema.decodeOption(Problem)(answer.text), {
          onNone: () => Http.unreadable("XML")(answer),
          onSome: ({ message }) => failing(message),
        });

const parsed = (text: string): Option.Option<Xml.Element> =>
  Result.getSuccess(Xml.parse(text, { namespaces: "strict" }));

/** An attribute, whatever case its letters have: the documentation does not have the same everywhere. */
const attributeOf = (element: Xml.Element, name: string): string =>
  pipe(
    Record.findFirst(element.attributes, (_, own) => String.toLowerCase(own) === String.toLowerCase(name)),
    Option.match({ onNone: () => "", onSome: ([, value]) => String.trim(value) }),
  );

const everyElement = (element: Xml.Element): ReadonlyArray<Xml.Element> => [
  element,
  ...Array.flatMap(Elements.elementsIn(element), everyElement),
];

/** What a document says that is wrong, each once. */
const errorsIn = (root: Xml.Element): ReadonlyArray<string> =>
  pipe(
    everyElement(root),
    Array.map((element) => attributeOf(element, "errorMessage")),
    Array.filter(String.isNonEmpty),
    Array.dedupe,
  );

/** So many reasons are shown. Whoever has mended those sees the others. */
const mostReasons = 20;
const inLines = (reasons: ReadonlyArray<string>): string => Array.join(Array.take(reasons, mostReasons), "\n");

const uploadedBy = (answer: Http.Answer): Effect.Effect<Uploaded, Failure.ModuleError> => {
  // Whether something is there after an error on the side of ANAF, nobody knows.
  if (answer.status >= 500) return Effect.succeed({ _tag: "Unheard" });
  if (answer.status === 429) return Effect.succeed({ _tag: "Later" });
  if (answer.status >= 400) return turnedAway(answer);
  return Option.match(parsed(answer.text), {
    onNone: () => Effect.succeed<Uploaded>({ _tag: "Unheard" }),
    onSome: (header) => {
      const number = attributeOf(header, "index_incarcare");
      const words = inLines(errorsIn(header));
      if (/^\d{1,30}$/u.test(number)) return Effect.succeed<Uploaded>({ _tag: "Taken", number });
      if (attributeOf(header, "ExecutionStatus") !== "1" || words === "")
        return Effect.succeed<Uploaded>({ _tag: "Unheard" });
      if (isAboutRights(words)) return failing(words);
      return Effect.succeed<Uploaded>(isTechnical(words) ? { _tag: "Later" } : { _tag: "Rejected", words });
    },
  });
};

const progressIn = (answer: Http.Answer): Effect.Effect<Progress, Failure.ModuleError> => {
  if (!Http.isSuccess(answer)) return turnedAway(answer);
  return Option.match(parsed(answer.text), {
    onNone: () => Http.unreadable("XML")(answer),
    onSome: (header) => {
      const words = inLines(errorsIn(header));
      const state = attributeOf(header, "stare");
      const message = attributeOf(header, "id_descarcare");
      if (words !== "") return isLimit(words) ? Effect.succeed<Progress>({ _tag: "Working" }) : failing(words);
      return Match.value(String.toLowerCase(state)).pipe(
        Match.when("ok", () => Effect.succeed<Progress>({ _tag: "Sealed" })),
        Match.when("in prelucrare", () => Effect.succeed<Progress>({ _tag: "Working" })),
        Match.whenOr("nok", "xml cu erori nepreluat de sistem", () =>
          Effect.succeed<Progress>({
            _tag: "Rejected",
            words: state,
            message: /^\d{1,30}$/u.test(message) ? message : null,
          }),
        ),
        Match.orElse(() => Failure.undocumented),
      );
    },
  });
};

/** The documents in an archive. The names of its files are of no use to anybody here. */
const unpacked = (bytes: Uint8Array): Effect.Effect<ReadonlyArray<Xml.Element>, Failure.ModuleError> =>
  Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.take(mostFiles),
    Stream.mapEffect(({ body }) =>
      Stream.limitBytes<Zip.ZipError | Failure.ModuleError, never>(body, largest, () =>
        Stream.fromEffect(Failure.undocumented),
      ).pipe(Stream.decodeText, Stream.mkString),
    ),
    Stream.runCollect,
    Effect.map((files) => Array.getSomes(Array.map(files, parsed))),
    Effect.catchTag("ZipError", () => Failure.undocumented),
  );

const isWorn = ({ status }: Http.Answer): boolean => status === 401;

/** ANAF for one company, asked by whoever has signed in for it. */
export const connect = Effect.fnUntraced(function* ({
  cif,
  environment,
  ...credentials
}: Credentials & { readonly cif: string; readonly environment: Environment }) {
  const { verifying: client } = yield* Http.Http;
  const { after, current, fresh } = yield* granting(client, credentials);
  const base = environments[environment];

  /** Asks with a token, and once more with another one if ANAF turns that away before its time. */
  const asked = Effect.fnUntraced(function* <A>(
    request: HttpClientRequest.HttpClientRequest,
    ask: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<A, Failure.ModuleError>,
    isTurnedAway: (answer: A) => boolean,
  ) {
    const by = (token: Redacted.Redacted) => ask(HttpClientRequest.bearerToken(request, token));
    const token = yield* current;
    const answer = yield* by(token);
    return isTurnedAway(answer) ? yield* Effect.flatMap(after(token), by) : answer;
  });
  const answered = (request: HttpClientRequest.HttpClientRequest) =>
    asked(request, (signed) => Http.exchange(client, signed), isWorn);

  /** One page of the invoices that ANAF has taken for the company in a time. */
  const page = Effect.fnUntraced(function* (from: DateTime.Utc, to: DateTime.Utc, number: number) {
    const answer = yield* answered(
      HttpClientRequest.get(`${base}/listaMesajePaginatieFactura`).pipe(
        HttpClientRequest.setUrlParams({
          startTime: `${DateTime.toEpochMillis(from)}`,
          endTime: `${DateTime.toEpochMillis(to)}`,
          cif,
          pagina: `${number}`,
          filtru: "T",
        }),
      ),
    );
    if (!Http.isSuccess(answer)) return yield* turnedAway(answer);
    const listed = yield* Http.json(Listed)(answer);
    if (!("eroare" in listed))
      return {
        pages: listed.numar_total_pagini,
        messages: Array.map(listed.mesaje, (one): Message => ({ id: `${one.id}`, number: `${one.id_solicitare}` })),
      };
    return isEmpty(listed.eroare) ? { pages: 0, messages: [] } : yield* failing(listed.eroare);
  });

  return {
    /** Gets a new token, by which it is seen that the one that staff have entered still counts. */
    signIn: Effect.asVoid(fresh),

    /** The invoices that ANAF has taken for the company in a time. What it still works on is not among them. */
    taken: Effect.fnUntraced(function* (from: DateTime.Utc, to: DateTime.Utc) {
      const { messages, pages } = yield* page(from, to, 1);
      const others = pages > 1 ? yield* Effect.forEach(Array.range(2, pages), (number) => page(from, to, number)) : [];
      return [...messages, ...Array.flatMap(others, (one) => one.messages)];
    }),

    /** Sends a file. It fails only if ANAF does not have it for sure. */
    upload: Effect.fnUntraced(function* (way: Way, standard: "CN" | "UBL", content: string) {
      const answer = yield* asked(
        HttpClientRequest.post(`${base}/${way}`).pipe(
          HttpClientRequest.setUrlParams({ standard, cif }),
          HttpClientRequest.bodyText(content, "application/xml"),
        ),
        (signed) => Effect.option(Http.exchange(client, signed)),
        Option.exists(isWorn),
      );
      return yield* Option.match(answer, {
        onNone: () => Effect.succeed<Uploaded>({ _tag: "Unheard" }),
        onSome: uploadedBy,
      });
    }),

    /** Asks how far ANAF is with what has a number there. */
    progress: (number: string) =>
      Effect.flatMap(
        answered(
          HttpClientRequest.get(`${base}/stareMesaj`).pipe(HttpClientRequest.setUrlParams({ id_incarcare: number })),
        ),
        progressIn,
      ),

    /** The documents in the archive of a message. */
    message: Effect.fnUntraced(function* (id: string) {
      const opened = yield* asked(
        HttpClientRequest.get(`${base}/descarcare`).pipe(HttpClientRequest.setUrlParams({ id })),
        (signed) => Http.opened(client, signed),
        (answer) => Result.isFailure(answer) && isWorn(answer.failure),
      );
      if (Result.isFailure(opened)) return yield* turnedAway(opened.failure);
      const bytes = yield* opened.success.pipe(
        Stream.limitBytes(largest, () => Stream.fromEffect(Failure.undocumented)),
        Stream.mkUint8Array,
        Effect.timeoutOrElse({
          duration: "2 minutes",
          orElse: () => Failure.unreachable("ANAF sends a message too slowly."),
        }),
      );
      // An archive begins with these two letters. What is wrong comes as JSON, with the same status.
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) return yield* unpacked(bytes);
      const { eroare } = yield* Effect.catch(
        Schema.decodeEffect(Schema.fromJsonString(Trouble))(new TextDecoder().decode(bytes)),
        () => Failure.undocumented,
      );
      return yield* failing(eroare);
    }),
  };
});

/** Why ANAF has rejected a file, by the documents of its message. */
export const reasonsIn = (documents: ReadonlyArray<Xml.Element>): string => inLines(Array.flatMap(documents, errorsIn));

/** Where the number is in an invoice, by the name of its root. Whoever else sends for the company may write CII. */
const numbers: Readonly<Record<string, ReadonlyArray<`{*}${string}`>>> = {
  Invoice: ["{*}ID"],
  CreditNote: ["{*}ID"],
  CrossIndustryInvoice: ["{*}ExchangedDocument", "{*}ID"],
};

/** The number that stands on the invoice among the documents of a message. */
export const invoiceIn = (documents: ReadonlyArray<Xml.Element>): Option.Option<string> =>
  pipe(
    Array.getSomes(
      Array.map(documents, (root) =>
        Option.flatMap(Record.get(numbers, root.localName ?? ""), (path) =>
          Array.reduce(path, Option.some(root), (found, name) => Option.flatMap(found, Xml.child(name))),
        ),
      ),
    ),
    Array.head,
    Option.map((id) => String.trim(Xml.text(id))),
  );
