/**
 * The consent with which services such as Google and Microsoft let a program
 * into a mailbox (OAuth 2 of RFC 6749, with the proof of RFC 7636). Whoever
 * the mailbox belongs to signs in at the service and comes back with a code.
 * For that wsctl gets a token, which soon ends, and another that renews it.
 * Where an administrator has let in the program itself, it gets its tokens for
 * nothing but its own secret.
 */
import { Array, DateTime, Duration, Effect, Match, Option, Predicate, Record, Redacted, Schema, String } from "effect";
import { HttpClientRequest, Url } from "effect/http";

import type { ByConsent, ByToken } from "#domain/MailAccounts";
import type { Email } from "#domain/Text";

import { denied } from "../modules/Denied.ts";
import { exchange, Http, isSuccess, json } from "../modules/Http.ts";
import { refused } from "../modules/ModuleError.ts";

/** What wsctl does with a mailbox. */
export type Use = "read" | "send";

/** What a consent brings. It is stored sealed. */
export const Grant = Schema.Struct({
  /** The tokens by their scopes, each until it ends. */
  tokens: Schema.Record(
    Schema.String,
    Schema.Struct({ token: Schema.RedactedFromValue(Schema.String), until: Schema.DateTimeUtcFromString }),
  ),
  /** What gets further ones. A program that is let in by itself needs nothing but its secret. */
  renewal: Schema.NullOr(Schema.RedactedFromValue(Schema.String)),
});
export type Grant = typeof Grant.Type;

/** What a program has that is let in by itself, before it asks for anything. */
export const nothing: Grant = { tokens: {}, renewal: null };

const microsoft = "https://login.microsoftonline.com";
const microsoftAt = (tenant: string, end: "authorize" | "token") =>
  new URL(`/${encodeURIComponent(tenant)}/oauth2/v2.0/${end}`, microsoft);

const tokenUrlOf = Match.type<ByToken>().pipe(
  Match.withReturnType<URL>(),
  Match.tagsExhaustive({
    Google: () => new URL("https://oauth2.googleapis.com/token"),
    Microsoft: ({ tenant }) => microsoftAt(tenant, "token"),
    MicrosoftApp: ({ tenant }) => microsoftAt(tenant, "token"),
    Consent: ({ tokenUrl }) => tokenUrl,
  }),
);

/** The scope of the token for each use. Microsoft gives none that is good for its mail servers and for Graph. */
const scopeOf = (service: ByToken, use: Use): string =>
  Match.valueTags(service, {
    Google: () => "https://mail.google.com/",
    Microsoft: () =>
      use === "read"
        ? "offline_access https://outlook.office.com/IMAP.AccessAsUser.All"
        : "offline_access https://graph.microsoft.com/Mail.Send",
    MicrosoftApp: () =>
      use === "read" ? "https://outlook.office365.com/.default" : "https://graph.microsoft.com/.default",
    Consent: ({ scope }) => scope,
  });

/** Where someone consents, and what else the service wants to be told there. */
const placeOf = Match.type<ByConsent>().pipe(
  Match.withReturnType<{ readonly url: URL; readonly more: Readonly<Record<string, string>> }>(),
  Match.tagsExhaustive({
    Google: () => ({
      url: new URL("https://accounts.google.com/o/oauth2/v2/auth"),
      // Without these, the consent ends with its first token.
      more: { access_type: "offline", prompt: "consent" },
    }),
    Microsoft: ({ tenant }) => ({ url: microsoftAt(tenant, "authorize"), more: { prompt: "login" } }),
    Consent: ({ authorizeUrl }) => ({ url: authorizeUrl, more: {} }),
  }),
);

/** All that wsctl asks for: to read and to send mails, also when nobody is there. */
const consentTo = (service: ByConsent): string =>
  Array.join(
    Array.dedupe(Array.flatMap(["read", "send"] as const, (use) => String.split(scopeOf(service, use), " "))),
    " ",
  );

/**
 * Where someone signs in and consents. `state` comes back with them, and `challenge` shows later that wsctl has asked.
 */
export const request = (
  service: ByConsent,
  address: Email,
  parameters: { readonly state: string; readonly challenge: string; readonly returnTo: URL },
): URL => {
  const { more, url } = placeOf(service);
  return Url.setUrlParams(url, {
    ...Record.fromEntries(url.searchParams),
    response_type: "code",
    client_id: service.clientId,
    redirect_uri: parameters.returnTo.href,
    scope: consentTo(service),
    state: parameters.state,
    code_challenge: parameters.challenge,
    code_challenge_method: "S256",
    login_hint: address,
    ...more,
  });
};

const Answered = Schema.Struct({
  access_token: Schema.RedactedFromValue(Schema.NonEmptyString),
  expires_in: Schema.optionalKey(Schema.Finite),
  /** Some give a new one each time, and the one before ends. */
  refresh_token: Schema.optionalKey(Schema.RedactedFromValue(Schema.NonEmptyString)),
});

const isAtMicrosoft = ({ _tag }: ByToken): boolean => _tag === "Microsoft" || _tag === "MicrosoftApp";

/** Asks for a token for one use. The grant has it beside the others. */
const ask = Effect.fnUntraced(function* (
  service: ByToken,
  secret: Redacted.Redacted,
  { renewal, tokens }: Grant,
  use: Use,
  parameters: Readonly<Record<string, string>>,
) {
  const { verifying } = yield* Http;
  const scope = scopeOf(service, use);
  const answer = yield* exchange(
    verifying,
    HttpClientRequest.post(tokenUrlOf(service)).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyUrlParams({
        ...parameters,
        client_id: service.clientId,
        client_secret: Redacted.value(secret),
        // Whoever has only one scope for everything gives it with the consent.
        ...(isAtMicrosoft(service) && { scope }),
      }),
    ),
  );
  if (!isSuccess(answer)) return yield* denied(answer);
  // A token that does not say how long it is good for is not used for long.
  const { access_token: token, expires_in = 300, refresh_token } = yield* json(Answered)(answer);
  const until = DateTime.addDuration(yield* DateTime.now, Duration.seconds(expires_in));
  // The last renewal goes on being good if there is no new one.
  const grant: Grant = { renewal: refresh_token ?? renewal, tokens: { ...tokens, [scope]: { token, until } } };
  return { token, grant };
});

/** The token for a use, if there is one that is good for the work that is about to begin. */
export const tokenFor = (
  service: ByToken,
  { tokens }: Grant,
  use: Use,
  now: DateTime.Utc,
): Option.Option<Redacted.Redacted> =>
  Record.get(tokens, scopeOf(service, use)).pipe(
    Option.filter(({ until }) => DateTime.isGreaterThan(until, DateTime.addDuration(now, Duration.minutes(2)))),
    Option.map(({ token }) => token),
  );

/** Gets another token for a use, as the last one has ended or is about to. */
export const renew = Effect.fn("Consent.renew")((service: ByToken, secret: Redacted.Redacted, grant: Grant, use: Use) =>
  ask(
    service,
    secret,
    grant,
    use,
    Predicate.isNull(grant.renewal)
      ? { grant_type: "client_credentials" }
      : { grant_type: "refresh_token", refresh_token: Redacted.value(grant.renewal) },
  ),
);

/** Gets the tokens for each use, for the code with which somebody has come back. */
export const obtain = Effect.fn("Consent.obtain")(function* (
  service: ByConsent,
  secret: Redacted.Redacted,
  { code, returnTo, verifier }: { readonly code: string; readonly verifier: Redacted.Redacted; readonly returnTo: URL },
) {
  const { grant, token } = yield* ask(service, secret, nothing, "send", {
    grant_type: "authorization_code",
    code,
    redirect_uri: returnTo.href,
    code_verifier: Redacted.value(verifier),
  });
  if (Predicate.isNull(grant.renewal)) return yield* refused("The service gave no token that can be renewed.");
  if (scopeOf(service, "read") === scopeOf(service, "send")) return { grant, tokens: { read: token, send: token } };
  const reading = yield* renew(service, secret, grant, "read");
  return { grant: reading.grant, tokens: { read: reading.token, send: token } };
});
