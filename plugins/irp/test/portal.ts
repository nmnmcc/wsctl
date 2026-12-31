/** An Invoice Registration Portal as the pages of NIC describe its interface, as far as wsctl speaks to it. */
import { json, open, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, pipe, Record, Ref, Result, Schema, String } from "effect";
import { Base64, Base64Url, Hex } from "effect/encoding";

import { irp } from "../src/Irp.ts";
import { locked, power, publicKeyIn, unlocked } from "../src/Sealing.ts";

/** A key that is made for these tests, and the number that opens what is sealed with it. */
export const publicKey = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlLV3ruKwKHzusP7G6Mx3
EM7F0ymhman1mrOoQjBBQiiyrKVcjgi22VL13+0+g+aQFS2COes/yM/hKYcfhY59
tYivzplBlTA9N4LRGqHb//pmMdiDFVxOcSu+zD9oMnLdPQF/V0/RVdMD9xnsvvKy
LTaMuHi+NF+SEmsESaFwc99vtRqRGLkwCvbIBtgMEds6Ve5Q8rY5fm9eUFZtUQfH
lNcMZxXD944z6fEVXKegtrfjD6uuIoouCH7wSHVbCA3KTE7Fxd+WsiiJ6iHclK4K
EsLNOHXoMzXiMYZ3N8KMvbIEXGwAeXI7SHU+Wi3IutQLyth/q8yKJw1WReGuvwfQ
tQIDAQAB
-----END PUBLIC KEY-----
`;
const opening = BigInt(
  "0x0a043873338506ba76356923d56b1846033778a40ae4d7ced999bfa69dab779d02d3f5861e1c60d1e89af3cca8c8fcf9b82e203718826bb09ce0f834b1014a5f0a3d95493b62a4cf801d5e9fa59c0a4a3fcc9c61cff42f65c3658ef50d11562d52be4c13d72629856a1f4b196839deb32eee71952872a1fc01239634037218a12f9235d28f822ca72b39af53a01deb95b1f435f7f9aca82285720f2ed5ab896976505b61035e595bd18e88d8674c03b661d191e77ee0f8ae44b91173be5fee7ea144ca1e42c601ad3262fb31ab3db810ef74fa49aebc43ae692d024709cc8aebbd5d40d35eafa01ec4083affa3d1463da143ce3121a435a64b36c2af45365c2d",
);

export const settings = {
  address: "https://portal.example.net/api/",
  signInPath: "",
  invoicePath: "",
  gstin: "29AABCU9603R1ZJ",
  user: "udaharan",
  password: "geheim@123",
  clientId: "AAAAA29TEST0001",
  clientSecret: "s3cret-of-the-client",
  publicKey,
  isLarge: false,
};

/** What was sealed with the padding of PKCS #1 v1.5: two, no zero for a while, and one before the text. */
export const opened = Effect.fnUntraced(function* (data: string) {
  const { modulus, size } = yield* publicKeyIn(publicKey);
  const sealed = yield* Effect.fromResult(Base64.decode(data));
  const digits = power(BigInt(`0x${Hex.encode(sealed)}`), opening, modulus).toString(16);
  const block = yield* Effect.fromResult(Hex.decode(String.padStart(2 * size, "0")(digits)));
  const end = block.indexOf(0, 1);
  return { start: Array.fromIterable(block.slice(0, 2)), padding: block.slice(2, end), text: block.slice(end + 1) };
}, Effect.orDie);

const Text = Schema.fromJsonString(Schema.Json);
const encoded = (value: Schema.Json) => Result.getOrThrow(Schema.encodeResult(Text)(value));

const Credentials = Schema.fromJsonString(
  Schema.Struct({ UserName: Schema.String, Password: Schema.String, AppKey: Schema.String }),
);
export const Form = Schema.Struct({
  TranDtls: Schema.Struct({ SupTyp: Schema.String }),
  DocDtls: Schema.Struct({ Typ: Schema.String, No: Schema.String, Dt: Schema.String }),
  SellerDtls: Schema.Struct({ Gstin: Schema.String }),
  BuyerDtls: Schema.Struct({ Gstin: Schema.String }),
  ItemList: Schema.Array(Schema.Struct({ HsnCd: Schema.String })),
  ValDtls: Schema.Struct({ TotInvVal: Schema.Finite }),
});
const formIn = Schema.decodeEffect(Schema.fromJsonString(Form));
const Envelope = Schema.fromJsonString(Schema.Struct({ Data: Schema.String }));
const dataIn = (body: string) => Effect.orDie(Effect.map(Schema.decodeEffect(Envelope)(body), ({ Data }) => Data));

/** What NIC says that the number of a document is made from. */
const irnOf = ({ DocDtls: { Dt, No, Typ }, SellerDtls }: typeof Form.Type) => {
  const [, month = 0, year = 0] = Array.map(String.split("/")(Dt), globalThis.Number);
  const years = month > 3 ? `${year}-${year - 1999}` : `${year - 1}-${year - 2000}`;
  const named = new TextEncoder().encode(`${SellerDtls.Gstin}${years}${Typ}${No}`);
  return Effect.map(
    Effect.promise(() => globalThis.crypto.subtle.digest("SHA-256", named)),
    (hash) => Hex.encode(new Uint8Array(hash)),
  );
};

/** What a portal finds wrong. */
export interface Fault {
  readonly code: string;
  readonly message: string;
  /** What it says beside that. */
  readonly remarks?: Schema.Json;
}
export const denying = ({ code, message, remarks = null }: Fault): Reply =>
  json({ Status: 0, ErrorDetails: [{ ErrorCode: code, ErrorMessage: message }], Data: null, InfoDtls: remarks });

/** How it behaves, which a test can change on the way. */
export interface Mood {
  /** Whether the answer to a document is lost, or already the document. */
  readonly loses: "answers" | "nothing" | "requests";
  /** What is wrong with documents, by their numbers. */
  readonly faults: Readonly<Record<string, Fault>>;
  /** What it says of a document that it is asked for by its IRN, instead of showing it. */
  readonly hides: Fault | null;
  /** What it answers to every call of a kind. */
  readonly instead: Readonly<Partial<Record<"invoice" | "signIn", Reply>>>;
  /** What became of the documents that it has. */
  readonly status: string;
}
const calm: Mood = { loses: "nothing", faults: {}, hides: null, instead: {}, status: "ACT" };

const lost: Reply = { status: 502, headers: { "content-type": "text/html" }, body: "<html>Bad Gateway</html>" };

/** The code that a portal signs, for which nobody here has the key. */
const signed = (facts: Schema.Json) =>
  Array.join(
    [
      Base64Url.encode(encoded({ alg: "RS256", typ: "JWT" })),
      Base64Url.encode(encoded({ data: encoded(facts), iss: "NIC" })),
      Base64Url.encode("signature"),
    ],
    ".",
  );

/** The system and the driver that speaks to it. */
export const portal = Effect.fnUntraced(function* (
  mood: Partial<Mood> = {},
  others: Partial<typeof settings> & { readonly headers?: string } = {},
) {
  const moods = yield* Ref.make<Mood>({ ...calm, ...mood });
  /** The keys that belong to the tokens which count, of which there is one at a time. */
  const session = yield* Ref.make({ count: 0, token: "", key: "" });
  const registered = yield* Ref.make<Readonly<Record<string, Record.ReadonlyRecord<string, Schema.Json>>>>({});

  const signIn = Effect.fnUntraced(function* (body: string) {
    const { text } = yield* opened(yield* dataIn(body));
    const { AppKey, Password } = yield* pipe(
      Base64.decodeString(new TextDecoder().decode(text)),
      Effect.fromResult,
      Effect.flatMap(Schema.decodeEffect(Credentials)),
      Effect.orDie,
    );
    if (Password !== settings.password)
      return denying({ code: "1007", message: "Authentication Failed. Pl. inform the helpdesk" });
    const { key, token } = yield* Ref.updateAndGet(session, (before) => {
      const count = before.token === "" ? before.count + 1 : before.count;
      return { count, token: `token-${count}`, key: String.padStart(32, "k")(`${count}`) };
    });
    const own = yield* Effect.orDie(Effect.fromResult(Base64.decode(AppKey)));
    return json({
      Status: 1,
      ErrorDetails: null,
      InfoDtls: null,
      Data: { UserName: settings.user, AuthToken: token, Sek: locked(own, key), TokenExpiry: "2026-03-04 16:36:07" },
    });
  });

  const invoice = Effect.fnUntraced(function* ({ body, headers, method, url }: Received) {
    const { faults, hides, loses, status } = yield* Ref.get(moods);
    const { key, token } = yield* Ref.get(session);
    if (token === "" || headers["authtoken"] !== token) return denying({ code: "1005", message: "Invalid Token" });
    const own = new TextEncoder().encode(key);
    const giving = (one: Schema.Json): Reply =>
      json({ Status: 1, ErrorDetails: null, InfoDtls: null, Data: locked(own, encoded(one)) });
    const documents = yield* Ref.get(registered);
    if (method === "GET") {
      const irn = Option.getOrElse(Array.last(String.split("/")(url.pathname)), () => "");
      if (hides !== null) return denying(hides);
      return Option.match(Record.get(documents, irn), {
        onNone: () => denying({ code: "2148", message: "Requested IRN data is not available" }),
        onSome: (one) => giving({ ...one, Status: status }),
      });
    }
    if (loses === "requests") return lost;
    const text = Option.getOrThrow(unlocked(own, yield* dataIn(body)));
    const form = yield* Effect.orDie(formIn(new TextDecoder().decode(text)));
    const { BuyerDtls, DocDtls, ItemList, SellerDtls, ValDtls } = form;
    const fault = Record.get(faults, DocDtls.No);
    if (Option.isSome(fault)) return denying(fault.value);
    const irn = yield* irnOf(form);
    const before = Record.get(documents, irn);
    if (Option.isSome(before)) {
      const { AckDt = "", AckNo = "" } = before.value;
      return denying({
        code: "2150",
        message: "Duplicate IRN",
        remarks: [{ InfCd: "DUPIRN", Desc: { AckNo, AckDt, Irn: irn } }],
      });
    }
    const one = {
      AckNo: 112_010_000_011_474 + Record.size(documents),
      AckDt: "2026-03-04 10:36:07",
      Irn: irn,
      SignedInvoice: signed({ Irn: irn }),
      SignedQRCode: signed({
        SellerGstin: SellerDtls.Gstin,
        BuyerGstin: BuyerDtls.Gstin,
        DocNo: DocDtls.No,
        DocTyp: DocDtls.Typ,
        DocDt: DocDtls.Dt,
        TotInvVal: ValDtls.TotInvVal,
        ItemCnt: ItemList.length,
        MainHsnCode: ItemList[0]?.HsnCd ?? "",
        Irn: irn,
      }),
    };
    yield* Ref.update(registered, Record.set(irn, one));
    return loses === "answers" ? lost : giving({ ...one, Status: "ACT" });
  });

  const answer = Effect.fnUntraced(function* (received: Received) {
    const { headers, url } = received;
    const { instead } = yield* Ref.get(moods);
    if (headers["client_secret"] !== settings.clientSecret || headers["gstin"] !== settings.gstin) {
      return denying({ code: "1003", message: "Invalid Client-ID/Client-Secret" });
    }
    if (String.endsWith("/auth")(url.pathname)) return instead.signIn ?? (yield* signIn(received.body));
    return instead.invoice ?? (yield* invoice(received));
  });

  const { calls, opened: system, received } = yield* open(irp, { ...settings, ...others }, answer);
  return {
    system,
    received,
    calls,
    becomes: (changes: Partial<Mood>) => Ref.update(moods, (before) => ({ ...before, ...changes })),
    /** Ends the token, as it does by itself after some hours. */
    ends: Ref.update(session, (before) => ({ ...before, token: "" })),
    registered: Effect.map(Ref.get(registered), Record.keys),
  };
});
