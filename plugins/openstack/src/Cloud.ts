/**
 * How wsctl speaks to a cloud of OpenStack. An application credential belongs to one project of the operator and gets a
 * token for an hour or so, with a list of where each service of the cloud answers in each region. The server of wsctl is the
 * identity service, and the others can be at other ports and hosts. They are spoken to only by TLS, as the token goes with
 * every request.
 */
import { Failure, Http, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Redacted, Result, Schedule, Schema, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const Entered = Schema.Struct({
  token: Schema.Struct({
    catalog: Schema.Array(
      Schema.Struct({
        type: Schema.String,
        endpoints: Schema.Array(
          Schema.Struct({ interface: Schema.String, region_id: Schema.NullOr(Schema.String), url: Schema.String }),
        ),
      }),
    ),
  }),
});

/** Every service wraps what went wrong in an object with a name of its own. */
const Mistake = Schema.Record(Schema.String, Schema.Struct({ message: Schema.String }));

/** Where the identity service is: at a port of its own, or below a path where one port has all services. */
const roots = ["/v3", "/identity/v3", "/keystone/v3"];

/**
 * The services that wsctl uses, by the names that the list may have for them, with what follows their address where the
 * list leaves that out, and the version of what they say.
 */
const services = {
  // Since this version a machine is made anew with what cloud-init is told.
  compute: { types: ["compute"], root: "", version: "compute 2.57" },
  image: { types: ["image"], root: "/v2", version: null },
  network: { types: ["network"], root: "/v2.0", version: null },
  // Since this version a disk grows while a machine has it.
  volume: { types: ["volumev3", "block-storage"], root: "", version: "volume 3.42" },
};
type Service = keyof typeof services;

interface Endpoint {
  readonly type: string;
  readonly region: string;
  readonly url: string;
}

/** The regions in which there can be machines. */
const regionsOf = (endpoints: ReadonlyArray<Endpoint>): ReadonlyArray<string> =>
  Array.dedupe(
    Array.filterMap(endpoints, ({ region, type }) =>
      Array.contains(services.compute.types, type) ? Result.succeed(region) : Result.failVoid,
    ),
  );

/** What may be over when the same is asked again. A machine with which something else is being done is a conflict. */
const isPassing = (status: number, service: Service | null): boolean =>
  status === 429 || (status === 409 && service === "compute") || (status >= 500 && status !== 501);

const { bodyJsonUnsafe, post } = HttpClientRequest;

/** What a service has of something, which for a machine or a disk changes as it works on it. */
export const lasting = <A>(
  read: Effect.Effect<A, Failure.ModuleError>,
  isOver: (read: A) => boolean,
): Effect.Effect<A, Failure.ModuleError> =>
  read.pipe(
    Effect.repeat({ schedule: Schedule.spaced("3 seconds"), until: isOver }),
    // A large disk takes minutes to be copied.
    Effect.timeoutOrElse({
      duration: "20 minutes",
      orElse: () => Failure.unreachable("The cloud was not done within 20 minutes."),
    }),
  );

export const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Sends a request, and gives back an answer of success or of something that is not there. */
  const send = Effect.fn("OpenStack.send")(function* (
    request: HttpClientRequest.HttpClientRequest,
    service: Service | null,
  ) {
    const answer = yield* Http.exchange(client, HttpClientRequest.acceptJson(request));
    if (Http.isSuccess(answer) || answer.status === 404) return answer;
    const message = Option.match(
      Option.flatMap(yield* Effect.option(Http.json(Mistake)(answer)), (mistake) => Array.head(Record.values(mistake))),
      { onNone: () => `The cloud answered with status ${answer.status}.`, onSome: (said) => said.message },
    );
    return yield* isPassing(answer.status, service) ? Failure.unreachable(message) : Failure.refused(message);
  });

  /** Gets a token, and where the services are that are open to the internet. */
  const enter = Effect.gen(function* () {
    const body = {
      auth: {
        identity: {
          methods: ["application_credential"],
          application_credential: { id: server.username, secret: Redacted.value(server.secret) },
        },
      },
    };
    const answered = yield* Stream.fromIterable(roots).pipe(
      Stream.mapEffect((root) => send(post(`${base}${root}/auth/tokens`).pipe(bodyJsonUnsafe(body)), null)),
      Stream.filter(({ status }) => status !== 404),
      Stream.runHead,
    );
    if (Option.isNone(answered)) return yield* Failure.refused("No identity service of OpenStack answers there.");
    const token = answered.value.headers["x-subject-token"];
    if (token === undefined) return yield* Failure.undocumented;
    const { catalog } = (yield* Http.json(Entered)(answered.value)).token;
    const endpoints = Array.flatMap(catalog, ({ endpoints: all, type }) =>
      Array.filterMap(all, ({ interface: side, region_id, url }) =>
        side === "public" ? Result.succeed({ type, region: region_id ?? "", url }) : Result.failVoid,
      ),
    );
    return { endpoints, token: Redacted.make(token) };
  });

  const regionWith = (endpoints: ReadonlyArray<Endpoint>, token: Redacted.Redacted, region: string) => {
    const addressOf = Effect.fnUntraced(function* (service: Service) {
      const { root, types } = services[service];
      const found = Array.findFirst(endpoints, (one) => Array.contains(types, one.type) && one.region === region);
      if (Option.isNone(found)) {
        return yield* Failure.refused(`The cloud has no service "${service}" in the region "${region}".`);
      }
      const address = String.replace(/\/+$/u, "")(found.value.url);
      if (!String.startsWith("https://")(address)) {
        return yield* Failure.refused(
          `The service "${service}" answers without TLS, so wsctl does not send it the token.`,
        );
      }
      return String.endsWith(root)(address) ? address : `${address}${root}`;
    });

    /** Sends a request to a service, for what may not be there. */
    const reach = Effect.fnUntraced(function* (
      service: Service,
      request: HttpClientRequest.HttpClientRequest,
      version = services[service].version,
    ) {
      return yield* send(
        request.pipe(
          HttpClientRequest.prependUrl(yield* addressOf(service)),
          HttpClientRequest.setHeaders({
            "x-auth-token": Redacted.value(token),
            ...(version !== null && { "openstack-api-version": version }),
          }),
        ),
        service,
      );
    });

    const ask = <A>(service: Service, request: HttpClientRequest.HttpClientRequest, data: Schema.Codec<A, unknown>) =>
      Effect.flatMap(reach(service, request), (answer) =>
        answer.status === 404
          ? Failure.refused("The cloud does not know what was asked for.")
          : Http.json(data)(answer),
      );

    return { ask, reach, region };
  };

  return {
    /** The services of one region. A cloud that has only one need not be told which. */
    cloudIn: Effect.fn("OpenStack.cloudIn")(function* (wanted: string) {
      const { endpoints, token } = yield* enter;
      const regions = regionsOf(endpoints);
      const region = wanted === "" && regions.length === 1 ? regions[0] : wanted;
      return region === undefined || region === ""
        ? yield* Failure.refused(`The product does not say in which region. There are: ${Array.join(regions, ", ")}.`)
        : regionWith(endpoints, token, region);
    }),
    /** Those of every region. */
    clouds: Effect.map(enter, ({ endpoints, token }) =>
      Array.map(regionsOf(endpoints), (region) => regionWith(endpoints, token, region)),
    ),
  };
};

/** The services of one region, for as long as a token lasts. */
export type Cloud = Effect.Success<ReturnType<ReturnType<typeof connect>["cloudIn"]>>;
