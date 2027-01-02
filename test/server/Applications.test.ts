import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Exit,
  Layer,
  Number,
  Record,
  Redacted,
  Ref,
  Schema,
  String,
  Struct,
} from "effect";
import { Base64, Base64Url } from "effect/encoding";
import {
  HttpClient,
  HttpClientResponse,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { Jwks, Jwt } from "effect/jose";
import { IpNetwork } from "effect/net";
import { TestClock } from "effect/testing";

import { customerCookie } from "#domain/api/Access";
import { type ApplicationInput, Claims } from "#domain/Applications";
import type { SecretId } from "#domain/Ids";
import { Language } from "#domain/Language";
import type { Person } from "#domain/Person";
import type { Replacement } from "#domain/Secrets";
import { Email } from "#domain/Text";
import type { SignInChange, SignInWay } from "#domain/Vocabulary";
import { asThemselves } from "#server/Actor";
import * as Applications from "#server/Applications";
import * as ApplicationVisits from "#server/ApplicationVisits";
import * as Connections from "#server/Connections";
import * as Contacts from "#server/Contacts";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Provider from "#server/http/Provider";
import { Http } from "#server/modules/Http";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, known, operation } from "#server/Operation";
import * as Secrets from "#server/Secrets";
import { Reach } from "#server/security/Reach";
import * as Sessions from "#server/Sessions";
import * as SigningKeys from "#server/SigningKeys";
import { Tallies } from "#server/Tallies";
import * as Users from "#server/Users";

import { addAdmin, addColleague, addMember, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const issuer = "https://my.example";
const home = "https://forum.example/back";
// The example of RFC 7636.
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

/** Asks wsctl as a browser or a program does, at the address of the installation. */
const ask = Effect.fnUntraced(function* (path: string, init: RequestInit = {}) {
  const answer = yield* HttpRouter.toHttpEffect(Provider.layer);
  const request = HttpServerRequest.fromWeb(new Request(new URL(path, issuer), init));
  return HttpServerResponse.toWeb(yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, request));
});

const bodyOf =
  <A, I>(schema: Schema.Codec<A, I>) =>
  (response: Response) =>
    Effect.flatMap(
      Effect.promise(() => response.json()),
      Schema.decodeUnknownEffect(Schema.toCodecJson(schema)),
    );

const ProtocolError = Schema.Struct({ error: Schema.String, error_description: Schema.String });
const errorOf = (response: Response) => Effect.map(bodyOf(ProtocolError)(response), ({ error }) => error);

/** The word of the standard, and what is said of it in the characters that the standard allows. */
const said = (response: Response) =>
  Effect.map(bodyOf(ProtocolError)(response), ({ error, error_description }) => {
    assert.match(error_description, /^[\x20\x21\x23-\x5B\x5D-\x7E]+$/);
    return `${error}: ${error_description}`;
  });

const where = (response: Response) => new URL(response.headers.get("location") ?? "");

const encoder = new TextEncoder();
const basic = (id: string, secret: string) => `Basic ${Base64.encode(encoder.encode(`${id}:${secret}`))}`;

const IdClaims = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String,
  aud: Schema.String,
  nonce: Schema.String,
  name: Schema.String,
  locale: Language,
  email: Email,
  email_verified: Schema.Boolean,
});

/** What someone was told of, in order. */
const told = Effect.gen(function* () {
  yield* World.work;
  const { mails } = yield* World.Outside;
  return Array.flatMap(yield* Ref.get(mails), (message): ReadonlyArray<SignInChange> =>
    message._tag === "SignInChanged" ? [message.change] : [],
  );
});

/** The cookie of a browser in which somebody has signed in now, with what they have shown. */
const signedIn = (person: Person, ways: ReadonlyArray<SignInWay>) =>
  Effect.map(operation(Sessions.begin(person, ways)), (token) => `${customerCookie.key}=${Redacted.value(token)}`);

/** What somebody has shown in a browser in which they have signed in now. */
const showing = (person: Person) =>
  known(
    Effect.map(
      Effect.flatMap(operation(Sessions.begin(person, ["password"])), Sessions.shown),
      (shown) => shown ?? undefined,
    ),
  );

const goodbye = "https://forum.example/bye";
const terms: ApplicationInput = {
  name: "Forum",
  address: new URL("https://forum.example"),
  returnAddresses: [home],
  signOutAddresses: [goodbye],
  noticeAddress: null,
  keepsSecret: true,
  groups: [],
};

/** A forum, and somebody who is signed in here. */
const forum = Effect.gen(function* () {
  const { clientId, secret } = yield* operation(Applications.add(terms));
  assert(secret !== null);
  const { id } = yield* World.addCustomer();
  const person = yield* World.ownerOf(id);
  const cookie = yield* signedIn(person, ["password"]);
  const asked = (more: Readonly<Record<string, string>> = {}, headers: Readonly<Record<string, string>> = { cookie }) =>
    ask(
      `/oauth/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: home,
        response_type: "code",
        scope: "openid profile email",
        state: "s1",
        nonce: "n1",
        code_challenge: challenge,
        code_challenge_method: "S256",
        ...more,
      })}`,
      { headers },
    );
  const exchange = (fields: Readonly<Record<string, string>>, shown = Redacted.value(secret)) =>
    post("/oauth/token", fields, { authorization: basic(clientId, shown) });
  return { clientId, secret, person, asked, exchange };
});

/** Allows the program what it asks for, as somebody who has shown who they are at a moment, or now. */
const allowing = Effect.fnUntraced(function* (
  person: Extract<Person, { _tag: "User" }>,
  response: Response,
  shownAt?: DateTime.Utc | null,
) {
  const request = where(response).searchParams.get("request") ?? "";
  const now = yield* showing(person);
  const shown = shownAt === null ? null : { ...now, at: shownAt ?? now.at };
  return yield* operation(asThemselves(person, "198.51.100.7")(Applications.allow(request, person.id, shown)));
});

const codeIn = (url: URL) => url.searchParams.get("code") ?? "";

/** Lets the program have what it asks for, and answers the code with which it comes back. */
const allowed = (person: Extract<Person, { _tag: "User" }>, response: Response) =>
  Effect.map(allowing(person, response), ({ url }) => codeIn(new URL(url)));

const seconds = (at: DateTime.Utc) => Math.floor(at.epochMilliseconds / 1000);

/** When somebody signed in, as a program reads it in what it gets for a code. */
const readTime = Effect.fnUntraced(function* (response: Response) {
  const { id_token } = yield* bodyOf(Applications.TokenAnswer)(response);
  const { claims } = yield* Jwt.decodeUnverified(id_token);
  return claims["auth_time"];
});

const redeemed = (code: string) => ({
  grant_type: "authorization_code",
  code,
  redirect_uri: home,
  code_verifier: verifier,
});

const post = (path: string, fields: Readonly<Record<string, string>>, headers: Readonly<Record<string, string>> = {}) =>
  ask(path, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
  });

const tokensIn = bodyOf(Applications.TokenAnswer);
type Tokens = typeof Applications.TokenAnswer.Type;

/** Whether an application still learns something with what it has. */
const works = ({ access_token }: Tokens) =>
  Effect.map(
    ask("/oauth/userinfo", { headers: { authorization: `Bearer ${access_token}` } }),
    ({ status }) => status === 200,
  );

const renewing = ({ refresh_token }: Tokens) => ({ grant_type: "refresh_token", refresh_token: refresh_token ?? "" });

/** A forum that goes on learning of somebody while they are away. */
const staying = Effect.gen(function* () {
  const all = yield* forum;
  const { asked, exchange, person } = all;
  return {
    ...all,
    lasting: Effect.gen(function* () {
      const question = yield* asked({ scope: "openid offline_access", prompt: "consent" });
      return yield* Effect.flatMap(exchange(redeemed(yield* allowed(person, question))), tokensIn);
    }),
    renewed: (tokens: Tokens) => exchange(renewing(tokens)),
  };
});

const notices = "https://forum.example/signed-out";

/** A forum that wants to know who has signed out, and somebody who has allowed it already what it asks for. */
const listening = Effect.gen(function* () {
  const all = yield* forum;
  const { asked, clientId, person } = all;
  yield* allowed(person, yield* asked());
  yield* operation(Applications.edit(clientId, { ...terms, noticeAddress: new URL(notices) }));
  const { told: letters } = yield* World.Outside;
  return {
    ...all,
    /** Another browser in which they sign in. */
    browser: Effect.gen(function* () {
      const token = yield* operation(Sessions.begin(person, ["password"]));
      return { token, headers: { cookie: `${customerCookie.key}=${Redacted.value(token)}` } };
    }),
    /** What it is told now, in the words of the standard. */
    heard: Effect.gen(function* () {
      yield* Ref.set(letters, []);
      yield* ApplicationVisits.orderDue;
      yield* World.work;
      const { keys } = yield* SigningKeys.published;
      return yield* Effect.forEach(
        Array.filter(yield* Ref.get(letters), ({ url }) => url === notices),
        ({ body }) =>
          Jwt.verifyWithKeySet(Schema.JsonObject, new URLSearchParams(body).get("logout_token") ?? "", {
            algorithms: ["RS256"],
            issuer,
            audience: clientId,
          }).pipe(Effect.provideServiceEffect(Jwks.Jwks, Jwks.makeLocal({ keys }))),
      );
    }),
  };
});

/** The account that somebody owns. */
const accountOf = ({ id }: Extract<Person, { _tag: "User" }>) =>
  Database.use(({ read }) => known(read.query.customers.findFirst({ where: { ownerId: id } }))).pipe(
    Effect.map((account) => ({ customer: account.id })),
  );

layer(Layer.merge(World.layer, HttpServer.layerServices), { buildPerTest: true })(
  "Signing in to other applications",
  (test) => {
    test.effect("asks someone once, and tells the application who they are", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person } = yield* forum;
        const first = yield* asked();
        assert.strictEqual(first.status, 303);
        assert.strictEqual(where(first).pathname, "/consent");
        const request = where(first).searchParams.get("request") ?? "";
        const { claims: shown, ...question } = yield* inquiry(
          Applications.question(request, person.id, yield* showing(person)),
        );
        World.isWith(question, { name: "Forum", isAllowed: false, isShown: true });
        // The page for signing in says it to a stranger.
        assert.deepStrictEqual(yield* inquiry(Applications.arrival(request)), {
          name: "Forum",
          address: question.address,
        });

        const { url } = yield* allowing(person, first);
        const back = new URL(url);
        assert.strictEqual(`${back.origin}${back.pathname}`, home);
        assert.deepStrictEqual([back.searchParams.get("state"), back.searchParams.get("iss")], ["s1", issuer]);
        const code = back.searchParams.get("code") ?? "";

        const answered = yield* exchange(redeemed(code));
        assert.strictEqual(answered.status, 200);
        assert.strictEqual(answered.headers.get("cache-control"), "no-store");
        const tokens = yield* bodyOf(Applications.TokenAnswer)(answered);
        assert.strictEqual(tokens.scope, "openid profile email");
        const keys = yield* Effect.flatMap(ask("/oauth/keys"), bodyOf(Jwks.KeySet));
        const { claims } = yield* Jwt.verifyWithKeySet(IdClaims, tokens.id_token, {
          algorithms: ["RS256"],
          issuer,
          audience: clientId,
        }).pipe(Effect.provideServiceEffect(Jwks.Jwks, Jwks.makeLocal(keys)));
        World.isWith(claims, {
          sub: person.id,
          nonce: "n1",
          name: "Ada Lovelace",
          locale: "en",
          email_verified: true,
        });
        // What is sent is what they saw before they allowed it.
        assert.deepStrictEqual<Claims>(
          Struct.pick(claims, ["sub", "name", "locale", "email", "email_verified"]),
          shown,
        );
        const info = (token: string) => ask("/oauth/userinfo", { headers: { authorization: `Bearer ${token}` } });
        const learnt = yield* Effect.flatMap(info(tokens.access_token), bodyOf(Claims));
        World.isWith(learnt, { sub: person.id, name: "Ada Lovelace", locale: "en", email_verified: true });
        assert.strictEqual((yield* info("nothing")).status, 401);

        // Next time they go straight back.
        const again = yield* asked();
        assert.strictEqual(`${where(again).origin}${where(again).pathname}`, home);
        assert.isNotNull(where(again).searchParams.get("code"));
        // Who wants to learn more asks again.
        assert.strictEqual(where(yield* asked({ prompt: "consent" })).pathname, "/consent");
      }),
    );

    test.effect("gives nothing to whoever shows the wrong things, or comes too late", () =>
      Effect.gen(function* () {
        const { asked, exchange, person } = yield* forum;
        const code = yield* allowed(person, yield* asked());
        const wrong = (fields: Readonly<Record<string, string>>, shown?: string) =>
          Effect.flatMap(exchange(fields, shown), errorOf);
        assert.strictEqual(yield* wrong(redeemed(code), "guessed"), "invalid_client");
        assert.strictEqual(yield* wrong({ ...redeemed(code), grant_type: "password" }), "unsupported_grant_type");
        assert.strictEqual(yield* wrong({ ...redeemed(code), code_verifier: challenge }), "invalid_grant");
        const late = yield* allowed(person, yield* asked({ prompt: "consent" }));
        yield* TestClock.adjust(Duration.minutes(3));
        assert.strictEqual(yield* wrong(redeemed(late)), "invalid_grant");
        const elsewhere = yield* allowed(person, yield* asked({ prompt: "consent" }));
        assert.strictEqual(
          yield* wrong({ ...redeemed(elsewhere), redirect_uri: "https://forum.example/" }),
          "invalid_grant",
        );
      }),
    );

    test.effect("says in English what is wrong with what an application sends", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person, secret } = yield* forum;
        const authorization = basic(clientId, Redacted.value(secret));
        const wrong = (fields: Readonly<Record<string, string>>, shown?: string) =>
          Effect.flatMap(exchange(fields, shown), said);
        const fresh = Effect.gen(function* () {
          return redeemed(yield* allowed(person, yield* asked({ prompt: "consent" })));
        });

        const inJson = yield* ask("/oauth/token", {
          method: "POST",
          body: "{}",
          headers: { "content-type": "application/json", authorization },
        });
        assert.match(yield* said(inJson), /^invalid_request: .*application\/x-www-form-urlencoded/);
        assert.match(yield* Effect.flatMap(post("/oauth/token", {}), said), /^invalid_request: client_id is missing/);
        assert.match(yield* wrong({}), /^invalid_request: .*grant_type/);
        assert.match(yield* wrong({ grant_type: "password" }), /^unsupported_grant_type: .*authorization_code/);
        assert.match(yield* wrong({ grant_type: "authorization_code" }), /^invalid_request: .*code/);
        assert.match(yield* wrong(yield* fresh, "guessed"), /^invalid_client: .*secret/);

        assert.match(yield* wrong(redeemed("nothing")), /^invalid_grant: There is no such code/);
        assert.match(yield* wrong({ ...(yield* fresh), code_verifier: challenge }), /^invalid_grant: code_verifier/);
        const address = { redirect_uri: "https://forum.example/" };
        assert.match(yield* wrong({ ...(yield* fresh), ...address }), /^invalid_grant: redirect_uri/);
        const once = yield* fresh;
        assert.strictEqual((yield* exchange(once)).status, 200);
        assert.match(yield* wrong(once), /^invalid_grant: The code was used/);
        const late = yield* fresh;
        yield* TestClock.adjust(Duration.minutes(3));
        assert.match(yield* wrong(late), /^invalid_grant: The code is over/);

        assert.match(yield* wrong({ grant_type: "refresh_token", refresh_token: "nothing" }), /^invalid_grant: /);
        assert.match(
          yield* Effect.flatMap(post("/oauth/revoke", {}, { authorization }), said),
          /^invalid_request: .*token/,
        );
        assert.match(yield* Effect.flatMap(ask("/oauth/userinfo"), said), /^invalid_token: /);

        const back = Effect.fnUntraced(function* (more: Readonly<Record<string, string>>) {
          const { searchParams } = where(yield* asked(more));
          return `${searchParams.get("error")}: ${searchParams.get("error_description")}`;
        });
        assert.match(yield* back({ response_type: "token" }), /^unsupported_response_type: .*code/);
        assert.match(yield* back({ code_challenge_method: "plain" }), /^invalid_request: .*S256/);
        assert.match(yield* back({ max_age: "soon" }), /^invalid_request: max_age/);
        assert.match(yield* back({ prompt: "none login" }), /^invalid_request: prompt/);
      }),
    );

    test.effect("lets the former secret work beside the new one, until it ends or is ended", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person, secret } = yield* forum;
        /** What a program gets for a good code with this secret. */
        const statusWith = Effect.fnUntraced(function* (shown: Redacted.Redacted) {
          const code = yield* allowed(person, yield* asked({ prompt: "consent" }));
          return (yield* exchange(redeemed(code), Redacted.value(shown))).status;
        });
        const replace = (days: Replacement["days"]) => operation(Applications.replaceSecret(clientId, { days }));
        const secrets = inquiry(Secrets.list({ applicationId: clientId }));

        const second = yield* replace(7);
        assert.notStrictEqual(Redacted.value(second.secret), Redacted.value(secret));
        assert.deepStrictEqual([yield* statusWith(secret), yield* statusWith(second.secret)], [200, 200]);
        const [present, former] = yield* secrets;
        World.isWith(present, { endsAt: null, lastUsedAt: yield* DateTime.now });
        assert.deepStrictEqual(former?.endsAt, DateTime.add(yield* DateTime.now, { days: 7 }));

        // One that ends already does not end later, because yet another one has come.
        const third = yield* replace(30);
        assert.deepStrictEqual((yield* secrets)[2]?.endsAt, former?.endsAt);
        yield* TestClock.adjust(Duration.days(7));
        assert.deepStrictEqual(
          [yield* statusWith(secret), yield* statusWith(second.secret), yield* statusWith(third.secret)],
          [401, 200, 200],
        );

        const [last, before] = yield* secrets;
        assert(last !== undefined && before !== undefined);
        // Without the present one nobody could sign in there.
        const ending = (id: SecretId) => Effect.exit(operation(Applications.endSecret(clientId, id)));
        assert.isTrue(Exit.isFailure(yield* ending(last.id)));
        assert.isTrue(Exit.isSuccess(yield* ending(before.id)));
        assert.deepStrictEqual([yield* statusWith(second.secret), yield* statusWith(third.secret)], [401, 200]);
        // With no day left the former one is of no use at once.
        const fourth = yield* replace(0);
        assert.deepStrictEqual([yield* statusWith(third.secret), yield* statusWith(fourth.secret)], [401, 200]);
        assert.lengthOf(yield* secrets, 1);
      }),
    );

    test.effect("tells staff how it went there, and who signed in last", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person } = yield* forum;
        yield* exchange(redeemed(yield* allowed(person, yield* asked())));
        yield* asked({ redirect_uri: "https://evil.example/back" });
        yield* asked({ response_type: "token" });
        yield* asked({ response_type: "token" });
        yield* exchange(redeemed("none"), "guessed");
        yield* exchange(redeemed("none"));
        // That somebody does not want it, or is not signed in yet, is no failure.
        const request = where(yield* asked({ prompt: "consent" })).searchParams.get("request") ?? "";
        yield* inquiry(Applications.deny(request));
        yield* asked({ prompt: "none" }, {});
        yield* Tallies.use(({ write }) => write);

        const now = yield* DateTime.now;
        const staff = asAdmin(yield* addAdmin("Root"));
        const { signIns, standing } = yield* inquiry(Connections.application(clientId)).pipe(staff);
        assert.deepStrictEqual(signIns.today, { done: 1, failed: 5 });
        assert.deepStrictEqual(
          Record.fromEntries(Array.map(signIns.failures, ({ count, why }) => [why, count] as const)),
          { address: 1, code: 1, request: 2, secret: 1 },
        );
        assert.deepStrictEqual(signIns.lately, [{ id: person.id, name: "Ada Lovelace", at: now }]);
        World.isWith(standing, { succeededAt: now, trouble: null });
        // Who may not see customers learns only how often.
        const without = asAdmin(yield* addColleague("Technician", ["settings"]));
        assert.isNull((yield* inquiry(Connections.application(clientId)).pipe(without)).signIns.lately);
        World.isWith(standing.days.at(-1), { worked: 1, failed: 5 });
      }),
    );

    test.effect("is tested by looking whether people can be sent back", () =>
      Effect.gen(function* () {
        const { websites } = yield* World.Outside;
        const { clientId } = yield* forum;
        const trial = Connections.test({ _tag: "Application", id: clientId });
        yield* Ref.set(websites, { "forum.example": { addresses: [], shows: null } });
        World.isWith(yield* trial, { _tag: "Fails" });
        yield* Ref.set(websites, {});
        assert.deepStrictEqual(yield* trial, { _tag: "Works" });
        // What runs on the computer of somebody can only be reached there.
        yield* operation(Applications.edit(clientId, { ...terms, returnAddresses: ["http://localhost:8080/back"] }));
        assert.deepStrictEqual(yield* trial, { _tag: "Untried" });
      }),
    );

    test.effect("sends nobody to an address that the application did not name", () =>
      Effect.gen(function* () {
        const { asked } = yield* forum;
        // They read on a page why not, and what the application has sent along stands nowhere on it.
        const stopped = (more: Readonly<Record<string, string>>) => Effect.map(asked(more), ({ headers }) => headers);
        assert.strictEqual(
          (yield* stopped({ redirect_uri: "https://evil.example/back" })).get("location"),
          `${issuer}/consent/stopped?why=address`,
        );
        const unknown = { client_id: "01948a3e-0000-7000-8000-000000000000" };
        assert.strictEqual((yield* stopped(unknown)).get("location"), `${issuer}/consent/stopped?why=application`);
        // What else is wrong the application learns itself.
        const errorAt = (response: Response) => where(response).searchParams.get("error");
        assert.strictEqual(errorAt(yield* asked({ scope: "email" })), "invalid_scope");
        assert.strictEqual(errorAt(yield* asked({ response_type: "token" })), "unsupported_response_type");
        assert.strictEqual(errorAt(yield* asked({ code_challenge_method: "plain" })), "invalid_request");
        assert.strictEqual(errorAt(yield* asked({ prompt: "none" }, {})), "login_required");
        assert.strictEqual(errorAt(yield* asked({ prompt: "none" })), "consent_required");
        // Strangers sign in on the way.
        assert.strictEqual(where(yield* asked({}, {})).pathname, "/consent");
      }),
    );

    test.effect("sends nobody to an address that the application names no more", () =>
      Effect.gen(function* () {
        const { asked, clientId, person } = yield* forum;
        const question = yield* asked();
        const request = where(question).searchParams.get("request") ?? "";
        yield* operation(
          Applications.edit(clientId, { ...terms, returnAddresses: ["https://forum.example/elsewhere"] }),
        );
        assert.isTrue(Exit.isFailure(yield* Effect.exit(allowing(person, question))));
        assert.isTrue(Exit.isFailure(yield* Effect.exit(inquiry(Applications.deny(request)))));
        const shown = yield* showing(person);
        assert.isTrue(Exit.isFailure(yield* Effect.exit(inquiry(Applications.question(request, person.id, shown)))));
        assert.isTrue(Exit.isFailure(yield* Effect.exit(inquiry(Applications.arrival(request)))));
      }),
    );

    test.effect("has whoever comes sign in again when the application wants to be sure that it is them", () =>
      Effect.gen(function* () {
        const { asked, exchange, person } = yield* forum;
        const began = yield* DateTime.now;
        yield* exchange(redeemed(yield* allowed(person, yield* asked())));
        yield* TestClock.adjust(Duration.hours(1));
        const errorAt = (response: Response) => where(response).searchParams.get("error");

        // An hour is not too long ago for one that asks for two, and it reads when that was.
        const straight = yield* asked({ max_age: "7200" });
        assert.strictEqual(`${where(straight).origin}${where(straight).pathname}`, home);
        assert.strictEqual(yield* readTime(yield* exchange(redeemed(codeIn(where(straight))))), seconds(began));

        for (const more of [{ prompt: "login" }, { max_age: "60" }, { max_age: "0" }]) {
          const question = yield* asked(more);
          assert.strictEqual(where(question).pathname, "/consent");
          const request = where(question).searchParams.get("request") ?? "";
          const before = { ...(yield* showing(person)), at: began };
          const { isShown } = yield* inquiry(Applications.question(request, person.id, before));
          assert.isFalse(isShown);
          assert.isTrue(Exit.isFailure(yield* Effect.exit(allowing(person, question, began))));
          yield* TestClock.adjust(Duration.minutes(1));
          const now = yield* DateTime.now;
          const code = yield* allowed(person, question);
          assert.strictEqual(yield* readTime(yield* exchange(redeemed(code))), seconds(now));
        }
        assert.strictEqual(errorAt(yield* asked({ prompt: "none", max_age: "60" })), "login_required");
        assert.strictEqual(errorAt(yield* asked({ max_age: "soon" })), "invalid_request");
      }),
    );

    test.effect("gives no code for whoever was only let in and has not shown the second step", () =>
      Effect.gen(function* () {
        const { asked, person } = yield* forum;
        yield* allowed(person, yield* asked());
        const cookie = yield* signedIn(person, ["password", "let_in"]);
        const question = yield* asked({}, { cookie });
        assert.strictEqual(where(question).pathname, "/consent");
        assert.isTrue(Exit.isFailure(yield* Effect.exit(allowing(person, question, null))));
        assert.strictEqual(
          where(yield* asked({ prompt: "none" }, { cookie })).searchParams.get("error"),
          "login_required",
        );
      }),
    );

    test.effect("ends with the sign-ins of somebody who signs out everywhere, such as with a new password", () =>
      Effect.gen(function* () {
        const { asked, exchange, person } = yield* forum;
        const code = yield* allowed(person, yield* asked());
        const tokens = yield* Effect.flatMap(exchange(redeemed(code)), bodyOf(Applications.TokenAnswer));
        const unused = yield* allowed(person, yield* asked({ prompt: "consent" }));
        yield* operation(Sessions.endAll(person));
        const info = yield* ask("/oauth/userinfo", { headers: { authorization: `Bearer ${tokens.access_token}` } });
        assert.strictEqual(info.status, 401);
        assert.strictEqual(yield* Effect.flatMap(exchange(redeemed(unused)), errorOf), "invalid_grant");
      }),
    );

    test.effect("gives no code for whoever still has to set up a second step", () =>
      Effect.gen(function* () {
        const { asked, person } = yield* forum;
        yield* World.setRules({ customerSecondStep: true });
        const first = yield* asked();
        assert.strictEqual(where(first).pathname, "/consent");
        assert.isTrue(Exit.isFailure(yield* Effect.exit(allowing(person, first))));
      }),
    );

    test.effect("forgets what someone withdraws, and tells them what they allowed", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person } = yield* forum;
        const code = yield* allowed(person, yield* asked());
        const tokens = yield* Effect.flatMap(exchange(redeemed(code)), bodyOf(Applications.TokenAnswer));
        World.isWith((yield* inquiry(Applications.allowed(person.id)))[0], { name: "Forum" });
        assert.deepStrictEqual(yield* told, ["application_allowed"]);

        yield* operation(asThemselves(person, "")(Applications.withdraw(person.id, clientId)));
        assert.lengthOf(yield* inquiry(Applications.allowed(person.id)), 0);
        const info = yield* ask("/oauth/userinfo", { headers: { authorization: `Bearer ${tokens.access_token}` } });
        assert.strictEqual(info.status, 401);
        assert.strictEqual(where(yield* asked()).pathname, "/consent");
      }),
    );

    test.effect("gives an application new tokens while nobody is there, for something that is good once", () =>
      Effect.gen(function* () {
        const { clientId, exchange, lasting, person, renewed } = yield* staying;
        const began = yield* DateTime.now;
        const first = yield* lasting;
        yield* TestClock.adjust(Duration.hours(2));
        assert.isFalse(yield* works(first));
        const second = yield* Effect.flatMap(renewed(first), tokensIn);
        assert.isTrue(yield* works(second));
        assert.strictEqual(second.scope, "openid offline_access");
        // They have not shown again who they are, which the application can read.
        const { claims } = yield* Jwt.decodeUnverified(second.id_token);
        World.isWith(claims, { sub: person.id, auth_time: seconds(began) });
        assert.notProperty(claims, "nonce");

        // Whoever shows the former one has it from somewhere, and nobody can tell who of the two is the application.
        assert.strictEqual(yield* Effect.flatMap(renewed(first), errorOf), "invalid_grant");
        assert.isFalse(yield* works(second));
        assert.strictEqual(yield* Effect.flatMap(renewed(second), errorOf), "invalid_grant");
        yield* Tallies.use(({ write }) => write);
        const { signIns } = yield* inquiry(Connections.application(clientId)).pipe(asAdmin(yield* addAdmin("Root")));
        assert.deepStrictEqual(Array.map(signIns.failures, Struct.pick(["why", "count"])), [
          { why: "again", count: 1 },
        ]);
        World.isWith(signIns.today, { done: 1 });

        // What it was not allowed to ask for it does not get later either.
        const third = yield* lasting;
        const more = { ...renewing(third), scope: "openid email" };
        assert.strictEqual(yield* Effect.flatMap(exchange(more), errorOf), "invalid_scope");
        assert.strictEqual((yield* renewed(third)).status, 200);
      }),
    );

    test.effect("takes back what a code has given once that is shown a second time", () =>
      Effect.gen(function* () {
        const { asked, exchange, person } = yield* forum;
        const code = yield* allowed(person, yield* asked());
        const tokens = yield* Effect.flatMap(exchange(redeemed(code)), tokensIn);
        assert.isTrue(yield* works(tokens));
        assert.notProperty(tokens, "refresh_token");
        assert.strictEqual(yield* Effect.flatMap(exchange(redeemed(code)), errorOf), "invalid_grant");
        assert.isFalse(yield* works(tokens));
      }),
    );

    test.effect("goes on for nobody who has taken it back, has signed out everywhere, or was away for long", () =>
      Effect.gen(function* () {
        const { clientId, lasting, person, renewed } = yield* staying;
        const ends = Effect.fnUntraced(function* (tokens: Tokens) {
          assert.strictEqual(yield* Effect.flatMap(renewed(tokens), errorOf), "invalid_grant");
          assert.isFalse(yield* works(tokens));
        });
        const withdrawn = yield* lasting;
        yield* operation(asThemselves(person, "")(Applications.withdraw(person.id, clientId)));
        yield* ends(withdrawn);
        const ended = yield* lasting;
        yield* operation(Sessions.endAll(person));
        yield* ends(ended);
        const forgotten = yield* lasting;
        yield* TestClock.adjust(Duration.days(29));
        const kept = yield* Effect.flatMap(renewed(forgotten), tokensIn);
        yield* TestClock.adjust(Duration.days(29));
        const still = yield* Effect.flatMap(renewed(kept), tokensIn);
        yield* TestClock.adjust(Duration.days(30));
        yield* ends(still);
        // Whoever has to set up a second step by now does that first.
        const waiting = yield* lasting;
        yield* World.setRules({ customerSecondStep: true });
        assert.strictEqual(yield* Effect.flatMap(renewed(waiting), errorOf), "invalid_grant");
        yield* World.setRules({ customerSecondStep: false });
        assert.strictEqual((yield* renewed(waiting)).status, 200);
      }),
    );

    test.effect("lets an application end its own tokens, and no others", () =>
      Effect.gen(function* () {
        const { clientId, lasting, renewed, secret } = yield* staying;
        const other = yield* operation(Applications.add({ ...terms, name: "Wiki" }));
        assert(other.secret !== null);
        const asWiki = basic(other.clientId, Redacted.value(other.secret));
        const asForum = basic(clientId, Redacted.value(secret));
        const ending = (token: string, authorization: string) =>
          Effect.map(post("/oauth/revoke", { token }, { authorization }), ({ status }) => status);

        const tokens = yield* lasting;
        const renewal = tokens.refresh_token ?? "";
        // It is not told that somebody else has it, and it does not work for them.
        assert.deepStrictEqual(
          [yield* ending(renewal, asWiki), yield* ending(tokens.access_token, asWiki)],
          [200, 200],
        );
        const stolen = post("/oauth/token", renewing(tokens), { authorization: asWiki });
        assert.strictEqual(yield* Effect.flatMap(stolen, errorOf), "invalid_grant");
        assert.isTrue(yield* works(tokens));

        assert.strictEqual(yield* ending(tokens.access_token, asForum), 200);
        assert.isFalse(yield* works(tokens));
        const next = yield* Effect.flatMap(renewed(tokens), tokensIn);
        assert.isTrue(yield* works(next));
        assert.strictEqual(yield* ending(next.refresh_token ?? "", asForum), 200);
        assert.isFalse(yield* works(next));
        assert.strictEqual((yield* renewed(next)).status, 400);
        // One that is over is nobody's mistake, and one who does not say who they are ends nothing.
        assert.strictEqual(yield* ending("nothing", asForum), 200);
        assert.strictEqual(yield* ending("nothing", basic(clientId, "guessed")), 401);
      }),
    );

    test.effect("has an application without a secret show with PKCE that it is itself", () =>
      Effect.gen(function* () {
        const app = yield* operation(
          Applications.add({ ...terms, keepsSecret: false, returnAddresses: ["com.example.forum:/back"] }),
        );
        assert.isNull(app.secret);
        const { asked, person } = yield* forum;
        const own = { client_id: app.clientId, redirect_uri: "com.example.forum:/back" };
        const without = asked({ ...own, code_challenge: "", code_challenge_method: "" });
        assert.strictEqual(where(yield* without).searchParams.get("error"), "invalid_request");
        const question = yield* asked({ ...own, scope: "openid offline_access" });
        const { url } = yield* allowing(person, question);
        assert.match(url, /^com\.example\.forum:\/back\?code=/);

        const asApp = (fields: Readonly<Record<string, string>>) => post("/oauth/token", { ...fields, ...own });
        const shown = redeemed(codeIn(new URL(url)));
        // A secret that nobody has given it is no sign that it is itself.
        assert.strictEqual(yield* Effect.flatMap(asApp({ ...shown, client_secret: "x" }), errorOf), "invalid_client");
        const first = yield* asApp(shown);
        assert.strictEqual(first.headers.get("access-control-allow-origin"), "*");
        const tokens = yield* tokensIn(first);
        assert.isTrue(yield* works(tokens));
        assert.strictEqual((yield* asApp(renewing(tokens))).status, 200);
        assert.isTrue(
          Exit.isFailure(yield* Effect.exit(operation(Applications.replaceSecret(app.clientId, { days: 0 })))),
        );
        // A script asks first whether it may send something along.
        assert.strictEqual((yield* ask("/oauth/token", { method: "OPTIONS" })).status, 204);
      }),
    );

    test.effect("has no secret of an application that can keep none any more", () =>
      Effect.gen(function* () {
        const { clientId, secret } = yield* forum;
        yield* operation(Applications.edit(clientId, { ...terms, keepsSecret: false }));
        assert.lengthOf(yield* inquiry(Secrets.list({ applicationId: clientId })), 0);
        yield* operation(Applications.edit(clientId, terms));
        const authorization = basic(clientId, Redacted.value(secret));
        const refused = post("/oauth/token", redeemed("none"), { authorization });
        assert.strictEqual(yield* Effect.flatMap(refused, errorOf), "invalid_client");
        // Nobody passes for it without one either.
        const silent = post("/oauth/token", { ...redeemed("none"), client_id: clientId });
        assert.strictEqual(yield* Effect.flatMap(silent, errorOf), "invalid_client");
      }),
    );

    test.effect("tells in which of its groups somebody is, by what they see in their accounts", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person } = yield* forum;
        const { customer } = yield* accountOf(person);
        const product = yield* World.addProduct({ prices: { monthly: 1000 } });
        const other = yield* World.addProduct({ prices: { monthly: 1000 } });
        const resellers = yield* World.addGroup("Pays late", {});
        const groups = [
          { name: "hosting", products: [product], customerGroups: [] },
          { name: "servers", products: [other], customerGroups: [] },
          { name: "partners", products: [], customerGroups: [resellers.id] },
        ];
        yield* operation(Applications.edit(clientId, { ...terms, groups }));
        /** What somebody reads before they allow it, and what the application gets then. */
        const groupsOf = Effect.fnUntraced(function* (who: typeof person) {
          const cookie = yield* signedIn(who, ["password"]);
          const response = yield* asked({ scope: "openid groups", prompt: "consent" }, { cookie });
          const request = where(response).searchParams.get("request") ?? "";
          const { claims } = yield* inquiry(Applications.question(request, who.id, yield* showing(who)));
          const tokens = yield* Effect.flatMap(exchange(redeemed(yield* allowed(who, response))), tokensIn);
          const { claims: signed } = yield* Jwt.decodeUnverified(tokens.id_token);
          assert.deepStrictEqual(signed["groups"], claims.groups);
          return claims.groups;
        });
        assert.deepStrictEqual(yield* groupsOf(person), []);
        const service = yield* World.running(customer, product);
        yield* operation(
          Writer.use((writer) =>
            writer.update(tables.customers).set({ groupId: resellers.id }).where(eq(tables.customers.id, customer)),
          ),
        );
        // By the name that the operator has chosen for the application, not by the one that only staff read.
        assert.deepStrictEqual(yield* groupsOf(person), ["hosting", "partners"]);

        // Somebody who was let into the account learns no more there than they may see.
        const member = (permission: "services" | "support") =>
          Effect.map(
            addMember(customer, { email: Email.make(`${permission}@example.org`), rights: World.rightsTo(permission) }),
            ({ userId }) => ({ _tag: "User", id: userId }) as const,
          );
        assert.deepStrictEqual(yield* groupsOf(yield* member("services")), ["hosting", "partners"]);
        assert.deepStrictEqual(yield* groupsOf(yield* member("support")), []);
        yield* operation(
          Writer.use((writer) =>
            writer.update(tables.services).set({ status: "suspended" }).where(eq(tables.services.id, service.id)),
          ),
        );
        assert.deepStrictEqual(yield* groupsOf(person), ["partners"]);
      }),
    );

    test.effect("signs nobody out by a link, and leads only to the addresses of the application", () =>
      Effect.gen(function* () {
        const { asked, clientId, exchange, person } = yield* forum;
        const tokens = yield* Effect.flatMap(exchange(redeemed(yield* allowed(person, yield* asked()))), tokensIn);
        const cookie = yield* signedIn(person, ["password"]);
        /** What stands on the page to which an application leads. */
        const parting = Effect.fnUntraced(function* (fields: Readonly<Record<string, string>>) {
          const sent = yield* ask(`/oauth/logout?${new URLSearchParams(fields)}`, { headers: { cookie } });
          assert.strictEqual(sent.status, 303);
          assert.isNull(sent.headers.get("set-cookie"));
          assert.strictEqual(where(sent).pathname, "/sign-out");
          return yield* inquiry(Applications.parting(where(sent).searchParams.get("request") ?? ""));
        });
        const back = { post_logout_redirect_uri: goodbye, state: "s2" };
        const named = yield* parting({ client_id: clientId, ...back });
        World.isWith(named, { url: `${goodbye}?state=s2`, userId: null });
        assert.strictEqual(named.application?.name, "Forum");
        // The application can show whom it means.
        const sure = { id_token_hint: tokens.id_token, ...back };
        World.isWith(yield* parting(sure), { url: `${goodbye}?state=s2`, userId: person.id });
        yield* TestClock.adjust(Duration.days(2));
        World.isWith(yield* parting(sure), { userId: person.id });
        const [head, body] = String.split(tokens.id_token, ".");
        World.isWith(yield* parting({ ...sure, id_token_hint: `${head}.${body}.AAAA`, client_id: clientId }), {
          userId: null,
        });
        // What another one was told says nothing here.
        const { clientId: wiki } = yield* operation(Applications.add({ ...terms, name: "Wiki" }));
        World.isWith(yield* parting({ ...sure, client_id: wiki }), { userId: null });

        for (const address of ["https://evil.example", `${goodbye}/`, home]) {
          World.isWith(yield* parting({ ...sure, post_logout_redirect_uri: address }), { url: null });
        }
        assert.deepStrictEqual(yield* parting(back), { application: null, url: null, userId: null });
        // Staff have taken the address away meanwhile, and what is not sealed by wsctl is nothing.
        const sent = yield* ask(`/oauth/logout?${new URLSearchParams(sure)}`);
        const request = where(sent).searchParams.get("request") ?? "";
        yield* operation(Applications.edit(clientId, { ...terms, signOutAddresses: [] }));
        World.isWith(yield* inquiry(Applications.parting(request)), { url: null });
        assert.isTrue(Exit.isFailure(yield* Effect.exit(inquiry(Applications.parting(`${request}A`)))));
        const question = where(yield* asked({ prompt: "consent" })).searchParams.get("request") ?? "";
        assert.isTrue(Exit.isFailure(yield* Effect.exit(inquiry(Applications.parting(question)))));
      }),
    );

    test.effect("is told who has signed out, and which of its sessions that was", () =>
      Effect.gen(function* () {
        const { asked, browser, clientId, exchange, heard, person } = yield* listening;
        const [laptop, phone] = [yield* browser, yield* browser];
        const sidOf = Effect.fnUntraced(function* (headers: Readonly<Record<string, string>>) {
          const code = codeIn(where(yield* asked({}, headers)));
          const { id_token } = yield* Effect.flatMap(exchange(redeemed(code)), tokensIn);
          const { claims } = yield* Jwt.decodeUnverified(id_token);
          return (yield* Schema.decodeUnknownEffect(Schema.Struct({ sid: Schema.String }))(claims)).sid;
        });
        const there = yield* sidOf(laptop.headers);
        // However often they go there, it is the same visit, and another browser is another one.
        assert.strictEqual(yield* sidOf(laptop.headers), there);
        assert.notStrictEqual(yield* sidOf(phone.headers), there);
        assert.deepStrictEqual(yield* heard, []);

        yield* operation(Sessions.end(laptop.token));
        const began = seconds(yield* DateTime.now);
        const [notice, ...others] = yield* heard;
        assert.isEmpty(others);
        World.isWith(notice?.protectedHeader, { alg: "RS256", typ: "logout+jwt" });
        assert.deepStrictEqual(notice?.claims, {
          iss: issuer,
          sub: person.id,
          aud: clientId,
          iat: began,
          exp: began + 120,
          jti: `${there}.${began}`,
          sid: there,
          events: { "http://schemas.openid.net/event/backchannel-logout": {} },
        });
        // It knows by now.
        assert.deepStrictEqual(yield* heard, []);
      }),
    );

    test.effect("is told whatever has ended a sign-in, but not that it ran out", () =>
      Effect.gen(function* () {
        const { asked, browser, clientId, heard, person } = yield* listening;
        /** Has them go there from another browser, and answers how often it is told something after that. */
        const after = <A, E, R>(ending: Effect.Effect<A, E, R>) =>
          Effect.gen(function* () {
            yield* asked({}, (yield* browser).headers);
            yield* ending;
            return (yield* heard).length;
          });
        assert.strictEqual(yield* after(operation(Sessions.endAll(person))), 1);
        assert.strictEqual(yield* after(Effect.void), 0);
        // By then that one has run out, and they want to be signed out everywhere.
        yield* TestClock.adjust(Duration.days(80));
        yield* World.dailyWork;
        assert.lengthOf(yield* heard, 0);
        yield* operation(Sessions.endAll(person));
        assert.lengthOf(yield* heard, 1);
        assert.strictEqual(
          yield* after(operation(asThemselves(person, "")(Applications.withdraw(person.id, clientId)))),
          1,
        );

        const { customer } = yield* accountOf(person);
        const { id: contactId, userId } = yield* addMember(customer, {
          email: Email.make("member@example.org"),
          rights: World.rightsTo("support"),
        });
        const member = { _tag: "User", id: userId } as const;
        yield* allowed(member, yield* asked({ prompt: "consent" }));
        yield* World.onAccount(customer, Contacts.remove(contactId));
        yield* operation(Users.remove(userId));
        const [notice] = yield* heard;
        assert.strictEqual(notice?.claims["sub"], userId);
      }),
    );

    test.effect("is told again once it answers, and not of somebody whom it does not know", () =>
      Effect.gen(function* () {
        const { asked, browser, clientId, heard, person } = yield* listening;
        const { trouble } = yield* World.Outside;
        const gone = Effect.gen(function* () {
          const { headers, token } = yield* browser;
          yield* asked({}, headers);
          yield* operation(Sessions.end(token));
        });
        yield* gone;
        yield* Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "" }));
        assert.lengthOf(yield* heard, 1);
        yield* Ref.set(trouble, undefined);
        assert.lengthOf(yield* heard, 1);
        assert.lengthOf(yield* heard, 0);

        yield* Effect.replicateEffect(gone, 3);
        const asks = yield* Ref.make(0);
        const refusing = HttpClient.make((request) =>
          Effect.map(Ref.updateAndGet(asks, Number.increment), (many) =>
            HttpClientResponse.fromWeb(request, new Response("", { status: many === 1 ? 400 : 200 })),
          ),
        );
        const refusal = yield* Effect.flip(
          Effect.provideService(ApplicationVisits.tell(clientId), Http, { ...(yield* Http), outward: refusing }),
        );
        World.isWith(refusal, { _tag: "ModuleError", reason: "Refused", detail: "400" });
        assert.strictEqual(yield* Ref.get(asks), 3);
        assert.lengthOf(yield* heard, 0);

        // Whoever takes the address away wants nothing to be told.
        yield* gone;
        yield* operation(Applications.edit(clientId, terms));
        assert.lengthOf(yield* heard, 0);
        assert.lengthOf(yield* inquiry(Applications.allowed(person.id)), 1);
        const inside = { ...terms, noticeAddress: new URL("https://10.0.0.8/logout") };
        World.isWith(yield* Effect.flip(operation(Applications.edit(clientId, inside))), { _tag: "Refused" });

        // Without encryption it is told only where whoever runs wsctl has opened the network.
        const open = { ...terms, noticeAddress: new URL("http://10.0.0.8/logout") };
        const opened = Reach.within([IpNetwork.fromStringUnsafe("10.0.0.0/24")]);
        yield* Effect.provideService(operation(Applications.edit(clientId, open)), Reach, opened);
        const outside = { ...terms, noticeAddress: new URL("http://forum.example/logout") };
        const refused = yield* Effect.flip(operation(Applications.edit(clientId, outside)));
        World.isWith(refused, { _tag: "Refused", rule: "address_not_encrypted" });
      }),
    );

    test.effect("changes its key after a while, which programs can learn of before anything is signed with it", () =>
      Effect.gen(function* () {
        const { asked, exchange, person } = yield* forum;
        const names = Effect.map(Effect.flatMap(ask("/oauth/keys"), bodyOf(Jwks.KeySet)), ({ keys }) =>
          Array.map(keys, ({ kid }) => kid),
        );
        /** The name of the key that has signed for somebody now. */
        const signer = Effect.gen(function* () {
          const code = yield* allowed(person, yield* asked({ prompt: "consent" }));
          const { id_token } = yield* Effect.flatMap(exchange(redeemed(code)), bodyOf(Applications.TokenAnswer));
          const [header] = String.split(id_token, ".");
          const Header = Schema.fromJsonString(Schema.Struct({ kid: Schema.String }));
          return (yield* Schema.decodeEffect(Header)(yield* Effect.fromResult(Base64Url.decodeString(header)))).kid;
        });
        const [first] = yield* names;
        assert.strictEqual(yield* signer, first);

        yield* TestClock.adjust(Duration.days(90));
        // The one that has come beside it signs a day later.
        assert.strictEqual(yield* signer, first);
        const [second, ...others] = yield* names;
        assert.deepStrictEqual(others, [first]);
        yield* TestClock.adjust(Duration.hours(25));
        assert.strictEqual(yield* signer, second);
        assert.deepStrictEqual(yield* names, [second, first]);
        yield* TestClock.adjust(Duration.days(2));
        assert.strictEqual(yield* signer, second);
        assert.deepStrictEqual(yield* names, [second]);

        // Whoever fears for the key has another one at once.
        yield* operation(SigningKeys.replace);
        const replaced = yield* names;
        assert.lengthOf(replaced, 1);
        assert.notDeepEqual(replaced, [second]);
        assert.deepStrictEqual([yield* signer], replaced);
      }),
    );

    test.effect("says where everything is", () =>
      Effect.gen(function* () {
        const Discovery = Schema.Struct({
          backchannel_logout_supported: Schema.Boolean,
          backchannel_logout_session_supported: Schema.Boolean,
          issuer: Schema.String,
          token_endpoint: Schema.String,
          revocation_endpoint: Schema.String,
          end_session_endpoint: Schema.String,
          jwks_uri: Schema.String,
        });
        const described = yield* Effect.flatMap(ask("/.well-known/openid-configuration"), bodyOf(Discovery));
        assert.deepStrictEqual(described, {
          backchannel_logout_supported: true,
          backchannel_logout_session_supported: true,
          issuer,
          token_endpoint: `${issuer}/oauth/token`,
          revocation_endpoint: `${issuer}/oauth/revoke`,
          end_session_endpoint: `${issuer}/oauth/logout`,
          jwks_uri: `${issuer}/oauth/keys`,
        });
      }),
    );
  },
);
