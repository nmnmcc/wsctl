/**
 * A system of the operator's own, which sets up whatever it is told. wsctl
 * sends each thing that is to be done to one address there, as JSON that is
 * signed as Standard Webhooks says, and takes the answer for what came of it.
 *
 * The user name of the server is the path of that address, and the secret is
 * the one that both sides sign and check with. Nothing in a call is needed to
 * let wsctl in, so no secret leaves wsctl but the password of an account.
 *
 * A call may come again if its answer got lost. The ID of the service is in
 * each, by which the system knows what it has done already.
 */
import { Domain, Failure, Http, Panel, Random, Setting, Signing } from "@nmnmcc/wsctl/plugin";
import { type Context, Effect, flow, Option, Record, Redacted, Schema, String } from "effect";
import type { Mac, SecureRandom } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

const Settings = Schema.Struct({
  /** What is to be set up, in the words of the system. */
  plan: Setting.Line,
  /** Whether customers can choose a new password, which the system is told. */
  takesPasswords: Setting.Flag,
  /** Whether the system has a page of its own that it signs customers in to. */
  signsIn: Setting.Flag,
  /** Whether the system tells what an account uses. */
  tellsUse: Setting.Flag,
});

/** What the system says of an account. What it leaves out is as it was told. */
const Made = Schema.Struct({
  username: Schema.optionalKey(Setting.Line),
  password: Schema.optionalKey(Schema.RedactedFromValue(Setting.Line)),
  ip: Schema.optionalKey(Schema.Union([Domain.Ipv4, Domain.Ipv6])),
  data: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

const encoded = (value: Schema.Json) => Effect.orDie(Schema.encodeEffect(Schema.fromJsonString(Schema.Json))(value));

/** Why the system does not do something, for the staff. */
const Refusal = Schema.Struct({ message: Setting.Line });

const Entrance = Schema.Struct({
  url: Schema.URLFromString.check(
    Schema.makeFilter(({ protocol }) => protocol === "https:", { expected: "an address that begins with https://" }),
  ),
});

const Read = Schema.Struct({ used: Schema.Finite, limit: Schema.NullOr(Schema.Finite) });
/** What an account uses, disk and traffic in megabytes. */
const Used = Schema.Struct({
  disk: Schema.optionalKey(Read),
  traffic: Schema.optionalKey(Read),
  websites: Schema.optionalKey(Read),
  mailboxes: Schema.optionalKey(Read),
  databases: Schema.optionalKey(Read),
});

type Settings = typeof Settings.Type;

type Action =
  | "change"
  | "create"
  | "find"
  | "password"
  | "signIn"
  | "suspend"
  | "terminate"
  | "test"
  | "unsuspend"
  | "usage";

const isEmpty: (answer: Http.Answer) => boolean = flow(({ text }) => String.trim(text), String.isEmpty);

/** The account as the system has made it. */
const madeIn = ({ username }: Panel.Account, answer: Http.Answer): Effect.Effect<Panel.Created, Failure.ModuleError> =>
  isEmpty(answer)
    ? Effect.succeed({ username, data: {} })
    : Effect.map(Http.json(Made)(answer), (told) => ({ username, data: {}, ...told }));

const connect = (
  http: Http.Http["Service"],
  signing: Context.Context<Mac.Mac | SecureRandom.SecureRandom>,
  server: Panel.Reached,
) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Has the system do something, and gives back its answer if it did. */
  const tell = Effect.fn("OwnSystem.tell")(function* (
    action: Action,
    said: Readonly<Record<string, Schema.Json>> = {},
  ) {
    const key = Signing.keyIn(server.secret);
    if (Option.isNone(key)) {
      return yield* Failure.refused("The signing secret is not whsec_ with at least 24 bytes in Base64 after it.");
    }
    if (!String.startsWith("/")(server.username))
      return yield* Failure.refused("The path does not begin with a slash.");
    const body = yield* encoded({ action, ...said });
    const id = yield* Random.text(24, "abcdefghijklmnopqrstuvwxyz0123456789");
    const answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(`${base}${server.username}`).pipe(
        HttpClientRequest.setHeaders(yield* Signing.signed(id, body, [key.value])),
        HttpClientRequest.bodyText(body, "application/json"),
      ),
    );
    if (Http.isSuccess(answer)) return answer;
    if (answer.status === 429 || answer.status >= 500) {
      return yield* Failure.unreachable(`The system answered with status ${answer.status}.`);
    }
    const refusal = yield* Effect.option(Http.json(Refusal)(answer));
    return yield* Failure.refused(
      Option.match(refusal, {
        onNone: () => `The system refused it with status ${answer.status}.`,
        onSome: ({ message }) => message,
      }),
    );
  }, Effect.provideContext(signing));

  return { tell };
};

/** By what the system knows an account. */
const known = ({ data, domain, id, username }: Panel.Held) => ({ service: id, username, domain, data });

/** All that the system may need to make an account, or to make it as it is to be. */
const wanted = (account: Panel.Account, { plan }: Settings) => {
  const { fields, options, owner, quantity, sshKey } = account;
  const { company, country, email, isConfirmed, language, name } = owner;
  return {
    ...known(account),
    plan,
    quantity,
    options,
    fields: Record.map(fields, Redacted.value),
    sshKey,
    customer: { name, company, email, isEmailConfirmed: isConfirmed, language, country },
  };
};

export const ownSystem = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 443,
  usernameLength: 16,
  plan: "plan",
  options: ["plan"],
  driver: Effect.gen(function* () {
    const http = yield* Http.Http;
    const signing = yield* Effect.context<Mac.Mac | SecureRandom.SecureRandom>();
    return {
      test: (server) => Effect.asVoid(connect(http, signing, server).tell("test")),
      open: (server, settings: Settings) => {
        const { tell } = connect(http, signing, server);

        return {
          create: Effect.fn("OwnSystem.create")(function* (account) {
            const password = Redacted.value(account.password);
            return yield* madeIn(account, yield* tell("create", { ...wanted(account, settings), password }));
          }),
          earlier: Effect.fn("OwnSystem.earlier")(function* (account) {
            const answer = yield* tell("find", known(account));
            return isEmpty(answer) ? Option.none() : Option.some(yield* madeIn(account, answer));
          }),
          suspend: (account, reason) => Effect.asVoid(tell("suspend", { ...known(account), reason })),
          unsuspend: (account) => Effect.asVoid(tell("unsuspend", known(account))),
          terminate: (account) => Effect.asVoid(tell("terminate", known(account))),
          change: (account) => Effect.asVoid(tell("change", wanted(account, settings))),
          ...(settings.takesPasswords && {
            setPassword: (account: Panel.Account) =>
              Effect.asVoid(tell("password", { ...known(account), password: Redacted.value(account.password) })),
          }),
          ...(settings.signsIn && {
            login: (account: Panel.Held, _: Panel.Shortcut | null, address: string) =>
              Effect.map(
                Effect.flatMap(tell("signIn", { ...known(account), address }), Http.json(Entrance)),
                ({ url }) => url,
              ),
          }),
          ...(settings.tellsUse && {
            usage: (account: Panel.Held) => Effect.flatMap(tell("usage", known(account)), Http.json(Used)),
          }),
        };
      },
    };
  }),
});
