/** How wsctl gets into a mail server, be it to read mails or to send them. */
import { Effect, Option, Redacted, Schema, String } from "effect";

import type { Encryption } from "#domain/MailAccounts";

import { ModuleError, ofSystem, type Remedy } from "../modules/ModuleError.ts";
import * as Outages from "../Outages.ts";

export interface Login {
  readonly hostname: string;
  /**
   * The address of IP that the name stands for, where somebody has looked at it before. It is the one that is connected to, as the
   * name could stand for another one by then.
   */
  readonly address?: string;
  readonly port: number;
  readonly encryption: Encryption;
  /** Nothing for a server that lets everyone in, such as one of the own network. */
  readonly as: {
    readonly user: string;
    /** A token shows that whoever the account belongs to has consented. */
    readonly proof: { readonly _tag: "Password" | "Token"; readonly secret: Redacted.Redacted };
  } | null;
}

/** Where the libraries that speak to mail servers connect to, and for which name its certificate has to be. */
export const hostOf = ({ address, hostname }: Login) =>
  address === undefined ? { host: hostname } : { host: address, servername: hostname };

/** How they show who comes. */
export const authOf = ({ as }: Login) => {
  if (as === null) return {};
  const secret = Redacted.value(as.proof.secret);
  return as.proof._tag === "Password"
    ? { auth: { user: as.user, pass: secret } }
    : { auth: { type: "OAuth2" as const, user: as.user, accessToken: secret } };
};

/**
 * How long wsctl waits for a connection, for the first word of the server, and for each further one, in milliseconds.
 */
export const patience = { connectionTimeout: 30_000, greetingTimeout: 30_000, socketTimeout: 60_000 };

/** How people know a mail server. */
export const addressOf = ({ hostname, port }: Pick<Login, "hostname" | "port">): string => `${hostname}:${port}`;

/** Has a failure say at which mail server it was, and the log whether that one answers. */
export const atServer = (login: Login) => {
  const system = addressOf(login);
  return <A, R>(asking: Effect.Effect<A, ModuleError, R>) =>
    asking.pipe(
      Outages.watched(`The mail server ${system}`),
      Effect.mapError((error) => ofSystem(error, system)),
    );
};

/** What tells a wrong encryption from a server that is not there. */
interface Signs {
  readonly message: string;
  /** Whether the server did not take the command to begin with TLS. */
  readonly refusesStartTls: boolean;
  /** Whether it was reached and said nothing, as one does that waits for TLS. */
  readonly isSilent: boolean;
}

const remedyOf = (
  { encryption }: Pick<Login, "encryption">,
  { isSilent, message, refusesStartTls }: Signs,
): Remedy | null => {
  if (encryption === "implicit") {
    return String.includes("wrong version number")(message) ? "mail_server_without_tls" : null;
  }
  if (refusesStartTls) return "mail_server_without_starttls";
  return isSilent ? "mail_server_silent" : null;
};

/** What the log says of each, and the tests of connections that are kept. */
const advice: Readonly<Record<Remedy, string>> = {
  mail_server_without_tls: "The server answers, but not with TLS from the first byte. Try STARTTLS.",
  mail_server_without_starttls: "The server answers, but offers no STARTTLS. Try TLS or another port.",
  mail_server_silent: "The server was reached, but says nothing. Try TLS.",
};

/** The failure that says which encryption to try, if it was the wrong one. */
export const wrongEncryption = (login: Pick<Login, "encryption">, signs: Signs): Option.Option<ModuleError> =>
  Option.map(
    Option.fromNullOr(remedyOf(login, signs)),
    (remedy) => new ModuleError({ reason: "Unreachable", detail: advice[remedy], remedy }),
  );

/** What has failed, as the schema of a library says it. */
export const explainedBy =
  <A>(failure: Schema.Codec<A, unknown>, explain: (failure: A) => ModuleError) =>
  (error: unknown): ModuleError =>
    Option.match(Schema.decodeUnknownOption(failure)(error), {
      onNone: () => new ModuleError({ reason: "Unreachable", detail: "The mail server cannot be spoken to." }),
      onSome: explain,
    });
