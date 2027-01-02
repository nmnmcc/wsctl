/**
 * The pages of Duo, on which people approve a sign-in with their telephone or in another way. What goes there and what
 * comes back is signed with the secret that both sides have.
 *
 * @see https://duo.com/docs/oauthapi
 */
import { Failure, Http, Random, Sameness, SecondStep, Setting } from "@nmnmcc/wsctl/plugin";
import { DateTime, Duration, Effect, Redacted, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClientRequest } from "effect/http";
import { Jwk, Jwt } from "effect/jose";

const Settings = Schema.Struct({
  audience: SecondStep.audience,
  clientId: Setting.Line,
  secret: Setting.Secret,
  host: Setting.Line.check(
    Schema.isPattern(
      /^api-[\da-z]{1,60}\.duo(?:security|federal)\.com$/u,
      Setting.like("api-1a2b3c4d.duosecurity.com"),
    ),
  ),
});

/** What is signed is of use for so long. Duo takes five minutes at most. */
const lifeOfClaims = Duration.minutes(5);

const Assertion = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String,
  aud: Schema.String,
  jti: Schema.String,
  iat: Schema.Int,
  exp: Schema.Int,
});

const Request = Schema.Struct({
  response_type: Schema.Literal("code"),
  scope: Schema.Literal("openid"),
  iss: Schema.String,
  aud: Schema.String,
  client_id: Schema.String,
  redirect_uri: Schema.String,
  state: Schema.String,
  nonce: Schema.String,
  duo_uname: Schema.String,
  use_duo_code_attribute: Schema.Boolean,
  exp: Schema.Int,
});

/** Whether Duo is there, and knows who asks. */
const Health = Schema.Union([
  Schema.Struct({ stat: Schema.Literal("OK") }),
  Schema.Struct({
    stat: Schema.Literal("FAIL"),
    message: Schema.String,
    message_detail: Schema.optionalKey(Schema.String),
  }),
]);

const Tokens = Schema.Struct({ id_token: Schema.RedactedFromValue(Schema.String) });
const Problem = Schema.Struct({ error: Schema.String, error_description: Schema.optionalKey(Schema.String) });

/** What Duo says of somebody who has come back. */
const Claims = Schema.Struct({
  nonce: Schema.RedactedFromValue(Schema.String),
  preferred_username: Schema.String,
  auth_result: Schema.Struct({ result: Schema.String }),
});

const lettersAndDigits = "abcdefghijklmnopqrstuvwxyz0123456789";

/** The size of a hash of SHA-512, below which no key for it is taken. */
const wholeKey = 64;

/** The secrets of Duo are shorter than that. HMAC fills every key up with zeros, so doing it before changes nothing. */
const keyOf = (secret: Redacted.Redacted) => {
  const bytes = new TextEncoder().encode(Redacted.value(secret));
  const whole = new Uint8Array(Math.max(wholeKey, bytes.length));
  whole.set(bytes);
  return Effect.orDie(Jwk.importSecret(Redacted.make({ kty: "oct", k: Base64Url.encode(whole) }), "HS512"));
};

/** Now, and when what is signed ends, in the seconds in which claims have them. */
const times = Effect.map(DateTime.now, ({ epochMilliseconds }) => {
  const iat = Math.floor(epochMilliseconds / 1000);
  return { iat, exp: iat + Duration.toSeconds(lifeOfClaims) };
});

export const duo = SecondStep.byVisit({
  settings: Settings,
  open: Effect.fnUntraced(function* ({ audience, clientId, host, secret }) {
    const { verifying } = yield* Http.Http;
    const random = yield* SecureRandom.SecureRandom;
    const signing = Effect.provideService(Mac.Mac, yield* Mac.Mac);
    const key = yield* keyOf(secret);
    const root = `https://${host}`;
    const nonce = Effect.provideService(Random.text(32, lettersAndDigits), SecureRandom.SecureRandom, random);

    /** Shows Duo who asks, at one of its addresses. */
    const assertionFor = Effect.fnUntraced(function* (address: string) {
      const claims = { iss: clientId, sub: clientId, aud: address, jti: yield* nonce, ...(yield* times) };
      return Redacted.value(yield* signing(Effect.orDie(Jwt.sign(Assertion, claims, key))));
    });

    const post = Effect.fnUntraced(function* (address: string, body: Readonly<Record<string, string>>) {
      const signed = { ...body, client_id: clientId, client_assertion: yield* assertionFor(address) };
      return yield* Http.exchange(verifying, HttpClientRequest.bodyUrlParams(HttpClientRequest.post(address), signed));
    });

    const trial = Effect.gen(function* () {
      const health = yield* Http.json(Health)(yield* post(`${root}/oauth/v1/health_check`, {}));
      if (health.stat === "OK") return undefined;
      return yield* Failure.refused(health.message_detail ?? health.message);
    });

    return {
      audience,
      trial,

      depart: Effect.fnUntraced(function* ({ back, holder, state }) {
        // Nobody is sent to pages that do not answer.
        yield* trial;
        const { exp } = yield* times;
        const kept = yield* nonce;
        const claims = {
          response_type: "code",
          scope: "openid",
          iss: clientId,
          aud: root,
          client_id: clientId,
          redirect_uri: back.href,
          state,
          nonce: kept,
          duo_uname: holder,
          use_duo_code_attribute: true,
          exp,
        } as const;
        const request = yield* signing(Effect.orDie(Jwt.sign(Request, claims, key)));
        const url = new URL(`${root}/oauth/v1/authorize`);
        url.search = new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          request: Redacted.value(request),
        }).toString();
        return { url, kept: Redacted.make(kept) };
      }),

      arrive: Effect.fnUntraced(function* ({ answer, back, holder, kept }) {
        const code = answer["duo_code"];
        if (code === undefined) return false;
        const address = `${root}/oauth/v1/token`;
        const given = yield* post(address, {
          grant_type: "authorization_code",
          code,
          redirect_uri: back.href,
          client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        });
        if (!Http.isSuccess(given)) {
          const { error, error_description: description } = yield* Http.json(Problem)(given);
          // The code is none of Duo's, or was used before.
          if (error === "invalid_grant") return false;
          return yield* Failure.refused(description ?? error);
        }
        const { id_token: token } = yield* Http.json(Tokens)(given);
        const { claims } = yield* Jwt.verify(Claims, token, key, {
          issuer: address,
          audience: clientId,
          requiredClaims: ["iss", "aud", "exp", "iat"],
          clockTolerance: "1 minute",
        }).pipe(
          signing,
          Effect.catch(({ message }) => Failure.refused(message)),
        );
        const isTheirs =
          Sameness.isSame(claims.nonce, kept) &&
          String.toLowerCase(claims.preferred_username) === String.toLowerCase(holder);
        return isTheirs && claims.auth_result.result === "allow";
      }),
    };
  }),
});
