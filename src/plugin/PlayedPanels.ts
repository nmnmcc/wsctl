/**
 * Panels, played by what they answer, with a server and the account of a shop
 * on it.
 *
 * @since 0.1.0
 */
import { Array, Effect, Layer, Predicate, Record, Redacted, String } from "effect";

import { ServiceId } from "#domain/Ids";
import type { Shortcut } from "#domain/Modules";
import { Email, HostName } from "#domain/Text";
import { Ipv4, Ipv6, shortly, ZoneRecord } from "#domain/Zone";
import type { Account, Mailed, Panel, Server } from "#server/modules/Panel";

import type { PanelKind } from "./Kinds.ts";
import { type Received, type Reply, services, simulate } from "./Systems.ts";

/**
 * A server with a valid certificate, which lets wsctl in with a token.
 *
 * @since 0.1.0
 */
export const server: Server = {
  hostname: HostName.make("panel.example.net"),
  ip: "192.0.2.10",
  port: null,
  verified: true,
  fingerprint: null,
  username: "reseller",
  secret: Redacted.make("TOKEN123"),
  nameservers: [],
};

/**
 * The account of a shop, whose owner has confirmed their address.
 *
 * @since 0.1.0
 */
export const account: Account & Mailed = {
  id: ServiceId.make("019b3a5e-0000-7000-8000-000000000001"),
  owner: {
    name: "Jo",
    company: "",
    email: Email.make("jo@example.org"),
    isConfirmed: true,
    isProven: true,
    language: "en",
    country: null,
  },
  domain: HostName.make("example.com"),
  username: "joshop",
  addresses: [],
  password: Redacted.make("s3cret&=x"),
  sshKey: null,
  quantity: 1,
  options: {},
  data: {},
  users: [],
  claim: () => Effect.succeed(true),
  fields: {},
};

/** The last part of the address. */
const commandOf = ({ pathname }: URL): string => String.replace(/^.*\//, "")(pathname);

const parametersOf = ({ body, method, url }: Received) =>
  Record.fromEntries(method === "GET" ? url.searchParams : new URLSearchParams(body));

/**
 * What a panel answers to each command, which is the last part of the address,
 * or how the answer depends on the request. It knows no others.
 *
 * @since 0.1.0
 */
export type Answers = Readonly<Record<string, Reply | ((request: Received) => Reply)>>;

/**
 * A driver whose panel answers with `answers`, the requests that it was sent
 * so far, and the same as commands with their parameters.
 *
 * @since 0.1.0
 */
export const play = Effect.fnUntraced(function* (
  kind: PanelKind,
  answers: Answers | ((request: Received) => Reply | Effect.Effect<Reply>),
) {
  const { http, received } = yield* simulate((request) => {
    if (Predicate.isFunction(answers)) return answers(request);
    const answer = answers[commandOf(request.url)] ?? { status: 404, body: "" };
    return Predicate.isFunction(answer) ? answer(request) : answer;
  });
  return {
    driver: yield* Effect.provide(kind.driver, yield* Layer.build(services(http))),
    received,
    calls: Effect.map(
      received,
      Array.map((request) => [commandOf(request.url), parametersOf(request)] as const),
    ),
  };
});

/**
 * Someone who has signed up with an address that may be somebody else's, and the users that are noted as theirs.
 *
 * @since 0.1.0
 */
export const unproven = (one: Account, users: Account["users"] = []): Account => ({
  ...one,
  owner: { ...one.owner, isConfirmed: false, isProven: false },
  users,
});

/**
 * Why nobody is made or taken for them where an address is a person, as
 * `Panel.personFor` says it.
 *
 * @since 0.1.0
 */
export const addressUnproven = {
  reason: "Unreachable",
  detail:
    "The customer has not confirmed that the address of the account is theirs. Whoever has an address at this panel is taken for the one who confirmed it, so nobody is made or taken with it until then.",
} as const;

/**
 * Gives an account the password that it carries, at a panel that takes one.
 *
 * @since 0.1.0
 */
export const givePassword = (panel: Panel, given: Account) =>
  Effect.flatMap(Effect.orDie(Effect.fromNullishOr(panel.setPassword)), (give) => give(given));

/** Where somebody asks for a link from, in a network that documentation has for itself. */
const visitor = "198.51.100.7";

/**
 * The link that signs somebody at `198.51.100.7` in to an account, or to a part
 * of its panel, at a panel that has such links.
 *
 * @since 0.1.0
 */
export const enter = (panel: Panel, into: Account, to: Shortcut | null = null) =>
  Effect.flatMap(Effect.orDie(Effect.fromNullishOr(panel.login)), (login) => login(into, to, visitor));

const ttl = 3600;
const { A, AAAA, CAA, CNAME, MX, NS, Redirect, SRV, TXT } = ZoneRecord.cases;

/**
 * A record of each kind that name servers answer with, a text that has quotes,
 * and an address to which only a registrar leads on.
 *
 * @since 0.1.0
 */
export const records: ReadonlyArray<ZoneRecord> = [
  A.make({ host: "@", ttl, address: Ipv4.make("192.0.2.20") }),
  AAAA.make({ host: "www", ttl, address: Ipv6.make("2001:db8::20") }),
  CNAME.make({ host: "shop", ttl, target: HostName.make("pages.example.net") }),
  MX.make({ host: "@", ttl, priority: 20, target: HostName.make("mail.example.org") }),
  TXT.make({ host: "@", ttl, text: "v=spf1 include:example.org ~all" }),
  TXT.make({ host: "motto", ttl, text: 'We call it "home"' }),
  SRV.make({ host: "_sip._tcp", ttl, priority: 10, weight: 5, port: 5060, target: HostName.make("sip.example.org") }),
  CAA.make({ host: "@", ttl, rule: "issue", value: "ca.example.org", isCritical: false }),
  NS.make({ host: "lab", ttl, target: HostName.make("ns1.example.org") }),
  Redirect.make({ host: "old", ttl, url: new URL("https://example.org/"), isPermanent: true }),
];

/**
 * Puts those of `records` that a panel takes beside the domain of an account,
 * and tells which it takes.
 *
 * @since 0.1.0
 */
export const addRecords = Effect.fnUntraced(function* (panel: Panel, held: Mailed) {
  const zone = yield* Effect.orDie(Effect.fromNullishOr(panel.zone));
  const taken = Array.filter(records, zone.takes);
  yield* zone.add(held, taken);
  return Array.map(taken, shortly);
});
