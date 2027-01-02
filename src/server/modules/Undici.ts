/** The clients that drivers speak through, on the network. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect has no TLS socket that tells the certificate of the other side, nor one that shows its own.
import type { Socket as Connection } from "node:net";
import { createSecureContext, type SecureContext, type SecureContextOptions, TLSSocket } from "node:tls";

import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import { WebSocket } from "@effect/platform-node/NodeWS";
import { buildConnector } from "@effect/platform-node/Undici";
import { Cache, Context, Duration, Effect, Layer, Redacted, type Scope } from "effect";
import { HttpClient, type HttpClientRequest } from "effect/http";
import * as Socket from "effect/socket/Socket";

import type { Fingerprint } from "#domain/Servers";

import { leaving } from "../database/Changes.ts";
import { Reach } from "../security/Reach.ts";
import { connector } from "./Guard.ts";
import { Http, type Identity, untrusted, Visited } from "./Http.ts";
import { type ModuleError, refused, unreachable } from "./ModuleError.ts";
import { type Beginning, Sockets } from "./Sockets.ts";

/** A client with connections of its own, fresh as one that was built before would otherwise stand in for it. */
export const clientOf = (
  options: NonNullable<Parameters<typeof NodeHttpClient.layerUndiciOptions>[0]>,
  scope: Scope.Scope,
) =>
  Effect.map(Layer.buildWithScope(Layer.fresh(NodeHttpClient.layerUndiciOptions(options)), scope), (services) =>
    HttpClient.mapRequestEffect(Context.get(services, HttpClient.HttpClient), (request) => Effect.as(leaving, request)),
  );

/** How a client connects, with the certificate of the other side checked or not. */
type Connecting = (options: {
  readonly rejectUnauthorized: boolean;
  /** How many sessions are kept, with which a later connection to the same server is made sooner. */
  readonly maxCachedSessions?: number;
  /** Whether the other side may choose HTTP/2. */
  readonly allowH2?: boolean;
  /** What it shows of itself, if the server asks for that. */
  readonly secureContext?: SecureContext;
}) => buildConnector.connector;

/**
 * Connects to a server that shows the certificate with this fingerprint,
 * whoever signed it, and to no other. The certificate is not checked
 * otherwise, as it is trusted as it is.
 */
const pinnedTo = (
  certificate: Fingerprint | null,
  connecting: Connecting,
  allowH2 = true,
): buildConnector.connector => {
  // A connection that resumes the session of an earlier one is not shown any certificate, so each begins anew.
  const connect = connecting({ rejectUnauthorized: false, maxCachedSessions: 0, allowH2 });
  return (options, callback) =>
    connect(options, (error, socket) => {
      if (error !== null) return callback(error, null);
      const shown = socket instanceof TLSSocket ? socket.getPeerCertificate().fingerprint256 : undefined;
      if (shown !== undefined && shown === certificate) return callback(null, socket);
      socket.destroy();
      return callback(
        Object.assign(new Error("The server shows a certificate that is not trusted."), {
          code: untrusted,
          certificate: shown,
        }),
        null,
      );
    });
};

/**
 * What is shown to a server that asks who comes, where someone else than the usual authorities may be trusted to say that it is
 * the right one. A key of another certificate shows nothing.
 */
export const shownBy = ({ certificate, key }: Identity, trusted: Pick<SecureContextOptions, "ca"> = {}) =>
  Effect.try({
    try: () => createSecureContext({ ...trusted, cert: certificate, key: Redacted.value(key) }),
    catch: () => "The certificate and the private key do not belong together, or are not in PEM.",
  }).pipe(Effect.catch(refused));

/** How long the other side may take until the first message can go. */
const patience = "10 seconds";

/** In bytes. No picture of a screen is larger that comes in one piece. */
const largestMessage = 64 * 1024 * 1024;

/** Opens the connection by itself, so that the same is looked at as with every other, and speaks WebSocket over that. */
const speaking = (connect: buildConnector.connector) =>
  Effect.fn("Undici.speaking")(function* (url: URL, { headers, protocols }: Beginning) {
    yield* leaving;
    const { host, hostname, port } = url;
    const opened = yield* Effect.acquireRelease(
      Effect.callback<Connection, ModuleError>((resume) =>
        connect({ protocol: "https:", host, hostname, port: port || "443" }, (error, socket) =>
          resume(
            error === null ? Effect.succeed(socket) : unreachable(`${host} could not be reached: ${error.message}`),
          ),
        ),
      ),
      (socket) => Effect.sync(() => socket.destroy()),
    );
    return yield* Socket.fromWebSocket(
      Effect.acquireRelease(
        Effect.sync(
          () =>
            new WebSocket(url, [...protocols], {
              headers,
              handshakeTimeout: Duration.toMillis(patience),
              maxPayload: largestMessage,
              createConnection: () => opened,
            }),
        ),
        (socket) => Effect.sync(() => socket.close()),
      ),
      { disableReconnects: true },
    );
  });

/** The clients that connect as `connecting` says. */
const make = Effect.fnUntraced(function* (connecting: Connecting) {
  const scope = yield* Effect.scope;
  // One client for each certificate that is trusted, as long as the process runs: there are as many as servers.
  const pinned = yield* Cache.make({
    lookup: (certificate: Fingerprint | null) => clientOf({ connect: pinnedTo(certificate, connecting) }, scope),
    capacity: Number.MAX_SAFE_INTEGER,
  });
  // The same for each company that shows who it is.
  const identified = yield* Cache.make({
    lookup: (identity: Identity) =>
      Effect.flatMap(shownBy(identity), (secureContext) =>
        clientOf({ connect: connecting({ rejectUnauthorized: true, secureContext }) }, scope),
      ),
    capacity: Number.MAX_SAFE_INTEGER,
  });
  return {
    speaking: ({ fingerprint, verified }: Parameters<(typeof Sockets)["Service"]["open"]>[0]) =>
      // WebSocket begins with a request of HTTP/1.1.
      speaking(
        verified ? connecting({ rejectUnauthorized: true, allowH2: false }) : pinnedTo(fingerprint, connecting, false),
      ),
    identified: (identity: Identity) => Cache.get(identified, identity),
    verifying: Effect.succeed(yield* clientOf({ connect: connecting({ rejectUnauthorized: true }) }, scope)),
    pinned: (certificate: Fingerprint | null) => Cache.get(pinned, certificate),
  };
});

/**
 * The clients of every driver, which all come from plugins. A plugin runs with
 * the rights of wsctl, and what it may reach is for wsctl to decide: the
 * server that staff have set up while it is asked about that, and else only
 * what `Reach` admits, as with addresses that someone typed in.
 */
export const layer = Layer.effectContext(
  Effect.gen(function* () {
    const { admits } = yield* Reach;
    const scope = yield* Effect.scope;
    const anywhere = yield* make(buildConnector);
    const admitted = yield* make((options) => connector(admits, options));
    /** How an address is reached now. */
    const clientsFor = (url: URL | null) =>
      Effect.map(Visited, (visited) => (visited !== null && url?.hostname === visited ? anywhere : admitted));
    /** Decides for each request, as one may lead on to another. */
    const deciding = (clientIn: (clients: typeof anywhere) => Effect.Effect<HttpClient.HttpClient>) =>
      HttpClient.makeWith(
        Effect.fnUntraced(function* <E, R>(request: Effect.Effect<HttpClientRequest.HttpClientRequest, E, R>) {
          const sent = yield* request;
          const client = yield* clientIn(yield* clientsFor(URL.parse(sent.url)));
          return yield* client.execute(sent);
        }),
        (request: HttpClientRequest.HttpClientRequest) => Effect.succeed(request),
      );
    return Context.make(Http, {
      verifying: deciding(({ verifying }) => verifying),
      // No server that staff visit asks for it.
      identified: admitted.identified,
      pinned: (certificate) => deciding(({ pinned }) => pinned(certificate)),
      outward: yield* clientOf({ connect: connector(admits) }, scope),
    }).pipe(
      Context.add(Sockets, {
        open: (server, url, beginning) =>
          Effect.flatMap(clientsFor(url), ({ speaking: open }) => open(server)(url, beginning)),
      }),
    );
  }),
);
