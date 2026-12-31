/**
 * An invented KSeF: it opens what is sealed for it, checks the token and every hash, keeps the invoices that it takes, and
 * calls a second one with the same seller, kind and number a duplicate, as the documentation of the real one says.
 */
import { json, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Ref, Schema, String } from "effect";
import { Cipher, Digest, KeyFormat, KeyWrap, Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

/** Made with openssl for these tests, and valid until 2099. */
const key = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC0KEbAsl28CtXA
QgAZQ8XCsxeqlBaLxJ+J8yohuinX1E+pR6moC5aiqidNvRwwZY8O2qwVRA4og6g3
QKOqGGmj6TsoGWA6APSfHhZQYz3sOmMXI3oCaTqltGS/8XEbkJKr930xMsG59OBh
/RQfGWl7OA/LZKSCwOh0G4K3FOwZkZ5UO1jwuG7WQtbFH0oQu6pjotfeFDA2kkU6
IulsedNsfk7WNgNbY335F60K0laExAzStV6zEId8eVyS3Ec23/CpKv4kgV7mNpy2
VVKcR9ZLxmuN7rWK1PM8clG+GywMEpTKLYtvvFQ4BL8eIrpYMKfstfRxDSQCvNfc
YaGI+TppAgMBAAECggEACw3em4PGQxvCFlgmY+Z367Sr+tQ31u8jX+ZK+0NOPndB
RRCH3S8K2OPKYhd8s46DuuRZgzuIB93eNDez4yO41a0hq1n1QNHesKW6tkeEnOpP
OrP7UEsPJWw+c1WX/FpAWatno91qrCOVogWSlr7rLTuZIoCEJJ68FKW8fUncG8xs
ZBNRJZ2PESdG0xRcAG36UcQY6/sBL+cJu2E5E+MUguaVqdODzltm1bT+RiKwbfVb
jYAT1tp/M/ekLIiv/I1o7l2sCG8xWWJv7ZFyM3v9KXbSuWaYuThB58ksSgkYMw9z
cGMHbReXAfWKMxmChdJhUr3IrfIWuXkvXq3pthaSNQKBgQDoYX8xFjqLv36o2k93
JR2amaVVP7mudnW3avDv9i4fKPHt6dLlsSaYmqMRR7hWEH/qB1vKwdxT2HwLdlZ7
CDPmPAlBPzb+spMFZSamFLwCcrjqV7Suy5UgUk72o3JKTlFCBg5KwBwlwBZ5KSn2
d1Pl4Q/szgUK4WvyiKKLPP7nrQKBgQDGd+8eY1n8cdQctLQYEg32mGMaPXcIVl7x
08gfns5wrBMtqle2RT26LvV2DNsp10IEuSJksZGGvMegAlGX9uEKTB3YU77Lj/pn
55dhZaZtyPqmGwG5ul1Op4r6AbIdHKZATHCf1jg7OsPAxH7wxUl7rPHfOpPPHo1u
p33PEzilLQKBgQDBAiGjgqPz6IRp+JEiE4jIHK9u4/P0TN2vDzq5BA8AwIBYq+oH
7yBwhZfFRX18tk2X8q6x9Fxso5U76/keTQzWQK0rLTcfSvDD/WShcv1JR0IBGgGv
YNYmt1ZwkgbeYrgpD2CVg4SdcjL4RVFeLXRYrZsNg3w6skp3cjcXUP0jLQKBgCqE
lx2Tezuxxxc/PzXI6GTj0JdWg6Gtnzl/fWgIxYEt3A30aEYMH2U7mipoJquYCfSp
FM0tnVeYKcwFsyUzJpLmK56kkkNZ3PNVkgCzniv22nurXXtEiajIC+XzZw0FjjhI
J/iWFAXcWQN7FRbPrSZprod8LR46FWKXT0SFgaUhAoGBAL2H6NiMGzHc70rc8HzP
8z+31vc3U5ePPSb8GXZFA12SmzDVEHJSYaDq9cAWdxQd3uLOwKYMwu5BefrpgnB9
t+ygMyiDzutccbgDASKbosEwhJj8VWr4Fw4mFQ2IViWaljjwP5ujQ0H5ca6jgzM7
cUosvsOd5KuycZo6f3XJi9zy
-----END PRIVATE KEY-----`;
const certificate =
  "MIIDGzCCAgOgAwIBAgIUL+AE6nmvSPt2QAx0rAqLpp3npfcwDQYJKoZIhvcNAQELBQAwHDEaMBgGA1UEAwwRSW52ZW50ZWQgbWluaXN0cnkwIBcNMjYwMTAxMDAwMDAwWhgPMjA5OTEyMzEwMDAwMDBaMBwxGjAYBgNVBAMMEUludmVudGVkIG1pbmlzdHJ5MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtChGwLJdvArVwEIAGUPFwrMXqpQWi8SfifMqIbop19RPqUepqAuWoqonTb0cMGWPDtqsFUQOKIOoN0Cjqhhpo+k7KBlgOgD0nx4WUGM97DpjFyN6Amk6pbRkv/FxG5CSq/d9MTLBufTgYf0UHxlpezgPy2SkgsDodBuCtxTsGZGeVDtY8Lhu1kLWxR9KELuqY6LX3hQwNpJFOiLpbHnTbH5O1jYDW2N9+RetCtJWhMQM0rVesxCHfHlcktxHNt/wqSr+JIFe5jactlVSnEfWS8Zrje61itTzPHJRvhssDBKUyi2Lb7xUOAS/HiK6WDCn7LX0cQ0kArzX3GGhiPk6aQIDAQABo1MwUTAdBgNVHQ4EFgQUMiHSJ25EbiAV+AXQhJJTJL9NDSkwHwYDVR0jBBgwFoAUMiHSJ25EbiAV+AXQhJJTJL9NDSkwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAVvtMVIJuiRAgbw/4AZUhTNk0oN/JONNs3cttJLE3RqQ9HLnGzr8qHPPg5LS9BQFns/mp7LL1XUkxRQgwrkCBPmnCi30irTF1Pfxh/zYwOStaxcHM08AvfAORORqCFBv1/UljpDWh75EOp1rh7oCaDqUXxjzxn7Aq/NhtUET8tIpsG2MXwYzkkRHex6wVIh4by5vcNEPYFLoDvPVYLG62PvOhsYhaLk3OfUrOIElrnJx/HRQahM7HWZWi8CAE18orUKj9CgQJKaG51vOoVaGq0kfFt+Fw3BIs9R/N5MQUbjYrvtAe2QdBxJCFP6X+YeyvPopM1NsvUlFyao6uRhTO4A==";

export const token = "20260104-EC-0123456789-ABCDEF0123-45|nip-1234563218|0123456789abcdef";
export const nip = "1234563218";

const decoded = (text: string) => Effect.orDie(Effect.fromResult(Base64.decode(text)));
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const named = (kind: string, count: number) => `20260304-${kind}-${String.padStart(10, "0")(`${count}`)}-ABCDEF0123-45`;

const Signing = Schema.Struct({
  challenge: Schema.String,
  contextIdentifier: Schema.Struct({ type: Schema.String, value: Schema.String }),
  encryptedToken: Schema.String,
  publicKeyId: Schema.String,
});
const Opening = Schema.Struct({
  formCode: Schema.Struct({
    systemCode: Schema.Literal("FA (3)"),
    schemaVersion: Schema.Literal("1-0E"),
    value: Schema.Literal("FA"),
  }),
  encryption: Schema.Struct({
    encryptedSymmetricKey: Schema.String,
    initializationVector: Schema.String,
    publicKeyId: Schema.String,
  }),
});
const Sending = Schema.Struct({
  invoiceHash: Schema.String,
  invoiceSize: Schema.Int,
  encryptedInvoiceHash: Schema.String,
  encryptedInvoiceSize: Schema.Int,
  encryptedInvoiceContent: Schema.String,
  offlineMode: Schema.Boolean,
});
const bodyIn = <S extends Schema.Codec<unknown, unknown>>(schema: S, { body }: Received) =>
  Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(schema))(body));

/** An invoice that came there. */
export interface Invoice {
  readonly session: string;
  readonly reference: string;
  readonly content: string;
  readonly hash: string;
  readonly identity: string;
  readonly number: string;
}

interface Session {
  readonly name: string;
  readonly key: Cipher.Key;
  readonly iv: Uint8Array;
}

const identityOf = (content: string) =>
  Array.join(
    Array.map(
      [/<NIP>(.*?)<\/NIP>/u, /<RodzajFaktury>(.*?)</u, /<P_2>(.*?)</u],
      (part) => part.exec(content)?.[1] ?? "",
    ),
    " ",
  );

const usages = { KsefTokenEncryption: "t", SymmetricKeyEncryption: "s" };
/** The IDs of keys have this length. */
const idOf = (letter: string) => `${String.repeat(43)(letter)}=`;

const keyFor = (usage: string, letter: string, validFrom: string, validTo: string) => ({
  certificate,
  certificateId: idOf("c"),
  publicKeyId: idOf(letter),
  validFrom,
  validTo,
  usage: [usage],
});

/** One is not valid any more, and one is newer than those that were there before. */
const keys = Array.flatMap(
  [
    { usage: "KsefTokenEncryption", letter: usages.KsefTokenEncryption },
    { usage: "SymmetricKeyEncryption", letter: usages.SymmetricKeyEncryption },
  ],
  ({ letter, usage }) => [
    keyFor(usage, "x", "1969-01-01T12:23:56.0154302+00:00", "2090-01-01T00:00:00+00:00"),
    keyFor(usage, letter, "1969-06-01T12:23:56.0154302+00:00", "2090-01-01T00:00:00+00:00"),
    keyFor(usage, "y", "1969-07-01T12:23:56.0154302+00:00", "1969-08-01T00:00:00+00:00"),
  ],
);

export const problem = (code: number, description: string, ...details: ReadonlyArray<string>): Reply =>
  json({ title: "Bad Request", status: 400, detail: "", errors: [{ code, description, details }] }, 400);

/** What KSeF says of an invoice. */
export const stateOf = (code: number, description: string, more: Readonly<Record<string, Schema.Json>> = {}): Reply =>
  json({ ordinalNumber: 1, status: { code, description, ...more } });

const crypto = Layer.mergeAll(Cipher.layerWebCrypto, Digest.layerWebCrypto, KeyWrap.layerWebCrypto).pipe(
  Layer.provide(SecureRandom.layerWebCrypto),
);

const made = Effect.gen(function* () {
  const { unwrap } = yield* KeyWrap.KeyWrap;
  const { decrypt } = yield* Cipher.Cipher;
  const { digest } = yield* Digest.Digest;
  const own = yield* KeyFormat.decodePrivate(KeyFormat.pem(KeyFormat.pkcs8), KeyWrap.rsaOaepSha256, key);
  const sessions = yield* Ref.make<ReadonlyArray<Session>>([]);
  const invoices = yield* Ref.make<ReadonlyArray<Invoice>>([]);
  const hashOf = (bytes: Uint8Array) => Effect.map(digest(Digest.sha256, bytes), Base64.encode);

  const signedIn = Effect.fnUntraced(function* (request: Received) {
    const { challenge, contextIdentifier, encryptedToken, publicKeyId } = yield* bodyIn(Signing, request);
    const sealed = yield* unwrap(own, Mac.hmacSha256, yield* decoded(encryptedToken));
    const isRight =
      challenge === named("CR", 1) &&
      contextIdentifier.type === "Nip" &&
      contextIdentifier.value === nip &&
      publicKeyId === idOf(usages.KsefTokenEncryption) &&
      textOf(yield* Mac.toBytes(sealed)) === `${token}|1772600767123`;
    return isRight
      ? json({ referenceNumber: named("AU", 1), authenticationToken: { token: "once", validUntil: "" } }, 202)
      : problem(21_405, "Not what the documentation asks for.");
  });

  const opened = Effect.fnUntraced(function* (request: Received) {
    const { encryption } = yield* bodyIn(Opening, request);
    if (encryption.publicKeyId !== idOf(usages.SymmetricKeyEncryption))
      return problem(21_470, "Przesłany identyfikator klucza jest nieznany lub wskazuje na wycofany klucz.");
    const secret = yield* unwrap(own, Cipher.aes256Cbc, yield* decoded(encryption.encryptedSymmetricKey));
    const iv = yield* decoded(encryption.initializationVector);
    const all = yield* Ref.updateAndGet(sessions, (before) => [
      ...before,
      { name: named("SO", before.length + 1), key: secret, iv },
    ]);
    return json({ referenceNumber: named("SO", all.length), validUntil: "" }, 201);
  });

  const received = Effect.fnUntraced(function* (request: Received, name: string) {
    const session = yield* Effect.fromOption(Array.findFirst(yield* Ref.get(sessions), (one) => one.name === name));
    const sent = yield* bodyIn(Sending, request);
    const encrypted = yield* decoded(sent.encryptedInvoiceContent);
    const bytes = yield* decrypt(session.key, encrypted, { iv: session.iv });
    const isRight =
      sent.invoiceHash === (yield* hashOf(bytes)) &&
      sent.encryptedInvoiceHash === (yield* hashOf(encrypted)) &&
      sent.invoiceSize === bytes.length &&
      sent.encryptedInvoiceSize === encrypted.length &&
      !sent.offlineMode;
    if (!isRight) return problem(21_403, "Nieprawidłowy skrót.");
    const content = textOf(bytes);
    const all = yield* Ref.updateAndGet(invoices, (before) => [
      ...before,
      {
        session: name,
        reference: named("EE", before.length + 1),
        content,
        hash: sent.invoiceHash,
        identity: identityOf(content),
        number: `${nip}-20260304-${String.padStart(12, "0")(`${before.length + 1}`)}-AF`,
      },
    ]);
    return json({ referenceNumber: named("EE", all.length) }, 202);
  });

  const found = Effect.fnUntraced(function* (reference: string) {
    const all = yield* Ref.get(invoices);
    const one = yield* Effect.fromOption(Array.findFirst(all, (invoice) => invoice.reference === reference));
    const first = yield* Effect.fromOption(Array.findFirst(all, ({ identity }) => identity === one.identity));
    return first.reference === one.reference
      ? json({ ksefNumber: one.number, invoiceHash: one.hash, status: { code: 200, description: "Sukces" } })
      : stateOf(440, "Duplikat faktury", {
          details: ["Duplikat faktury.", "Duplikat faktury"],
          extensions: { originalKsefNumber: first.number, originalSessionReferenceNumber: first.session },
        });
  });

  const listed = Effect.map(
    Ref.get(invoices),
    (all) => (session: string) =>
      json({
        invoices: Array.map(
          Array.filter(all, (one) => one.session === session),
          ({ hash, number }) => ({ ksefNumber: number, invoiceHash: hash }),
        ),
      }),
  );

  /** What it says to whoever shows the right token. */
  const answer = (request: Received): Effect.Effect<Reply> => {
    const { headers, method, url } = request;
    const call = `${method} ${url.pathname}`;
    const parts = String.split("/")(url.pathname);
    const bearer = headers["authorization"];
    if (call === "GET /v2/security/public-key-certificates") return Effect.succeed(json(keys));
    if (call === "POST /v2/auth/challenge")
      return Effect.succeed(json({ challenge: named("CR", 1), timestampMs: 1_772_600_767_123 }));
    if (call === "POST /v2/auth/ksef-token") return Effect.orDie(signedIn(request));
    if (parts[2] === "auth" && bearer === "Bearer once")
      return Effect.succeed(
        method === "GET"
          ? json({ status: { code: 200, description: "Uwierzytelnianie zakończone sukcesem" } })
          : json({
              accessToken: { token: "access", validUntil: "" },
              refreshToken: { token: "again", validUntil: "" },
            }),
      );
    if (bearer !== "Bearer access")
      return Effect.succeed(json({ status: 401, detail: "Wymagane jest uwierzytelnienie." }, 401));
    if (call === "POST /v2/sessions/online") return Effect.orDie(opened(request));
    if (method === "POST" && parts[5] === "close") return Effect.succeed({ status: 204, body: null });
    if (method === "POST") return Effect.orDie(received(request, parts[4] ?? ""));
    if (parts[2] === "sessions" && parts[5] === undefined) return Effect.map(listed, (list) => list(parts[3] ?? ""));
    if (parts[2] === "sessions") return Effect.orDie(found(parts[5] ?? ""));
    return Effect.succeed(json({ status: 403, detail: "Brak uprawnień", reasonCode: "missing-permissions" }, 403));
  };
  return { answer, invoices: Ref.get(invoices) };
});

export const ministry = Effect.orDie(Effect.flatMap(Layer.build(crypto), (context) => Effect.provide(made, context)));
