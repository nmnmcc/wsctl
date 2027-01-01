/**
 * How ANAF lets wsctl in (OAuth 2.0). A person signs in with a qualified certificate in a browser, which only they can do, and gets
 * a refresh token for a year. wsctl fetches an access token for 90 days with it, and each time gets a new refresh token as
 * well. Both are kept sealed under a key made of the client secret, so that nobody reads them who has only the database.
 *
 * ANAF says that both tokens can be used again. So if an answer is lost, or two workers ask at once, the refresh token that is
 * there still counts.
 *
 * @see https://static.anaf.ro/static/10/Anaf/Informatii_R/API/Oauth_procedura_inregistrare_aplicatii_portal_ANAF.pdf
 */
import { Failure, Http, Sameness, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, pipe, Redacted, Schema } from "effect";
import { Aead, Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";
import { type HttpClient, HttpClientRequest } from "effect/http";

import { grants } from "./Tables.ts";

const address = "https://logincert.anaf.ro/anaf-oauth2/v1/token";

/** What staff enter of what ANAF has given them. */
export interface Credentials {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly refreshToken: Redacted.Redacted;
}

/** What ANAF says that an access token lasts, if an answer does not say it. */
const usual = Duration.days(90);

const Token = Schema.RedactedFromValue(Schema.NonEmptyString);
const Granted = Schema.Struct({
  access_token: Token,
  refresh_token: Schema.optionalKey(Token),
  expires_in: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0))),
});
const Denied = Schema.fromJsonString(
  Schema.Struct({ error: Schema.NonEmptyString, error_description: Schema.optionalKey(Schema.String) }),
);

const Tokens = Schema.fromJsonString(Schema.Struct({ access: Token, refresh: Token }));

interface Held {
  readonly access: Redacted.Redacted;
  readonly refresh: Redacted.Redacted;
  /** Once half of the time of the access token is over, there is time enough left for ANAF to be out of reach. */
  readonly renewsAt: DateTime.Utc;
  readonly endsAt: DateTime.Utc;
}

/** Why ANAF gives no tokens. */
interface Denial {
  readonly _tag: "Denied";
  readonly words: string;
}

const bytesOf = (text: string) => new TextEncoder().encode(text);
const nonceLength = Aead.aes256Gcm.nonceLength;

/** The access tokens for whoever has entered something. */
export const granting = Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  { clientId, clientSecret, refreshToken }: Credentials,
) {
  const { read, transaction } = yield* Tables.Database;
  const { decrypt, encrypt } = yield* Aead.Aead;
  const { sign } = yield* Mac.Mac;
  const { randomBytes } = yield* SecureRandom.SecureRandom;

  const secret = yield* Effect.orDie(Mac.key(Mac.hmacSha256, bytesOf(Redacted.value(clientSecret))));
  const derived = (...purpose: ReadonlyArray<string>) =>
    Effect.orDie(sign(secret, bytesOf(Array.join(["wsctl", "efactura", ...purpose], "\n"))));
  const mark = Hex.encode(yield* derived("grant", clientId, Redacted.value(refreshToken)));
  const key = yield* Effect.orDie(Aead.key(Aead.aes256Gcm, yield* derived("tokens")));
  const aad = bytesOf(mark);

  const held: Effect.Effect<Option.Option<Held>> = Effect.gen(function* () {
    const [row] = yield* read.select().from(grants).where(eq(grants.mark, mark));
    if (row === undefined) return Option.none();
    const plain = yield* decrypt(key, row.tokens.subarray(nonceLength), {
      nonce: row.tokens.subarray(0, nonceLength),
      aad,
    });
    const tokens = yield* Schema.decodeEffect(Tokens)(new TextDecoder().decode(plain));
    return Option.some({ ...tokens, renewsAt: row.renewsAt, endsAt: row.endsAt });
  }).pipe(Effect.orDie);

  const keep = Effect.fnUntraced(function* ({ access, refresh, ...times }: Held) {
    const nonce = yield* randomBytes(nonceLength);
    const text = yield* Schema.encodeEffect(Tokens)({ access, refresh });
    const sealed = yield* encrypt(key, bytesOf(text), { nonce, aad });
    const row = { ...times, tokens: Uint8Array.from([...nonce, ...sealed]) };
    yield* transaction(
      Tables.Writer.use((writer) =>
        writer
          .insert(grants)
          .values({ mark, ...row })
          .onConflictDoUpdate({ target: grants.mark, set: row }),
      ),
    );
  }, Effect.orDie);

  /** Asks for new tokens with a refresh token. */
  const fetched = Effect.fnUntraced(function* (
    refresh: Redacted.Redacted,
  ): Effect.fn.Return<Held | Denial, Failure.ModuleError> {
    const answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(address).pipe(
        HttpClientRequest.basicAuth(clientId, clientSecret),
        HttpClientRequest.bodyUrlParams({ grant_type: "refresh_token", refresh_token: Redacted.value(refresh) }),
      ),
    );
    if (answer.status >= 400 && answer.status < 500) {
      const denied = Schema.decodeOption(Denied)(answer.text);
      if (Option.isSome(denied)) {
        const { error, error_description: more = "" } = denied.value;
        return { _tag: "Denied", words: more === "" ? error : `${error}: ${more}` };
      }
    }
    const granted = yield* Http.json(Granted)(answer);
    const life = granted.expires_in === undefined ? usual : Duration.seconds(granted.expires_in);
    const now = yield* DateTime.now;
    const next = {
      access: granted.access_token,
      refresh: granted.refresh_token ?? refresh,
      renewsAt: DateTime.addDuration(now, Duration.times(life, 0.5)),
      endsAt: DateTime.addDuration(now, life),
    };
    yield* keep(next);
    return next;
  });

  const isDenied = (one: Held | Denial): one is Denial => "_tag" in one;

  /** Whether nobody else renews the tokens meanwhile. If that fails, the next try is in an hour and not with every request. */
  const isTurn = Effect.fnUntraced(function* ({ renewsAt }: Held) {
    const now = yield* DateTime.now;
    const taken = yield* transaction(
      Tables.Writer.use((writer) =>
        writer
          .update(grants)
          .set({ renewsAt: DateTime.addDuration(now, "1 hour") })
          .where(and(eq(grants.mark, mark), eq(grants.renewsAt, renewsAt)))
          .returning({ mark: grants.mark }),
      ),
    );
    return Array.isReadonlyArrayNonEmpty(taken);
  }, Effect.orDie);

  /** Another access token than the one that is there. */
  const renewed = Effect.fnUntraced(function* (before: Option.Option<Held>) {
    const kept = Option.match(before, { onNone: () => refreshToken, onSome: ({ refresh }) => refresh });
    const first = yield* fetched(kept);
    if (!isDenied(first)) return first.access;
    // The one that staff have entered can still count when one that came later does not.
    const second = Sameness.isSame(kept, refreshToken) ? first : yield* fetched(refreshToken);
    if (!isDenied(second)) return second.access;
    // Another worker may have been first, and is about to write down what it has got.
    const others = yield* Effect.delay(held, "5 seconds");
    const isNew = ({ access }: Held) => !Option.exists(before, (one) => Sameness.isSame(one.access, access));
    return yield* Option.match(Option.filter(others, isNew), {
      onNone: () =>
        Failure.refused(
          `ANAF does not let wsctl in any more. Somebody has to sign in at ANAF with the qualified certificate again and enter the new refresh token. ANAF says: ${second.words}`,
        ),
      onSome: ({ access }) => Effect.succeed(access),
    });
  });

  return {
    /** The access token that is there, or a new one once half of its time is over. */
    current: Effect.gen(function* () {
      const now = yield* DateTime.now;
      const before = yield* held;
      const usable = Option.filter(before, ({ endsAt }) => DateTime.isGreaterThan(endsAt, now));
      if (Option.isNone(usable)) return yield* renewed(before);
      const { access, renewsAt } = usable.value;
      if (DateTime.isGreaterThan(renewsAt, now) || !(yield* isTurn(usable.value))) return access;
      // It goes on with the one that is there, while ANAF gives none or cannot be reached.
      return yield* renewed(before).pipe(
        Effect.tapError(({ detail }) => Effect.logWarning("ANAF has given no new tokens.", detail)),
        Effect.orElseSucceed(() => access),
      );
    }),
    /** A new one in any case, by which it is seen that the refresh token still counts. */
    fresh: Effect.flatMap(held, renewed),
    /** Another one than a token that ANAF has turned away. */
    after: (worn: Redacted.Redacted) =>
      Effect.flatMap(held, (before) =>
        pipe(
          before,
          Option.filter(({ access }) => !Sameness.isSame(access, worn)),
          Option.match({ onNone: () => renewed(before), onSome: ({ access }) => Effect.succeed(access) }),
        ),
      ),
  };
});
