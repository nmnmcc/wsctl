/**
 * The program that looks for malware in files, if whoever runs wsctl names one in `WSCTL_SCANNER`: ClamAV by the protocol of
 * its daemon (`INSTREAM` in clamd(8)), or any other that speaks ICAP (RFC 3507). It gets each file as it lies in its store,
 * and says what it takes it for. Nothing is encrypted on the way, so it belongs on the same machine or into the same
 * network. Its address comes from the environment, as that of the database does, and nobody who signs in can change it.
 */
import type { NetConnectOpts } from "node:net";

import * as NodeSocket from "@effect/platform-node/NodeSocket";
import { Array, Effect, Layer, Option, pipe, Ref, Stream, String } from "effect";
import { SecureRandom } from "effect/crypto";
import * as Socket from "effect/socket/Socket";

import { Scan } from "#domain/StoredFile";

import * as Variables from "../Variables.ts";
import { ModuleError, refused, unreachable } from "./ModuleError.ts";
import { Scanner, type Scanning, type Verdict } from "./Scanner.ts";

const { Found, Passed, TooLarge } = Scan.cases;
const clean = Passed.make({});
const tooLarge = TooLarge.make({});
/** Names of what is found are short. What somebody else has written into one stays short as well. */
const found = (what: string) => Found.make({ what: String.takeLeft(what, 200) });

/** So long somebody waits until it takes a connection, and until it has said all that it says. */
const patience = "5 seconds";
const mostTime = "3 minutes";

const encoder = new TextEncoder();
const isSocketError = Socket.isSocketError;

const away = ({ message }: Socket.SocketError) => new ModuleError({ reason: "Unreachable", detail: message });

/** What it says is short. One that goes on for longer is no scanner. */
const longestAnswer = 64 * 1024;

/** What a scanner says next, a byte for each character. */
type Pull = Effect.Effect<string, ModuleError>;

/** Reads until something has been said, and answers all of it. */
const heard =
  (isWhole: (text: string) => boolean) =>
  (pull: Pull, before = ""): Effect.Effect<string, ModuleError> =>
    isWhole(before)
      ? Effect.succeed(before)
      : before.length > longestAnswer
        ? unreachable("The scanner says more than one does.")
        : Effect.flatMap(pull, (more) => heard(isWhole)(pull, before + more));

/**
 * Sends something and reads the answer at the same time, as a scanner may have seen enough before it has the whole file, and
 * takes no more then.
 */
const asking = <A, E, R>(
  at: NetConnectOpts,
  said: Stream.Stream<Uint8Array, E, R>,
  hearing: (pull: Pull) => Effect.Effect<A, ModuleError>,
) =>
  Effect.gen(function* () {
    const socket = yield* NodeSocket.makeNet({ ...at, openTimeout: patience });
    const pull = yield* Effect.mapError(Socket.readerBytes(socket), away);
    const writer = yield* socket.writer;
    const decoder = new TextDecoder("latin1");
    const next = Effect.mapBoth(pull, {
      onFailure: away,
      onSuccess: (chunks) =>
        Array.join(
          Array.map(chunks, (chunk) => decoder.decode(chunk)),
          "",
        ),
    });
    const saying = Stream.runForEach(said, writer.write).pipe(Effect.catchIf(isSocketError, () => Effect.void));
    return yield* Effect.raceFirst(hearing(next), Effect.andThen(saying, Effect.never));
  }).pipe(
    Effect.scoped,
    Effect.timeoutOrElse({ duration: mostTime, orElse: () => unreachable("The scanner has not answered in time.") }),
  );

const once = (text: string) => Stream.succeed(encoder.encode(text));

// ClamAV.

const lengthOf = (size: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, size);
  return bytes;
};

/** Commands that begin with a z end with a zero, and so do the answers. */
const isTold = String.endsWith("\0");

/** Reads what ClamAV answers to `INSTREAM`. */
export const verdictOfClamd = (answer: string): Effect.Effect<Verdict, ModuleError> => {
  const said = pipe(answer, String.replaceAll("\0", ""), String.trim);
  if (said === "stream: OK") return Effect.succeed(clean);
  if (String.startsWith("INSTREAM size limit exceeded")(said)) return Effect.succeed(tooLarge);
  const what = /^stream: (?<what>.+) FOUND$/su.exec(said)?.groups?.["what"];
  if (what === undefined) return refused(said);
  // So it calls what its own limits kept it from looking at, if it is set to tell.
  return Effect.succeed(String.startsWith("Heuristics.Limits.Exceeded")(what) ? tooLarge : found(what));
};

const clamd = (at: NetConnectOpts): Scanning => ({
  scan: (content) =>
    asking(
      at,
      pipe(
        content,
        // One without anything in it would be the end.
        Stream.filter(({ length }) => length > 0),
        Stream.flatMap((chunk) => Stream.make(lengthOf(chunk.length), chunk)),
        (chunks) => Stream.concat(once("zINSTREAM\0"), Stream.concat(chunks, Stream.succeed(lengthOf(0)))),
      ),
      heard(isTold),
    ).pipe(Effect.flatMap(verdictOfClamd)),
  about: Effect.map(asking(at, once("zVERSION\0"), heard(isTold)), String.replaceAll("\0", "")),
});

// ICAP.

const end = "\r\n\r\n";

/** The status and the headers that an answer begins with, by their names in small letters. */
const headOf = (answer: string) => {
  const [first, ...lines] = pipe(answer, String.split(end), Array.headNonEmpty, String.split("\r\n"));
  const headers = Array.map(lines, (line) => {
    const [name, ...value] = String.split(":")(line);
    return [String.toLowerCase(name), String.trim(Array.join(value, ":"))] as const;
  });
  return {
    status: /^ICAP\/1\.\d (?<status>\d{3})/u.exec(first)?.groups?.["status"],
    said: first,
    header: (name: string) =>
      Option.getOrUndefined(
        Option.map(
          Array.findFirst(headers, ([one]) => one === name),
          ([, value]) => value,
        ),
      ),
  };
};

/** Whether the scanner has said what it says of the file: all with no content, and otherwise what it makes of the answer too. */
const isJudged = (answer: string) => {
  const parts = String.split(end)(answer);
  return parts.length > (headOf(answer).status === "200" ? 2 : 1);
};

/**
 * Reads how long a file is that a scanner gives back, to its end. It comes in pieces that say before how long they are, up
 * to one of nothing (RFC 9112, 7.1), and they are counted, as a file can look like the end of one anywhere.
 */
const givenBack = (pull: Pull, text: string, bytes = 0): Effect.Effect<number, ModuleError> => {
  const [line, size] = /^(?<size>[\da-f]+)[^\r\n]*\r\n/iu.exec(text) ?? [];
  if (line === undefined || size === undefined) {
    return text.length > 100
      ? refused("The scanner gives back what is no file.")
      : Effect.flatMap(pull, (more) => givenBack(pull, text + more, bytes));
  }
  const length = Number.parseInt(size, 16);
  return length === 0
    ? Effect.succeed(bytes)
    : Effect.flatMap(passed(pull, String.slice(line.length)(text), length + 2), (rest) =>
        givenBack(pull, rest, bytes + length),
      );
};

/** Lets so many bytes go by, and answers what has come after them. */
const passed = (pull: Pull, text: string, count: number): Effect.Effect<string, ModuleError> =>
  text.length >= count
    ? Effect.succeed(String.slice(count)(text))
    : Effect.flatMap(pull, (more) => passed(pull, more, count - text.length));

/**
 * Reads how an answer of a scanner over ICAP begins. It has nothing against a file if it changes nothing, or if it gives
 * the answer back to which the file belonged, which has the mark. Otherwise it puts a page of its own in its place,
 * whether or not it says why.
 */
export const verdictOfIcap = (answer: string, mark: string): Effect.Effect<Verdict, ModuleError> => {
  const { header, said, status } = headOf(answer);
  const infection = header("x-infection-found");
  const threat =
    infection === undefined ? undefined : (/Threat=(?<threat>[^;]+)/u.exec(infection)?.groups?.["threat"] ?? infection);
  const what = threat ?? header("x-virus-id") ?? header("x-violations-found");
  if (what !== undefined) return Effect.succeed(found(what));
  if (status === "204") return Effect.succeed(clean);
  if (status === "413") return Effect.succeed(tooLarge);
  if (status !== "200") return refused(said);
  return Effect.succeed(String.includes(mark)(answer) ? clean : Found.make({ what: null }));
};

const icap = (at: NetConnectOpts, url: URL, random: SecureRandom.SecureRandom["Service"]): Scanning => {
  const head = (method: string, more: ReadonlyArray<string>) =>
    Array.join(
      [
        `${method} ${url.href} ICAP/1.0`,
        `Host: ${url.host}`,
        "User-Agent: wsctl",
        "Allow: 204",
        "Connection: close",
        ...more,
      ],
      "\r\n",
    ) + end;
  const asked = `GET http://wsctl.invalid/file HTTP/1.1\r\nHost: wsctl.invalid${end}`;
  return {
    scan: (content) =>
      Effect.flatMap(random.uuidV4(), (mark) => {
        const answered = `HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nX-Wsctl-File: ${mark}${end}`;
        const places = `req-hdr=0, res-hdr=${asked.length}, res-body=${asked.length + answered.length}`;
        return Effect.flatMap(Ref.make({ bytes: 0, isAll: false }), (sent) => {
          const chunks = pipe(
            content,
            Stream.filter(({ length }) => length > 0),
            Stream.tap(({ length }) => Ref.update(sent, ({ bytes }) => ({ bytes: bytes + length, isAll: false }))),
            Stream.flatMap((chunk) =>
              Stream.make(encoder.encode(`${chunk.length.toString(16)}\r\n`), chunk, encoder.encode("\r\n")),
            ),
          );
          // Before the end goes out, it is noted that all of the file has gone, so that no answer to it can come before.
          const ending = Effect.as(
            Ref.update(sent, ({ bytes }) => ({ bytes, isAll: true })),
            encoder.encode(`0${end}`),
          );
          const said = Stream.concat(
            once(head("RESPMOD", [`Encapsulated: ${places}`]) + asked + answered),
            Stream.concat(chunks, Stream.fromEffect(ending)),
          );
          return asking(at, said, (pull) =>
            Effect.gen(function* () {
              const answer = yield* heard(isJudged)(pull);
              const verdict = yield* verdictOfIcap(answer, mark);
              if (verdict._tag !== "Passed") return verdict;
              // It can say of a part that it has something against it, but only of all of the file that it has nothing.
              const { header, status } = headOf(answer);
              const isBack = status === "200" && !String.includes("null-body")(header("encapsulated") ?? "");
              const [, , ...body] = String.split(end)(answer);
              const back = isBack ? yield* givenBack(pull, Array.join(body, end)) : 0;
              const { bytes, isAll } = yield* Ref.get(sent);
              if (isBack) return isAll && back === bytes ? clean : Found.make({ what: null });
              return isAll ? clean : yield* refused("The scanner has answered before it had the file.");
            }),
          );
        });
      }),
    about: asking(at, once(head("OPTIONS", ["Encapsulated: null-body=0"])), heard(String.includes(end))).pipe(
      Effect.flatMap((answer) => {
        const { header, said, status } = headOf(answer);
        return status === "200" ? Effect.succeed(header("service") ?? header("server") ?? "ICAP") : refused(said);
      }),
    ),
  };
};

const usualPorts = { "clamd:": 3310, "icap:": 1344 } as const;

/** How the program at an address is spoken to: a path leads to the socket of ClamAV on the same machine. */
const speaking = (address: string, random: SecureRandom.SecureRandom["Service"]): Scanning => {
  const url = URL.parse(address);
  if (url === null) return clamd({ path: address });
  // An IPv6 address has brackets only within a URL.
  const host = String.replaceAll(/[[\]]/gu, "")(url.hostname);
  return url.protocol === "icap:"
    ? icap({ host, port: url.port === "" ? usualPorts["icap:"] : +url.port }, url, random)
    : clamd({ host, port: url.port === "" ? usualPorts["clamd:"] : +url.port });
};

export const layer = Layer.effect(
  Scanner,
  Effect.gen(function* () {
    const address = yield* Variables.scanner.config;
    const random = yield* SecureRandom.SecureRandom;
    return Option.match(address, { onNone: () => null, onSome: (named) => speaking(named, random) });
  }),
);
