/**
 * The other systems that wsctl speaks to, as the demo plays them: a panel, a
 * registrar, a payment processor, mailboxes, tax authorities, an access point
 * to Peppol, and programs that are told of events. They remember what they
 * were told in the same database, so that a world that was put away comes
 * back as a whole. They stand in for what the plugins that come with wsctl
 * speak to, which are there as an installation has them. Alipay and WeChat
 * Pay are the fakes of their plugins, which remember only while the world is
 * open: what waits to be scanned then is gone.
 */
import * as Antom from "@nmnmcc/wsctl-alipay-global/fake";
import * as WeChatPay from "@nmnmcc/wsctl-wechat-pay/fake";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Hash,
  HashMap,
  Layer,
  Option,
  Predicate,
  Record,
  Redacted,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import type { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { SqlClient } from "effect/sql";

import { Amount } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { DisputeState } from "#domain/Disputes";
import { PayableId } from "#domain/Ids";
import { type CourseSpan, MachineConnections, type MachineMoment } from "#domain/Machines";
import { notificationsPath, PanelName } from "#domain/Modules";
import { Money } from "#domain/Money";
import * as Outgoing from "#domain/Outgoing";
import { Rate } from "#domain/Rate";
import { Fingerprint } from "#domain/Servers";
import { addressIn } from "#domain/Site";
import type { SpaceUse } from "#domain/Space";
import { CountryCode, CurrencyCode, Email, HostName } from "#domain/Text";
import type { Received } from "#plugin/Testing";
import { Mailboxes } from "#server/mail/Mailboxes";
import type { AccessPoint } from "#server/modules/AccessPoint";
import type { Assessor } from "#server/modules/Assessor";
import * as Authority from "#server/modules/Authority";
import { ExchangeRates } from "#server/modules/ExchangeRates";
import type * as Gateway from "#server/modules/Gateway";
import { Http } from "#server/modules/Http";
import type { Inbox } from "#server/modules/Inbox";
import * as Mailbox from "#server/modules/Mailbox";
import { type ModuleError, refused } from "#server/modules/ModuleError";
import type * as Panel from "#server/modules/Panel";
import { sizeOf } from "#server/modules/panels/Reading";
import { Probe } from "#server/modules/Probe";
import { Registries } from "#server/modules/Registries";
import { StandardRates } from "#server/modules/StandardRates";
import * as Wires from "#server/modules/Wires";
import { bundled } from "#server/plugins/Bundled";
import * as Loader from "#server/plugins/Loader";
import { Reach } from "#server/security/Reach";
import { panelPassword } from "#server/security/Tokens";
import { Site } from "#server/Site";

import { dollars, play, priceList, RegisteredDomain, registrarsOf, registriesOf, today } from "./Registry.ts";

/** A hosting account at the panel. Those that were there before wsctl tell who has them, and since when. */
const PanelAccount = Schema.Struct({
  /** The panel that it is at, as all of them are played by one. */
  at: PanelName,
  plan: Schema.String,
  isSuspended: Schema.Boolean,
  /** Machines can be off. */
  isOff: Schema.optionalKey(Schema.Boolean),
  connections: Schema.optionalKey(MachineConnections),
  /** Those that the operator gave a machine. */
  ips: Schema.optionalKey(Schema.Array(Schema.String)),
  domain: Schema.NullOr(HostName),
  email: Schema.optionalKey(Email),
  since: Schema.optionalKey(CalendarDate.CalendarDate),
});

/** Accounts that were made at the panel by hand. */
const earlier: ReadonlyArray<readonly [username: string, account: typeof PanelAccount.Type]> = [
  ["toechter", { at: "cpanel", plan: "starter", isSuspended: false, domain: HostName.make("toechter.example") }],
  [
    "kissaten",
    {
      at: "cpanel",
      plan: "starter",
      isSuspended: false,
      domain: HostName.make("kissaten-hoshi.example"),
      email: Email.make("hoshi@kissaten-hoshi.example"),
      since: CalendarDate.CalendarDate.make("2019-04-02"),
    },
  ],
  [
    "lumen",
    {
      at: "cpanel",
      plan: "business",
      isSuspended: false,
      domain: HostName.make("studio-lumen.example"),
      email: Email.make("lena@example.com"),
      since: CalendarDate.CalendarDate.make("2021-09-15"),
    },
  ],
  [
    "nordverl",
    {
      at: "cpanel",
      plan: "legacy",
      isSuspended: true,
      domain: HostName.make("verlag-nord.example"),
      since: CalendarDate.CalendarDate.make("2016-11-30"),
    },
  ],
  [
    "vm118",
    {
      at: "proxmox",
      plan: "",
      isSuspended: false,
      domain: HostName.make("staging.studio-lumen.example"),
      since: CalendarDate.CalendarDate.make("2024-02-19"),
    },
  ],
];

/** Puts the accounts on the panel that wsctl did not make. */
export const putEarlier = Effect.gen(function* () {
  const { accounts } = yield* Elsewhere;
  yield* Effect.forEach(earlier, ([username, account]) => Effect.orDie(accounts.set(username, account)));
});

/** What a customer is to pay on the page of the processor, or has paid there. */
const Bill = Schema.Struct({
  payableId: PayableId,
  number: Schema.String,
  amount: Money,
  returnUrl: Schema.URLFromString,
  cancelUrl: Schema.URLFromString,
  isPaid: Schema.Boolean,
});

/** A payment that somebody has questioned at their bank. */
const Questioned = Schema.Struct({ payment: Schema.String, amount: Money, dueBy: Schema.DateTimeUtcFromString });

const Names = Schema.Array(Schema.Struct({ name: HostName }));

const make = Effect.gen(function* () {
  const all = yield* KeyValueStore.KeyValueStore;
  const sql = yield* SqlClient.SqlClient;
  const named = <S extends Schema.Constraint>(name: string, schema: S) =>
    KeyValueStore.toSchemaStore(KeyValueStore.prefix(all, `${name}:`), schema);
  return {
    accounts: named("account", PanelAccount),
    domains: named("domain", RegisteredDomain),
    // The store finds what is asked for by its name, and cannot say which names it has.
    domainNames: sql`SELECT split_part(id, ':', 2) AS name FROM elsewhere WHERE id LIKE 'domain:%' ORDER BY id`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Names)),
      Effect.map(Array.map(({ name }) => name)),
      Effect.orDie,
    ),
    bills: named("bill", Bill),
    questioned: named("questioned", Questioned),
  };
});

/** What the other systems know. */
export class Elsewhere extends Context.Service<Elsewhere, Effect.Success<typeof make>>()("wsctl/demo/Elsewhere") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(KeyValueStore.layerSql({ table: "elsewhere" })));
}

/** Pays a bill, as someone does on the page of the processor. Answers where they go from there. */
export const pay = Effect.fnUntraced(function* (payableId: string) {
  const { bills } = yield* Elsewhere;
  const bill = yield* Effect.orDie(bills.modify(payableId, (before) => ({ ...before, isPaid: true })));
  return Option.map(bill, ({ returnUrl }) => returnUrl);
});

/** The pages of the other systems, which belong to the demo and not to wsctl. */
export const path = {
  panel: (username: string) => `/elsewhere/panel/${username}` as const,
  bill: (id: string) => `/elsewhere/bill/${id}` as const,
};

const known = <A, E, R>(found: Effect.Effect<Option.Option<A>, E, R>): Effect.Effect<A, ModuleError, R> =>
  Effect.flatMap(
    Effect.orDie(found),
    Option.match({ onNone: () => refused("There is no such thing here."), onSome: Effect.succeed }),
  );

/** What takes the space of a website, which comes to what it uses. */
const spaceIn = ({ username }: Panel.Held): SpaceUse => {
  const all = 400 + (Math.abs(Hash.string(username)) % 4000);
  const day = DateTime.makeUnsafe("2026-12-01T09:00:00Z");
  return {
    files: all * 0.75,
    databases: all * 0.05,
    mail: all * 0.2,
    eachDatabase: [
      { name: `${username}_shop`, megabytes: all * 0.04 },
      { name: `${username}_blog`, megabytes: all * 0.01 },
    ],
    folders: [
      { path: "/uploads", megabytes: all * 0.45, files: 4812, changedAt: day },
      { path: "/old-shop", megabytes: all * 0.2, files: 18_240, changedAt: day },
      { path: "/themes", megabytes: all * 0.04, files: 731, changedAt: day },
    ],
  };
};

const ipsOf = (addresses: ReadonlyArray<Panel.GivenAddress>) => Array.map(addresses, Struct.get("ip"));
/** How many addresses a product has the operator give to each of its machines, if its panel lets it say so. */
const countIn = Schema.decodeUnknownOption(
  Schema.Struct({ ipv4: Schema.NullOr(Schema.Finite), ipv6: Schema.NullOr(Schema.Finite) }),
);

/** What each machine has. */
const size = { cores: 2, memoryMegabytes: 4096, diskMegabytes: 40_960 };

/** What the plans of the sample hold, as the store says it. */
const allowances = {
  starter: { disk: 10_240, websites: 1, mailboxes: 25 },
  business: { disk: 51_200, websites: 10, mailboxes: 100 },
};

const panel = Effect.map(
  Effect.all([Elsewhere, Site, Effect.context<SecureRandom.SecureRandom>()]),
  ([{ accounts }, { url }, random]) => {
    const change = (username: string, values: Partial<typeof PanelAccount.Type>) =>
      Effect.flatMap(known(accounts.get(username)), (account) =>
        Effect.orDie(accounts.set(username, { ...account, ...values })),
      );
    const exists = ({ username }: Panel.Account) => Effect.asVoid(known(accounts.get(username)));
    const panelOf = (at: PanelName, plan: string): Panel.Panel => ({
      create: ({ addresses, domain, options, username }) =>
        accounts
          .set(username, { at, plan: options["package"] ?? plan, isSuspended: false, domain, ips: ipsOf(addresses) })
          .pipe(Effect.orDie, Effect.as({ username, data: {} })),
      earlier: ({ username }) => Effect.map(Effect.orDie(accounts.get(username)), Option.as({ username, data: {} })),
      suspend: ({ username }) => change(username, { isSuspended: true }),
      unsuspend: ({ username }) => change(username, { isSuspended: false }),
      terminate: ({ username }) => Effect.orDie(accounts.remove(username)),
      change: ({ addresses, options, username }) =>
        change(username, { plan: options["package"] ?? plan, ips: ipsOf(addresses) }),
      setPassword: ({ username }) => Effect.asVoid(known(accounts.get(username))),
      usage: ({ username }) =>
        Effect.map(known(accounts.get(username)), ({ plan: held }) => {
          const { disk, mailboxes, websites } = held === "business" ? allowances.business : allowances.starter;
          return {
            // It differs between accounts, and stays the same for each.
            disk: { used: 400 + (Math.abs(Hash.string(username)) % 4000), limit: disk },
            websites: { used: 1, limit: websites },
            mailboxes: { used: Math.abs(Hash.string(username)) % 9, limit: mailboxes },
            databases: { used: Math.abs(Hash.string(username)) % 3, limit: 10 },
          };
        }),
      login: ({ username }) => Effect.succeed(new URL(addressIn({ url: url.href }, path.panel(username)))),
    });
    const newPasswords = (taking: Panel.Panel) => ({
      ...Struct.omit(taking, ["setPassword"]),
      newPassword: (account: Panel.Account) =>
        Effect.andThen(exists(account), Effect.provideContext(panelPassword(16, false), random)),
    });
    /** A machine does a little of everything, which differs between machines and changes with the hour. */
    const machine = ({ username }: Panel.Held) =>
      Effect.gen(function* () {
        const {
          connections = { outgoing: true, ssh: true, incoming: true },
          ips = [],
          isOff = false,
        } = yield* known(accounts.get(username));
        const { hour } = DateTime.toPartsUtc(yield* DateTime.now);
        const some = (most: number, what: string) => Math.abs(Hash.string(`${what} ${username}`)) % most;
        const last = 20 + some(200, "address");
        return {
          isRunning: !isOff,
          cores: size.cores,
          load: isOff ? null : (2 + some(20, `hour ${hour}`)) / 100,
          memoryMegabytes: isOff ? null : 700 + some(1800, "memory"),
          memoryLimit: size.memoryMegabytes,
          diskMegabytes: 2100 + some(9000, "disk"),
          diskLimit: size.diskMegabytes,
          addresses: Array.map(
            Array.isReadonlyArrayNonEmpty(ips) ? ips : [`203.0.113.${last}`, `2001:db8::${last}`],
            (address) => ({ address, reverse: null }),
          ),
          connections,
        };
      });
    const turnedOff =
      (isOff: boolean) =>
      ({ username }: Panel.Account) =>
        change(username, { isOff });
    const letThrough = ({ username }: Panel.Held, connections: MachineConnections) => change(username, { connections });
    const acts = { start: turnedOff(false), shutdown: turnedOff(true), reboot: turnedOff(false), reinstall: exists };
    const listsOf = ({ name, nature }: Pick<Panel.PanelModule, "name" | "nature">) => ({
      accounts: () =>
        Effect.gen(function* () {
          const usernames = yield* Effect.orDie(accounts.keys);
          const all = yield* Effect.forEach(usernames, (username) =>
            Effect.map(known(accounts.get(username)), (account) => ({ username, ...account })),
          );
          return Array.map(
            Array.filter(all, ({ at }) => at === name),
            ({ domain, email, isSuspended, plan, since, username }): Panel.Listed => ({
              id: username,
              username,
              domain,
              name: "",
              company: "",
              email: email ?? null,
              plan: nature.plan === null ? sizeOf(size) : plan,
              ip: "",
              suspended: isSuspended,
              since: since ?? null,
              usedMegabytes: 180 + 40 * String.length(username),
              reseller: null,
              data: {},
            }),
          );
        }),
    });
    const entrance = { signIn: () => Effect.succeed(new URL(addressIn({ url: url.href }, path.panel("admin")))) };
    // Its mail is not kept: each account has one mailbox, and the demo shows only that something is asked for.
    const mailing: Pick<Panel.Panel, "mail"> = {
      mail: {
        mailboxes: ({ domain, username }) =>
          Effect.succeed([
            {
              address: `info@${domain}`,
              usedMegabytes: 40 + (Math.abs(Hash.string(username)) % 400),
              quotaMegabytes: 1024,
              suspended: false,
            },
          ]),
        forwards: () => Effect.succeed([{ mailbox: "hello", target: Email.make("lena@example.com") }]),
        unmatched: () => Effect.succeed({ _tag: "Refused" }),
        fates: ["Refused", "Discarded", "Kept"],
        addMailbox: () => Effect.void,
        editMailbox: () => Effect.void,
        removeMailbox: () => Effect.void,
        changeForwards: () => Effect.void,
        setUnmatched: () => Effect.void,
      },
    };
    // Neither are the records that it is given for a domain.
    const naming: Pick<Panel.Panel, "zone"> = {
      zone: { takes: ({ _tag }) => _tag !== "Redirect" && _tag !== "Frame", add: () => Effect.void },
    };
    // What the website is made of is that of a shop, and stays so.
    const making: Pick<Panel.Panel, "tools"> = {
      tools: {
        databases: {
          all: ({ username }) =>
            Effect.succeed({
              databases: [
                { name: `${username}_shop`, users: [`${username}_shop`], usedMegabytes: 84.5 },
                { name: `${username}_blog`, users: [`${username}_blog`], usedMegabytes: 12.2 },
              ],
              naming: { before: `${username}_`, after: "" },
              host: "localhost",
            }),
          add: () => Effect.void,
          remove: () => Effect.void,
          setPassword: () => Effect.void,
        },
        ftp: {
          all: ({ domain, username }) =>
            Effect.succeed({
              accounts: [{ username: `photos@${domain}`, folder: `/home/${username}/public_html/photos` }],
              naming: { before: "", after: `@${domain}` },
            }),
          add: () => Effect.void,
          remove: () => Effect.void,
          setPassword: () => Effect.void,
        },
        php: {
          read: () =>
            Effect.succeed({
              current: "ea-php84",
              versions: Array.map(["8.2", "8.3", "8.4", "8.5"], (version) => ({
                id: `ea-php${String.replace(".", "")(version)}`,
                name: `PHP ${version}`,
              })),
            }),
          choose: () => Effect.void,
        },
        schedule: {
          all: () =>
            Effect.succeed([{ id: "1", schedule: "*/15 * * * *", command: "php ~/public_html/shop/cron.php" }]),
          add: () => Effect.void,
          remove: () => Effect.void,
        },
      },
    };
    // One is made each night, and thirty of them are kept. What is in them is nothing that a demo could hand out.
    const keeping: Pick<Panel.Panel, "backups"> = {
      backups: {
        all: ({ username }) =>
          Effect.map(DateTime.now, (now) => ({
            backups: Array.makeBy(30, (index) => {
              const megabytes = 380 + (Math.abs(Hash.string(username)) % 3600) - index * 6;
              const day = CalendarDate.addDays(CalendarDate.ofInstant(DateTime.makeZonedUnsafe(now)), -index);
              return {
                id: day,
                madeAt: day,
                parts: ["files", "databases", "mail"] as const,
                megabytes,
                partMegabytes: { files: megabytes * 0.75, databases: megabytes * 0.05, mail: megabytes * 0.2 },
              };
            }),
            most: null,
          })),
        schedule: () => Effect.succeed([{ _tag: "Daily", weekdays: [0, 1, 2, 3, 4, 5, 6], kept: 30 }]),
        restoring: {
          always: ["files", "mail"],
          passwords: ["mail"],
          restore: () => Effect.void,
          restored: () => Effect.succeed("done"),
        },
      },
    };
    /** Any panel, with as much of it as its plugin says that it can do. */
    return ({ driver, fields, name, nature }: Panel.PanelModule): Panel.PanelDriver => ({
      test: () => Effect.void,
      ...(driver.accounts !== undefined && listsOf({ name, nature })),
      ...(driver.signIn !== undefined && entrance),
      open: (_, settings) => {
        // A panel without plans has what it is told first instead, such as the kind of a machine.
        const plan = nature.plan ?? fields[0]?.name ?? "";
        const played = panelOf(name, Predicate.hasProperty(settings, plan) ? globalThis.String(settings[plan]) : "");
        const count = countIn(settings);
        return Effect.succeed({
          ...(Array.contains(choosing, name) ? newPasswords(played) : played),
          ...(name === "cpanel" && {
            ...mailing,
            ...naming,
            ...keeping,
            ...making,
            space: (account: Panel.Held) => Effect.succeed(spaceIn(account)),
          }),
          ...(Array.isReadonlyArrayNonEmpty(nature.actions) && {
            ...(Array.contains(watching, name) && { letThrough, machine }),
            ...(Array.contains(measuring, name) && { course }),
            act: Struct.pick(acts, nature.actions),
            ...(Option.isSome(count) && { addressCount: () => Effect.succeed(count.value) }),
          }),
        });
      },
    });
  },
);

/** The panels that choose passwords themselves, a new one each time. */
const choosing = ["hetzner", "solusvm2"];
/** Those that tell what a machine does at the moment. */
const watching = ["hetzner", "proxmox"];
/** Those that tell what it did before. */
const measuring = ["hetzner", "proxmox"];
/** How long each span is for which they do. */
const minutesIn: Readonly<Record<CourseSpan, number>> = { hour: 60, day: 1440, week: 7 * 1440, month: 30 * 1440 };
/** What a machine did before, and more of it by day than at night. */
const course = ({ username }: Panel.Held, span: CourseSpan) =>
  Effect.map(DateTime.now, (now) =>
    Array.makeBy(120, (index): MachineMoment => {
      const at = DateTime.subtract(now, { minutes: (index * minutesIn[span]) / 120 });
      const { hour } = DateTime.toPartsUtc(at);
      const byDay = 1 - Math.cos((hour / 12) * Math.PI);
      const some = (most: number, what: string) =>
        (0.3 + byDay) * (Math.abs(Hash.string(`${what} ${index} ${username}`)) % most);
      return {
        at,
        load: some(18, "load") / 100,
        memoryMegabytes: 900 + some(700, "memory"),
        received: some(90_000, "received"),
        sent: some(400_000, "sent"),
        read: some(60_000, "read"),
        written: some(200_000, "written"),
      };
    }),
  );

/** For how many days a domain is on its way from another registrar. */
const journey = 5;
/** Names as short as this were all taken long ago. */
const longestTaken = 4;

/** Every thirty days the registrar asks more or less for one extension, so that there are changes to see. */
const costs = Effect.map(today, (day) =>
  Math.floor(CalendarDate.daysUntil(CalendarDate.CalendarDate.make("2026-01-01"), day) / 30) % 2 === 0
    ? priceList
    : Array.map(priceList, (one) =>
        one.extension === ".org" ? { ...one, transfer: dollars("12.40"), renew: dollars("12.40") } : one,
      ),
);

const registry = Effect.map(Elsewhere, ({ domainNames, domains }) => ({
  held: domainNames,
  get: (name: HostName) => Effect.orDie(domains.get(name)),
  put: (name: HostName, domain: RegisteredDomain) => Effect.orDie(domains.set(name, domain)),
  heard: () => Effect.void,
  journey,
  isTaken: (name: HostName) => String.split(".")(name)[0].length <= longestTaken,
  costs,
  balance: Effect.succeed(dollars("250.00")),
}));

/** What the payment provider of the demo holds in a currency of the sample. */
const held = (amount: number, code: string): Money => ({
  amount: Amount.make(amount),
  currency: { code: CurrencyCode.make(code), decimals: 2 },
});

/** What the processor keeps of a payment: one and a half percent. */
const feeOf = ({ amount, currency }: Money): Money => ({ currency, amount: Amount.make(Math.round(amount * 0.015)) });

/** The providers whose plugins have no fake of their channel yet are played here, below their driver. */
const processors = [
  "stripe",
  "paypal",
  "gocardless",
  "mollie",
  "authorizenet",
  "adyen",
  "square",
  "razorpay",
  "btcpay",
] as const;

const processor = Effect.map(Effect.all([Elsewhere, Site]), ([{ bills, questioned }, { url }]) => {
  /** What the bank says of a dispute by now. */
  const told = (reference: string, state: DisputeState) =>
    Effect.map(known(questioned.get(reference)), ({ amount, dueBy, payment }): ReadonlyArray<Gateway.Event> => [
      {
        _tag: "Disputed",
        payment,
        reference,
        amount,
        reason: "unrecognized",
        cause: "unrecognized",
        state,
        dueBy: state === "answer" ? dueBy : null,
        fee: { ...amount, amount: Amount.make(1500) },
        takesBack: true,
      },
    ]);
  const gateway: Gateway.Gateway = {
    checkout: (payable) =>
      bills
        .set(payable.payableId, {
          ...Struct.pick(payable, ["payableId", "number", "amount", "returnUrl", "cancelUrl"]),
          isPaid: false,
        })
        .pipe(
          Effect.orDie,
          Effect.as({ _tag: "Redirect", url: new URL(addressIn({ url: url.href }, path.bill(payable.payableId))) }),
        ),
    returned: ({ holder, payableId }) =>
      Effect.flatMap(
        Effect.all([known(bills.get(payableId)), DateTime.now]),
        ([{ amount, isPaid }, now]): Effect.Effect<ReadonlyArray<Gateway.Event>, ModuleError> =>
          isPaid
            ? Effect.succeed([
                {
                  _tag: "Paid",
                  payableId,
                  reference: `pay_${payableId}`,
                  amount,
                  fee: feeOf(amount),
                  kept:
                    holder === null
                      ? null
                      : {
                          token: Redacted.make(`card_${holder.id}`),
                          label: "Visa •••• 4242",
                          expires: String.slice(0, 7)(DateTime.formatIso(DateTime.add(now, { years: 4 }))),
                        },
                },
              ])
            : refused("The payment was not made."),
      ),
    charge: ({ amount, payableId }) =>
      Effect.succeed([
        { _tag: "Paid", payableId, reference: `charge_${payableId}`, amount, fee: feeOf(amount), kept: null },
      ]),
    refund: (payment, amount, key) =>
      Effect.succeed([{ _tag: "Refunded", payment, reference: `refund_${key}`, amount }]),
    forget: () => Effect.void,
    // The processor of the demo takes any card at once, and the customer comes straight back.
    keep: ({ returnUrl }) => Effect.succeed({ _tag: "Redirect", url: returnUrl }),
    kept: (customer) =>
      Effect.map(DateTime.now, (now) => [
        {
          _tag: "Kept",
          customerId: customer.id,
          kept: {
            token: Redacted.make(`card_${customer.id}_${DateTime.toEpochMillis(now)}`),
            label: "Mastercard •••• 4444",
            expires: String.slice(0, 7)(DateTime.formatIso(DateTime.add(now, { years: 3 }))),
          },
        },
      ]),
    change: () => Effect.void,
    notified: ({ body }) => told(body, "answer"),
    answer: (dispute, _, submit) => (submit ? told(dispute, "waits") : Effect.succeed([])),
    accept: (dispute) => told(dispute, "lost"),
    evidenceFiles: { types: [".jpeg", ".jpg", ".pdf", ".png"], megabytes: 4 },
    disputesPage: new URL("https://dashboard.stripe.com/disputes"),
    balance: Effect.gen(function* () {
      const payout = { _tag: "On" as const, day: CalendarDate.addDays(yield* today, 2) };
      const balanceOf = (available: number, inTransit: number, currency: "EUR" | "USD") => ({
        available: held(available, currency),
        inTransit: held(inTransit, currency),
        held: held(0, currency),
        total: held(available + inTransit, currency),
        payout,
      });
      return { balances: [balanceOf(184_250, 19_725, "EUR"), balanceOf(41_200, 0, "USD")], movements: [] };
    }),
  };
  return gateway;
});

/** The servers of the demo always work, and have a little more to do at some hours than at others. */
const probe = Probe.of({
  isAnswering: () => Effect.succeed(true),
  knock: () =>
    Effect.map(DateTime.now, (now) => ({
      address: "192.0.2.20",
      took: 38,
      certificate: {
        issuer: "Let’s Encrypt",
        validFrom: DateTime.subtract(now, { days: 30 }),
        validUntil: DateTime.add(now, { days: 60 }),
        fingerprint: Fingerprint.make(Array.join(Array.replicate("4F", 32), ":")),
        problem: null,
      },
      trouble: null,
    })),
  vitals: ({ hostname }) =>
    Effect.map(DateTime.now, (now) => {
      const hour = Math.floor(DateTime.toEpochMillis(now) / 3_600_000);
      return {
        load: (Math.abs(Hash.string(`${hostname}${hour}`)) % 250) / 100,
        startedAt: DateTime.startOf(DateTime.subtract(now, { days: 1 }), "month"),
        storage: { used: 1_000_000 + (Math.abs(Hash.string(hostname)) % 2_500_000), size: 4_000_000 },
      };
    }),
});

/** The authorities of the demo know every number but those that end with two zeros. */
const authority: Authority.Authority = {
  check: ({ text }, asker) =>
    Effect.succeed(
      String.endsWith("00")(text)
        ? Authority.notFound
        : { isValid: true, name: "", address: "", reference: asker === null ? "" : `DEMO-${text}` },
    ),
};

/** A supplier who sends an invoice at the beginning of each month. */
const inbox: Inbox = {
  arrived: (since) =>
    Effect.map(DateTime.now, (now) => {
      const day = CalendarDate.startOfMonth(CalendarDate.fromMidnight(now));
      return DateTime.isLessThan(CalendarDate.midnight(day), since) ? [] : [day];
    }),
  fetched: (reference) =>
    Effect.map(Effect.orDie(Schema.decodeEffect(CalendarDate.CalendarDate)(reference)), (day) => ({
      kind: "invoice",
      number: `NB-${CalendarDate.monthOf(day)}`,
      supplier: { name: "Northbridge Datacenter", taxId: "BE0123456749" },
      issuedOn: day,
      dueOn: CalendarDate.addDays(day, 30),
      total: { amount: Amount.make(480_00), currency: { code: CurrencyCode.make("EUR"), decimals: 2 } },
      arrivedAt: CalendarDate.midnight(day),
      files: [
        {
          name: `NB-${CalendarDate.monthOf(day)}.xml`,
          content: Stream.make(new TextEncoder().encode("<!-- The demo has no real invoice here. -->\n")),
        },
      ],
    })),
};

/** An access point through which every document arrives at once. */
const accessPoint: AccessPoint = {
  trial: Effect.void,
  upload: (ubl) => Effect.succeed(`DEMO-${Hash.string(ubl)}`),
  send: () => Effect.void,
  progress: () => Effect.succeed({ state: "delivered" }),
  inbox,
};

/** Where whoever orders with a stolen card has a mailbox. */
export const suspiciousAt = HostName.make("quickmail.example");

/** A service that looks for fraud, and finds it at one address only. */
const assessor: Assessor = {
  assess: ({ email, number }) =>
    Effect.succeed(
      email !== null && String.endsWith(`@${suspiciousAt}`)(email.address)
        ? {
            score: 87.4,
            reasons: ["The email domain was seen for the first time today", "The billing address does not exist"],
            reference: `DEMO-${number}`,
            isSuspicious: true,
          }
        : {
            score: 1 + (Math.abs(Hash.string(number)) % 60) / 10,
            reasons: [],
            reference: `DEMO-${number}`,
            isSuspicious: false,
          },
    ),
};

/** The plugins that come with wsctl, with the systems below most of them played. */
const bundledPlayed = Loader.playing(
  Effect.succeed(bundled),
  Effect.map(Effect.all({ panel, processor, registry }), (played) => ({
    gateway: {
      ...Record.fromEntries(Array.map(processors, (name) => [name, played.processor])),
      stripe: {
        ...played.processor,
        kinds: (currency) => Effect.succeed(currency === "EUR" ? ["card", "sepa"] : ["card"]),
      },
    },
    authority: { vies: authority, hmrc: authority, brreg: authority, uid: authority },
    panel: played.panel,
    registrar: registrarsOf(play(played.registry)),
    accessPoint: { einvoicebe: accessPoint },
    assessor: { minfraud: assessor, fraudlabspro: assessor },
  })),
);

/** The usual rates of the European Union, as if no state ever changed its own. */
const percentages = {
  AT: 20,
  BE: 21,
  BG: 20,
  CY: 19,
  CZ: 21,
  DE: 19,
  DK: 25,
  EE: 24,
  ES: 21,
  FI: 25.5,
  FR: 20,
  GR: 24,
  HR: 25,
  HU: 27,
  IE: 23,
  IT: 22,
  LT: 21,
  LU: 17,
  LV: 21,
  MT: 18,
  NL: 21,
  PL: 23,
  PT: 23,
  RO: 21,
  SE: 25,
  SI: 22,
  SK: 23,
};
const rates = HashMap.fromIterable(
  Array.map(Record.toEntries(percentages), ([country, percent]) => [
    CountryCode.make(country),
    Rate.make(percent * 1000),
  ]),
);

/** What one euro is worth in the currencies of the sample, as the central bank might publish it on any day. */
const exchangeRates = ExchangeRates.of({
  latest: Effect.map(DateTime.now, (now) => ({
    day: CalendarDate.CalendarDate.make(DateTime.formatIsoDate(now)),
    rates: HashMap.make(
      [CurrencyCode.make("EUR"), 1],
      [CurrencyCode.make("USD"), 1.1],
      [CurrencyCode.make("JPY"), 160],
    ),
  })),
});

/** Nobody writes to the demo. */
const mailboxes = Mailboxes.of({
  open: () =>
    Effect.succeed({
      validity: 1n,
      besides: () => Effect.succeed({ mails: [], isMore: false, gone: [] }),
      read: () => Effect.succeedNone,
      isOpen: Effect.succeed(true),
      remove: () => Effect.void,
    }),
});

const channels = Effect.all({ "alipay-global": Antom.make, "wechat-pay-global": WeChatPay.makeGlobal });

/** The channels of Alipay and WeChat Pay, by the providers that reach them, which customers pay by scanning. */
export class Channels extends Context.Service<Channels, Effect.Success<typeof channels>>()("wsctl/demo/Channels") {
  static readonly layer = Layer.effect(this, channels);
}
export type Channel = keyof Effect.Success<typeof channels>;

/**
 * Pays what a code asks for, as the customer would in the app of the channel,
 * which then tells wsctl through `client`. That wsctl refuses is a mistake of
 * the demo.
 */
export const scan = Effect.fnUntraced(function* (client: HttpClient.HttpClient, channel: Channel, trade: string) {
  const { body, headers, url } = yield* (yield* Channels)[channel].pay(trade);
  yield* HttpClient.filterStatusOk(client).execute(
    HttpClientRequest.post(url).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyText(body, headers["content-type"]),
    ),
  );
}, Effect.orDie);

/** Has somebody question a payment at their bank, of which the processor tells wsctl through `client`. */
export const question = Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  payment: string,
  amount: Money,
  dueBy: DateTime.Utc,
) {
  const reference = `dp_${String.takeRight(8)(payment)}`;
  const [{ questioned }, { url }] = yield* Effect.all([Elsewhere, Site]);
  yield* questioned.set(reference, { payment, amount, dueBy });
  yield* HttpClient.filterStatusOk(client).execute(
    HttpClientRequest.post(addressIn({ url: url.href }, notificationsPath("stripe"))).pipe(
      HttpClientRequest.bodyText(reference),
    ),
  );
}, Effect.orDie);

/** Where the channels are, as the settings of their fakes lead there. */
const hosts: ReadonlyMap<string, Channel> = new Map([
  ["open-sea-global.alipay.com", "alipay-global"],
  ["apihk.mch.weixin.qq.com", "wechat-pay-global"],
] as const);

const bodyOf = ({ body }: HttpClientRequest.HttpClientRequest): string =>
  body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "";

/** Programs and chats, which take everything that they are told. */
const listening = HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, new Response("ok"))));

/** In which countries the networks of the sample are registered, in the form in which the registries list all there are. */
const networks = Array.join(
  [
    "nro|*|ipv4|*|2|summary",
    "apnic|JP|ipv4|203.0.113.0|256|20200101|assigned",
    "ripencc|DE|ipv4|198.51.100.0|256|20200101|assigned",
  ],
  "\n",
);

/**
 * The channels are reached as their plugins reach them, programs and chats
 * take what they are told, the registries have their list, and whatever else
 * is not played here is out of reach.
 */
const http = Layer.effect(
  Http,
  Effect.map(Channels, (played) => {
    const clientOf = (isVerified: boolean, pinned: string | null, shown: string | null = null) =>
      HttpClient.make((request, url) =>
        Option.match(Option.fromNullishOr(hosts.get(url.host)), {
          onNone: () =>
            url.origin === Outgoing.registries
              ? Effect.succeed(HttpClientResponse.fromWeb(request, new Response(networks)))
              : Effect.fail(
                  new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) }),
                ),
          onSome: (channel) => {
            const received: Received = {
              method: request.method,
              url,
              headers: request.headers,
              body: bodyOf(request),
              isVerified,
              isGuarded: false,
              pinned,
              shown,
            };
            return Effect.map(played[channel].answer(received), ({ body, headers = {}, status = 200 }) =>
              HttpClientResponse.fromWeb(request, new Response(body, { status, headers })),
            );
          },
        }),
      );
    return Http.of({
      verifying: clientOf(true, null),
      identified: ({ certificate }) => Effect.succeed(clientOf(true, null, certificate)),
      pinned: (certificate) => clientOf(false, certificate),
      outward: listening,
    });
  }),
);

/** Every system that wsctl knows how to speak to. */
export const layer = Layer.mergeAll(
  Layer.succeed(Mailboxes, mailboxes),
  http,
  Layer.succeed(Reach, Reach.within([])),
  Layer.effect(Registries, Effect.map(registry, registriesOf)),
  Layer.succeed(Probe, probe),
  Layer.succeed(StandardRates, { on: () => Effect.succeed(rates) }),
  Layer.succeed(ExchangeRates, exchangeRates),
).pipe(Layer.provideMerge(Layer.merge(Elsewhere.layer, Channels.layer)));

/**
 * The plugins that come with wsctl, which the program is built on, as they
 * hear of what it does. They share what is remembered and the channels with
 * the systems above, and know where the world is by themselves.
 */
export const plugins = Layer.provide(bundledPlayed, Layer.mergeAll(http, Mailbox.none, Wires.none)).pipe(
  Layer.provideMerge(Layer.merge(Elsewhere.layer, Channels.layer)),
  Layer.provide(Site.layer),
);
