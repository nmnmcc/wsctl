/**
 * An invented ANAF, as its documentation describes the real one: it registers whatever comes, as often as it comes, works on it
 * for a while, seals or rejects it then, lists what it has sealed, and gives each of its messages as an archive. Tokens are
 * asked for with the refresh token that belongs to them.
 */
import { Http } from "@nmnmcc/wsctl/plugin";
import { services } from "@nmnmcc/wsctl/plugin/testing";
import {
  Array,
  DateTime,
  Effect,
  Layer,
  Number,
  Option,
  pipe,
  Predicate,
  Record,
  Ref,
  type Schema,
  Stream,
  String,
} from "effect";
import { Base64, Zip } from "effect/encoding";
import { HttpClient, HttpClientError, type HttpClientRequest, HttpClientResponse } from "effect/http";

import { cif } from "./documents.ts";

/** What came there, with the parameters of its address and of its form. */
export interface Request {
  readonly call: string;
  readonly said: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: string;
}

/** A file that ANAF has registered. */
export interface File {
  readonly number: string;
  readonly message: string;
  readonly way: string;
  readonly content: string;
  readonly answeredAt: DateTime.Utc | null;
  /** Why it was rejected. */
  readonly errors: ReadonlyArray<string>;
}

/**
 * What goes wrong on the way: the request never comes there, or it does and its answer breaks off, does not come at all, or is
 * another one.
 */
type Fate = "answered" | "unreached" | "lost" | "silent" | (() => Response);

const json = (body: Schema.Json, status = 200) => Response.json(body, { status });
const xml = (body: string) => new Response(body, { headers: { "content-type": "application/xml" } });

const header = (space: string, attributes: string, errors: ReadonlyArray<string> = []) =>
  xml(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><header xmlns="mfp:anaf:dgti:${space}" ${attributes}>${Array.join(
      Array.map(errors, (error) => `<Errors errorMessage="${error}"/>`),
      "",
    )}</header>`,
  );

/** What an upload is answered that ANAF does not want. */
export const unwanted = (error: string) =>
  header("spv:respUploadFisier:v1", `dateResponse="202603040506" ExecutionStatus="1"`, [error]);
/** The same for a question after a file. */
export const unanswered = (error: string) => header("efactura:stareMesajFactura:v1", "", [error]);

/** What ANAF says with the status 200 in place of a list or an archive. */
export const trouble = (eroare: string) => json({ eroare, titlu: "Lista Mesaje" });

export const archive = (files: ReadonlyArray<readonly [name: string, content: string]>) =>
  Stream.fromIterable(Array.map(files, ([name, content]) => Zip.file(name, content))).pipe(
    Stream.pipeThroughChannel(Zip.encode()),
    Stream.mkUint8Array,
    Effect.map((bytes) => new Response(Uint8Array.from(bytes), { headers: { "content-type": "application/zip" } })),
    Effect.orDie,
  );

const signature: readonly [string, string] = [
  "semnatura.xml",
  `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignatureValue>AA==</SignatureValue></Signature>`,
];

/** Each ANAF has its own numbers and tokens, so that several can be told in one database. */
let turn = 0;

export const clientId = "client";
export const clientSecret = "client-secret";

const made = Effect.sync(() => {
  turn += 1;
  return turn * 10_000;
});

export const anaf = Effect.gen(function* () {
  const start = yield* made;
  const entered = `entered-${start}`;
  const log = yield* Ref.make<ReadonlyArray<Request>>([]);
  const files = yield* Ref.make<ReadonlyArray<File>>([]);
  const issued = yield* Ref.make(0);
  const refreshing = yield* Ref.make<ReadonlyArray<string>>([entered]);
  const working = yield* Ref.make<ReadonlyArray<string>>([]);
  const fates = yield* Ref.make<Readonly<Record<string, Fate>>>({});
  const instead = yield* Ref.make<(request: Request) => Response | undefined>(() => undefined);
  const isRotating = yield* Ref.make(false);

  const signIn = Effect.fnUntraced(function* ({ body, headers, said }: Request) {
    const isKnown = headers["authorization"] === `Basic ${Base64.encode(`${clientId}:${clientSecret}`)}`;
    const refresh = said["refresh_token"] ?? "";
    if (!isKnown) return json({ error: "invalid_client" }, 401);
    if (said["grant_type"] !== "refresh_token" || !String.includes("&")(body))
      return json({ error: "invalid_request" }, 400);
    if (!Array.contains(yield* Ref.get(refreshing), refresh))
      return json({ error: "invalid_grant", error_description: "The refresh token has ended." }, 400);
    const count = yield* Ref.updateAndGet(issued, Number.increment);
    const next = { access: `access-${start}-${count}`, refresh: `refresh-${start}-${count}` };
    yield* Ref.update(working, Array.append(next.access));
    const rotates = yield* Ref.get(isRotating);
    yield* Ref.update(refreshing, (before) => [...(rotates ? [] : before), next.refresh]);
    return json({
      access_token: next.access,
      refresh_token: next.refresh,
      token_type: "Bearer",
      expires_in: 7_776_000,
    });
  });

  const registered = Effect.fnUntraced(function* ({ body, call, said }: Request) {
    if (said["cif"] !== cif) return unwanted(`Nu aveti drept in SPV pentru CIF=${said["cif"]}`);
    const isCredit = String.includes("<CreditNote ")(body);
    if (said["standard"] !== (isCredit ? "CN" : "UBL")) return unwanted("Fisierul transmis nu este valid.");
    const all = yield* Ref.updateAndGet(files, (before) => [
      ...before,
      {
        number: `${start + before.length + 1}`,
        message: `${start + before.length + 5001}`,
        way: call,
        content: body,
        answeredAt: null,
        errors: [],
      },
    ]);
    return header(
      "spv:respUploadFisier:v1",
      `dateResponse="202603040506" ExecutionStatus="0" index_incarcare="${start + all.length}"`,
    );
  });

  const stateOf = (file: File) =>
    file.answeredAt === null
      ? `stare="in prelucrare"`
      : `stare="${Array.isReadonlyArrayEmpty(file.errors) ? "ok" : "nok"}" id_descarcare="${file.message}"`;

  const found = Effect.fnUntraced(function* ({ said }: Request) {
    const file = Array.findFirst(yield* Ref.get(files), ({ number }) => number === said["id_incarcare"]);
    return Option.match(file, {
      onNone: () => unanswered(`Nu exista factura cu id_incarcare= ${said["id_incarcare"]}`),
      onSome: (one) => header("efactura:stareMesajFactura:v1", stateOf(one)),
    });
  });

  /** Three entries stand on a page, so that there is more than one now and then. */
  const listed = Effect.fnUntraced(function* ({ said }: Request) {
    const now = DateTime.toEpochMillis(yield* DateTime.now);
    const [from, to] = [Number.Number(said["startTime"]), Number.Number(said["endTime"])];
    if (to > now) return trouble("endTime = nu poate fi in viitor");
    if (from >= to || from < now - 60 * 86_400_000) return trouble("startTime = nu poate fi mai vechi de 60 de zile");
    if (said["cif"] !== cif || said["filtru"] !== "T") return trouble("Nu aveti drept in SPV pentru CIF");
    const all = Array.filter(yield* Ref.get(files), ({ answeredAt, errors }) => {
      const at = answeredAt === null ? null : DateTime.toEpochMillis(answeredAt);
      return at !== null && at >= from && at <= to && Array.isReadonlyArrayEmpty(errors);
    });
    if (Array.isReadonlyArrayEmpty(all)) return trouble("Nu exista mesaje in intervalul selectat");
    const pages = Array.chunksOf(all, 3);
    const page = Number.Number(said["pagina"]);
    return Option.match(Array.get(pages, page - 1), {
      onNone: () => trouble(`Pagina solicitata ${page} este mai mare decat numarul toatal de pagini ${pages.length}`),
      onSome: (entries) =>
        json({
          mesaje: Array.map(entries, ({ message, number }) => ({
            data_creare: "202603040507",
            cif,
            id_solicitare: number,
            detalii: `Factura cu id_incarcare=${number} emisa de cif_emitent=${cif} pentru cif_beneficiar=14399840`,
            tip: "FACTURA TRIMISA",
            id: message,
          })),
          numar_inregistrari_in_pagina: entries.length,
          numar_total_inregistrari_per_pagina: 3,
          numar_total_inregistrari: all.length,
          numar_total_pagini: pages.length,
          index_pagina_curenta: page,
          serial: "1234AA456",
          cui: cif,
          titlu: "Lista Mesaje disponibile",
        }),
    });
  });

  const given = Effect.fnUntraced(function* ({ said }: Request) {
    const file = Array.findFirst(yield* Ref.get(files), ({ message }) => message === said["id"]);
    return yield* Option.match(file, {
      onNone: () => Effect.succeed(trouble(`Pentru id=${said["id"]} nu exista inregistrata nici o factura`)),
      onSome: ({ content, errors, number }) =>
        archive([
          Array.isReadonlyArrayEmpty(errors)
            ? [`${number}.xml`, content]
            : [
                `../../${number}.xml`,
                `<header xmlns="mfp:anaf:dgti:efactura:mesajEroriFactuta:v1" Index_incarcare="${number}" Cif_emitent="${cif}">${Array.join(
                  Array.map(errors, (error) => `<Error errorMessage="${error}"/>`),
                  "",
                )}</header>`,
              ],
          signature,
        ]),
    });
  });

  const answer = (request: Request): Effect.Effect<Response> => {
    const token = request.headers["authorization"] ?? "";
    if (request.call === "POST /anaf-oauth2/v1/token") return signIn(request);
    return Effect.flatMap(Ref.get(working), (tokens) => {
      if (!Array.some(tokens, (one) => token === `Bearer ${one}`))
        return Effect.succeed(new Response("", { status: 401 }));
      const name = String.replace("/test/FCTEL/rest/", "")(request.call);
      if (name === "POST upload" || name === "POST uploadb2c") return registered(request);
      if (name === "GET stareMesaj") return found(request);
      if (name === "GET listaMesajePaginatieFactura") return listed(request);
      return name === "GET descarcare" ? given(request) : Effect.succeed(new Response("", { status: 404 }));
    });
  };

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      const isForm = String.startsWith("application/x-www-form-urlencoded")(request.headers["content-type"] ?? "");
      const received: Request = {
        call: `${request.method} ${url.pathname}`,
        said: Record.fromEntries(isForm ? new URLSearchParams(body) : url.searchParams),
        headers: request.headers,
        body,
      };
      yield* Ref.update(log, Array.append(received));
      const other = (yield* Ref.get(instead))(received);
      const fate = (yield* Ref.get(fates))[nameOf(received.call)] ?? "answered";
      const broken = Effect.fail(brokenAt(request));
      if (fate === "unreached") return yield* broken;
      const response = other ?? (yield* answer(received));
      if (fate === "lost") return yield* broken;
      if (fate === "silent") return yield* Effect.never;
      return HttpClientResponse.fromWeb(request, Predicate.isFunction(fate) ? fate() : response);
    }),
  );

  const http = Layer.succeed(
    Http.Http,
    Http.Http.of({
      verifying: client,
      identified: () => Effect.succeed(client),
      pinned: () => client,
      outward: client,
    }),
  );

  /** Has ANAF work on a file, which it seals unless there is something wrong with it. */
  const work = Effect.fnUntraced(function* (number: string, ...errors: ReadonlyArray<string>) {
    const answeredAt = yield* DateTime.now;
    yield* Ref.update(
      files,
      Array.map((file) => (file.number === number ? { ...file, answeredAt, errors } : file)),
    );
  });

  return {
    services: services(http),
    settings: { environment: "test", cif: `RO${cif}`, clientId, clientSecret, refreshToken: entered },
    /** What ANAF has registered. */
    files: Ref.get(files),
    requests: Ref.get(log),
    /** What was asked so far, by the last part of its address. */
    calls: Effect.map(
      Ref.get(log),
      Array.map(({ call }) => nameOf(call)),
    ),
    work,
    /** The number of a file that somebody else has sent for the company, and that is sealed. */
    strange: Effect.fnUntraced(function* (content: string) {
      const all = yield* Ref.updateAndGet(files, (before) => [
        ...before,
        {
          number: `${start + before.length + 1}`,
          message: `${start + before.length + 5001}`,
          way: "",
          content,
          answeredAt: null,
          errors: [],
        },
      ]);
      const number = `${start + all.length}`;
      yield* work(number);
      return number;
    }),
    /** What becomes from now on of requests, by the last part of their address. */
    meets: (fate: Readonly<Record<string, Fate>>) => Ref.set(fates, fate),
    /** Answers in place of ANAF where it has an answer. */
    says: (other: (request: Request) => Response | undefined) => Ref.set(instead, other),
    /** Ends each refresh token as soon as it is used, which ANAF says that it does not do. */
    rotates: Ref.set(isRotating, true),
    /** Somebody has signed in, and got this refresh token. */
    accepts: (refresh: string) => Ref.update(refreshing, Array.append(refresh)),
    /** Ends all tokens of a kind. */
    ends: (kind: "access" | "refresh") => Ref.set(kind === "access" ? working : refreshing, []),
  };
});

const nameOf = (call: string): string =>
  pipe(
    String.split("/")(call),
    Array.last,
    Option.getOrElse(() => ""),
  );

const brokenAt = (request: HttpClientRequest.HttpClientRequest) =>
  new HttpClientError.HttpClientError({
    reason: new HttpClientError.TransportError({ request, cause: { code: "ECONNRESET" } }),
  });
