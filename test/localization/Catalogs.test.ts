import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime, Effect, HashSet, Option, pipe, Predicate, Record, Schema, String, Struct } from "effect";

import * as CustomerTexts from "#customer/Texts";
import { Activity, DomainAction, RecordKind, ServiceAction } from "#domain/Activity";
import { CalendarDate } from "#domain/CalendarDate";
import { CampaignStatus } from "#domain/Campaigns";
import { CreditReason } from "#domain/Credit";
import { PostponableTask } from "#domain/DailySchedule";
import { DataRequestKind } from "#domain/DataRequests";
import { DisputeState } from "#domain/Disputes";
import { FindingSide } from "#domain/DomainFindings";
import { Rule } from "#domain/Errors";
import { TakenList } from "#domain/Exports";
import { HoldKind } from "#domain/Hold";
import { Task } from "#domain/Job";
import { type Language, OwnLanguage } from "#domain/Language";
import { Money } from "#domain/Money";
import { PayoutSource } from "#domain/Payouts";
import { DeliveryState } from "#domain/Peppol";
import { SiteTool } from "#domain/SiteTools";
import { StatementRhythm } from "#domain/Statements";
import { FileKind, Scan } from "#domain/StoredFile";
import { Suspension } from "#domain/Suspension";
import { Term } from "#domain/Terms";
import { CountryCode, HostName } from "#domain/Text";
import {
  BillKind,
  CancelKind,
  CancelReason,
  CustomerStatus,
  DocumentKind,
  DomainExtra,
  Guessed,
  PlanState,
  QueueKind,
  NewsChoice,
} from "#domain/Vocabulary";
import { activityText } from "#localization/ActivityText";
import { catalogs } from "#localization/Catalogs";
import { common as french } from "#localization/catalogs/fr/common";
import * as Format from "#localization/Format";
import type { Messages } from "#localization/Messages";
import { categories, pluralOf } from "#localization/Plural";
import * as Words from "#localization/Words";
import * as StaffTexts from "#staff/Texts";

import { brought, messagesIn } from "../support/languages.ts";

const id = "0192f0c1-2b3c-7d4e-8f5a-6b7c8d9e0f1a";
const money = { amount: 123_450, currency: { code: "EUR", decimals: 2 } };

/** What each field may hold. Fields with the same name mean the same. */
const samples: Readonly<Record<string, ReadonlyArray<Schema.Json>>> = {
  account: [{ holder: "Ada Lovelace", ending: "3000" }, "DE02120300000000202051"],
  action: [...ServiceAction.literals, ...DomainAction.literals],
  about: [{ _tag: "Order", id }],
  added: [1, 1200, [{ _tag: "A", host: "www", ttl: 3600, address: "203.0.113.2" }]],
  addon: ["Backups"],
  address: ["info@example.org"],
  affiliate: ["Grace Hopper"],
  amount: [money],
  connection: ["outgoing"],
  cause: CancelReason.literals,
  checks: [["web"], ["web", "mail"]],
  correction: [null, { kind: "credit_note", number: "CN-9" }],
  count: [1, 1200],
  domains: [1, 7],
  former: ["Stripe"],
  prefix: ["SPRING"],
  billable: ["Security check"],
  cost: [null, { before: money, after: { ...money, amount: 200_000 } }],
  backup: ["wsctl-20261221T030000Z"],
  before: [24_000],
  at: ["2026-03-31T16:00:00.000Z"],
  as: ["Grace Hopper"],
  by: ["INV-2049"],
  changes: [
    [
      {
        field: "department",
        from: { _tag: "Name", name: { en: "Desk" } },
        to: { _tag: "Name", name: { en: "Sales" } },
      },
    ],
    [{ field: "dueOn", from: null, to: { _tag: "Day", day: "2026-03-01" } }],
    [
      { field: "price", from: { _tag: "Money", money }, to: { _tag: "Money", money } },
      { field: "notes", from: null, to: null },
    ],
    [{ field: "phone", from: { _tag: "Text", text: "+49 30 901820" }, to: null }],
  ],
  country: ["FI"],
  customers: [1, 1200],
  choice: NewsChoice.literals,
  closesOn: ["2026-03-01"],
  day: ["2026-03-01"],
  deed: [{ _tag: "Name", name: { en: "Insert a disc" } }],
  page: [{ _tag: "Name", name: { en: "Our phones" } }],
  description: ["Moving the mailboxes"],
  device: [
    { browser: "Firefox", system: "Windows" },
    { browser: null, system: "iOS" },
    { browser: null, system: null },
  ],
  document: DocumentKind.literals,
  difference: [
    { _tag: "expiresOn", recorded: "2026-03-01", found: "2027-03-01" },
    { _tag: "status", recorded: "active", found: "transferred_away" },
    { _tag: "nameservers", recorded: [], found: ["ns1.example.net", "ns2.example.net"] },
  ],
  domain: ["xn--bcher-kva.example"],
  due: ["2026-03-01"],
  dueOn: ["2026-03-01", null],
  email: ["ada@example.org"],
  endsAt: ["2026-03-31T18:00:00.000Z", null],
  endsOn: ["2026-03-01"],
  erasesOn: ["2026-04-01", null],
  entries: [1, 1200],
  every: [null, ...StatementRhythm.literals],
  extensions: [1, 340],
  extra: DomainExtra.literals,
  expense: ["Racks in January"],
  file: ["offer.pdf"],
  failures: [0, 1, 7],
  fileKind: FileKind.literals,
  files: [1, 250],
  fingerprint: ["5E:2A:9C:01:7B:D4:33:F8:0E:6C:A1:95:4B:27:C8:D0:13:9F:62:AE:70:B5:0D:48:E9:36:1C:84:F7:5A:2B:C3"],
  fee: [money],
  field: ["Old panel"],
  fields: [["Domain", "Operating system"]],
  from: ["Lena Brandt", { _tag: "Colleague", id, name: "Lena Brandt" }, null],
  gateway: ["Stripe"],
  matter: [{ _tag: "Service", id }],
  methods: [["Visa 4242", "DE89 3000"]],
  mayChange: [true, false],
  matters: [[{ _tag: "Invoice", id }]],
  method: ["Visa •••• 4242", ""],
  group: ["Agencies", null],
  guessed: Guessed.literals,
  hold: HoldKind.literals,
  hook: ["Bookkeeping"],
  program: ["Lexware Office"],
  report: ["Income"],
  reports: ["Income, Aged receivables"],
  into: ["TCK-9"],
  invoice: ["INV-2041"],
  invoices: [["INV-2041", "INV-2042"]],
  ip: ["203.0.113.7"],
  keepDays: [14],
  kind: Array.dedupe([
    ...BillKind.literals,
    ...CancelKind.literals,
    ...DataRequestKind.literals,
    ...PayoutSource.literals,
    ...QueueKind.literals,
    ...TakenList.literals,
  ]),
  isAutomatic: [true, false],
  isGranted: [true, false],
  isRight: [true, false],
  isSubmitted: [true, false],
  label: ["Visa 4242", null],
  labels: [["Called", "Waits for papers"], []],
  language: OwnLanguage.literals,
  languages: [["de"], ["en", "zh-Hant"]],
  limit: [null, money],
  list: ["Move of a website"],
  merged: [["TCK-1", "TCK-2"]],
  madeAt: ["2026-03-01", "2026-03-31T16:00:00.000Z"],
  minutes: [1, 105],
  name: ["Example"],
  since: ["2026-01-01"],
  names: [["example.com", "backup"], 1, 75],
  needs: [["billing", "customers.change"]],
  network: ["203.0.113.0/24"],
  note: ["Goodwill"],
  notices: [[], ["new_browser", "wrong_tries"]],
  of: ["Services", "Domains"],
  other: ["TCK-7"],
  // That of an invoice, and that of a version.
  number: ["CN-9", 3],
  on: [true, false],
  order: ["ORD-17"],
  owner: ["Grace Hopper"],
  parts: [
    ["billing", "mails"],
    ["company", "language"],
  ],
  payer: [null, "Charles Babbage"],
  payment: ["pi_1"],
  permissions: [["billing", "orders"]],
  pricesFollowed: [true, false],
  project: ["Website relaunch"],
  projectTask: ["Design"],
  purpose: ["Invoice"],
  quantity: [3],
  quote: ["QUO-3"],
  rate: [25_500],
  reason: ["insufficient funds"],
  recipient: [null, "ann@example.com"],
  record: RecordKind.literals,
  reference: ["ch_9"],
  refund: ["re_5"],
  registrar: ["Namecheap"],
  removed: [[], [{ _tag: "CNAME", host: "www", ttl: 3600, target: "example.org" }]],
  role: ["Support"],
  rule: ["Left alone"],
  rules: [1, 31],
  secret: ["API key"],
  secrets: [1, 250],
  sender: ["bo@example.net"],
  server: ["One"],
  sessions: [1, 3],
  service: ["example.org"],
  side: FindingSide.literals,
  signUp: [
    { way: { _tag: "Service", name: "Example ID" }, from: "example.org" },
    { way: { _tag: "Passkey" }, from: null },
  ],
  shared: [true, false],
  size: [52_428_800],
  source: ["old-system"],
  span: [{ from: "2026-01-01", until: "2026-03-31" }],
  status: [...CustomerStatus.literals, ...CampaignStatus.literals],
  sticky: [true, false],
  store: [null, "Copies"],
  scan: [{ _tag: "TooLarge" }, { _tag: "Found", what: null }, { _tag: "Found", what: "Win.Example-1" }],
  step: ["Order both"],
  // Some states are of several kinds, and each is given once.
  state: Array.dedupe([
    ...PlanState.literals,
    ...DisputeState.literals,
    ...DeliveryState.literals,
    "accepted",
    "refused",
  ]),
  subject: ["Maintenance"],
  supplier: ["Rack & Power Ltd"],
  system: ["National register"],
  task: Array.dedupe([...Task.literals, ...PostponableTask.literals]),
  tasks: [null, ["remind"], ["invoice", "charge"]],
  taxNumber: ["DE136695976"],
  term: Term.literals,
  share: [10_000],
  startsAt: ["2026-03-31T16:00:00.000Z"],
  startsOn: ["2026-03-31"],
  text: ["Store"],
  ticket: ["TCK-8"],
  tickets: [["TCK-8"], ["TCK-8", "TCK-9"]],
  to: ["Aoi Tanaka", "books@example.org", { _tag: "Colleague", id, name: "Aoi Tanaka" }],
  title: ["Contract 2026"],
  score: [72],
  isAgreed: [true, false],
  isHeld: [true, false],
  isTaxed: [true, false],
  isOpen: [true, false],
  isSealed: [true, false],
  todo: ["store.example"],
  left: [{ work: "renew", domain: "store.example" }],
  tool: SiteTool.literals,
  total: [money],
  until: ["2026-03-31", null],
  signals: [[{ signal: "card_country", points: 100 }]],
  ways: [[], ["password", "totp"]],
  where: ["sftp://backups@backup.example:22/wsctl"],
  month: ["2026-11-01"],
  words: [null, "One mail a month"],
  work: ["register"],
};

const valuesOf = (field: string): ReadonlyArray<Schema.Json> =>
  String.endsWith("Id")(field) ? [id] : Option.getOrElse(Record.get(samples, field), () => []);

/** Every entry that the samples make for a case. */
const entriesOf = (tag: string, fields: ReadonlyArray<string>): ReadonlyArray<Readonly<Record<string, Schema.Json>>> =>
  Array.reduce(
    Array.filter(fields, (field) => field !== "_tag"),
    [{ _tag: tag }] as ReadonlyArray<Readonly<Record<string, Schema.Json>>>,
    (entries, field) =>
      Array.flatMap(entries, (entry) => Array.map(valuesOf(field), (value) => ({ ...entry, [field]: value }))),
  );

const entries = <S extends Schema.Top & { readonly DecodingServices: never }>(
  union: S & { readonly cases: Readonly<Record<string, { readonly fields: object }>> },
): ReadonlyArray<S["Type"]> =>
  pipe(
    Record.toEntries(union.cases),
    Array.flatMap(([tag, { fields }]) => {
      // As the database keeps them.
      const read = Schema.decodeUnknownOption(Schema.toCodecJson(union));
      const decoded = Array.map(entriesOf(tag, Struct.keys(fields)), (entry) => read(entry));
      assert.isNotEmpty(Array.getSomes(decoded), `${tag} has no sample`);
      return Array.getSomes(decoded);
    }),
  );

/** Fields that a text says in words of its own, or that only refer to a record. */
const inWords = HashSet.make(
  "_tag",
  "action",
  "cause",
  "checks",
  "isHeld",
  "side",
  "choice",
  "connection",
  "day",
  "document",
  "every",
  "extra",
  "fileKind",
  "guessed",
  "hold",
  "kind",
  "language",
  "languages",
  "needs",
  "notices",
  "of",
  "parts",
  "permissions",
  "purpose",
  "record",
  "state",
  "status",
  "task",
  "tasks",
  "term",
  "tool",
  "ways",
  "work",
);

const isFound = Schema.is(Scan.cases.Found);
const whatIn = ({ what }: typeof Scan.cases.Found.Type) => Array.fromNullishOr(what);

/** What a reader must find of an entry in its text. */
const factsOf = (entry: object, format: Format.Format): ReadonlyArray<string> =>
  pipe(
    Record.toEntries({ ...entry }),
    Array.filter(([field]) => !(HashSet.has(inWords, field) || String.endsWith("Id")(field))),
    Array.flatMap(([field, value]) =>
      Schema.is(Money)(value)
        ? [format.money(value)]
        : field === "domain" && Schema.is(HostName)(value)
          ? [format.host(value)]
          : field === "country" && Schema.is(CountryCode)(value)
            ? [format.country(value)]
            : Schema.is(CalendarDate)(value)
              ? [field === "month" ? format.month(value) : format.day(value)]
              : isFound(value)
                ? whatIn(value)
                : Predicate.isString(value)
                  ? [value]
                  : Schema.is(Schema.Array(Schema.String))(value)
                    ? value
                    : [],
    ),
  );

const wordsIn = (language: Language, messages: Messages) =>
  Words.make(
    { language, region: null, timeZone: null },
    { language: "en", timeZone: DateTime.zoneMakeOffset(0) },
    messages,
  );

/** Names as people write them in Japan and China, one with a space of its own and one that ends with a sign. */
const names = ["山田 太郎", "例え（東京）", "サーバー"];

/** Stands for a text, for a number, and for something that is found by its key. */
const standFor = (text: string) => ({ text, value: 2, toString: () => text });

/** Everything that the texts of a catalog say when nothing but a name is told to them. */
const saidOf = (name: string, texts: unknown): ReadonlyArray<string> => {
  if (Predicate.isString(texts)) return [texts];
  if (Predicate.isFunction(texts)) {
    const told = Array.makeBy(Math.max(1, texts.length), () => standFor(name));
    // Texts about records and with a format have a test of their own, as they want more than a name.
    return Option.match(Option.liftThrowable((): unknown => Reflect.apply(texts, undefined, told))(), {
      onNone: () => [],
      onSome: (said) => saidOf(name, said),
    });
  }
  return Predicate.isObject(texts) ? Array.flatMap(Record.values({ ...texts }), (one) => saidOf(name, one)) : [];
};

/** A letter of these languages, and either that or a sign. */
const letters = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー";
const letter = `[${letters}]`;
const own = `[${letters}、。「」（）：]`;

/** How much room a name takes, in letters. One of East Asia is as wide as two others. */
const widthOf = (name: string) => String.replaceAll(/[\u3000-\u9FFF]/gu, "  ")(name).length;

describe("Catalogs", () => {
  it("have the plural forms that CLDR knows", () => {
    for (const language of OwnLanguage.literals) {
      const { pluralCategories } = new Intl.PluralRules(language).resolvedOptions();
      assert.sameMembers([...categories[language]], pluralCategories, language);
    }
  });

  it("count in French by what is done, and not by all that there is", () => {
    const { progress } = french.project;
    const three = { value: 3, text: "3" };
    assert.deepStrictEqual(
      Array.map([0, 1, 2], (value) => progress({ value, text: `${value}` }, three)),
      ["0 tâche terminée sur 3", "1 tâche terminée sur 3", "2 tâches terminées sur 3"],
    );
  });

  it("say in Brazilian Portuguese that there are none as they do of several", () => {
    const files = pluralOf("pt-BR");
    assert.deepStrictEqual(
      Array.map([0, 1, 2], (value) =>
        files(
          { value, text: `${value}` },
          { one: `${value} arquivo`, many: `${value} de arquivos`, other: `${value} arquivos` },
        ),
      ),
      ["0 arquivos", "1 arquivo", "2 arquivos"],
    );
  });

  it("shorten in French what stands before a name with a vowel", () => {
    const { change } = catalogs.fr.invoice;
    assert.deepStrictEqual(
      Array.map(["Ada", "Émile", "Yves", "Yann", "Lena", "1&1"], (name) => change(name, "B")),
      [
        "Passage d’Ada à B",
        "Passage d’Émile à B",
        "Passage d’Yves à B",
        "Passage de Yann à B",
        "Passage de Lena à B",
        "Passage de 1&1 à B",
      ],
    );
  });

  it("have one word in front of a single thing and another in front of several", () => {
    const { document, event, invoice } = catalogs.de;
    const [one, three] = [
      { value: 1, text: "1" },
      { value: 3, text: "3" },
    ];
    assert.deepStrictEqual([document.invoices(one), document.invoices(three)], ["Rechnung", "Rechnungen"]);
    assert.deepStrictEqual([event.products(one), event.products(three)], ["Produkt", "Produkte"]);
    assert.strictEqual(document.files("a.pdf", one), "Anhang: a.pdf");
    assert.strictEqual(invoice.payment("INV-1", "Aoi", one), "Rechnung INV-1 – Aoi");
    assert.strictEqual(invoice.payment("INV-1, INV-2", "Aoi", three), "Rechnungen INV-1, INV-2 – Aoi");
  });

  it("leave no refusal in English", () => {
    for (const [language, { rule: said }] of messagesIn) {
      if (language === "en") continue;
      const left = Array.filter(Rule.literals, (rule) => said[rule] === catalogs.en.rule[rule]);
      assert.deepStrictEqual(left, [], language);
    }
  });

  it("say in whole and polite sentences of Japanese why something is refused", () => {
    const { rule } = catalogs.ja;
    const short = Array.filter(Rule.literals, (name) => !/(?:です|ます|ません|ました|でした)$/u.test(rule[name]));
    assert.deepStrictEqual(
      Array.map(short, (name) => rule[name]),
      [],
    );
  });

  it.effect("name the way to a page as the menu for staff and the page itself do", () =>
    Effect.gen(function* () {
      const astray = yield* Effect.forEach(OwnLanguage.literals, (language) =>
        Effect.map(Effect.promise(StaffTexts.load[language]), ({ texts }) => {
          const { rule, settings } = catalogs[language];
          const places = [
            ...Record.values(settings.section),
            ...Array.filter(Record.values(texts.titles), Predicate.isString),
          ];
          const ways = Array.flatMap(Record.values(texts.frame.areas), (area) =>
            Array.map(places, (place) => `${area} → ${place}`),
          );
          const said = [
            ...Record.values(rule),
            ...Array.flatMap(Record.values(settings.setting), (one) => ("help" in one ? [one.help] : [])),
          ];
          return Array.filter(
            said,
            (text) => String.includes("→")(text) && !Array.some(ways, (way) => String.includes(way)(text)),
          );
        }),
      );
      assert.deepStrictEqual(Array.flatten(astray), []);
    }),
  );

  it.effect("name the areas for customers in what the navigation of a phone has room for", () =>
    Effect.gen(function* () {
      const ofWsctl = yield* Effect.forEach(OwnLanguage.literals, (language) =>
        Effect.promise(CustomerTexts.load[language]),
      );
      const all = [...ofWsctl, ...Array.map(brought, ([, { customer }]) => customer)];
      const tooLong = Array.flatMap(all, ({ texts }) =>
        Array.filter(Record.values(texts.frame.areas), (name) => widthOf(name) > 12),
      );
      assert.deepStrictEqual(tooLong, []);
    }),
  );

  it.effect("put a space between a name and the words around it only where somebody would write one", () =>
    Effect.gen(function* () {
      const apart = yield* Effect.forEach(["ja", "zh-Hans", "zh-Hant"] as const, (language) =>
        Effect.gen(function* () {
          const customer = yield* Effect.promise(CustomerTexts.load[language]);
          const staff = yield* Effect.promise(StaffTexts.load[language]);
          const all = { customer, staff, mails: catalogs[language] };
          const close = new RegExp(`${letter}Ada|Ada${letter}`, "u");
          assert.deepStrictEqual(
            Array.filter(saidOf("Ada", all), (text) => close.test(text)),
            [],
          );
          return Array.flatMap(names, (name) => {
            const said = saidOf(name, all);
            assert.isAbove(Array.filter(said, String.includes(name)).length, 800, language);
            const at = RegExp.escape(name);
            return Array.filter(said, (text) => new RegExp(`${own} ${at}|${at} ${own}`, "u").test(text));
          });
        }),
      );
      assert.deepStrictEqual(Array.dedupe(Array.flatten(apart)), []);
      const { texts } = yield* Effect.promise(CustomerTexts.load["zh-Hans"]);
      assert.strictEqual(texts.store.untaxed("消费税"), "另加消费税");
      assert.strictEqual(texts.store.untaxed("20% VAT"), "另加 20% VAT");
      assert.strictEqual(
        texts.account.owner.offered("山田 太郎", "2026年12月29日"),
        "等待山田 太郎接受，期限 2026年12月29日",
      );
    }),
  );

  it("put none there either in what the log and a statement tell", () => {
    const said = Array.flatMap(["ja", "zh-Hans", "zh-Hant"] as const, (language) => {
      const spoken = wordsIn(language, catalogs[language]);
      const words = { ...spoken, naming: { modules: {}, translate: spoken.translate } };
      return [
        activityText(words, { _tag: "PermissionsDeclined", name: "東京" }),
        activityText(words, { _tag: "UnenteredHidden", names: ["東京"] }),
      ];
    });
    for (const text of said) assert.notMatch(text, new RegExp(`${own} 東京|東京 ${own}`, "u"));
  });

  it("tell every fact of an entry, and each kind of entry differently", () => {
    for (const [language, messages] of messagesIn) {
      const format = Format.make({ language, region: null, timeZone: DateTime.zoneMakeOffset(0) });
      const { find, translate } = wordsIn(language, messages);
      const words = { find, format, messages, naming: { modules: {}, translate } };
      const credit = messages.credit(format);
      const lists = [
        Array.map(entries(Activity), (entry) => ({ entry, text: activityText(words, entry) })),
        Array.map(entries(CreditReason), (entry) => ({ entry, text: CreditReason.match(entry, credit) })),
        Array.map(entries(Suspension), (entry) => ({
          entry,
          text: Suspension.match(entry, messages.suspension),
        })),
      ];
      for (const told of lists) {
        for (const { entry, text } of told) {
          for (const fact of factsOf(entry, format)) assert.include(text, fact, `${language} ${entry._tag}`);
        }
        const texts = Array.map(told, Struct.get("text"));
        assert.deepStrictEqual(texts, Array.dedupe(texts), language);
        // Of what a second colon belongs to, a reader has to guess.
        assert.deepStrictEqual(
          Array.filter(texts, (text) => String.split(text, /: |：/u).length > 2),
          [],
        );
      }
    }
  });
});
