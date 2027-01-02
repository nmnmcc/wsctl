/**
 * The whole of wsctl as an operator has it: the program, what is built for browsers, and a database with the sample in
 * it.
 */
import { NodeServices } from "@effect/platform-node";
import { Array, Cause, Config, Context, Effect, FileSystem, Layer, Redacted, type Scope, Stream } from "effect";
import type { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { FetchHttpClient, HttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { SqlClient } from "effect/sql";

import { puzzle } from "#demo/Bank";
import { type Browser, open, password, signIn } from "#demo/Browser";
import { furnish, joao, lena, placeHosting, signUp, staffEmail } from "#demo/Sample";
import type { Introduction } from "#domain/Accounts";
import { HostName } from "#domain/Text";

import packageJson from "../../package.json" with { type: "json" };
import * as TestDatabase from "../support/database.ts";
import { leash } from "../support/leash.ts";
import { attended, awaited, build, eventually, freePort, release } from "../support/program.ts";
import { Whm } from "../support/whm.ts";

/**
 * A dispute about the first payment of the sample. Only a payment provider tells of one, which the sample has none of, so
 * it is written as wsctl would have written it.
 */
const disputed = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO disputes (customer_id, transaction_id, gateway, reference, amount, takes_back, reason, cause, state, due_by)
    SELECT customer_id, id, 'stripe', 'du_sample', amount, true, 'product_not_received', 'not_received', 'answer', now() + interval '7 days'
    FROM transactions WHERE amount > 0 ORDER BY id LIMIT 1`;
});

/**
 * Services to sign in with, which are off, one for customers and one for staff. Whoever adds one has it asked where it is,
 * and no test asks a real one, so they are written as wsctl would have written them.
 */
const entrance = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO identity_providers (kind, name, slug, issuer, client_id, secret, enabled, realm, claim)
    VALUES
      ('oidc', 'Aoi ID', 'aoi-id', 'https://id.aoi.example/', 'wsctl', '\\x00', false, 'customer', null),
      ('oidc', 'Aoi staff', 'aoi-staff', 'https://staff.aoi.example/', 'wsctl', '\\x00', false, 'staff', 'groups')`;
});

/** Two cards that are kept for a customer, for the same reason. The provider is not there, so that neither is charged. */
const kept = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO pay_methods (customer_id, gateway, token, digest, label, expires, position)
    SELECT customers.id, 'stripe', convert_to(card.label, 'UTF8'), convert_to(card.label, 'UTF8'), card.label, card.expires, card.position
    FROM customers, (VALUES ('Visa •••• 4242', '2099-08', 0), ('Mastercard •••• 1881', '2020-01', 1)) card (label, expires, position)
    WHERE email = ${lena}`;
});

/** The sample begins today, so nobody in it is late. One customer is here, since the day before yesterday. */
const late = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    UPDATE invoices SET due_on = current_date - 2
    WHERE id = (SELECT invoices.id FROM invoices JOIN customers ON customers.id = customer_id
      WHERE invoices.status = 'unpaid' AND email = ${joao} ORDER BY invoices.id LIMIT 1)`;
});

const program = (
  directory: string,
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string | undefined>>,
  options: Pick<ChildProcess.CommandOptions, "stdin"> = {},
) => {
  const isServer = args[0] === "serve";
  return ChildProcess.make("node", [...(isServer ? leash : []), "src/main.ts", ...args], {
    ...options,
    cwd: directory,
    env,
    extendEnv: true,
    stdout: isServer ? "pipe" : "ignore",
    stderr: "inherit",
  });
};

/**
 * Has the installation ask nobody by itself, before it runs: no test reaches GitHub or the European Central Bank,
 * nor the servers and the hosted domains of the sample, whose names are only examples.
 */
const quiet = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The rules that are not in the row have their usual value.
  yield* sql`insert into settings (key, value)
    values ('settings', '{"askForReleases":false,"askForPlugins":false,"askForCountries":false,"watchServers":false,"lookAtDomains":false,"ratesDaily":false}')
    on conflict (key) do update set value = settings.value || excluded.value`;
});

/** Has the panel of the sample answer on this machine, with a certificate that staff have looked at. */
const answered = Effect.fnUntraced(function* ({ staff: { setup } }: Browser, place: Whm["Service"]) {
  yield* Effect.forEach(
    yield* setup.servers(),
    Effect.fnUntraced(function* (server) {
      const params = { id: server.id };
      const secret = Redacted.make("a token");
      const hostname = HostName.make(place.hostname);
      yield* setup.editServer({
        params,
        payload: { ...server, hostname, port: place.port, verified: false, secret },
      });
      const { trouble } = yield* setup.serverConnection({ params });
      const certificate = trouble?.certificate ?? null;
      if (certificate !== null) yield* setup.trustCertificate({ params, payload: { certificate } });
    }),
  );
});

/** Has the setup of a product been tried, now that a panel answers. */
const tried = Effect.fnUntraced(function* ({ staff: { catalog, trials } }: Browser) {
  const products = yield* catalog.products();
  yield* Effect.forEach(
    Array.filter(products, ({ place }) => place?.slug === "starter"),
    ({ id }) =>
      trials.tryProduct({
        params: { id },
        payload: { domain: HostName.make("trial.aoi.example"), serverId: null },
      }),
  );
});

/** Does something with the database of the installation, which has its name only once it is made. */
const within = Effect.fnUntraced(function* <A, E, R>(name: string, effect: Effect.Effect<A, E, R>) {
  return yield* Effect.provideContext(effect, yield* Layer.build(TestDatabase.layerOf(name)));
}, Effect.scoped);

/**
 * Nobody here has a mailbox in which to read a link, and the database has only its digest. So another one is written as
 * wsctl would have written it.
 */
const linked = Effect.fnUntraced(function* (email: string) {
  const sql = yield* SqlClient.SqlClient;
  const token = Base64Url.encode(email);
  const found = yield* sql`
    UPDATE invitations SET digest = sha256(convert_to(${token}, 'UTF8'))
    FROM contacts WHERE contacts.id = contact_id AND contacts.email = ${email} RETURNING contact_id`;
  return Array.isReadonlyArrayNonEmpty(found)
    ? `${path}/invitation/${token}`
    : yield* new Cause.NoSuchElementError(`Nobody has invited ${email}`);
});

/** The links of mails to an address, by the table that has their digests: its column with the address, and their page. */
const links = {
  passes: { of: "email", page: "access" },
  forward_consents: { of: "email", page: "forward" },
  method_links: { of: "recipient", page: "payment-method" },
} as const;

/** The same for the only link of a kind that somebody has got. */
const linkIn = Effect.fnUntraced(function* (table: keyof typeof links, email: string) {
  const sql = yield* SqlClient.SqlClient;
  const { of, page } = links[table];
  const token = Base64Url.encode(email);
  const found = yield* sql`
    UPDATE ${sql(table)} SET digest = sha256(convert_to(${token}, 'UTF8')) WHERE ${sql(of)} = ${email} RETURNING id`;
  return Array.isReadonlyArrayNonEmpty(found)
    ? `${path}/${page}/${token}`
    : yield* new Cause.NoSuchElementError(`${email} has no link in ${table}`);
});

/** The same for the mail in which somebody is asked to confirm the address with which they sign in. */
const confirming = Effect.fnUntraced(function* (email: string) {
  const sql = yield* SqlClient.SqlClient;
  const token = Base64Url.encode(email);
  const found = yield* sql`
    UPDATE tokens SET digest = sha256(convert_to(${token}, 'UTF8')) WHERE purpose = 'verify' AND email = ${email} RETURNING email`;
  return Array.isReadonlyArrayNonEmpty(found)
    ? `${path}/verify/${token}`
    : yield* new Cause.NoSuchElementError(`${email} was not asked to confirm it`);
});

/** Offers a payment provider that is set up already. When staff do so, wsctl asks it whether it works. */
const offered = Effect.fnUntraced(function* (gateway: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    UPDATE settings SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = ${`gateway:${gateway}`}`;
});

/**
 * Has the staff need the service of their company, but for the first administrator, whose account is there for an
 * emergency. Their passkey is written as wsctl would have written it, and nobody signs in with it.
 */
const demanded = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO passkeys (admin_id, name, credential, public_key, algorithm, is_verified, is_kept, counter)
    SELECT id, 'Key in the safe', '\\x01', '\\x02', -7, true, true, 0 FROM admins WHERE email = ${staffEmail}`;
  yield* sql`UPDATE admins SET is_emergency = true WHERE email = ${staffEmail}`;
  yield* sql`UPDATE identity_providers SET enabled = true, demanded = true WHERE slug = 'aoi-staff'`;
});

/** Has the last attempt to pay an invoice fail, as when a provider tells of that by itself. */
const declined = Effect.fnUntraced(function* (invoice: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE invoices SET last_failed = true WHERE id = ${invoice}`;
});

/** Has a link to the transfer code of a domain, as when staff have sent one. Only a registrar has a code, and none is here. */
const coded = Effect.fnUntraced(function* (domain: string) {
  const sql = yield* SqlClient.SqlClient;
  const token = Base64Url.encode(domain);
  yield* sql`
    INSERT INTO code_links (domain_id, customer_id, digest, recipient, until)
    SELECT id, customer_id, sha256(convert_to(${token}, 'UTF8')), 'it@example.net', '2099-01-07' FROM domains WHERE name = ${domain}`;
  return `${path}/transfer-code/${token}`;
});

/** It is below a path of its host, so that whatever forgets about that is found. */
export const path = "/billing";

/** The folders of plugins that it has besides those that come with wsctl. */
export const Folders = Context.Reference<ReadonlyArray<string>>("wsctl/test/Folders", { defaultValue: () => [] });

export class Installation extends Context.Service<
  Installation,
  {
    readonly url: string;
    /** Has the program make a link for an administrator to choose a password, as an operator does on the machine. */
    readonly recover: (email: string) => Effect.Effect<string>;
    /** Where its database is. */
    readonly database: string;
    /** The port of a second server of its panel, which nobody has added yet. */
    readonly otherPort: number;
    /** Has somebody new make an account. */
    readonly signUp: (person: typeof Introduction.Encoded) => Effect.Effect<void>;
    /** The address of the page to which the mail leads that has invited somebody. */
    readonly invitationTo: (email: string) => Effect.Effect<string>;
    /** The address of the page to which the mail leads that lets somebody into the panel of a website. */
    readonly passOf: (email: string) => Effect.Effect<string>;
    /** The address of the page on which somebody says whether mail may be forwarded to them. */
    readonly forwardTo: (email: string) => Effect.Effect<string>;
    /** The address of the page on which somebody leaves a payment method, once a mail has asked them for one. */
    readonly methodLinkTo: (email: string) => Effect.Effect<string>;
    /** The address of the page on which whoever has a link reads the transfer code of a domain. */
    readonly codeLinkFor: (domain: string) => Effect.Effect<string>;
    /** The address of the page on which somebody confirms the address with which they have ordered. */
    readonly confirmationOf: (email: string) => Effect.Effect<string>;
    /** Offers a payment provider that is set up, without asking it. */
    readonly offer: (gateway: string) => Effect.Effect<void>;
    /** Has the staff need the service of their company from now on. */
    readonly demandService: Effect.Effect<void>;
    /** Declines the payment that somebody has begun for an invoice. */
    readonly decline: (invoice: string) => Effect.Effect<void>;
    /** Has the program run once more beside itself, at this port and for whoever comes to it by another address. */
    readonly serveAlso: (url: string, port: number) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("wsctl/test/Installation") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const finished = (command: ChildProcess.Command) =>
        Effect.filterOrFail(
          spawner.exitCode(command),
          (code) => code === 0,
          (code) => new Cause.IllegalArgumentError(`A command ended with ${code}`),
        );
      const name = yield* TestDatabase.empty;
      const database = new URL(yield* Config.String("WSCTL_TEST_DATABASE_URL"));
      database.pathname = name;
      const port = yield* freePort;
      const files = yield* FileSystem.FileSystem;
      const url = `http://localhost:${port}${path}`;
      const env = {
        WSCTL_DATABASE_URL: database.href,
        WSCTL_URL: url,
        WSCTL_PORT: `${port}`,
        WSCTL_DATA_DIR: yield* files.makeTempDirectoryScoped(),
        WSCTL_ADMIN_PASSWORD: password,
        // A visitor says from where they come.
        WSCTL_TRUSTED_PROXIES: "127.0.0.1/32,::1/128",
        // Several installations are tested at once, and all their processes share the connections of one database server.
        WSCTL_DATABASE_CONNECTIONS: "8",
        // Its mails go to its log, whichever mail server runs beside the tests.
        WSCTL_SMTP_HOST: undefined,
        WSCTL_PLUGINS: Array.join(yield* Folders, ","),
      };
      // What somebody has built for themselves stays as it is.
      const directory = yield* release(packageJson.version);
      yield* build(directory);
      const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
      const serve = (address: string, at: number) =>
        Effect.gen(function* () {
          const server = yield* Effect.flatMap(
            spawner.spawn(program(directory, ["serve"], { ...env, WSCTL_URL: address, WSCTL_PORT: `${at}` })),
            attended,
          );
          yield* awaited(server, eventually(client.get(`http://localhost:${at}${path}/healthz`)));
        }).pipe(Effect.orDie);
      yield* finished(
        program(
          directory,
          [
            "install",
            "--company=Aoi Hosting",
            "--language=en",
            "--time-zone=Asia/Tokyo",
            "--currency=EUR",
            "--name=Ada",
            `--email=${staffEmail}`,
          ],
          env,
        ),
      );
      yield* within(name, quiet);
      yield* serve(url, port);
      const letters = yield* within(name, furnish(url));
      yield* within(name, Effect.all([disputed, entrance, kept, late], { discard: true }));
      const office = yield* open(url);
      yield* signIn(office, "staff", staffEmail);
      const whm = yield* Whm;
      yield* answered(office, whm);
      yield* placeHosting(office);
      yield* puzzle(office);
      yield* tried(office);
      const encoder = new TextEncoder();
      yield* Effect.forEach(letters, (letter) =>
        finished(program(directory, ["receive"], env, { stdin: Stream.succeed(encoder.encode(letter)) })),
      );
      // What the program says is the answer, so it is not ignored as with the others.
      const recover = (email: string) =>
        Effect.orDie(
          spawner.string(
            ChildProcess.make("node", ["src/main.ts", "recover", email], { cwd: directory, env, extendEnv: true }),
          ),
        );
      const context = yield* Effect.context<Digest.Digest | HttpClient.HttpClient>();
      const newcomer = (person: typeof Introduction.Encoded) =>
        within(name, signUp(url, person)).pipe(Effect.provideContext(context), Effect.orDie, Effect.asVoid);
      const invitationTo = (email: string) => Effect.orDie(within(name, linked(email)));
      const passOf = (email: string) => Effect.orDie(within(name, linkIn("passes", email)));
      const forwardTo = (email: string) => Effect.orDie(within(name, linkIn("forward_consents", email)));
      const methodLinkTo = (email: string) => Effect.orDie(within(name, linkIn("method_links", email)));
      const codeLinkFor = (domain: string) => Effect.orDie(within(name, coded(domain)));
      const confirmationOf = (email: string) => Effect.orDie(within(name, confirming(email)));
      const offer = (gateway: string) => Effect.orDie(within(name, offered(gateway)));
      const decline = (invoice: string) => Effect.orDie(within(name, declined(invoice)));
      return Installation.of({
        url,
        database: database.href,
        otherPort: whm.otherPort,
        recover,
        signUp: newcomer,
        invitationTo,
        passOf,
        forwardTo,
        methodLinkTo,
        codeLinkFor,
        confirmationOf,
        decline,
        demandService: Effect.orDie(within(name, demanded)),
        offer,
        serveAlso: serve,
      });
    }),
  ).pipe(Layer.provide([NodeServices.layer, FetchHttpClient.layer, TestDatabase.copying, Whm.layer]));
}
