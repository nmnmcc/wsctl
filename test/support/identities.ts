/** A service with which people sign in, played by a function, and what tests ask of whoever comes back from it. */
import { Array, Clock, Context, Effect, Layer, Option, Redacted, Schema, String } from "effect";
import { Jwk, Jwt } from "effect/jose";

import { NotFound, Refused, TooMany } from "#domain/Errors";
import type { ProviderInput, ReturnAnswer } from "#domain/Identities";
import { Email, Slug } from "#domain/Text";
import type { ProviderKind } from "#domain/Vocabulary";
import { Actor } from "#server/Actor";
import * as Identities from "#server/Identities";
import { ModuleError } from "#server/modules/ModuleError";
import { operation } from "#server/Operation";
import { OpenId } from "#server/security/OpenId";
import * as SignInServices from "#server/SignInServices";

import { type Received, simulate } from "./http.ts";

export const issuer = "https://id.example.com";
/** A service that would have wsctl ask for somebody without encryption. */
export const plain = "https://plain.example.com";
/** Where Microsoft describes all of its directories at once. */
export const microsoft = "https://login.microsoftonline.com";
/** Where the service has what others need of it. */
export const endpoints = {
  authorization_endpoint: `${issuer}/authorize`,
  token_endpoint: `${issuer}/token`,
  jwks_uri: `${issuer}/keys`,
};
export const slug = Slug.make("example");
export const clientId = "wsctl-client";
const ada = Email.make("ada@example.com");
export const here = "198.51.100.7";
export const fromHere = Effect.provideService(Actor, { _tag: "Guest", ip: here } as const);

export const Claims = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String,
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  azp: Schema.optionalKey(Schema.String),
  exp: Schema.Int,
  iat: Schema.Int,
  nonce: Schema.String,
  name: Schema.String,
  email: Schema.String,
  email_verified: Schema.Boolean,
  groups: Schema.optionalKey(Schema.Array(Schema.String)),
  auth_time: Schema.optionalKey(Schema.Int),
  tid: Schema.optionalKey(Schema.String),
});

export const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const json = (body: string) => ({ body, headers: { "content-type": "application/json" } });

/** Somebody as the service knows them, and what it puts into their token besides. */
export interface Visitor {
  readonly sub: string;
  readonly name?: string;
  readonly email?: string;
  readonly isVerified?: boolean;
  /** Left out if the service does not say them. */
  readonly groups?: ReadonlyArray<string>;
  /** What a service that is not the right one, or not careful, would write. */
  readonly forged?: Partial<typeof Claims.Type>;
}

/** A service that speaks OpenID Connect, or the one of GitHub, played by a function. */
export const service = Effect.gen(function* () {
  const pair = yield* Jwk.generateKeyPair({ algorithm: "ES256", kid: "now" });
  const key = yield* Jwk.importPrivate(pair.privateKey, "ES256");
  const stranger = yield* Effect.flatMap(Jwk.generateKeyPair({ algorithm: "ES256", kid: "now" }), ({ privateKey }) =>
    Jwk.importPrivate(privateKey, "ES256"),
  );
  const discovery = yield* toJson({ issuer, ...endpoints });
  const careless = yield* toJson({
    issuer: plain,
    authorization_endpoint: `${plain}/authorize`,
    token_endpoint: `${plain}/token`,
    jwks_uri: `${plain}/keys`,
    userinfo_endpoint: String.replace("https:", "http:")(`${plain}/userinfo`),
  });
  const directories = yield* toJson({
    issuer: `${microsoft}/{tenantid}/v2.0`,
    authorization_endpoint: `${microsoft}/common/oauth2/v2.0/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/keys`,
  });
  const keys = yield* toJson({ keys: [pair.publicKey] });
  const user = yield* toJson({ id: 583231, login: "octocat", name: null });
  const emails = yield* toJson([
    { email: "old@example.com", primary: false, verified: true },
    { email: "octocat@example.com", primary: true, verified: true },
  ]);
  // The tokens for which each code is redeemed.
  const issued = new Map<string, string>();
  // What it says instead, as long as something is wrong with it.
  const instead = new Map<string, { readonly status: number; readonly body: string }>();
  const answer = ({ method, url, body }: Received) => {
    const asked = `${method} ${url.origin}${url.pathname}`;
    const trouble = instead.get(asked);
    if (trouble !== undefined) return trouble;
    const tokens = issued.get(new URLSearchParams(body).get("code") ?? "");
    const isRedeemed = asked === `POST ${issuer}/token` || asked === "POST https://github.com/login/oauth/access_token";
    return asked === `GET ${issuer}/.well-known/openid-configuration`
      ? json(discovery)
      : asked === `GET ${plain}/.well-known/openid-configuration`
        ? json(careless)
        : asked === `GET ${microsoft}/common/v2.0/.well-known/openid-configuration`
          ? json(directories)
          : asked === `GET ${issuer}/keys`
            ? json(keys)
            : isRedeemed
              ? tokens === undefined
                ? { ...json(`{"error":"invalid_grant"}`), status: 400 }
                : json(tokens)
              : asked === "GET https://api.github.com/user"
                ? json(user)
                : asked === "GET https://api.github.com/user/emails"
                  ? json(emails)
                  : { status: 404, body: "{}" };
  };
  const { http, received } = yield* simulate(answer);

  /** Sets out to the service, signs in there and comes back with what it gave. */
  const visit = Effect.fnUntraced(function* (
    visitor: Visitor,
    options: {
      readonly isForged?: boolean;
      readonly to?: Slug;
      /** How they set out, if it is not to sign in as a customer. */
      readonly by?: (at: Slug) => ReturnType<typeof Identities.setOut> | ReturnType<typeof Identities.setOutToJoin>;
    } = {},
  ) {
    const to = options.to ?? slug;
    const departed = yield* options.by?.(to) ?? Identities.setOut("customer", to, "/orders");
    const parameters = new URL(departed.url).searchParams;
    const at = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    const claims = {
      iss: issuer,
      sub: visitor.sub,
      aud: clientId,
      iat: at,
      exp: at + 300,
      nonce: parameters.get("nonce") ?? "",
      name: visitor.name ?? "Ada Lovelace",
      email: visitor.email ?? ada,
      email_verified: visitor.isVerified ?? true,
      ...(visitor.groups !== undefined && { groups: visitor.groups }),
      ...visitor.forged,
    };
    const code = `code-${issued.size}`;
    const token = yield* Jwt.sign(Claims, claims, options.isForged ? stranger : key);
    issued.set(code, yield* toJson({ access_token: "access", token_type: "Bearer", id_token: Redacted.value(token) }));
    const back = { code: Redacted.make(code), state: parameters.get("state") ?? "" };
    return { note: departed.note, back, url: new URL(departed.url), parameters, slug: to };
  });

  // The one of the world is kept for all who ask for it.
  const services = yield* Layer.build(Layer.fresh(OpenId.layer).pipe(Layer.provide(http)));
  const openId = Context.get(services, OpenId);
  const asking = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, OpenId, openId);
  return { asking, instead, received, visit };
});

/** The last request that was sent with a body. */
export const posted = (all: ReadonlyArray<Received>) =>
  Option.getOrUndefined(Array.findLast(all, ({ method }) => method === "POST"));

export const configure = (kind: ProviderKind = "oidc", values: Partial<ProviderInput> = {}) =>
  Effect.tap(
    Identities.addProvider({
      kind,
      name: "Example",
      slug,
      issuer: kind === "oidc" ? new URL(issuer) : null,
      clientId,
      secret: Redacted.make("client secret"),
      secretEndsOn: null,
      registers: true,
      staff: null,
      ...values,
    }),
    (id) => operation(SignInServices.offer(id)),
  );

export const why = (error: unknown): string =>
  Schema.is(ModuleError)(error)
    ? error.reason
    : Schema.is(Refused)(error)
      ? error.rule
      : Schema.is(NotFound)(error)
        ? "not_found"
        : Schema.is(TooMany)(error)
          ? "too_many"
          : "failed";

/** Why something was refused, or else what came of it. */
export const outcome = <A, E, R>(effect: Effect.Effect<{ readonly answer: ReturnAnswer } & A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error): string => why(error),
    onSuccess: ({ answer }): string => answer._tag,
  });

/** The same of what answers something else. */
export const refusal = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error): string => why(error),
    onSuccess: (): string => "done",
  });
