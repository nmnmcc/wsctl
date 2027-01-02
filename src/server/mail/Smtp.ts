/** Hands mails to a mail server, to Microsoft Graph for an account there, or to a service of a plugin. */
import { Config, Context, Effect, Layer, Match, Option, Schema } from "effect";
import { createTransport } from "nodemailer";
import type * as SmtpTransport from "nodemailer/lib/smtp-transport";

import { usualPorts } from "#domain/MailAccounts";

import { leaving } from "../database/Changes.ts";
import { failureIn, Http } from "../modules/Http.ts";
import { ModuleError } from "../modules/ModuleError.ts";
import * as Variables from "../Variables.ts";
import * as Graph from "./Graph.ts";
import { mailOf } from "./Head.ts";
import { atServer, authOf, explainedBy, hostOf, type Login, patience, wrongEncryption } from "./Login.ts";
import { type Letter, Mailer, named, type ServerRoute } from "./Mailer.ts";
import { fileOf, handedOver } from "./Mime.ts";

const Failure = Schema.Struct({
  code: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  responseCode: Schema.optional(Schema.Int),
  response: Schema.optional(Schema.String),
  timeoutType: Schema.optional(Schema.String),
  message: Schema.String,
});

/**
 * Whether the mail server does not take this letter, now or later. Whatever
 * else goes wrong is not about the letter: a wrong password, for example, or
 * a sender who is not accepted. Once that is put right, the letter can go.
 */
const isFinal = ({ code, command, responseCode }: typeof Failure.Type): boolean =>
  (code === "EENVELOPE" || code === "EMESSAGE") &&
  command !== "MAIL FROM" &&
  (responseCode === undefined || (responseCode >= 500 && responseCode !== 503));

const explain = (login: Login, isRefusal: (failure: typeof Failure.Type) => boolean) =>
  explainedBy(Failure, (failure) => {
    const { command, message, response, timeoutType } = failure;
    return Option.getOrElse(
      wrongEncryption(login, {
        message,
        refusesStartTls: command === "STARTTLS" && response !== undefined,
        isSilent: timeoutType === "GREETING_TIMEOUT",
      }),
      () =>
        new ModuleError({
          reason: isRefusal(failure) ? "Refused" : "Unreachable",
          detail: response ?? failureIn(login.hostname, message),
        }),
    );
  });

const transportOf = (login: Login) => {
  const { encryption, port } = login;
  const { host, ...tls } = hostOf(login);
  const options: SmtpTransport.Options = {
    host,
    tls,
    port,
    secure: encryption === "implicit",
    requireTLS: encryption === "starttls",
    ignoreTLS: encryption === "none",
    ...authOf(login),
    ...patience,
    // A letter has only what is handed over with it.
    disableFileAccess: true,
    disableUrlAccess: true,
  };
  return createTransport(options);
};

/** Hands a mail to a mail server. */
export const handOver = (login: Login, mail: SmtpTransport.MailOptions) =>
  Effect.tryPromise({ try: () => transportOf(login).sendMail(mail), catch: explain(login, isFinal) }).pipe(
    atServer(login),
    Effect.asVoid,
  );

/** Finds out whether a mail server lets wsctl in. */
export const knock = (login: Login) =>
  Effect.tryPromise({
    try: () => transportOf(login).verify(),
    catch: explain(login, ({ code }) => code === "EAUTH"),
  }).pipe(atServer(login), Effect.asVoid);

const sendOn = ({ from, login }: ServerRoute, letter: Letter) =>
  handOver(login, { ...mailOf(from, letter), envelope: { from, to: letter.recipient } });

/** Only says what it would send. Links and codes in letters let people in, so the log has them only with the details. */
const toLog = ({ recipient, subject, text }: Letter) =>
  Effect.andThen(Effect.logInfo("A mail", { to: recipient }), Effect.logDebug(`${subject}\n\n${text}`));

/** The way to the mail server that the environment names, if it names one. */
export const routeOfEnvironment = Effect.gen(function* () {
  const host = yield* Variables.smtpHost.config;
  if (Option.isNone(host)) return null;
  const { encryption, from, password, port, user } = yield* Config.all({
    port: Variables.smtpPort.config,
    encryption: Variables.smtpEncryption.config,
    user: Variables.smtpUser.config,
    password: Variables.smtpPassword.config,
    from: Variables.mailFrom.config,
  });
  return {
    _tag: "Server",
    from,
    login: {
      hostname: host.value,
      encryption,
      port: Option.getOrElse(port, () => usualPorts.smtp[encryption]),
      as: Option.getOrNull(
        Option.map(Option.all({ user, password }), (login) => ({
          user: login.user,
          proof: { _tag: "Password" as const, secret: login.password },
        })),
      ),
    },
  } satisfies ServerRoute;
});

/**
 * `WSCTL_SMTP_HOST` is the mail server, and `WSCTL_MAIL_FROM` the address from
 * which it sends. `WSCTL_SMTP_TLS` is `starttls`, unless it is `implicit` or
 * `none`, and `WSCTL_SMTP_PORT` the usual port for that. `WSCTL_SMTP_USER` and
 * `WSCTL_SMTP_PASSWORD` are for a server that wants them.
 */
export const layer = Layer.effect(
  Mailer,
  Effect.gen(function* () {
    const usual = yield* routeOfEnvironment;
    const http = yield* Http;
    return Mailer.of({
      usual: usual === null ? null : named(usual),
      file: fileOf,
      send: Effect.fn("Mailer.send")((route, letter) => {
        const taken = route ?? usual;
        return taken === null
          ? toLog(letter)
          : Match.valueTags(taken, {
              Graph: (graph) => Effect.provideService(Graph.send(graph, letter), Http, http),
              Relay: ({ relay }) => relay.send(handedOver(relay.from, letter)),
              Server: (server) => Effect.andThen(leaving, sendOn(server, letter)),
            });
      }),
      check: Effect.fn("Mailer.check")((route) =>
        Match.valueTags(route, {
          Graph: (graph) => Effect.provideService(Graph.check(graph), Http, http),
          Relay: ({ relay }) => relay.trial ?? Effect.void,
          Server: ({ login }) => knock(login),
        }),
      ),
    });
  }),
);

/** The same for a program that has mails to send, whose log says from the start if none of them will leave. */
export const outgoing = Layer.tap(layer, (context) =>
  Context.get(context, Mailer).usual === null
    ? Effect.logWarning(
        "WSCTL_SMTP_HOST is not set. As long as no email account is there to send them, emails are only logged.",
      )
    : Effect.void,
);
