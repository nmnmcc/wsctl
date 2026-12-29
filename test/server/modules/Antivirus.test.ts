import type { ListenOptions } from "node:net";

import { NodeCrypto, NodeServices } from "@effect/platform-node";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { assert, layer } from "@effect/vitest";
import { Array, ConfigProvider, Effect, FileSystem, Layer, Ref, Stream, String } from "effect";
import * as NetAddress from "effect/net/NetAddress";
import * as Socket from "effect/socket/Socket";

import * as Antivirus from "#server/modules/Antivirus";
import { ModuleError } from "#server/modules/ModuleError";
import { Scanner } from "#server/modules/Scanner";

const encoder = new TextEncoder();
const latin = new TextDecoder("latin1");

/** Answers each who comes by all that they have said so far, until there is something to say, and remembers the last. */
const playing = Effect.fnUntraced(function* (at: ListenOptions, answer: (said: string) => string | null) {
  const heard = yield* Ref.make("");
  const server = yield* NodeSocketServer.make(at);
  yield* Effect.forkScoped(
    server.run((socket) =>
      Effect.gen(function* () {
        const pull = yield* Socket.readerBytes(socket);
        const writer = yield* socket.writer;
        const listen = (before: string): Effect.Effect<void, Socket.SocketError> =>
          Effect.gen(function* () {
            const said = before + Array.join("")(Array.map(yield* pull, (chunk) => latin.decode(chunk)));
            yield* Ref.set(heard, said);
            const told = answer(said);
            return yield* told === null ? listen(said) : writer.write(told);
          });
        yield* listen("");
      }).pipe(Effect.scoped, Effect.ignore),
    ),
  );
  return { heard, address: server.address };
});

const asked = Effect.fnUntraced(function* <A, E, R>(address: string, effect: Effect.Effect<A, E, R | Scanner>) {
  const env = { WSCTL_SCANNER: address };
  const config = ConfigProvider.layer(ConfigProvider.fromEnv({ env }));
  return yield* Effect.provideContext(effect, yield* Layer.build(Layer.provide(Antivirus.layer, config)));
});
const looking = (...chunks: ReadonlyArray<string>) =>
  Scanner.use((scanner) =>
    scanner === null
      ? Effect.die("No scanner is named")
      : scanner.scan(Stream.fromIterable(Array.map(chunks, (chunk) => encoder.encode(chunk)))),
  );
const about = Scanner.use((scanner) => (scanner === null ? Effect.succeed("nobody") : scanner.about));

const inDirectory = Effect.map(
  Effect.flatMap(FileSystem.FileSystem, (files) => files.makeTempDirectoryScoped({ prefix: "scanner" })),
  (directory) => `${directory}/scanner.sock`,
);

/** What ClamAV answers, which takes a file in pieces that say how long they are, up to one of nothing. */
const clamav = (said: string) =>
  said === "zVERSION\0"
    ? "ClamAV 1.4.2/27500/Tue Dec 29 09:00:00 2026\0"
    : !String.startsWith("zINSTREAM\0")(said)
      ? "UNKNOWN COMMAND\0"
      : String.endsWith("\0\0\0\0")(said)
        ? String.includes("harmful")(said)
          ? "stream: Win.Test.Harmful-1 FOUND\0"
          : "stream: OK\0"
        : said.length > 1000
          ? "INSTREAM size limit exceeded. ERROR\0"
          : null;

/** Sockets live in real time. */
const machine = Layer.merge(NodeServices.layer, NodeCrypto.layer);
const inRealTime = { excludeTestServices: true };

layer(machine, inRealTime)("ClamAV", (test) => {
  test.effect("looks at a file in pieces, and is asked who it is", () =>
    Effect.gen(function* () {
      const path = yield* inDirectory;
      const { heard } = yield* playing({ path }, clamav);
      assert.strictEqual(yield* asked(path, about), "ClamAV 1.4.2/27500/Tue Dec 29 09:00:00 2026");
      // A piece of nothing would end the file before its end.
      assert.deepStrictEqual(yield* asked(path, looking("some", "", "thing")), { _tag: "Passed" });
      assert.strictEqual(yield* Ref.get(heard), "zINSTREAM\0\0\0\0\u0004some\0\0\0\u0005thing\0\0\0\0");
      assert.deepStrictEqual(yield* asked(path, looking("something ", "harmful")), {
        _tag: "Found",
        what: "Win.Test.Harmful-1",
      });
    }),
  );

  test.effect("says that a file is too large before it has all of it", () =>
    Effect.gen(function* () {
      const path = yield* inDirectory;
      yield* playing({ path }, clamav);
      const pieces = Array.replicate(String.repeat(600)("a"), 2000);
      assert.deepStrictEqual(yield* asked(path, looking(...pieces)), { _tag: "TooLarge" });
    }),
  );

  test.effect("says what its answers mean", () =>
    Effect.gen(function* () {
      const read = Antivirus.verdictOfClamd;
      assert.deepStrictEqual(yield* read("stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND\0"), {
        _tag: "TooLarge",
      });
      const { detail } = yield* Effect.flip(read("INSTREAM: Can't allocate memory ERROR\0"));
      assert.strictEqual(detail, "INSTREAM: Can't allocate memory ERROR");
    }),
  );

  test.effect("tells that it is away, or ends without a word", () =>
    Effect.gen(function* () {
      const path = yield* inDirectory;
      const away = yield* Effect.flip(asked(path, looking("something")));
      assert.deepInclude(away, { _tag: "ModuleError", reason: "Unreachable" });
      const server = yield* NodeSocketServer.make({ path });
      yield* Effect.forkScoped(server.run((socket) => Effect.scoped(Effect.ignore(socket.reader))));
      assert.instanceOf(yield* Effect.flip(asked(path, looking("something"))), ModuleError);
    }),
  );
});

const end = "\r\n\r\n";
const read = (answer: string) => Antivirus.verdictOfIcap(answer, "the mark");

/** What a server of ICAP answers, which has the file once a piece of nothing has come. */
const icap = (said: string) =>
  String.startsWith("OPTIONS")(said)
    ? `ICAP/1.0 200 OK\r\nMethods: RESPMOD\r\nService: Played 1.0${end}`
    : String.endsWith(`\r\n0${end}`)(said)
      ? String.includes("harmful")(said)
        ? `ICAP/1.0 200 OK\r\nX-Infection-Found: Type=0; Resolution=2; Threat=Win.Test.Harmful-1;\r\nEncapsulated: res-hdr=0, res-body=19${end}HTTP/1.1 403 No${end}`
        : `ICAP/1.0 204 No Content${end}`
      : null;

/** What a scanner answers that gives the file back: the answer of the website as it was said to it, and what follows. */
const givenBack = (said: string, body: string) => {
  const answered = `${String.split(end)(said)[2] ?? ""}${end}`;
  return `ICAP/1.0 200 OK\r\nEncapsulated: res-hdr=0, res-body=${answered.length}${end}${answered}${body}`;
};

/** The address of a scanner that answers as soon as it has the first piece of a file. */
const early = (answer: (said: string) => string) =>
  Effect.map(
    playing({ port: 0, host: "127.0.0.1" }, (said) => (String.includes("4\r\nsome\r\n")(said) ? answer(said) : null)),
    ({ address }) => `icap://${NetAddress.formatSocketAddress(address)}/avscan`,
  );

layer(machine, inRealTime)("A scanner over ICAP", (test) => {
  test.effect("gets the file as the answer of a website, and is asked who it is", () =>
    Effect.gen(function* () {
      const { address: at, heard } = yield* playing({ port: 0, host: "127.0.0.1" }, icap);
      const address = `icap://${NetAddress.formatSocketAddress(at)}/avscan`;
      assert.strictEqual(yield* asked(address, about), "Played 1.0");
      assert.deepStrictEqual(yield* asked(address, looking("some", "thing")), { _tag: "Passed" });
      const said = yield* Ref.get(heard);
      const [head, request = "", answer = "", ...body] = String.split(end)(said);
      assert.include(head, `RESPMOD ${address} ICAP/1.0`);
      // It says where each part begins, so that a wrong number would have the scanner read something else.
      const places = /req-hdr=0, res-hdr=(?<answer>\d+), res-body=(?<body>\d+)/u.exec(head)?.groups;
      assert.strictEqual(Number(places?.["answer"]), request.length + end.length);
      assert.strictEqual(Number(places?.["body"]), request.length + answer.length + 2 * end.length);
      assert.strictEqual(Array.join(body, end), `4\r\nsome\r\n5\r\nthing\r\n0${end}`);
      assert.deepStrictEqual(yield* asked(address, looking("harmful")), {
        _tag: "Found",
        what: "Win.Test.Harmful-1",
      });
    }),
  );

  test.effect("is believed that a file is clean once it has had all of it", () =>
    Effect.gen(function* () {
      // One that says after the first piece that it changes nothing has not seen what comes after it.
      const hasty = yield* early(() => `ICAP/1.0 204 No Content${end}`);
      const endless = Scanner.use((scanner) =>
        scanner === null
          ? Effect.die("No scanner is named")
          : scanner.scan(Stream.concat(Stream.make(encoder.encode("some")), Stream.never)),
      );
      assert.instanceOf(yield* Effect.flip(asked(hasty, endless)), ModuleError);
      // One that gives the beginning back while it reads on, and then ends without a word, has found something later.
      const breaking = yield* early((said) => givenBack(said, "4\r\nsome\r\n"));
      assert.instanceOf(yield* Effect.flip(asked(breaking, looking("some", "thing"))), ModuleError);
      // One that gives back less than it got has cut something out.
      const cutting = yield* early((said) => givenBack(said, `4\r\nsome\r\n0${end}`));
      assert.deepStrictEqual(yield* asked(cutting, looking("some", "thing")), { _tag: "Found", what: null });
    }),
  );

  test.effect("has nothing against a file that it gives back whole, however large that is", () =>
    Effect.gen(function* () {
      const whole = (said: string) =>
        String.endsWith(`\r\n0${end}`)(said)
          ? givenBack(said, Array.join(Array.drop(String.split(end)(said), 3), end))
          : null;
      const { address: at } = yield* playing({ port: 0, host: "127.0.0.1" }, whole);
      const address = `icap://${NetAddress.formatSocketAddress(at)}/avscan`;
      // Each piece could be taken for the end of all, if nobody counted.
      const pieces = Array.replicate(`${String.repeat(300)("a")}\r\n0${end}${String.repeat(300)("a")}`, 200);
      assert.deepStrictEqual(yield* asked(address, looking(...pieces)), { _tag: "Passed" });
    }),
  );

  test.effect("has nothing against a file that it gives back, and something against one that it changes", () =>
    Effect.gen(function* () {
      const answered = `ICAP/1.0 200 OK\r\nEncapsulated: res-hdr=0, res-body=50${end}`;
      assert.deepStrictEqual(yield* read(`${answered}HTTP/1.1 200 OK\r\nX-Wsctl-File: the mark${end}`), {
        _tag: "Passed",
      });
      assert.deepStrictEqual(yield* read(`${answered}HTTP/1.1 403 Forbidden\r\nContent-Type: text/html${end}`), {
        _tag: "Found",
        what: null,
      });
      assert.deepStrictEqual(yield* read(`ICAP/1.0 200 OK\r\nX-Virus-ID: Bad.One${end}`), {
        _tag: "Found",
        what: "Bad.One",
      });
      assert.deepStrictEqual(yield* read(`ICAP/1.0 413 Too large${end}`), { _tag: "TooLarge" });
      const { detail } = yield* Effect.flip(read(`ICAP/1.0 404 Service not found${end}`));
      assert.strictEqual(detail, "ICAP/1.0 404 Service not found");
    }),
  );
});
