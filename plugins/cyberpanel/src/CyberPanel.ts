/**
 * Websites of CyberPanel, through its API. Each service is a user of its own with one website. Every call names an administrator
 * and the password. CyberPanel says neither what a website uses nor whose it is, and has no link that signs somebody in.
 */
import { Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Redacted, Schedule, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

const Settings = Schema.Struct({
  package: Setting.Line,
  /** As CyberPanel writes it, such as PHP 8.3. */
  php: Setting.Line,
});

/** What each call answers besides its own word for whether it was done, which is 0 for no and 1 for yes. */
const Said = Schema.Struct({ error_message: Schema.optionalKey(Schema.String) });

const User = Schema.Struct({ status: Schema.Finite, email: Schema.optionalKey(Schema.String) });

/** The websites of the whole server, as JSON within JSON. */
const Websites = Schema.Struct({
  data: Schema.fromJsonString(
    Schema.Array(Schema.Struct({ website: Schema.String, package: Schema.String, email: Schema.String })),
  ),
});

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);
  const password = Redacted.value(server.secret);
  const access = { adminUser: server.username, adminPass: password };

  const send = Effect.fn("CyberPanel.send")(function* (call: string, parameters: Readonly<Record<string, unknown>>) {
    const answer: Http.Answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(`${base}/api/${call}`).pipe(
        HttpClientRequest.bodyJsonUnsafe(parameters),
        HttpClientRequest.acceptJson,
      ),
    );
    if (Http.isSuccess(answer)) return answer;
    const said = yield* Effect.option(Http.json(Said)(answer));
    const detail = Option.getOrElse(
      Option.flatMap(said, ({ error_message }) => Option.fromUndefinedOr(error_message)),
      () => `CyberPanel answered with status ${answer.status}.`,
    );
    return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  /** Has CyberPanel do something, and tells how far it got: 0 is not at all, 1 is done, and 2 is not done yet. */
  const order = Effect.fn("CyberPanel.order")(function* (
    call: string,
    word: string,
    parameters: Readonly<Record<string, unknown>>,
  ) {
    const answer = yield* send(call, { ...access, ...parameters });
    const told = yield* Http.json(Schema.Record(Schema.String, Schema.Json))(answer);
    if (told[word] === 1) return yield* Effect.void;
    const { error_message: detail = "CyberPanel did not do what was asked for." } = yield* Http.json(Said)(answer);
    return yield* told[word] === 2 ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  /** The website with a domain. The call is made for other servers, and names the administrator in its own way. */
  const websiteAt = Effect.fn("CyberPanel.websiteAt")(function* (domain: string) {
    const answer = yield* send("fetchAccountsFromRemoteServer", { username: server.username, password });
    const { data } = yield* Http.json(Websites)(answer).pipe(
      Effect.catch(() =>
        Effect.flatMap(Http.json(Said)(answer), ({ error_message }) =>
          error_message === undefined ? Failure.undocumented : Failure.refused(error_message),
        ),
      ),
    );
    return Array.findFirst(data, ({ website }) => website === domain);
  });

  const userNamed = Effect.fn("CyberPanel.userNamed")(function* (username: string) {
    const told = yield* Effect.flatMap(send("getUserInfo", { ...access, username }), Http.json(User));
    return told.status === 1 ? Option.fromUndefinedOr(told.email) : Option.none<string>();
  });

  return { order, userNamed, websiteAt };
};

const domainOf = ({ domain }: Pick<Panel.Held, "domain">) =>
  domain === null ? Failure.refused("An account of CyberPanel needs a domain.") : Effect.succeed(domain);

export const cyberpanel = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 8090,
  usernameLength: 20,
  plan: "package",
  options: ["package", "php"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => connect(http, server).order("verifyConn", "verifyConn", {}),
    open: (server, settings) => {
      const { order, userNamed, websiteAt } = connect(http, server);

      const packageOf = ({ options }: Panel.Account) => options["package"] || settings.package;

      const standing = (state: "Suspend" | "Unsuspend") => (account: Panel.Account) =>
        Effect.flatMap(domainOf(account), (websiteName) =>
          order("submitWebsiteStatus", "websiteStatus", { websiteName, state }),
        );

      /**
       * Whether the user of the service and its website are there. CyberPanel makes the user first, and says nothing if it cannot
       * make the website then, so nothing is asked for while somebody else has the name or the domain.
       */
      const isMade = Effect.fnUntraced(function* ({ owner, username, ...account }: Panel.Account) {
        const domain = yield* domainOf(account);
        const user = yield* userNamed(username);
        if (Option.exists(user, (email) => email !== owner.email))
          return yield* Failure.refused("CyberPanel has another user with the username of the service.");
        const website = yield* websiteAt(domain);
        if (Option.isSome(website) && (Option.isNone(user) || website.value.email !== owner.email))
          return yield* Failure.refused("CyberPanel has the domain for somebody else.");
        return Option.isSome(website);
      });

      return {
        create: Effect.fn("CyberPanel.create")(function* (account) {
          const { options, owner, password, username } = account;
          const domainName = yield* domainOf(account);
          if (!(yield* isMade(account))) {
            yield* order("createWebsite", "createWebSiteStatus", {
              domainName,
              ownerEmail: owner.email,
              packageName: packageOf(account),
              websiteOwner: username,
              ownerPassword: Redacted.value(password),
              phpSelection: options["php"] || settings.php,
              websitesLimit: 1,
              acl: "user",
            });
            // It has only begun then, and does not tell what stops it after that.
            yield* websiteAt(domainName).pipe(
              Effect.repeat({ schedule: Schedule.spaced("5 seconds"), until: Option.isSome }),
              Effect.timeoutOrElse({
                duration: "3 minutes",
                orElse: () => Failure.unreachable("CyberPanel has not made the website within 3 minutes."),
              }),
            );
          }
          return { username, data: {} };
        }),
        earlier: (account) =>
          isMade(account).pipe(
            Effect.catchIf(Failure.isRefusal, () => Effect.succeed(false)),
            Effect.map((isThere) => (isThere ? Option.some({ username: account.username, data: {} }) : Option.none())),
          ),
        // There is no place for the reason.
        suspend: standing("Suspend"),
        unsuspend: standing("Unsuspend"),
        // All websites of the user go with it, and none of anybody else, as they would by the domain.
        terminate: ({ username }) =>
          Effect.flatMap(userNamed(username), (user) =>
            Option.isNone(user)
              ? Effect.void
              : order("submitUserDeletion", "deleteStatus", { accountUsername: username, force: 1 }),
          ),
        change: (account) =>
          Effect.flatMap(domainOf(account), (websiteName) =>
            order("changePackageAPI", "changePackage", { websiteName, packageName: packageOf(account) }),
          ),
        setPassword: ({ password, username }) =>
          order("changeUserPassAPI", "changeStatus", {
            websiteOwner: username,
            ownerPassword: Redacted.value(password),
          }),
      };
    },
  })),
});
