/**
 * Game servers of TCAdmin 3. A server has the ID of its service as its billing ID, which TCAdmin keeps unique, so it is found
 * by that, and one made by an earlier attempt is found too.
 *
 * All servers of a customer share a user, who is the one of the servers that they have already, or has their address if that is
 * known to be theirs. Users are not deleted with their last server, as nothing tells whether wsctl made them.
 */
import { Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Redacted, Schema, Stream, String, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

const Whole = Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }));

const Settings = Schema.Struct({
  gameId: Whole,
  slots: Whole,
  /** Where TCAdmin chooses a machine for each game server. */
  datacenterId: Setting.optional(Whole),
  /** The one machine that gets all of them, instead. */
  serverId: Setting.optional(Whole),
  /** What the game is told when it is installed, as a JSON object. */
  variables: Setting.OptionalLine,
});
type Settings = typeof Settings.Type;

const User = Schema.Struct({
  userId: Schema.Int,
  username: Schema.String,
  firstName: Schema.NullOr(Schema.String),
  lastName: Schema.NullOr(Schema.String),
  email: Schema.NullOr(Schema.String),
  /** Administrators, and whoever somebody has let into their own servers, are no customers. */
  userType: Schema.String,
});
type User = typeof User.Type;

const GameServer = Schema.Struct({
  serviceId: Schema.Int,
  name: Schema.NullOr(Schema.String),
  blueprintName: Schema.NullOr(Schema.String),
  ownerId: Schema.Int,
  ownerUsername: Schema.NullOr(Schema.String),
  billingId: Schema.NullOr(Schema.String),
  billingStatus: Schema.String,
  ipAddress: Schema.NullOr(Schema.String),
  slots: Schema.Int,
});
type GameServer = typeof GameServer.Type;

/** All that TCAdmin keeps of a game server, which it takes back only as a whole. */
const Whatever = Schema.Record(Schema.String, Schema.Json);

const pageOf = <A>(entry: Schema.Codec<A, unknown>) => Schema.Struct({ count: Schema.Int, data: Schema.Array(entry) });

const Task = Schema.Struct({ status: Schema.String });

/** What TCAdmin says of a start, a stop or a restart. */
const Turn = Schema.Struct({ success: Schema.Boolean, message: Schema.NullOr(Schema.String) });

const Ticket = Schema.Struct({ token: Schema.String });

const Mistake = Schema.Struct({
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  detail: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

/** What wsctl keeps of a game server besides its owner. */
const Kept = Schema.Struct({ serviceId: Schema.FiniteFromString });

const keptOf = ({ ownerId, serviceId }: Pick<GameServer, "ownerId" | "serviceId">) => ({
  serviceId: `${serviceId}`,
  userId: `${ownerId}`,
});

const Variables = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])),
);

const Choices = Schema.toCodecStringTree(Settings.mapFields(Struct.map(Schema.optionalKey)));

/** What the customer chose, and what the product says about the rest. */
const settingsFor = ({ options }: Panel.Account, settings: Settings): Effect.Effect<Settings, Failure.ModuleError> =>
  Schema.decodeEffect(Choices)(Record.filter(options, String.isNonEmpty)).pipe(
    Effect.catchTag("SchemaError", (error) =>
      Failure.refused(`The options of the service do not fit: ${error.message}`),
    ),
    Effect.map((choices) => ({ ...settings, ...choices })),
  );

const variablesOf = ({ variables }: Settings) =>
  String.isEmpty(variables)
    ? Effect.succeed({})
    : Schema.decodeEffect(Variables)(variables).pipe(
        Effect.catchTag("SchemaError", () => Failure.refused("The variables of the product are not a JSON object.")),
      );

/** TCAdmin takes either a data center or a machine, and never both. */
const placeOf = ({ datacenterId, serverId }: Settings) => {
  if (serverId !== null) return Effect.succeed({ serverId });
  return datacenterId === null
    ? Failure.refused("The product names neither a data center nor a server.")
    : Effect.succeed({ datacenterId });
};

const { bodyJsonUnsafe, delete: del, get, post, put } = HttpClientRequest;

/** TCAdmin reads these as its own signs, unless a backslash stands before them. */
const literally = String.replace(/[\\,|()]/g, "\\$&");

/** How long TCAdmin keeps a request waiting until its machine has done what was asked for. */
const patience = { waitUntilComplete: true, waitSeconds: 20 };

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Sends a request, and gives back an answer of success or of something that is not there. */
  const send = Effect.fn("TCAdmin.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const answer: Http.Answer = yield* Http.exchange(
      client,
      request.pipe(
        HttpClientRequest.prependUrl(`${base}/api`),
        HttpClientRequest.setHeader("Authorization", `ApiKey ${Redacted.value(server.secret)}`),
        HttpClientRequest.acceptJson,
      ),
    );
    if (Http.isSuccess(answer) || answer.status === 404) return answer;
    const mistake = yield* Effect.option(Http.json(Mistake)(answer));
    const detail = Option.getOrElse(
      Option.flatMap(mistake, ({ detail: said, title }) => Option.fromNullishOr(said ?? title)),
      () => `TCAdmin answered with status ${answer.status}.`,
    );
    return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  const unknown = Failure.refused("TCAdmin does not know what was asked for.");

  const ask = <A>(request: HttpClientRequest.HttpClientRequest, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(send(request), (answer) => (answer.status === 404 ? unknown : Http.json(data)(answer)));

  const order = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.flatMap(send(request), (answer) => (answer.status === 404 ? unknown : Effect.void));

  /** All of something, page by page. */
  const all = <A>(path: string, entry: Schema.Codec<A, unknown>) =>
    Stream.paginate(1, (page) =>
      Effect.map(
        ask(get(path, { urlParams: { Page: page, PageSize: 100 } }), pageOf(entry)),
        ({ count, data }) => [data, page * 100 < count ? Option.some(page + 1) : Option.none()] as const,
      ),
    ).pipe(Stream.runCollect);

  /** The game server of a service, if it exists. */
  const find = ({ id }: Panel.Held) =>
    Effect.map(
      ask(get("/GameService/Search", { urlParams: { Filter: `billingId=${id}` } }), pageOf(GameServer)),
      ({ data }) => Array.findFirst(data, ({ billingId }) => billingId === id),
    );

  const existing = (account: Panel.Held) =>
    Effect.flatMap(
      find(account),
      Option.match({
        onNone: () => Failure.refused("The game server does not exist any more."),
        onSome: Effect.succeed,
      }),
    );

  /** Changes some of what TCAdmin keeps of a game server, which gives back the rest as it was. */
  const amend = Effect.fn("TCAdmin.amend")(function* (id: number, values: Readonly<Record<string, Schema.Json>>) {
    const now = yield* ask(get(`/GameService/${id}`), Whatever);
    yield* order(put(`/GameService/${id}/UpdateGameService`).pipe(bodyJsonUnsafe({ ...now, ...values })));
  });

  /** Gives a game server the ID of a service, by which it is found from then on. */
  const adopt = Effect.fn("TCAdmin.adopt")(function* ({ data, id }: Panel.Held) {
    const { serviceId } = yield* Schema.decodeUnknownEffect(Kept)(data).pipe(
      Effect.catchTag("SchemaError", () => Failure.refused("It is not known which game server the service has.")),
    );
    const answer = yield* send(get(`/GameService/${serviceId}`));
    if (answer.status !== 404) yield* amend(serviceId, { billingId: id });
  });

  /** Has TCAdmin do something with all that has the ID of a service, which is its game server. */
  const settle = Effect.fn("TCAdmin.settle")(function* (
    { id }: Panel.Held,
    deed: "Suspend" | "Terminate" | "Unsuspend",
  ) {
    const { status } = yield* ask(post(`/Billing/${deed}`, { urlParams: { billingId: id, ...patience } }), Task);
    if (status === "Completed") return yield* Effect.void;
    return yield* status === "Failed" || status === "Cancelled"
      ? Failure.refused("The server of TCAdmin did not do what was asked for. Its task there says why.")
      : Failure.unreachable("The server of TCAdmin has not done yet what was asked for.");
  });

  const lookUp = Effect.fn("TCAdmin.lookUp")(function* (id: string) {
    const answer = yield* send(get(`/User/${id}`));
    return answer.status === 404 ? Option.none<User>() : Option.some(yield* Http.json(User)(answer));
  });

  const userWhere = (filter: string, isTheirs: (user: User) => boolean) =>
    Effect.map(ask(get("/User/Search", { urlParams: { Filter: filter } }), pageOf(User)), ({ data }) =>
      Array.findFirst(data, (user) => user.userType === "User" && isTheirs(user)),
    );

  const choosePassword = (userId: number, password: Redacted.Redacted) =>
    order(
      post(`/User/${userId}/ChangePassword`).pipe(
        bodyJsonUnsafe({ newPassword: Redacted.value(password), confirmNewPassword: Redacted.value(password) }),
      ),
    );

  /** Makes a user, who has a password that nobody knows until it gets another one, and no rights until it gets a role. */
  const addUser = Effect.fn("TCAdmin.addUser")(function* ({ owner, password, username }: Panel.Account) {
    // A person with one name has it in both parts, as a name in two parts is what TCAdmin has.
    const { familyName, givenName } = Domain.namesOf(owner.name, owner.country ?? "");
    yield* order(
      post("/User").pipe(
        bodyJsonUnsafe({
          username,
          email: owner.email,
          firstName: givenName,
          lastName: String.isEmpty(familyName) ? givenName : familyName,
          userType: "User",
          userStatus: "Active",
        }),
      ),
    );
    const made = yield* userWhere(`username=${username}`, (user) => user.username === username);
    if (Option.isNone(made)) return yield* Failure.undocumented;
    const { userId } = made.value;
    yield* order(put(`/User/${userId}/SetRoleType`, { urlParams: { roleType: "User" } })).pipe(
      Effect.andThen(choosePassword(userId, password)),
      // The next attempt would take a user without rights for one who was there before.
      Effect.tapError(() => Effect.ignore(order(del(`/User/${userId}`)))),
    );
    return made.value;
  });

  /** The user of a customer, who is made with their first game server. */
  const userOf = (account: Panel.Account) => {
    const email = String.toLowerCase(account.owner.email);
    return Panel.personFor(account, {
      // Without regard to capitals.
      named: userWhere(`email=${literally(email)}/i`, (user) => String.toLowerCase(user.email ?? "") === email),
      known: lookUp,
      name: ({ userId }) => `${userId}`,
      add: addUser(account),
    });
  };

  const turn = (way: "Restart" | "Start" | "Stop") => (account: Panel.Account) =>
    Effect.flatMap(existing(account), ({ serviceId }) =>
      Effect.flatMap(ask(post(`/Service/${serviceId}/${way}`), Turn), ({ message, success }) =>
        success ? Effect.void : Failure.refused(message ?? "TCAdmin did not do what was asked for."),
      ),
    );

  return { adopt, all, amend, ask, base, choosePassword, existing, find, lookUp, order, settle, turn, userOf };
};

/** A game server as staff see it beside the services. */
const listedWith =
  (users: ReadonlyArray<User>) =>
  (machine: GameServer): Panel.Listed => {
    const owner = Array.findFirst(users, ({ userId }) => userId === machine.ownerId);
    const name = machine.name ?? "";
    return {
      id: `${machine.serviceId}`,
      username: machine.ownerUsername ?? "",
      domain: Panel.hostIn(name),
      called: name,
      name: Option.match(owner, {
        onNone: () => "",
        onSome: ({ firstName, lastName }) => String.trim(`${firstName ?? ""} ${lastName ?? ""}`),
      }),
      company: "",
      email: Option.match(owner, { onNone: () => null, onSome: ({ email }) => Panel.emailIn(email ?? "") }),
      plan: `${machine.blueprintName ?? ""} (${machine.slots})`,
      ip: machine.ipAddress ?? "",
      suspended: machine.billingStatus === "Suspended",
      since: null,
      reseller: null,
      data: keptOf(machine),
      mark: Panel.serviceIn(machine.billingId ?? ""),
    };
  };

export const tcadmin = Panel.make({
  settings: Settings,
  access: ["key"],
  port: 443,
  usernameLength: 20,
  oneUser: true,
  options: ["gameId", "slots", "datacenterId", "serverId"],
  actions: ["start", "shutdown", "reboot", "reinstall"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) =>
      Effect.asVoid(
        connect(http, server).ask(get("/GameService/Search", { urlParams: { PageSize: 1 } }), pageOf(Schema.Unknown)),
      ),
    accounts: (server) => {
      const { all } = connect(http, server);
      return Effect.zipWith(all("/GameService/Search", GameServer), all("/User/Search", User), (machines, users) =>
        Array.map(machines, listedWith(users)),
      );
    },
    open: (server, settings) => {
      const { adopt, amend, ask, base, choosePassword, existing, find, lookUp, order, settle, turn, userOf } = connect(
        http,
        server,
      );

      const ownerOf = ({ ownerId }: GameServer) =>
        Effect.flatMap(
          lookUp(`${ownerId}`),
          Option.match({
            onNone: () => Failure.refused("The user does not exist any more."),
            onSome: Effect.succeed,
          }),
        );

      return {
        adopt,
        earlier: (account) =>
          Effect.map(
            find(account),
            Option.map((machine) => ({
              username: machine.ownerUsername ?? account.username,
              data: keptOf(machine),
              isUserKnown: true,
            })),
          ),
        create: Effect.fn("TCAdmin.create")(function* (account) {
          const wanted = yield* settingsFor(account, settings);
          const variables = yield* variablesOf(wanted);
          const place = yield* placeOf(wanted);
          const made = yield* find(account);
          if (Option.isSome(made)) {
            const { username } = yield* ownerOf(made.value);
            return { username, data: keptOf(made.value), isUserKnown: true };
          }
          const { isUserKnown, person: user } = yield* userOf(account);
          yield* Panel.once(
            order(
              post("/GameService/CreateGameService").pipe(
                bodyJsonUnsafe({
                  gameId: wanted.gameId,
                  ownerId: user.userId,
                  billingId: account.id,
                  name: account.domain ?? account.username,
                  slots: wanted.slots,
                  ...place,
                  startAfterCreation: true,
                  startup: "Automatic",
                  priority: "Normal",
                  variables,
                }),
              ),
            ),
            Effect.map(find(account), Option.isSome),
          );
          return { username: user.username, data: keptOf(yield* existing(account)), isUserKnown };
        }),
        // There is no place for the reason.
        suspend: Effect.fn("TCAdmin.suspend")(function* (account) {
          const { billingStatus } = yield* existing(account);
          if (billingStatus !== "Suspended") yield* settle(account, "Suspend");
        }),
        unsuspend: Effect.fn("TCAdmin.unsuspend")(function* (account) {
          const { billingStatus } = yield* existing(account);
          if (billingStatus === "Suspended") yield* settle(account, "Unsuspend");
        }),
        terminate: Effect.fn("TCAdmin.terminate")(function* (account) {
          if (Option.isSome(yield* find(account))) yield* settle(account, "Terminate");
        }),
        // The game and its machine stay those that the server was made with.
        change: Effect.fn("TCAdmin.change")(function* (account) {
          const { slots } = yield* settingsFor(account, settings);
          const { serviceId } = yield* existing(account);
          yield* amend(serviceId, { slots });
        }),
        /** Changes the password of the user, whom all game servers of the customer share. */
        setPassword: (account) =>
          Effect.flatMap(existing(account), ({ ownerId }) => choosePassword(ownerId, account.password)),
        login: Effect.fn("TCAdmin.login")(function* (account) {
          const { ownerId } = yield* existing(account);
          const { token } = yield* ask(
            post("/Sso/Token").pipe(bodyJsonUnsafe({ userId: ownerId, returnUrl: "/" })),
            Ticket,
          );
          const url = new URL(`${base}/Auth/Sso`);
          url.searchParams.set("token", token);
          return url;
        }),
        act: {
          start: turn("Start"),
          shutdown: turn("Stop"),
          reboot: turn("Restart"),
          /** All files of the game server go, and what was added to the game with them. */
          reinstall: Effect.fn("TCAdmin.reinstall")(function* (account) {
            const { serviceId } = yield* existing(account);
            yield* order(
              post("/GameService/ReinstallGameService").pipe(
                bodyJsonUnsafe({
                  serviceId,
                  startAfterReinstall: true,
                  clearInstalledMods: true,
                  clearCustomCommandLines: false,
                }),
              ),
            );
          }),
        },
      };
    },
  })),
});
