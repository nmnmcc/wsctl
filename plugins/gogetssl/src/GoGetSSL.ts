/**
 * GoGetSSL, by its REST API. Every request but the one that signs in carries a
 * key, which serves for a year. Whether something was done is told by the
 * answer itself, whatever its status.
 *
 * An order has no reference of whoever gives it. What the technical contact is
 * called there comes back with the order, so wsctl writes its own there, and
 * knows by it an order whose answer was lost.
 */
import { CertificateSupplier, Domain, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Cache,
  DateTime,
  Duration,
  Effect,
  Equal,
  Exit,
  HashMap,
  HashSet,
  Option,
  Order,
  pipe,
  Predicate,
  Redacted,
  Ref,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { HttpClientRequest, type UrlParams } from "effect/http";

import { isOurs, matterOf, orderOf, titleOf } from "./form.ts";
import { List, offersOf, Whole } from "./products.ts";

const Settings = Schema.Struct({ username: Setting.Line, password: Setting.Secret });

const base = "https://my.gogetssl.com/api";

/** How long a key is used. It serves for 365 days. */
const keyLife = Duration.days(300);

/**
 * How long GoGetSSL may take to show an order that it was given. So long after
 * an answer was lost, nothing is bought in its place.
 */
const settling = Duration.minutes(10);

const maybe = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));
const Text = maybe(Schema.String);

/** Why something was not done. The message is often nothing but a number. */
const Problem = Schema.Struct({ error: Schema.Literal(true), message: Text, description: Text });
type Problem = typeof Problem.Type;

const Key = Schema.Struct({ key: Schema.RedactedFromValue(Schema.NonEmptyString) });
const Done = Schema.Struct({ success: Schema.Literal(true) });
const Ordered = Schema.Struct({ order_id: Whole });
const Orders = Schema.Array(Schema.Struct({ order_id: Whole, common_name: Text }));

const Link = Schema.Struct({ link: Schema.String, content: Schema.String });
/** How a name is proven. It has only what belongs to the way that was chosen. */
const Methods = Schema.Struct({
  http: maybe(Link),
  https: maybe(Link),
  dns: maybe(Schema.Struct({ record: Schema.String })),
  email: maybe(Schema.Union([Schema.String, Schema.Struct({ email: Schema.String })])),
});
/** What is empty is written as a list, whatever it would be otherwise. */
const Empty = Schema.Array(Schema.Never);

const Standing = Schema.Struct({
  order_id: Whole,
  status: Schema.String,
  status_description: Text,
  validation_description: Text,
  admin_msg: Text,
  domain: Text,
  /** 2 once the name in the subject is proven. */
  dcv_status: maybe(Whole),
  approver_method: maybe(Schema.Union([Empty, Methods])),
  san: maybe(
    Schema.Array(
      Schema.Struct({
        san_name: Schema.String,
        status: maybe(Whole),
        validation: maybe(Schema.Union([Empty, Methods])),
      }),
    ),
  ),
  /** Whether it was issued anew before, and whether it is now. */
  reissue: maybe(Whole),
  reissue_now: maybe(Whole),
  csr_code: Text,
  crt_code: Text,
  ca_code: Text,
  end_date: Text,
  tech_title: Text,
});
type Standing = typeof Standing.Type;

const proven = 2;

const isThere = (text: string | null | undefined): text is string => !String.isEmpty(String.trim(text ?? ""));

const noReason = "GoGetSSL did not do it and gives no reason.";

const wordsOf = ({ description, message }: Problem): string =>
  Array.match(
    Array.filter([message, description], (text): text is string => isThere(text) && !/^\d+$/.test(text)),
    { onEmpty: () => (isThere(message) ? `${noReason} (${message})` : noReason), onNonEmpty: Array.join(" ") },
  );

const problemIn = ({ text }: Http.Answer): Option.Option<Problem> =>
  Schema.decodeOption(Schema.fromJsonString(Problem))(text);

/** It was asked for the same thing a moment ago. */
const isEarly = ({ message }: Problem): boolean => String.startsWith("Rate limit")(message ?? "");

/** What an answer brings, unless it is a failure. */
const read =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (answer: Http.Answer): Effect.Effect<S["Type"], Failure.ModuleError> =>
    Option.match(problemIn(answer), {
      onNone: () => Http.json(schema)(answer),
      onSome: (problem) =>
        isEarly(problem) || answer.status >= 500
          ? Failure.unreachable(wordsOf(problem))
          : Failure.refused(wordsOf(problem)),
    });

/** Whether an answer refuses the key that came along. */
const refusesKey = (answer: Http.Answer): boolean =>
  answer.status === 401 ||
  answer.status === 403 ||
  Option.exists(problemIn(answer), ({ message }) => /auth[ _]?key/i.test(message ?? ""));

/** A request without what a system may write in another way: its borders and its lines. */
const bare = (request: string): string => String.replaceAll(/-----[^-]+-----|\s/g, "")(request);

const isFor =
  (request: string) =>
  ({ csr_code }: Standing): boolean =>
    bare(csr_code ?? "") === bare(request);

const withoutWildcard = String.replace(/^\*\./, "");
/** A name as it can be compared, whether or not it is in ASCII form. */
const comparable = (name: string): string =>
  pipe(
    Schema.decodeOption(Domain.HostName)(withoutWildcard(String.trim(name))),
    Option.getOrElse(() => name),
  );

/** A name in a certificate, as GoGetSSL has taken it in. */
const Name = Schema.String.pipe(Schema.brand("CertificateName"));

/** What has to be where for a name to be proven. Nothing as long as GoGetSSL does not say. */
const proofsOf = (
  text: string,
  how: Schema.Schema.Type<typeof Methods> | ReadonlyArray<never> | null | undefined,
): Effect.Effect<ReadonlyArray<CertificateSupplier.Proof>, Failure.ModuleError> => {
  if (!Predicate.isReadonlyObject(how)) return Effect.succeed([]);
  const name = Name.make(String.toLowerCase(text));
  const { dns, email, http, https } = how;
  const file = http ?? https;
  if (file) return Effect.succeed([{ _tag: "File", name, address: file.link, content: file.content }]);
  if (email) {
    return Effect.succeed([{ _tag: "Mail", name, address: Predicate.isString(email) ? email : email.email }]);
  }
  if (!dns) return Effect.succeed([]);
  const [, host = "", type, value = ""] =
    /^(\S+)\s+(?:IN\s+)?(CNAME|TXT)\s+"?([^"]+?)"?$/.exec(String.trim(dns.record)) ?? [];
  return type === "CNAME" || type === "TXT"
    ? Effect.succeed([{ _tag: "Record", name, host: String.toLowerCase(host), type, value }])
    : Failure.undocumented;
};

/** The names that are not proven, and how each can be. */
const openIn = ({ approver_method, dcv_status, domain, san }: Standing) =>
  Array.filter(
    [
      { name: domain ?? "", status: dcv_status, how: approver_method },
      ...Array.map(san ?? [], ({ san_name, status, validation }) => ({ name: san_name, status, how: validation })),
    ],
    ({ status }) => status !== proven,
  );

/** One thing can prove several names, as the same file does for a domain and for `www` below it. */
const isSameProof = (one: CertificateSupplier.Proof, other: CertificateSupplier.Proof): boolean =>
  Equal.equals(Struct.omit(one, ["name"]), Struct.omit(other, ["name"]));

/** The order has ended, with or without a certificate. */
const ended = HashSet.make("cancelled", "expired", "rejected", "revoked");
/** Somebody has to do something at GoGetSSL. */
const stuck = HashSet.make("incomplete", "unpaid");
const underWay = HashSet.make("active", "new_order", "pending", "processing", "reissue");

const isReissued = ({ reissue_now, status }: Standing): boolean => status === "reissue" || reissue_now === 1;

/** Whether a certificate has come of an order, now or before. */
const hasCertificate = (standing: Standing): boolean =>
  isReissued(standing) || standing.reissue === 1 || isThere(standing.crt_code);

const midnightOf = (day: string | null | undefined): Option.Option<DateTime.Utc> =>
  DateTime.make(`${String.slice(0, 10)(day ?? "")}T00:00:00Z`);

const stateOf = Effect.fnUntraced(function* (standing: Standing) {
  const { admin_msg, ca_code, crt_code, end_date, status, status_description, validation_description } = standing;
  if (HashSet.has(ended, status)) {
    const told = Array.findFirst([validation_description, admin_msg, status_description], isThere);
    const reason = Option.getOrElse(told, () => `GoGetSSL calls the order ${status}.`);
    return { _tag: "Refused", reason } satisfies CertificateSupplier.CertificateState;
  }
  if (HashSet.has(stuck, status)) {
    return yield* Failure.refused(`GoGetSSL calls the order ${status}. Look at it there.`);
  }
  if (!HashSet.has(underWay, status)) return yield* Failure.undocumented;
  if (status === "active" && !isReissued(standing) && isThere(crt_code)) {
    const orderUntil = midnightOf(end_date);
    if (Option.isNone(orderUntil) || !isThere(ca_code)) return yield* Failure.undocumented;
    return {
      _tag: "Issued",
      chain: `${String.trim(crt_code)}\n${String.trim(ca_code)}\n`,
      orderUntil: orderUntil.value,
    } satisfies CertificateSupplier.CertificateState;
  }
  const proofs = Array.flatten(yield* Effect.forEach(openIn(standing), ({ how, name }) => proofsOf(name, how)));
  return {
    _tag: "Proving",
    proofs: Array.dedupeWith(proofs, isSameProof),
  } satisfies CertificateSupplier.CertificateState;
});

/** All names are proven, but the domain forbids the authority to issue certificates. */
const isForbidden = ({ status_description }: Standing): boolean =>
  String.startsWith("PRE-SIGN FAILED")(status_description ?? "");

const connect = Effect.fnUntraced(function* ({ verifying }: Http.Http["Service"], settings: typeof Settings.Type) {
  const exchange = (request: HttpClientRequest.HttpClientRequest) => Http.exchange(verifying, request);

  const keys = yield* Cache.makeWith(
    (user: string) =>
      HttpClientRequest.post(`${base}/auth`).pipe(
        HttpClientRequest.bodyUrlParams({ user, pass: Redacted.value(settings.password) }),
        exchange,
        Effect.flatMap(read(Key)),
        Effect.map(({ key }) => key),
      ),
    { capacity: 1, timeToLive: Exit.match({ onFailure: () => Duration.zero, onSuccess: () => keyLife }) },
  );

  /** Sends a request with the key, and once more with a new one if that is refused. */
  const send = Effect.fn("GoGetSSL.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const attempt = Effect.gen(function* () {
      const key = yield* Cache.get(keys, settings.username);
      return {
        key,
        answer: yield* exchange(HttpClientRequest.setUrlParam(request, "auth_key", Redacted.value(key))),
      };
    });
    const { answer, key } = yield* attempt;
    if (!refusesKey(answer)) return answer;
    // Another request may have brought a new one meanwhile, which stays.
    yield* Cache.invalidateWhen(keys, settings.username, (kept) => kept === key);
    return (yield* attempt).answer;
  });

  const getting = (path: string) => send(HttpClientRequest.get(`${base}/${path}`));
  const telling = (path: string, fields: Readonly<Record<string, UrlParams.Coercible>>) =>
    send(HttpClientRequest.post(`${base}/${path}`).pipe(HttpClientRequest.bodyUrlParams(fields)));

  const standingOf = (reference: string | number) =>
    Effect.flatMap(getting(`orders/status/${encodeURIComponent(reference)}`), read(Standing));

  /**
   * The order that was given for a purchase, if it has arrived. Only orders for
   * the same name can be it, or those of which no name is told.
   */
  const arrived = Effect.fn("GoGetSSL.arrived")(function* ({
    key,
    names,
    request,
  }: CertificateSupplier.WantedCertificate) {
    const orders = yield* Effect.flatMap(getting("orders"), read(Orders));
    const [first = ""] = names;
    const near = pipe(
      orders,
      Array.filter(({ common_name }) => !isThere(common_name) || comparable(common_name) === comparable(first)),
      Array.sortWith(({ order_id }) => order_id, Order.flip(Order.Number)),
    );
    const isIt = ({ tech_title }: Standing) => String.trim(tech_title ?? "") === titleOf(key);
    const seen = yield* Stream.fromIterable(near).pipe(
      Stream.mapEffect(({ order_id }) => standingOf(order_id)),
      Stream.takeUntil(isIt),
      Stream.runCollect,
    );
    const found = Array.findFirst(seen, isIt);
    // A request that a customer has made can be in an earlier order as well, which says so. Of any other, nobody knows whose it is.
    const isUnclear = Array.some(seen, (one) => isFor(request)(one) && !isOurs(String.trim(one.tech_title ?? "")));
    return Option.isNone(found) && isUnclear
      ? yield* Failure.refused("GoGetSSL has an order with the same request that may be this one. Look at it there.")
      : Option.map(found, ({ order_id }) => `${order_id}`);
  });

  /** When an order for each purchase may have gone out last, as far as that is known. */
  const sent = yield* Ref.make(HashMap.empty<string, DateTime.Utc>());

  /** Buys a certificate, unless that was done already and only the answer was lost. */
  const buy = (path: string) =>
    Effect.fn("GoGetSSL.buy")(function* (wanted: CertificateSupplier.WantedCertificate) {
      const { askedAt, key } = wanted;
      const now = yield* DateTime.now;
      if (askedAt !== null) {
        const found = yield* arrived(wanted);
        if (Option.isSome(found)) return found.value;
        // Nobody knows when it went out if that was before a restart, so it counts from now.
        const since = Option.getOrElse(HashMap.get(yield* Ref.get(sent), key), () => now);
        if (Duration.isLessThan(DateTime.distance(since, now), settling)) {
          yield* Ref.update(sent, HashMap.set(key, since));
          return yield* Failure.unreachable("GoGetSSL may not show an order yet whose answer was lost.");
        }
      }
      yield* Ref.update(sent, HashMap.set(key, now));
      const { order_id } = yield* Effect.flatMap(telling(path, orderOf(wanted)), read(Ordered));
      return `${order_id}`;
    });

  const reissue = Effect.fn("GoGetSSL.reissue")(function* (
    reference: string,
    wanted: CertificateSupplier.WantedCertificate,
  ) {
    if (wanted.askedAt !== null) {
      const standing = yield* standingOf(reference);
      if (isReissued(standing) && isFor(wanted.request)(standing)) return reference;
    }
    const answer = yield* telling(`orders/ssl/reissue/${encodeURIComponent(reference)}`, matterOf(wanted));
    return `${(yield* read(Ordered)(answer)).order_id}`;
  });

  /** Asks for something that GoGetSSL does only once in some minutes. What was done a moment ago is done. */
  const urge = (asking: Effect.Effect<Http.Answer, Failure.ModuleError>) =>
    Effect.flatMap(asking, (answer) =>
      Option.exists(problemIn(answer), isEarly) ? Effect.void : Effect.asVoid(read(Done)(answer)),
    );

  const check = Effect.fn("GoGetSSL.check")(function* (reference: string, proof: CertificateSupplier.ProofKind) {
    const id = encodeURIComponent(reference);
    if (proof === "mail") return yield* urge(getting(`orders/ssl/resend_validation_email/${id}`));
    const standing = yield* standingOf(reference);
    if (isForbidden(standing)) return yield* urge(getting(`orders/ssl/recheck-caa/${id}`));
    return yield* Effect.forEach(
      openIn(standing),
      ({ name }) => urge(telling(`orders/ssl/revalidate/${id}`, { domain: name })),
      { discard: true },
    );
  });

  const cancel = Effect.fn("GoGetSSL.cancel")(function* (reference: string) {
    const standing = yield* standingOf(reference);
    // With an order that is only issued anew, the certificate that is in use would go as well.
    if (HashSet.has(ended, standing.status) || hasCertificate(standing)) return;
    yield* Effect.flatMap(
      telling("orders/cancel_ssl_order", { order_id: reference, reason: "The certificate is not needed anymore." }),
      read(Done),
    );
  });

  return {
    offers: Effect.zipWith(
      Effect.flatMap(getting("products"), read(List)),
      Effect.flatMap(getting("products/ssl"), read(List)),
      offersOf,
    ),
    order: buy("orders/add_ssl_order"),
    renew: (_, wanted) => buy("orders/add_ssl_renew_order")(wanted),
    reissue,
    find: (reference) => Effect.flatMap(standingOf(reference), stateOf),
    check,
    cancel,
  } satisfies CertificateSupplier.CertificateSupplier;
});

export const gogetssl = CertificateSupplier.make({
  settings: Settings,
  open: (settings) => Effect.flatMap(Http.Http, (http) => connect(http, settings)),
});
