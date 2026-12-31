/**
 * An invented platform with the Flow Service of XP Z12-013: it lets in whoever shows the right name and secret, compares the
 * hash of each file, takes the first invoice of a number, and says of every other one that it has that already.
 */
import { json, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Ref, Schema, String } from "effect";
import { Digest } from "effect/crypto";
import { Base64 } from "effect/encoding";

const FlowInfo = Schema.Struct({
  name: Schema.String,
  flowSyntax: Schema.Literal("UBL"),
  flowProfile: Schema.Literal("CIUS"),
  processingRule: Schema.Literals(["B2B", "B2BInt", "B2C"]),
  trackingId: Schema.String,
  sha256: Schema.String,
});
const Search = Schema.Struct({ limit: Schema.Int, where: Schema.Struct({ trackingId: Schema.String }) });

/** A file that came there, with what was told of it. */
export interface Kept {
  readonly flowId: string;
  readonly info: typeof FlowInfo.Type;
  readonly content: string;
}

interface Detail {
  readonly reasonCode: string;
  readonly reasonMessage: string;
  readonly item?: string;
  readonly level?: string;
}

/** What the platform says of a flow. */
export const flow = (
  flowId: string,
  trackingId: string,
  status: "Pending" | "Ok" | "Error",
  ...details: ReadonlyArray<Detail>
) => ({
  flowId,
  submittedAt: "2026-03-04T05:06:07Z",
  updatedAt: "2026-03-04T05:06:08Z",
  trackingId,
  name: "F-2026-0042.xml",
  flowSyntax: "UBL",
  flowProfile: "CIUS",
  processingRule: "B2B",
  processingRuleSource: "Input",
  flowType: "CustomerInvoice",
  flowDirection: "Out",
  acknowledgement: {
    status,
    ...(Array.isReadonlyArrayNonEmpty(details)
      ? { details: Array.map(details, (detail) => ({ level: "Error", item: "", ...detail })) }
      : {}),
  },
});

export const search = (...results: ReadonlyArray<ReturnType<typeof flow>>) => json({ limit: 100, results });
export const problem = (status: number, errorCode: string, errorMessage: string | null): Reply =>
  json({ errorCode, errorMessage }, status);

const decode = <S extends Schema.Codec<unknown, unknown>>(schema: S, text: string) =>
  Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(schema))(text));

/** The parts of a form, by their names. */
const partsOf = ({ body, headers }: Received) => {
  const boundary = /boundary=(\S+)/u.exec(headers["content-type"] ?? "")?.[1] ?? /^--(\S+)/u.exec(body)?.[1] ?? "";
  return Array.flatMap(String.split(`--${boundary}`)(body), (part) => {
    const [head, ...rest] = String.split("\r\n\r\n")(part);
    const name = /name="([^"]*)"/u.exec(head)?.[1];
    return name === undefined
      ? []
      : [
          {
            name,
            type: /content-type: *(\S+)/iu.exec(head)?.[1] ?? "",
            content: String.replace(/\r\n$/u, "")(Array.join(rest, "\r\n\r\n")),
          },
        ];
  });
};

const numberIn = (content: string) => /<cbc:ID>(.*?)</u.exec(content)?.[1] ?? "";

const made = Effect.gen(function* () {
  const { digestHex } = yield* Digest.Digest;
  const all = yield* Ref.make<ReadonlyArray<Kept>>([]);

  const shown = ({ content, flowId, info }: Kept, kept: ReadonlyArray<Kept>) => {
    const first = Array.findFirst(kept, (one) => numberIn(one.content) === numberIn(content));
    return first._tag === "Some" && first.value.flowId === flowId
      ? flow(flowId, info.trackingId, "Ok")
      : flow(flowId, info.trackingId, "Error", {
          reasonCode: "AlreadyExistingFlow",
          reasonMessage: "The flow has already been sent and received",
        });
  };

  const taken = Effect.fnUntraced(function* (request: Received) {
    const parts = partsOf(request);
    const [first, second] = parts;
    if (first?.name !== "flowInfo" || first.type !== "application/json" || second?.name !== "file")
      return problem(400, "MISSING_REQUIRED_FIELD", "Invalid request format");
    const info = yield* decode(FlowInfo, first.content);
    const { content, type } = second;
    if (
      type !== "application/xml" ||
      info.sha256 !== (yield* digestHex(Digest.sha256, new TextEncoder().encode(content)))
    )
      return problem(400, "ChecksumMismatch", "Checksum provided is different from computed one");
    const kept = yield* Ref.updateAndGet(all, (before) => [
      ...before,
      { flowId: `flow-${before.length + 1}`, info, content },
    ]);
    return json({ flowId: `flow-${kept.length}`, submittedAt: "2026-03-04T05:06:07Z", ...info }, 202);
  });

  /** What it says to whoever shows the right token. */
  const answer = Effect.fnUntraced(function* (request: Received) {
    const { body, headers, method, url } = request;
    if (url.href === "https://auth.example/realms/acme/token")
      return headers["authorization"] === `Basic ${Base64.encode("wsctl:s3cret")}` &&
        body === "grant_type=client_credentials"
        ? json({ access_token: "access", token_type: "Bearer", expires_in: 3600 })
        : json({ error: "invalid_client", error_description: "Unknown client" }, 401);
    if (headers["authorization"] !== "Bearer access") return problem(401, "MISSING_TOKEN", null);
    const kept = yield* Ref.get(all);
    const path = String.replace("/acme/flow-service/v1/flows", "")(url.pathname);
    if (method === "POST" && path === "/search") {
      const { where } = yield* decode(Search, body);
      return search(
        ...Array.map(
          Array.filter(kept, ({ info }) => info.trackingId === where.trackingId),
          (one) => shown(one, kept),
        ),
      );
    }
    if (method === "POST" && path === "") return yield* taken(request);
    const found = Array.findFirst(kept, ({ flowId }) => path === `/${flowId}`);
    return found._tag === "None"
      ? problem(404, "MISSING_RESOURCE", "Requested resource is Not Found")
      : json(shown(found.value, kept));
  });
  return { answer, kept: Ref.get(all) };
});

export const platform = Effect.flatMap(Layer.build(Digest.layerWebCrypto), (context) => Effect.provide(made, context));
