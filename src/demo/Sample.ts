/**
 * Fills a fresh installation through its API, as people would, so that there
 * is something to see on every page. What it writes into the database by
 * itself is only that people have confirmed their addresses.
 */
import { Array, Cause, DateTime, Effect, Option, Record, Redacted, Schema, Struct } from "effect";
import { SqlClient } from "effect/sql";

import { ContactDetails, GroupInput, type Introduction, Invitation, Registration } from "#domain/Accounts";
import { SelfBillingChoice } from "#domain/Affiliates";
import * as Amount from "#domain/Amount";
import { ApplicationInput } from "#domain/Applications";
import { ArticleTextInput } from "#domain/ArticleTexts";
import { noAction, noTelling, TicketPlanInput } from "#domain/Automation";
import { BillableInput } from "#domain/Billables";
import { BlockInput, TrustedNetworkInput } from "#domain/Blocks";
import { BundleInput } from "#domain/Bundles";
import { CalendarEventInput } from "#domain/Calendar";
import * as CalendarDate from "#domain/CalendarDate";
import { CampaignInput } from "#domain/Campaigns";
import { ClockTime } from "#domain/ClockTime";
import { Composition } from "#domain/Composing";
import { anyCustomer, anyService } from "#domain/Conditions";
import { AnnouncementInput, ArticleCounts, ArticleInput, CategoryInput } from "#domain/Content";
import { CreditNoteInput } from "#domain/Corrections";
import { AccountRequest } from "#domain/Credentials";
import { CreditChange } from "#domain/Credit";
import { CurrencyInput } from "#domain/Currencies";
import { NoteInput } from "#domain/CustomerNotes";
import { NewField } from "#domain/CustomFields";
import { DispatchInput } from "#domain/Dispatches";
import { NewDownload, NewVersion, pathOf } from "#domain/Downloads";
import { ExpenseInput } from "#domain/Expenses";
import { ExportInput } from "#domain/Exports";
import { ExtensionCategoryInput, ExtensionInput, type NameLetters } from "#domain/Extensions";
import { TicketBill } from "#domain/Fees";
import { besideFiles } from "#domain/Files";
import { FollowUpInput } from "#domain/FollowUps";
import { NewHook, unconditional } from "#domain/Hooks";
import type { DepartmentId, ProductId, TicketId } from "#domain/Ids";
import { IpRangeInput } from "#domain/IpRanges";
import { CustomerKeyInput } from "#domain/Keys";
import { Language } from "#domain/Language";
import { MailAccountInput } from "#domain/MailAccounts";
import { mailSettings } from "#domain/Markdown";
import { usualSender } from "#domain/Message";
import { UsagePrices } from "#domain/Metering";
import { AccountInput } from "#domain/Modules";
import { NetworkIssueInput } from "#domain/NetworkIssues";
import { StaffNoteInput } from "#domain/Notes";
import { OptionGroupInput } from "#domain/Options";
import { Placement } from "#domain/Orders";
import { PageTexts, type PageUse } from "#domain/OwnPages";
import { StaffPaymentLinkInput } from "#domain/PaymentLinks";
import { PayoutWish } from "#domain/Payouts";
import { markOf, PictureInput } from "#domain/Pictures";
import { PriceChangeTerms } from "#domain/PriceChanges";
import { ProductGroupInput } from "#domain/ProductGroups";
import { ProductChange, ProductInput, ProductStart } from "#domain/Products";
import { ProjectInput, ProjectMessageInput, TaskListInput, TimeInput } from "#domain/Projects";
import { PromotionInput } from "#domain/Promotions";
import { QuoteInput } from "#domain/Quotes";
import { noTargets, ReplyTimesInput } from "#domain/ReplyTimes";
import { noSearchTexts } from "#domain/SearchTexts";
import { ServerInput } from "#domain/Servers";
import { SettingsChange } from "#domain/Settings";
import { GuardedPublication, Publication, RulesChange } from "#domain/SettingsVersions";
import { addressIn } from "#domain/Site";
import { ApiKeyInput, Invitations } from "#domain/Staff";
import {
  CannedReplyInput,
  CopiesInput,
  DepartmentInput,
  MailFilterInput,
  OpinionInput,
  ReplyInput,
  StaffReplyInput,
  TicketEdit,
  TicketForGuestInput,
  TicketInput,
  type TicketNumber,
  ticketTag,
} from "#domain/Support";
import { TaxReturnInput } from "#domain/TaxReturns";
import { TaxRuleInput } from "#domain/TaxRules";
import { OwnTemplateInput } from "#domain/Templates";
import { Slug } from "#domain/Text";
import { TicketRuleInput } from "#domain/TicketRules";
import { TodoInput } from "#domain/Todos";
import { TrackingLinkInput } from "#domain/TrackingLinks";
import type { InEach } from "#domain/Translated";
import { type ExtensionLabel, NewsPlace } from "#domain/Vocabulary";

import * as Bank from "./Bank.ts";
import { type Browser, given, open, password, signIn } from "./Browser.ts";
import * as Company from "./Company.ts";
import * as Drawings from "./Drawings.ts";

export const staffEmail = "ada@example.com";
export const colleagueEmail = "grace@example.com";
export const lena = "lena@example.com";
export const hanako = "hanako@example.com";
export const joao = "joao@example.com";
/** Has no account, but a quote. */
export const samir = "samir@example.com";

const message =
  (files: ReadonlyArray<File>) =>
  (input: string): FormData => {
    const form = new FormData();
    form.append("input", input);
    for (const file of files) form.append("files", file);
    return form;
  };
export const written = <A, I>(schema: Schema.Codec<A, I>, value: I, files: ReadonlyArray<File> = []) =>
  given(schema, value).pipe(
    Effect.flatMap(Schema.encodeEffect(besideFiles(schema))),
    Effect.orDie,
    Effect.map(message(files)),
  );

/** What the custom fields of the sample have in common. */
const field = {
  description: {},
  staffOnly: false,
  required: false,
  asked: true,
  onInvoice: false,
  origin: false,
  enabled: true,
};

/** Where people write to by mail. */
const helpAddress = "support@example.com";

/** A mail for the desk, as mail servers hand it over. The sample has no request for it, so others have to take it in. */
const letter = (from: string, subject: string, text: string): string =>
  Array.join(
    [
      "Authentication-Results: mail.example.com; spf=pass; dkim=pass; dmarc=pass",
      `From: ${from}`,
      `To: ${helpAddress}`,
      `Subject: ${subject}`,
      "Content-OwnLanguage: en",
      "",
      text,
    ],
    "\r\n",
  );

const lettersAbout = (ticket: TicketNumber): ReadonlyArray<string> => [
  letter("Thandiwe Nkosi <thandiwe@example.com>", "Moving my site", "Can you move my site from my old provider?"),
  // Jonas got the mail from Lena, and has no part in the ticket.
  letter(
    "Jonas Schmidt <jonas@example.net>",
    `AW: ${ticketTag(ticket)} Umlaute im Domainnamen`,
    "Und toechter.at bitte!",
  ),
];

/** A mail that nobody wants, for which there is a filter. */
export const unwanted = letter("Best prices <offers@example.org>", "[SPAM] More visitors for your site", "Only today!");

/** What a product has of a trait of its section: that it has it, or how much. */
const has = {};
const gigabytes = (count: number) => ({ en: `${count} GB`, fr: `${count} Go` });
const number = (count: number) => ({ en: `${count}` });

const inEuros = (monthly: number, setupFee = 0) =>
  Array.flatMap(
    [
      ["EUR", 1],
      ["USD", 1.1],
      ["JPY", 1.6],
    ] as const,
    ([currency, rate]) =>
      [
        { currency, cycle: "monthly", price: Math.round(monthly * rate), setupFee: Math.round(setupFee * rate) },
        { currency, cycle: "annually", price: Math.round(monthly * rate * 10), setupFee: 0 },
      ] as const,
  );

const profile = { reading: "", company: "", phone: null, taxId: "", timeZone: null, marketing: "all" } as const;
export const people = [
  {
    ...profile,
    name: "Lena Schmidt",
    company: "Schmidt & Töchter GmbH",
    phone: "+49 30 901820",
    email: lena,
    language: "de",
    currency: "EUR",
    answers: { origin: Redacted.make("recommendation"), cost_center: Redacted.make("MKT-7") },
    address: {
      country: "DE",
      area: "",
      locality: "Berlin",
      district: "",
      postcode: "10115",
      sortingCode: "",
      lines: ["Invalidenstraße 117"],
    },
  },
  {
    ...profile,
    name: "山田花子",
    reading: "ヤマダハナコ",
    email: hanako,
    language: "ja",
    currency: "JPY",
    answers: { origin: Redacted.make("search") },
    address: {
      country: "JP",
      area: "13",
      locality: "",
      district: "",
      postcode: "150-0001",
      sortingCode: "",
      lines: ["渋谷区神宮前1-2-3"],
    },
  },
  {
    ...profile,
    name: "João Souza",
    email: joao,
    language: "pt-BR",
    currency: "USD",
    answers: { origin: Redacted.make("event") },
    address: {
      country: "BR",
      area: "SP",
      locality: "São Paulo",
      district: "Bela Vista",
      postcode: "01310-100",
      sortingCode: "",
      lines: ["Avenida Paulista, 1000"],
    },
  },
] as const satisfies ReadonlyArray<typeof Introduction.Encoded>;

const catalogue = Effect.fn("Sample.catalogue")(function* ({ staff }: Browser) {
  const { catalog, connections, mailTemplates, reports, setup } = staff;
  yield* setup.addCurrency({ payload: yield* given(CurrencyInput, { code: "USD", decimals: 2, rate: 1.1 }) });
  yield* setup.addCurrency({ payload: yield* given(CurrencyInput, { code: "JPY", decimals: 0, rate: 160 }) });
  yield* setup.saveSettings({
    payload: yield* given(Publication, {
      note: "Company, taxes and projects",
      shareOn: ["facebook", "linkedin", "line"],
      companyEmail: "hello@example.com",
      // The example of the tax office, which no company has, as its check digit is wrong.
      companyRegistration: "1234567890123",
      companyTaxId: "T1234567890123",
      companyAddress: {
        country: "JP",
        area: "13",
        locality: "千代田区",
        district: "",
        postcode: "100-0005",
        sortingCode: "",
        lines: ["丸の内1-1-1"],
      },
      companyAddressAbroad: {
        country: "JP",
        area: "13",
        locality: "Chiyoda-ku",
        district: "",
        postcode: "100-0005",
        sortingCode: "",
        lines: ["1-1-1 Marunouchi"],
      },
      withdrawals: [
        { countries: ["EU"], days: 14, text: {} },
        { countries: ["BR"], days: 7, text: {} },
      ],
      affiliates: true,
      affiliatesGift: 1000,
      affiliatesBilled: true,
      commissionToBank: true,
      creditPaidOut: true,
      creditMinimum: 1000,
      creditLimit: 25_000,
      creditSteps: [2000, 5000, 10_000],
      renewAhead: true,
      customerActions: ["start", "shutdown", "reboot", "reinstall"],
      taxes: true,
      nameservers: ["ns1.example.net", "ns2.example.net"],
      projects: true,
      hourlyRate: 9000,
      projectsShown: ["tasks", "time", "files", "messages"],
      askForCountries: true,
    }),
  });
  yield* setup.saveSettings({
    payload: yield* given(Publication, { note: "Larger files in tickets", attachmentMegabytes: 20 }),
  });
  yield* setup.saveSettings({
    payload: yield* given(Publication, {
      note: "Accounts for the books",
      bookAccounts: {
        receivable: "1130",
        debtors: "10000",
        credit: "2150",
        revenue: [
          { rate: 10_000, account: "4110" },
          { rate: 19_000, country: "DE", account: "4120" },
        ],
        untaxed: "4190",
        reverseCharge: "4180",
        tax: "2170",
        money: { banktransfer: "1110", stripe: "1120" },
        elsewhere: "1100",
        noted: "2190",
        fees: "6250",
        grants: "6290",
        commission: "6270",
        commissionAbroad: "6275",
        expenses: "6200",
        inputTax: "1410",
      },
      datev: { consultant: 29_098, client: 55_003, yearBegins: 4, documents: true },
    }),
  });
  yield* setup.saveSafeguards({
    payload: yield* given(GuardedPublication, { note: "Customers have programs, too", customerKeys: true }),
  });
  yield* setup.draftSettings({ payload: yield* given(SettingsChange, { suspendAfter: 14, terminateAfter: 60 }) });
  yield* setup.draftSafeguards({ payload: yield* given(RulesChange, { passwordLength: 14 }) });
  yield* Effect.forEach(
    [
      {
        country: "JP",
        rate: 10_000,
        name: {
          en: "Consumption tax",
          ja: "消費税",
          de: "Konsumsteuer",
          fr: "Taxe sur la consommation",
          "pt-BR": "Imposto sobre o consumo",
          "zh-Hans": "消费税",
          "zh-Hant": "消費稅",
        },
      },
      {
        country: "DE",
        rate: 19_000,
        name: {
          en: "VAT",
          de: "USt.",
          fr: "TVA",
          "pt-BR": "IVA",
          ja: "付加価値税",
          "zh-Hans": "增值税",
          "zh-Hant": "增值稅",
        },
      },
    ],
    ({ rate, ...rule }) =>
      Effect.flatMap(
        given(TaxRuleInput, { level: 1, area: null, taxClassId: null, source: { _tag: "Fixed", rate }, ...rule }),
        (payload) => setup.addTaxRule({ payload }),
      ),
  );
  const startsOn = yield* Company.today;
  yield* Effect.forEach(
    [
      { name: "Consumption tax", scope: { _tag: "Within", countries: ["JP"] }, dueMonths: 2 },
      { name: "One-stop shop", scope: { _tag: "Within", countries: ["DE"] }, dueMonths: 1 },
    ] as const,
    (each) =>
      Effect.flatMap(
        given(TaxReturnInput, { every: "quarter", startsOn, endsOn: null, dueDay: 31, ...each }),
        (payload) => reports.addTaxReturn({ payload }),
      ),
  );
  yield* setup.addBlock({
    payload: yield* given(BlockInput, {
      subject: { _tag: "Network", at: "198.51.100.0/24", areas: ["everything"] },
      reason: "Orders with stolen cards, all from here",
      until: null,
    }),
  });
  yield* setup.addBlock({
    payload: yield* given(BlockInput, {
      subject: { _tag: "MailDomain", at: "throwaway.example" },
      reason: "Addresses that last ten minutes",
      until: null,
    }),
  });
  yield* setup.addTrustedNetwork({
    payload: yield* given(TrustedNetworkInput, { network: "203.0.113.0/28", name: "Office" }),
  });
  yield* connections.saveAccount({
    params: { kind: "gateway", name: "banktransfer" },
    payload: yield* given(AccountInput, {
      enabled: true,
      settings: {
        holder: "Aoi Hosting",
        account: "DE02 1203 0000 0000 2020 51",
        bank: "",
        bic: "",
        instructions: {},
      },
    }),
  });
  yield* staff.planning.addTodo({
    payload: yield* given(TodoInput, {
      title: "Renew the contract with the data centre",
      text: "The prices for power go up in spring.",
      dueOn: null,
      assigneeId: null,
      about: null,
      steps: [],
    }),
  });
  const meetsOn = yield* Company.today;
  yield* staff.planning.addTodo({
    payload: yield* given(TodoInput, {
      title: "Order two disks for the storage server",
      text: "",
      dueOn: meetsOn,
      assigneeId: null,
      about: null,
      steps: [
        { title: "Ask the supplier for a price", assigneeId: null },
        { title: "Order both", assigneeId: null },
        { title: "Find a time with the data centre", assigneeId: null },
      ],
    }),
  });
  yield* staff.planning.addEvent({
    payload: yield* given(CalendarEventInput, {
      title: "Team meeting",
      text: "What went wrong, and what comes next week.",
      startsOn: meetsOn,
      endsOn: meetsOn,
      startsAt: "10:00",
      endsAt: "10:45",
      repeats: "weekly",
      until: null,
      serverId: null,
      publish: null,
    }),
  });
  yield* staff.planning.addNote({
    payload: yield* given(StaffNoteInput, {
      title: "Holidays",
      text: `Only one of us is there. Whatever can wait is looked at after them.

| Who | When |
| --- | --- |
| Ada | mornings |
| Grace | afternoons |

- [x] Automatic reply for the holidays
- [ ] Access to the panels for Grace
- [ ] Ask the data centre who is there`,
      reader: { _tag: "Everyone" },
      readersChange: true,
      pinned: true,
      about: null,
      days: { startsOn: CalendarDate.addDays(meetsOn, 3), endsOn: CalendarDate.addDays(meetsOn, 5) },
    }),
  });
  yield* Effect.forEach(
    [
      {
        name: "Orders and tickets",
        enabled: true,
        events: ["OrderPlaced", "TicketOpened"],
        destination: { _tag: "Mail", to: ["office@example.com"] },
      },
      {
        name: "Bookkeeping",
        // Its address is only an example, which nobody shall be asked for.
        enabled: false,
        events: ["InvoiceIssued", "InvoicePaid", "PaymentRefunded"],
        destination: { _tag: "Program", url: "https://books.example/wsctl" },
      },
    ] as const,
    (hook) =>
      Effect.flatMap(
        given(NewHook, { conditions: unconditional, withContact: false, language: "en", ...hook }),
        (payload) => staff.hooks.add({ payload }),
      ),
  );
  // It is still tried on a computer of the office, so nobody is asked whether it is there.
  yield* staff.applications.add({
    payload: yield* given(ApplicationInput, {
      name: "Community",
      address: "https://community.example/",
      returnAddresses: ["http://localhost:4000/session/callback"],
      signOutAddresses: ["http://localhost:4000/"],
      noticeAddress: null,
      keepsSecret: true,
      groups: [],
    }),
  });
  // With it, the website says what everything costs.
  yield* staff.staffSignIn.addKey({
    payload: yield* given(ApiKeyInput, {
      description: "Prices on the website",
      permissions: ["catalog"],
      networks: ["203.0.113.20"],
      days: 365,
    }),
  });
  // Hosting is on the one, and machines run on the other.
  const place = {
    port: null,
    verified: true,
    disabled: false,
    location: "Tokyo",
    secret: Redacted.make("not a token"),
  } as const;
  yield* setup.addServer({
    payload: yield* given(ServerInput, {
      ...place,
      name: "Tokyo 1",
      hostname: "tokyo1.example.net",
      ip: "203.0.113.10",
      username: "root",
      nameservers: ["ns1.example.net", "ns2.example.net"],
      maxAccounts: 200,
      maxStorage: 90,
      groupName: "shared",
      monthlyCost: 12_000,
      publicName: "Tokyo 1",
      checks: ["web", "mail", "ftp"],
      statusUrl: "https://tokyo1.example.net/status.json",
      module: "cpanel",
    }),
  });
  yield* setup.addServer({
    payload: yield* given(ServerInput, {
      ...place,
      name: "Osaka 1",
      hostname: "osaka1.example.net",
      ip: "203.0.113.11",
      username: "root@pam!billing",
      nameservers: [],
      maxAccounts: 80,
      maxStorage: null,
      groupName: "vps",
      monthlyCost: 9000,
      publicName: "Osaka 1",
      checks: ["web"],
      statusUrl: null,
      module: "proxmox",
    }),
  });
  const servers = yield* setup.servers();
  const osaka = Array.map(
    Array.filter(servers, ({ module }) => module === "proxmox"),
    ({ id }) => id,
  );
  yield* setup.addIpRange({
    payload: yield* given(IpRangeInput, {
      name: "Osaka 1, IPv4",
      network: "198.51.100.0/24",
      gateway: "198.51.100.1",
      first: null,
      last: null,
      kept: ["198.51.100.2", "198.51.100.3"],
      servers: osaka,
    }),
  });
  yield* setup.addIpRange({
    payload: yield* given(IpRangeInput, {
      name: "Osaka 1, IPv6",
      network: "2001:db8:64::/64",
      gateway: "fe80::1",
      first: "2001:db8:64::10",
      last: null,
      kept: [],
      servers: osaka,
    }),
  });
  // It waits until somebody signs in at Google, which nobody does here.
  yield* setup.addMailAccount({
    payload: yield* given(MailAccountInput, {
      address: "hello@example.com",
      service: { _tag: "Google", clientId: "aoi-hosting.apps.googleusercontent.com" },
      departmentId: null,
      sends: false,
      secretEndsOn: null,
      readEvery: 2,
      dkimSelector: null,
      secret: Redacted.make("not a secret"),
    }),
  });
  yield* mailTemplates.add({
    payload: yield* given(OwnTemplateInput, {
      name: "Move to another server",
      topic: "Service",
      drafts: {
        en: {
          subject: "{{product}}{{#domain}} for {{domain}}{{/domain}} moves to a faster server",
          body: "{{greeting}}\n\nOn Sunday night we move your service to a faster server. It may be out of reach for a few minutes. You do not have to do anything.\n\n{{signature}}",
        },
        de: {
          subject: "{{product}}{{#domain}} für {{domain}}{{/domain}} zieht auf einen schnelleren Server um",
          body: "{{greeting}}\n\nin der Nacht auf Montag ziehen wir Ihren Dienst auf einen schnelleren Server um. Er kann einige Minuten lang nicht erreichbar sein. Sie müssen nichts tun.\n\n{{signature}}",
        },
      },
    }),
  });
  yield* mailTemplates.add({
    payload: yield* given(OwnTemplateInput, {
      name: "What you have with us",
      topic: "Customer",
      drafts: {
        en: {
          subject: "What you have with us",
          body: "{{greeting}}\n\nThese services are running for you:\n\n{{#services}}\n- {{product}}{{#domain}} for {{domain}}{{/domain}}\n{{/services}}\n\n{{#domains}}\n- {{domain}}, registered until {{expiresOn}}\n{{/domains}}\n\nStill to be paid: {{unpaid}}\n\n{{signature}}",
        },
      },
    }),
  });

  /** Makes a section. What its products are compared by comes once they are there. */
  const addSection = Effect.fnUntraced(function* (section: Omit<typeof ProductGroupInput.Encoded, "traits">) {
    const id = yield* catalog.addGroup({ payload: yield* given(ProductGroupInput, { ...section, traits: [] }) });
    return {
      id,
      /** Each row says how much every product has of something, in the order of the products. */
      compare: Effect.fnUntraced(function* (
        products: ReadonlyArray<ProductId>,
        rows: ReadonlyArray<{ readonly name: InEach<string>; readonly had: ReadonlyArray<InEach<string> | null> }>,
      ) {
        const traits = Array.map(rows, ({ had, name }) => ({
          id: null,
          name,
          measure: null,
          values: Record.fromEntries(
            Array.getSomes(
              Array.zipWith(products, had, (product, value) =>
                Option.map(Option.fromNullOr(value), (text) => [product, text] as const),
              ),
            ),
          ),
        }));
        yield* catalog.editGroup({
          params: { id },
          payload: yield* given(ProductGroupInput, { ...section, traits }),
        });
      }),
    };
  });
  const usual = { headline: {}, hidden: false } as const;
  const storageName = {
    en: "Storage",
    de: "Speicher",
    fr: "Stockage",
    ja: "ストレージ",
    "pt-BR": "Armazenamento",
    "zh-Hans": "存储空间",
    "zh-Hant": "儲存空間",
  };
  const hosting = yield* addSection({
    ...usual,
    name: {
      en: "Web hosting",
      de: "Webhosting",
      ja: "レンタルサーバー",
      "zh-Hans": "虚拟主机",
      fr: "Hébergement web",
      "pt-BR": "Hospedagem de sites",
      "zh-Hant": "虛擬主機",
    },
    slug: "web-hosting",
    headline: {
      en: "Your site, up in a minute.",
      de: "Ihre Website, in einer Minute online.",
      fr: "Votre site, en ligne en une minute.",
      "pt-BR": "Seu site, no ar em um minuto.",
      ja: "1 分でサイトを公開。",
      "zh-Hans": "一分钟，网站上线。",
      "zh-Hant": "一分鐘，網站上線。",
    },
  });
  const machines = yield* addSection({
    ...usual,
    name: {
      en: "Virtual servers",
      de: "Virtuelle Server",
      ja: "VPS",
      fr: "Serveurs virtuels",
      "pt-BR": "Servidores virtuais",
      "zh-Hans": "云服务器",
      "zh-Hant": "虛擬伺服器",
    },
    slug: "virtual-servers",
    headline: {
      en: "Root access, and nobody else on your cores.",
      de: "Root-Zugang, und niemand sonst auf Ihren Kernen.",
      fr: "Un accès root et des cœurs rien que pour vous.",
      "pt-BR": "Acesso root e núcleos só seus.",
      ja: "root 権限付き、CPU コアはお客様専用。",
      "zh-Hans": "root 权限，CPU 核心独享。",
      "zh-Hant": "root 權限，CPU 核心獨享。",
    },
  });
  const help = yield* addSection({
    ...usual,
    name: {
      en: "Help from us",
      de: "Hilfe von uns",
      ja: "作業の代行",
      fr: "Notre aide",
      "pt-BR": "Nossa ajuda",
      "zh-Hans": "代办服务",
      "zh-Hant": "代辦服務",
    },
    slug: "help",
  });
  const product = {
    // Nobody has to set up anything here, as no panel answers.
    delivery: { _tag: "Nothing" },
    tagline: {},
    label: {},
    pictureId: null,
    reducedUntil: null,
    ways: [],
    suspendsParent: false,
    quantities: "one",
    setup: "payment",
    requireDomain: false,
    includedDomain: null,
    temporaryUnder: null,
    nameservers: [],
    taxable: true,
    taxClassId: null,
    withdrawable: "throughout",
    status: "listed",
    welcomeTemplateId: null,
    termDays: null,
    farewellTemplateId: null,
    upgrades: [],
    addons: [],
    parents: [],
    optionGroups: [],
    recommended: [],
    stock: null,
  } as const;
  const recurring = {
    _tag: "Recurring",
    billingDay: null,
    chargeNextDays: 0,
    periods: null,
    renewAhead: null,
  } as const;
  const business = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...product,
      place: { groupId: hosting.id, slug: "business" },
      name: { en: "Business", ja: "ビジネス", "zh-Hans": "企业版", "zh-Hant": "企業版" },
      label: {
        en: "Most popular",
        de: "Beliebt",
        ja: "人気",
        fr: "Le plus choisi",
        "pt-BR": "Mais vendido",
        "zh-Hans": "最受欢迎",
        "zh-Hant": "最受歡迎",
      },
      description: {},
      tagline: {
        en: "For companies with more than one site",
        de: "Für Unternehmen mit mehreren Websites",
        ja: "複数のサイトを持つ会社に",
        fr: "Pour les entreprises qui ont plusieurs sites",
        "pt-BR": "Para empresas com mais de um site",
        "zh-Hans": "适合拥有多个网站的公司",
        "zh-Hant": "適合擁有多個網站的公司",
      },
      kind: "hosting",
      requireDomain: true,
      includedDomain: { extensions: [".com", ".org"], kinds: ["register", "transfer"], cycles: [], lasts: "always" },
      payment: { ...recurring, prices: inEuros(1200) },
    }),
  });
  const starter = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...product,
      place: { groupId: hosting.id, slug: "starter" },
      name: { en: "Starter", ja: "スターター", "zh-Hans": "入门版", "zh-Hant": "入門版" },
      description: {},
      tagline: {
        en: "For one site that simply runs",
        de: "Für eine Website, die einfach läuft",
        ja: "はじめてのサイトや小さなお店に",
        fr: "Pour un site qui fonctionne, tout simplement",
        "pt-BR": "Para um site que simplesmente funciona",
        "zh-Hans": "让一个网站安稳运行",
        "zh-Hant": "讓一個網站安穩運作",
      },
      kind: "hosting",
      requireDomain: true,
      payment: { ...recurring, prices: inEuros(500, 900) },
      upgrades: [{ id: business, by: "customer" }],
    }),
  });
  const trial = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...product,
      place: { groupId: hosting.id, slug: "trial" },
      name: {
        en: "Trial",
        de: "Testphase",
        ja: "お試し",
        fr: "Essai",
        "pt-BR": "Teste",
        "zh-Hans": "试用",
        "zh-Hant": "試用",
      },
      description: {
        en: "Starter for 14 days, without charge",
        de: "Starter für 14 Tage, kostenlos",
        ja: "スターターを 14 日間無料で",
        fr: "Starter pendant 14 jours, gratuitement",
        "pt-BR": "Starter por 14 dias, sem custo",
        "zh-Hans": "入门版免费试用 14 天",
        "zh-Hant": "入門版免費試用 14 天",
      },
      kind: "hosting",
      temporaryUnder: "tokyo1.example.net",
      payment: { _tag: "Free" },
      termDays: 14,
      upgrades: [{ id: starter, by: "customer" }],
    }),
  });
  yield* catalog.arrangeProducts({ payload: [trial, starter, business] });
  yield* hosting.compare(
    [trial, starter, business],
    [
      { name: storageName, had: [gigabytes(10), gigabytes(10), gigabytes(50)] },
      {
        name: {
          en: "Websites",
          fr: "Sites web",
          ja: "ウェブサイト",
          "pt-BR": "Sites",
          "zh-Hans": "网站",
          "zh-Hant": "網站",
        },
        had: [number(1), number(1), number(10)],
      },
      {
        name: {
          en: "Mailboxes",
          de: "Postfächer",
          fr: "Boîtes e-mail",
          ja: "メールボックス",
          "pt-BR": "Caixas de e-mail",
          "zh-Hans": "邮箱",
          "zh-Hant": "信箱",
        },
        had: [number(25), number(25), number(100)],
      },
      {
        name: {
          en: "TLS certificate",
          de: "TLS-Zertifikat",
          fr: "Certificat TLS",
          ja: "TLS 証明書",
          "pt-BR": "Certificado TLS",
          "zh-Hans": "TLS 证书",
          "zh-Hant": "TLS 憑證",
        },
        had: [has, has, has],
      },
      {
        name: {
          en: "Daily backups",
          de: "Tägliche Sicherungen",
          fr: "Sauvegardes quotidiennes",
          ja: "毎日のバックアップ",
          "pt-BR": "Backups diários",
          "zh-Hans": "每日备份",
          "zh-Hant": "每日備份",
        },
        had: [has, has, has],
      },
    ],
  );
  // What the plan holds costs nothing more.
  yield* catalog.setUsagePrices({
    params: { id: starter },
    payload: yield* given(UsagePrices, {
      disk: { included: 10_000, scheme: "graduated", steps: [{ from: 0, prices: { EUR: 100_000 } }] },
      traffic: null,
      websites: null,
      mailboxes: { included: 25_000, scheme: "graduated", steps: [{ from: 0, prices: { EUR: 500_000 } }] },
      databases: null,
    }),
  });
  yield* catalog.saveProductDraft({
    params: { id: business },
    payload: yield* given(ProductChange, {
      description: {
        en: "For companies with more than one site, with backups of every hour",
        de: "Für Unternehmen mit mehreren Websites, mit Sicherungen zu jeder Stunde",
        ja: "複数のサイトを持つ会社に。1 時間ごとのバックアップ付き",
        fr: "Pour les entreprises qui ont plusieurs sites, avec une sauvegarde toutes les heures",
        "pt-BR": "Para empresas com mais de um site, com backups de hora em hora",
        "zh-Hans": "适合拥有多个网站的公司，每小时备份",
        "zh-Hant": "適合擁有多個網站的公司，每小時備份",
      },
      payment: { ...recurring, prices: inEuros(1500) },
    }),
  });
  const shop = yield* catalog.startProduct({
    payload: yield* given(ProductStart, {
      name: { en: "Shop", ja: "ショップ", fr: "Boutique", "pt-BR": "Loja", "zh-Hans": "商店版", "zh-Hant": "商店版" },
      place: { _tag: "Group", id: hosting.id },
      kind: "hosting",
      description: {},
      delivery: { _tag: "Staff" },
      prices: [{ cycle: "monthly", price: 2400, setupFee: 0 }],
      status: "draft",
    }),
  });
  const withHosting = Array.map([starter, business], (id) => ({ id, atOrder: true }));
  const migration = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...product,
      place: { groupId: help.id, slug: "site-migration" },
      name: {
        en: "Site migration",
        de: "Umzug Ihrer Website",
        fr: "Migration de site",
        "pt-BR": "Migração de site",
        ja: "サイトの移転",
        "zh-Hans": "网站迁移",
        "zh-Hant": "網站搬遷",
      },
      description: {
        en: "We move your site from another provider to us.",
        de: "Wir ziehen Ihre Website von einem anderen Anbieter zu uns um.",
        ja: "ほかの事業者からウェブサイトを移転します。",
        fr: "Nous transférons votre site depuis un autre hébergeur.",
        "pt-BR": "Transferimos seu site de outro provedor para cá.",
        "zh-Hans": "我们将您的网站从其他服务商迁移过来。",
        "zh-Hant": "我們將您的網站從其他服務商搬遷過來。",
      },
      kind: "other",
      delivery: { _tag: "Staff" },
      parents: withHosting,
      payment: { _tag: "Onetime", prices: [{ currency: "EUR", cycle: "onetime", price: 4900, setupFee: 0 }] },
      stock: 3,
    }),
  });
  const machine = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...product,
      place: { groupId: machines.id, slug: "vps-s" },
      name: { en: "VPS S" },
      description: {
        en: "For applications of your own",
        de: "Für eigene Anwendungen",
        ja: "独自のアプリケーションに",
        fr: "Pour vos propres applications",
        "pt-BR": "Para os seus próprios aplicativos",
        "zh-Hans": "适合运行您自己的应用",
        "zh-Hant": "適合執行您自己的應用程式",
      },
      kind: "server",
      delivery: {
        _tag: "Account",
        plan: {
          name: "proxmox",
          settings: {
            node: "pve1",
            guest: "qemu",
            template: "",
            clone: 9013,
            cores: 2,
            memoryMegabytes: 4096,
            diskGigabytes: null,
            storage: "local-zfs",
            snapshots: 2,
            discs: "",
            bridge: "",
            ipv4: 1,
            ipv6: 1,
            cloudInit: true,
            start: true,
          },
        },
        serverGroup: "vps",
      },
      quantities: "several",
      requireDomain: true,
      payment: { ...recurring, prices: inEuros(900) },
      recommended: [
        {
          id: business,
          reason: {
            en: "For websites and mailboxes that nobody has to maintain",
            de: "Für Websites und Postfächer, die niemand pflegen muss",
            fr: "Pour des sites et des boîtes mail sans maintenance",
            "pt-BR": "Para sites e caixas de e-mail sem manutenção",
            ja: "保守の要らないウェブサイトとメールに",
            "zh-Hans": "网站和邮箱，无需自行维护",
            "zh-Hant": "網站和信箱，無需自行維護",
          },
        },
      ],
    }),
  });
  yield* machines.compare(
    [machine],
    [
      {
        name: {
          en: "Cores",
          de: "Kerne",
          fr: "Cœurs",
          ja: "コア数",
          "pt-BR": "Núcleos",
          "zh-Hans": "核心数",
          "zh-Hant": "核心數",
        },
        had: [number(2)],
      },
      {
        name: {
          en: "Memory",
          de: "Arbeitsspeicher",
          fr: "Mémoire",
          ja: "メモリ",
          "pt-BR": "Memória",
          "zh-Hans": "内存",
          "zh-Hant": "記憶體",
        },
        had: [gigabytes(4)],
      },
      { name: storageName, had: [gigabytes(80)] },
    ],
  );
  yield* catalog.addOptionGroup({
    payload: yield* given(OptionGroupInput, {
      name: {
        en: "Server options",
        de: "Serveroptionen",
        fr: "Options du serveur",
        "pt-BR": "Opções do servidor",
        ja: "サーバーのオプション",
        "zh-Hans": "服务器选项",
        "zh-Hant": "伺服器選項",
      },
      description: {},
      products: [machine],
      options: [
        {
          id: null,
          kind: "select",
          name: {
            en: "Operating system",
            de: "Betriebssystem",
            ja: "OS",
            fr: "Système d’exploitation",
            "pt-BR": "Sistema operacional",
            "zh-Hans": "操作系统",
            "zh-Hant": "作業系統",
          },
          moduleKey: "clone",
          hidden: false,
          values: [
            { id: null, name: { en: "Debian 13" }, moduleValue: "9013", hidden: false, prices: [] },
            { id: null, name: { en: "Ubuntu 24.04" }, moduleValue: "9024", hidden: false, prices: [] },
            {
              id: null,
              name: { en: "Windows Server" },
              moduleValue: "9022",
              hidden: false,
              prices: inEuros(1500),
            },
          ],
        },
        {
          id: null,
          kind: "toggle",
          name: {
            en: "Snapshots",
            de: "Schnappschüsse",
            ja: "スナップショット",
            fr: "Instantanés",
            "pt-BR": "Snapshots",
            "zh-Hans": "快照",
            "zh-Hant": "快照",
          },
          moduleKey: "",
          moduleValue: "",
          hidden: false,
          prices: inEuros(200),
        },
        {
          id: null,
          kind: "quantity",
          name: {
            en: "More IPv4 addresses",
            de: "Weitere IPv4-Adressen",
            ja: "IPv4 アドレスの追加",
            fr: "Adresses IPv4 supplémentaires",
            "pt-BR": "Mais endereços IPv4",
            "zh-Hans": "更多 IPv4 地址",
            "zh-Hant": "更多 IPv4 位址",
          },
          moduleKey: "",
          hidden: false,
          minimum: 0,
          maximum: 8,
          step: 1,
          unit: {},
          onlyMore: false,
          prices: inEuros(150),
        },
      ],
    }),
  });
  const extra = {
    ...product,
    place: null,
    kind: "other",
    parents: withHosting,
  } as const;
  yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...extra,
      name: {
        en: "Hourly backups",
        de: "Stündliche Sicherungen",
        fr: "Sauvegardes toutes les heures",
        "pt-BR": "Backups de hora em hora",
        ja: "1 時間ごとのバックアップ",
        "zh-Hans": "每小时备份",
        "zh-Hant": "每小時備份",
      },
      description: {
        en: "Kept for 30 days.",
        de: "30 Tage aufbewahrt",
        fr: "Conservées 30 jours.",
        "pt-BR": "Mantidos por 30 dias.",
        ja: "30 日間保存されます。",
        "zh-Hans": "保留 30 天。",
        "zh-Hant": "保留 30 天。",
      },
      delivery: { _tag: "Feature", feature: { key: "feature.backup", value: "1" } },
      payment: { ...recurring, prices: inEuros(300) },
    }),
  });
  const storage = yield* catalog.addProduct({
    payload: yield* given(ProductInput, {
      ...extra,
      name: {
        en: "More storage, 10 GB",
        de: "10 GB mehr Speicher",
        fr: "10 Go de stockage en plus",
        "pt-BR": "Mais 10 GB de armazenamento",
        ja: "ストレージの追加（10 GB）",
        "zh-Hans": "增加 10 GB 存储空间",
        "zh-Hant": "增加 10 GB 儲存空間",
      },
      description: {},
      quantities: "scaling",
      payment: { ...recurring, prices: inEuros(100) },
    }),
  });
  const everywhere = yield* catalog.addExtensionCategory({
    payload: yield* given(ExtensionCategoryInput, {
      name: {
        en: "For everyone",
        de: "Für alle",
        fr: "Pour tous",
        ja: "誰でも使える",
        "pt-BR": "Para todos",
        "zh-Hans": "通用",
        "zh-Hant": "通用",
      },
      extensions: [],
    }),
  });
  const countries = yield* catalog.addExtensionCategory({
    payload: yield* given(ExtensionCategoryInput, {
      name: {
        en: "Countries",
        de: "Länder",
        fr: "Pays",
        ja: "国",
        "pt-BR": "Países",
        "zh-Hans": "国家和地区",
        "zh-Hant": "國家和地區",
      },
      extensions: [],
    }),
  });
  const labels: Readonly<Record<string, ExtensionLabel>> = { com: "hot", jp: "sale" };
  /** What these registries take beside a to z. */
  const letters: Readonly<Record<string, typeof NameLetters.Encoded>> = {
    de: {
      single: "äöüßàáâãåæçèéêëìíîïðñòóôõøùúûýþÿāăąćĉċčďđēĕėęěĝğġģĥħĩīĭįıĵķĸĺļľłńņňŋōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżž",
      scripts: [],
    },
    jp: { single: "", scripts: ["Hani", "Hira", "Kana"] },
  };
  yield* Effect.forEach(["com", "de", "jp", "org"], (extension, index) =>
    Effect.flatMap(
      given(ExtensionInput, {
        extension,
        registrar: null,
        ordersTo: null,
        // Until a registrar says what it asks.
        cost: 600 + index * 200,
        authCodeRequired: true,
        acceptanceRequired: false,
        label: labels[extension] ?? null,
        categories: [extension.length === 2 ? countries : everywhere],
        taxClassId: null,
        graceDays: null,
        redemptionDays: null,
        renewDaysBefore: null,
        // Some registries hold back names of one and two characters.
        shortest: extension === "org" ? 3 : 1,
        longest: 63,
        letters: letters[extension] ?? null,
        lookup: null,
        nameservers: [],
        fees: Array.map(["EUR", "USD", "JPY"], (currency) => ({
          currency,
          groupId: null,
          idProtection: extension === "jp" ? null : 300,
          records: null,
          forwards: null,
          grace: null,
          redemption: 8000,
        })),
        prices: Array.flatMap([1, 2, 5], (years) =>
          Array.map(["EUR", "USD", "JPY"], (currency) => {
            const price = (1000 + index * 300) * years;
            return {
              currency,
              groupId: null,
              years,
              // The first year of these is cheaper for some time.
              register: extension === "jp" && years === 1 ? price - 400 : price,
              transfer: years === 1 ? price : null,
              renew: price,
            };
          }),
        ),
      }),
      (payload) => catalog.addExtension({ payload }),
    ),
  );
  const promotion = {
    recurring: false,
    renewals: null,
    cycles: [],
    products: [],
    domains: null,
    startsOn: null,
    endsOn: null,
    maxUses: null,
    oncePerCustomer: true,
    newCustomersOnly: false,
    notes: "",
  };
  const today = yield* Company.today;
  const promotionId = yield* catalog.addPromotion({
    payload: yield* given(PromotionInput, {
      ...promotion,
      code: "WELCOME",
      discount: { _tag: "Percent", rate: 10_000 },
      maxUses: 100,
    }),
  });
  const promotions: ReadonlyArray<typeof PromotionInput.Encoded> = [
    {
      ...promotion,
      code: "TRANSFER",
      discount: { _tag: "Percent", rate: 50_000 },
      subject: { _tag: "Domains", extensions: [], kinds: ["transfer"], years: [] },
    },
    {
      ...promotion,
      code: "GROW",
      discount: { _tag: "Percent", rate: 25_000 },
      subject: { _tag: "Changes" },
      products: [business],
    },
    {
      ...promotion,
      code: "BUSINESS",
      discount: { _tag: "Fixed", amounts: { EUR: 200, USD: 220, JPY: 340 } },
      recurring: true,
      renewals: 3,
      products: [business],
      startsOn: CalendarDate.addDays(today, 7),
      endsOn: CalendarDate.addDays(today, 21),
      maxUses: 50,
      notes: "Grace is in charge.",
    },
  ];
  yield* Effect.forEach(promotions, (one) =>
    Effect.flatMap(given(PromotionInput, one), (payload) => catalog.addPromotion({ payload })),
  );
  const bundle: typeof BundleInput.Encoded = {
    name: {
      en: "First website",
      de: "Erste Website",
      fr: "Premier site",
      ja: "はじめてのウェブサイト",
      "pt-BR": "Primeiro site",
      "zh-Hans": "第一个网站",
      "zh-Hant": "第一個網站",
    },
    slug: "first-website",
    description: {
      en: "A plan and a name of your own",
      de: "Ein Tarif und ein eigener Name",
      fr: "Une formule et un nom à vous",
      ja: "プランと自分だけのドメイン",
      "pt-BR": "Um plano e um nome só seu",
      "zh-Hans": "一个套餐和一个属于您的域名",
      "zh-Hant": "一個方案和一個屬於您的網域",
    },
    groupId: hosting.id,
    parts: [
      {
        content: { _tag: "Product", productId: starter, cycle: null, quantity: 1, choices: [], addons: [] },
        discount: { _tag: "Percent", rate: 20_000 },
      },
      {
        content: { _tag: "Domain", extensions: ["com", "org"], kinds: ["register"], years: 1, extras: [] },
        discount: { _tag: "Percent", rate: 50_000 },
      },
    ],
    sums: null,
    recurring: false,
    startsOn: null,
    endsOn: null,
    maxUses: null,
  };
  yield* Effect.flatMap(given(BundleInput, bundle), (payload) => staff.staffBundles.add({ payload }));
  const link = { promotionId: null, days: 30 };
  const links: ReadonlyArray<typeof TrackingLinkInput.Encoded> = [
    { ...link, name: "Flyer at the trade fair", slug: "fair", target: "/domain-search" },
    { ...link, name: "Newsletter in spring", slug: "spring", target: "/store", promotionId },
  ];
  yield* Effect.forEach(links, (one) =>
    Effect.flatMap(given(TrackingLinkInput, one), (payload) => staff.staffTrackingLinks.add({ payload })),
  );
  return { machine, migration, starter, storage, shop };
});

/** What customers are asked besides their name and address. */
const questions = Effect.fn("Sample.questions")(function* ({ staff: { fields } }: Browser) {
  yield* fields.addField({
    payload: yield* given(NewField, {
      ...field,
      owner: { _tag: "Customers" },
      key: "origin",
      name: {
        en: "How did you find us?",
        "zh-Hans": "您是如何了解到我们的？",
        "zh-Hant": "您是如何得知我們的？",
        ja: "当社をどこでお知りになりましたか",
        de: "Wie sind Sie auf uns aufmerksam geworden?",
        fr: "Comment nous avez-vous connus ?",
        "pt-BR": "Como você nos conheceu?",
      },
      shape: {
        _tag: "Choice",
        choices: [
          {
            value: "recommendation",
            text: {
              en: "Somebody recommended you",
              "zh-Hans": "他人推荐",
              "zh-Hant": "他人推薦",
              ja: "知人の紹介",
              de: "Durch eine Empfehlung",
              fr: "Sur recommandation",
              "pt-BR": "Por indicação",
            },
          },
          {
            value: "search",
            text: {
              en: "In a search engine",
              "zh-Hans": "搜索引擎",
              "zh-Hant": "搜尋引擎",
              ja: "検索エンジン",
              de: "Über eine Suchmaschine",
              fr: "Par un moteur de recherche",
              "pt-BR": "Em um buscador",
            },
          },
          {
            value: "event",
            text: {
              en: "At an event",
              "zh-Hans": "活动现场",
              "zh-Hant": "活動現場",
              ja: "イベント",
              de: "Auf einer Veranstaltung",
              fr: "Lors d’un événement",
              "pt-BR": "Em um evento",
            },
          },
        ],
      },
      origin: true,
    }),
  });
  yield* fields.addField({
    payload: yield* given(NewField, {
      ...field,
      owner: { _tag: "Customers" },
      key: "cost_center",
      name: {
        en: "Cost centre",
        "zh-Hans": "成本中心",
        "zh-Hant": "成本中心",
        ja: "コストセンター",
        de: "Kostenstelle",
        fr: "Centre de coûts",
        "pt-BR": "Centro de custo",
      },
      shape: { _tag: "Line", most: 20, pattern: "[A-Z]{3}-[0-9]+" },
      onInvoice: true,
    }),
  });
});

/** The file to which the article about mail programs has a link, in its two versions. */
const settingsSheet = (...further: ReadonlyArray<string>) =>
  new File(
    [
      Array.join(
        [
          "Username: your whole mail address",
          "Incoming: the server of your website, port 993, SSL/TLS",
          "Outgoing: the same server, port 465, SSL/TLS",
          ...further,
          "",
        ],
        "\n",
      ),
    ],
    "mail-settings.txt",
    { type: "text/plain" },
  );

/** What the help says besides the articles that show more, with how often it was read. */
const articles = [
  {
    category: "basics",
    views: 341,
    tags: ["domains", "transfer", "Umzug", "umziehen"],
    title: {
      en: "How to move a domain to us",
      de: "So ziehen Sie mit einer Domain zu uns um",
      fr: "Transférer un domaine chez nous",
      "pt-BR": "Como transferir um domínio para cá",
      ja: "ドメインを移管する",
      "zh-Hans": "如何将域名转入",
      "zh-Hant": "如何將網域轉入",
    },
    body: {
      en: "Ask your registrar for the code of the domain, and enter it in our store under **Find a domain**. Your site stays reachable.",
      de: "Lassen Sie sich von Ihrem Registrar den Code der Domain geben, und tragen Sie ihn in unserem Shop unter **Domain suchen** ein. Ihre Website bleibt erreichbar.",
      fr: "Demandez le code du domaine à votre bureau d’enregistrement, puis saisissez-le dans notre boutique sous **Rechercher un nom de domaine**. Votre site reste accessible.",
      "pt-BR":
        "Peça o código do domínio ao seu registrador e informe-o na nossa loja, em **Buscar domínio**. Seu site continua no ar.",
      ja: "現在のレジストラからドメインのコードを受け取り、ストアの **ドメイン検索** で入力してください。サイトは移管中も表示されます。",
      "zh-Hans": "请向您的注册商索取域名转移码，然后在商店的 **查找域名** 中填写。网站在此期间可正常访问。",
      "zh-Hant": "請向您的註冊商索取網域轉移碼，然後在商店的 **尋找網域** 中填寫。網站在此期間可正常瀏覽。",
    },
  },
  {
    category: "basics",
    views: 187,
    tags: ["certificates"],
    title: {
      en: "How to get a certificate",
      de: "So bekommen Sie ein Zertifikat",
      fr: "Obtenir un certificat",
      "pt-BR": "Como obter um certificado",
      ja: "証明書を取得する",
      "zh-Hans": "如何获取证书",
      "zh-Hant": "如何取得憑證",
    },
    body: {
      en: "You do not have to do anything. Each site gets one within an hour after its domain points to us.",
      de: "Sie müssen nichts tun. Jede Website bekommt eines, spätestens eine Stunde nachdem ihre Domain zu uns zeigt.",
      fr: "Vous n’avez rien à faire. Chaque site reçoit le sien dans l’heure qui suit le moment où son domaine pointe vers nous.",
      "pt-BR": "Você não precisa fazer nada. Cada site recebe o seu até uma hora depois que o domínio aponta para cá.",
      ja: "お客様の作業は不要です。ドメインが当社に向いてから 1 時間以内に、各サイトに自動で発行されます。",
      "zh-Hans": "您无需任何操作。域名指向我们后一小时内，每个网站都会自动获得证书。",
      "zh-Hant": "您無需任何操作。網域指向我們後一小時內，每個網站都會自動取得憑證。",
    },
  },
  {
    category: "basics",
    views: 96,
    tags: ["backups"],
    title: {
      en: "How to get back an earlier version",
      de: "So holen Sie eine frühere Fassung zurück",
      fr: "Retrouver une version antérieure",
      "pt-BR": "Como recuperar uma versão anterior",
      ja: "以前の状態に戻す",
      "zh-Hans": "如何恢复早期版本",
      "zh-Hant": "如何還原先前版本",
    },
    body: {
      en: "We keep each of the last 30 days. Choose one in the panel under **Backups**, or write to us.",
      de: "Wir bewahren jeden der letzten 30 Tage auf. Wählen Sie einen in der Verwaltungsoberfläche unter **Sicherungen**, oder schreiben Sie uns.",
      fr: "Nous conservons chacun des 30 derniers jours. Choisissez-en un dans le panneau sous **Sauvegardes**, ou écrivez-nous.",
      "pt-BR": "Guardamos cada um dos últimos 30 dias. Escolha um no painel, em **Backups**, ou escreva para nós.",
      ja: "過去 30 日分を毎日保存しています。コントロールパネルの **バックアップ** から日付を選ぶか、お問い合わせください。",
      "zh-Hans": "我们保留最近 30 天中每一天的备份。请在控制面板的 **备份** 中选择，或联系我们。",
      "zh-Hant": "我們保留最近 30 天中每一天的備份。請在控制面板的 **備份** 中選擇，或聯絡我們。",
    },
  },
  {
    category: "basics",
    views: 152,
    tags: ["payment"],
    title: {
      en: "How to pay by bank transfer",
      de: "So zahlen Sie per Überweisung",
      fr: "Payer par virement bancaire",
      "pt-BR": "Como pagar por transferência bancária",
      ja: "銀行振込で支払う",
      "zh-Hans": "如何通过银行转账付款",
      "zh-Hant": "如何透過銀行轉帳付款",
    },
    body: {
      en: "Choose **Bank transfer** at the invoice, and give its number as the reference.",
      de: "Wählen Sie bei der Rechnung **Überweisung**, und geben Sie ihre Nummer als Verwendungszweck an.",
      fr: "Choisissez **Virement bancaire** sur la facture et indiquez son numéro comme référence.",
      "pt-BR": "Escolha **Transferência bancária** na fatura e informe o número dela como identificação.",
      ja: "請求書で **銀行振込** を選び、振込時に請求書番号を記載してください。",
      "zh-Hans": "请在账单中选择 **银行转账**，并将账单编号填写为附言。",
      "zh-Hant": "請在帳單中選擇 **銀行轉帳**，並將帳單編號填寫於備註。",
    },
  },
  {
    category: "programs",
    views: 263,
    tags: ["mail", "phone", "smartphone", "iPhone", "Handy"],
    title: {
      en: "How to read your mail on a phone",
      de: "So lesen Sie Ihre E-Mails am Telefon",
      fr: "Lire vos e-mails sur un téléphone",
      "pt-BR": "Como ler seus e-mails no celular",
      ja: "スマートフォンでメールを読む",
      "zh-Hans": "如何在手机上查看邮件",
      "zh-Hant": "如何在手機上查看郵件",
    },
    body: {
      en: "Add an account in the mail app, with your address and the password of the mailbox. The app finds the rest.",
      de: "Legen Sie in der Mail-App ein Konto mit Ihrer Adresse und dem Passwort des Postfachs an. Den Rest findet die App.",
      fr: "Ajoutez un compte dans l’application de messagerie, avec votre adresse et le mot de passe de la boîte e-mail. L’application trouve le reste.",
      "pt-BR":
        "Adicione uma conta no aplicativo de e-mail, com o seu endereço e a senha da caixa de e-mail. O aplicativo encontra o resto.",
      ja: "メールアプリで、メールアドレスとメールボックスのパスワードを使ってアカウントを追加してください。残りの設定は自動で行われます。",
      "zh-Hans": "在邮件应用中添加账户，填写您的地址和邮箱密码。其余设置由应用自动完成。",
      "zh-Hant": "在郵件應用程式中新增帳戶，填寫您的地址和信箱密碼。其餘設定由應用程式自動完成。",
    },
  },
  {
    category: "mail",
    views: 118,
    tags: ["mail"],
    title: {
      en: "How to make another mailbox",
      de: "So legen Sie ein weiteres Postfach an",
      fr: "Créer une autre boîte e-mail",
      "pt-BR": "Como criar outra caixa de e-mail",
      ja: "メールボックスを追加する",
      "zh-Hans": "如何新建邮箱",
      "zh-Hant": "如何新增信箱",
    },
    body: {
      en: "Open the service, and add a mailbox there. It works at once.",
      de: "Öffnen Sie den Dienst, und legen Sie dort ein Postfach an. Es funktioniert sofort.",
      fr: "Ouvrez le service et ajoutez-y une boîte e-mail. Elle fonctionne aussitôt.",
      "pt-BR": "Abra o serviço e adicione uma caixa de e-mail. Ela funciona na hora.",
      ja: "サービスを開き、メールボックスを追加してください。すぐに使えます。",
      "zh-Hans": "打开服务并添加邮箱，即刻可用。",
      "zh-Hant": "開啟服務並新增信箱，即刻可用。",
    },
  },
  {
    category: "mail",
    views: 74,
    tags: ["mail"],
    title: {
      en: "How to pass mail on to another address",
      de: "So leiten Sie E-Mails an eine andere Adresse weiter",
      fr: "Rediriger les e-mails vers une autre adresse",
      "pt-BR": "Como encaminhar e-mails para outro endereço",
      ja: "メールを別のアドレスに転送する",
      "zh-Hans": "如何将邮件转发到其他地址",
      "zh-Hant": "如何將郵件轉寄到其他地址",
    },
    body: {
      en: "Add a forwarder in the panel. The mailbox keeps a copy if you want it to.",
      de: "Legen Sie in der Verwaltungsoberfläche eine Weiterleitung an. Auf Wunsch bleibt eine Kopie im Postfach.",
      fr: "Ajoutez une redirection dans le panneau. La boîte e-mail garde une copie si vous le souhaitez.",
      "pt-BR": "Adicione um encaminhamento no painel. A caixa de e-mail guarda uma cópia, se você quiser.",
      ja: "コントロールパネルで転送を追加してください。メールボックスにコピーを残すこともできます。",
      "zh-Hans": "在控制面板中添加转发。如有需要，邮箱可保留副本。",
      "zh-Hant": "在控制面板中新增轉寄。如有需要，信箱可保留副本。",
    },
  },
  {
    category: "mail",
    views: 131,
    tags: ["mail", "spam"],
    title: {
      en: "What to do about unwanted mail",
      de: "Was gegen unerwünschte E-Mails hilft",
      fr: "Que faire contre les e-mails indésirables",
      "pt-BR": "O que fazer com e-mails indesejados",
      ja: "迷惑メールの対処方法",
      "zh-Hans": "如何处理垃圾邮件",
      "zh-Hant": "如何處理垃圾郵件",
    },
    body: {
      en: "Mark it as spam in your mail program. The filter learns from it.",
      de: "Markieren Sie sie im E-Mail-Programm als Spam. Der Filter lernt daraus.",
      fr: "Marquez-les comme indésirables dans votre logiciel de messagerie. Le filtre en tire les leçons.",
      "pt-BR": "Marque-os como spam no seu programa de e-mail. O filtro aprende com isso.",
      ja: "メールソフトで迷惑メールとして報告してください。フィルターが学習します。",
      "zh-Hans": "请在邮件程序中将其标记为垃圾邮件，过滤器会据此学习。",
      "zh-Hant": "請在郵件程式中將其標記為垃圾郵件，篩選器會據此學習。",
    },
  },
] as const;

/** What the company says of itself, and what whoever orders accepts. */
const ownPages = Effect.fn("Sample.ownPages")(function* (
  { staff: { staffContent } }: Browser,
  departmentId: DepartmentId,
) {
  const publish = Effect.fnUntraced(function* (use: PageUse, texts: typeof PageTexts.Encoded) {
    const payload = yield* given(PageTexts, texts);
    const id = yield* staffContent.addPage({ payload: { title: payload.title, use } });
    yield* staffContent.writePage({ params: { id }, payload });
    yield* staffContent.publishPage({ params: { id } });
  });
  const { groups } = yield* staffContent.pageChoices();
  const title = {
    en: "About us",
    de: "Über uns",
    fr: "À propos",
    "pt-BR": "Sobre nós",
    ja: "会社概要",
    "zh-Hans": "关于我们",
    "zh-Hant": "關於我們",
  };
  yield* publish(
    { _tag: "Ordinary", readers: "everyone", places: ["footer"] },
    {
      title,
      blocks: [
        {
          _tag: "Text",
          text: {
            en: "We run our servers in two data centers. Whoever answers your question is one of those who look after them.",
            de: "Wir betreiben unsere Server in zwei Rechenzentren. Wer Ihre Fragen beantwortet, betreut auch die Server.",
            fr: "Nous exploitons nos serveurs dans deux centres de données. Les personnes qui vous répondent sont celles qui s’en occupent.",
            "pt-BR":
              "Operamos nossos servidores em dois data centers. Quem responde às suas perguntas também cuida deles.",
            ja: "2 か所のデータセンターで自社のサーバーを運用しています。お問い合わせには、サーバーを管理している担当者がお答えします。",
            "zh-Hans": "我们在两个数据中心运营自己的服务器。回答您问题的，正是维护这些服务器的人。",
            "zh-Hant": "我們在兩座資料中心營運自己的伺服器。回答您問題的，正是維護這些伺服器的人。",
          },
        },
        ...Array.map(Array.take(groups, 1), ({ id: groupId }) => ({ _tag: "Products" as const, groupId })),
        {
          _tag: "Text",
          text: {
            en: `## Write to us\n\nWe answer on every working day.`,
            de: `## Schreiben Sie uns\n\nWir antworten an jedem Werktag.`,
            fr: `## Nous écrire\n\nNous répondons chaque jour ouvré.`,
            "pt-BR": `## Fale conosco\n\nRespondemos em todos os dias úteis.`,
            ja: `## お問い合わせ\n\n営業日に毎日お答えしています。`,
            "zh-Hans": `## 联系我们\n\n我们每个工作日都会回复。`,
            "zh-Hant": `## 聯絡我們\n\n我們每個工作天都會回覆。`,
          },
        },
        { _tag: "Contact", departmentId },
      ],
      searchTexts: noSearchTexts,
    },
  );
  yield* publish(
    { _tag: "Terms" },
    {
      title: {
        en: "Terms of service",
        de: "Geschäftsbedingungen",
        fr: "Conditions générales",
        "pt-BR": "Termos de serviço",
        ja: "利用規約",
        "zh-Hans": "服务条款",
        "zh-Hant": "服務條款",
      },
      blocks: [
        {
          _tag: "Text",
          text: {
            en: `These terms belong to a company that does not exist. They show where yours stand.\n\n## Contract\n\nIt begins once we have accepted an order.\n\n## Payment\n\nAn invoice is due on the day that it names.\n\n## End\n\nEach service can be cancelled at the end of a paid period.`,
            de: `Diese Bedingungen gehören zu einer Firma, die es nicht gibt. Sie zeigen, wo Ihre stehen.\n\n## Vertrag\n\nEr beginnt, sobald wir eine Bestellung angenommen haben.\n\n## Zahlung\n\nEine Rechnung ist an dem Tag fällig, der auf ihr steht.\n\n## Ende\n\nJeder Dienst kann zum Ende eines bezahlten Zeitraums gekündigt werden.`,
            fr: `Ces conditions sont celles d’une entreprise qui n’existe pas. Elles montrent où se trouvent les vôtres.\n\n## Contrat\n\nIl prend effet dès que nous avons accepté une commande.\n\n## Paiement\n\nUne facture est due le jour qui y est indiqué.\n\n## Fin\n\nChaque service peut être résilié à la fin d’une période payée.`,
            "pt-BR": `Estes termos são de uma empresa que não existe. Eles mostram onde ficam os seus.\n\n## Contrato\n\nComeça assim que aceitamos um pedido.\n\n## Pagamento\n\nA fatura vence no dia indicado nela.\n\n## Término\n\nCada serviço pode ser cancelado ao fim de um período pago.`,
            ja: `この規約は実在しない会社のものです。御社の規約が表示される場所を示しています。\n\n## 契約\n\n当社がご注文を承諾した時点で成立します。\n\n## お支払い\n\n請求書に記載された期日までにお支払いください。\n\n## 終了\n\n各サービスは、お支払い済みの期間の終わりに解約できます。`,
            "zh-Hans": `这些条款属于一家并不存在的公司，用来展示您的条款会出现在哪里。\n\n## 合同\n\n我们接受订单后合同即开始生效。\n\n## 付款\n\n账单应在其注明的日期前付清。\n\n## 终止\n\n每项服务都可以在已付款周期结束时取消。`,
            "zh-Hant": `這些條款屬於一家並不存在的公司，用來展示您的條款會出現在哪裡。\n\n## 契約\n\n我們接受訂單後，契約即開始生效。\n\n## 付款\n\n帳單應於其註明的日期前付清。\n\n## 終止\n\n每項服務都可以在已付款週期結束時取消。`,
          },
        },
      ],
      searchTexts: noSearchTexts,
    },
  );
});

/** Which terms somebody has read who orders or becomes a customer. */
export const termsRead = ({ customer }: Browser, language: Language) =>
  Effect.map(customer.store.rules({ query: { language } }), ({ terms }) =>
    terms === null ? {} : { acceptedTerms: Struct.pick(terms, ["version", "language"]) },
  );

const publications = Effect.fn("Sample.publications")(function* (baseUrl: string, { staff }: Browser, shop: ProductId) {
  const { desk, setup, staffContent } = staff;
  /** Adds a picture, and answers what shows it in a text. */
  const drawn = Effect.fnUntraced(function* (file: File, name: string) {
    const payload = new FormData();
    payload.append("files", file);
    const [id] = yield* staffContent.addPictures({ payload });
    if (id === undefined) return "";
    yield* staffContent.editPicture({ params: { id }, payload: yield* given(PictureInput, { name }) });
    return markOf({ id, name });
  });
  yield* drawn(Drawings.fewRacks, "Our two racks in Tokyo");
  const racks = yield* drawn(Drawings.racks, "Four racks in Osaka");
  const way = yield* drawn(Drawings.way, "From the registrar to the name servers, and from there to the server");
  yield* Effect.forEach(
    [
      {
        title: {
          en: "Backups kept for 30 days",
          de: "Sicherungen für 30 Tage",
          ja: "バックアップの保存期間を 30 日に延長",
          fr: "Sauvegardes conservées 30 jours",
          "pt-BR": "Backups mantidos por 30 dias",
          "zh-Hans": "备份保留 30 天",
          "zh-Hant": "備份保留 30 天",
        },
        body: {
          en: "Every backup now stays for 30 days instead of 14.\n\nThe price stays the same.",
          de: "Jede Sicherung bleibt jetzt 30 statt 14 Tage erhalten.\n\nDer Preis bleibt gleich.",
          ja: "バックアップの保存期間が 14 日から 30 日になりました。\n\n料金は変わりません。",
        },
        publishedAt: DateTime.makeUnsafe("2025-11-04T09:00:00Z"),
      },
      {
        title: {
          en: "Support on holidays",
          de: "Support an den Feiertagen",
          ja: "年末年始のサポート",
          fr: "Assistance pendant les fêtes",
          "pt-BR": "Atendimento nos feriados",
          "zh-Hans": "假期客服安排",
          "zh-Hant": "假期客服安排",
        },
        body: {
          en: "From 29 December to 3 January we answer outages only.\n\nThe servers are watched all the time.",
          de: "Vom 29. Dezember bis zum 3. Januar beantworten wir nur Störungen.\n\nDie Server werden durchgehend überwacht.",
          ja: "12 月 29 日から 1 月 3 日までは、障害に関するお問い合わせのみ受け付けます。\n\nサーバーの監視は休まず続けます。",
        },
        publishedAt: DateTime.makeUnsafe("2025-12-15T09:00:00Z"),
      },
      {
        title: {
          en: "A second data centre",
          de: "Ein zweites Rechenzentrum",
          ja: "新しいデータセンターのお知らせ",
          fr: "Un deuxième centre de données",
          "pt-BR": "Um segundo data center",
          "zh-Hans": "第二个数据中心",
          "zh-Hant": "第二座資料中心",
        },
        body: {
          en: `From today, new servers can also be placed in Osaka.\n\n${racks}\n\nNothing changes for yours.`,
          de: `Ab heute können neue Server auch in Osaka stehen.\n\n${racks}\n\nFür bestehende Server ändert sich nichts.`,
          ja: `本日より、新しいサーバーを大阪にも設置できます。\n\n${racks}\n\nご利用中のサーバーに変更はありません。`,
        },
        publishedAt: DateTime.makeUnsafe("2026-01-12T09:00:00Z"),
      },
    ],
    (news) =>
      Effect.flatMap(
        given(AnnouncementInput, { readers: "everyone", places: NewsPlace.literals, subject: null, ...news }),
        (payload) => staffContent.addAnnouncement({ payload }),
      ),
  );
  const basics = yield* staffContent.addCategory({
    payload: yield* given(CategoryInput, {
      parentId: null,
      name: {
        en: "First steps",
        de: "Erste Schritte",
        fr: "Premiers pas",
        "pt-BR": "Primeiros passos",
        ja: "はじめに",
        "zh-Hans": "入门",
        "zh-Hant": "入門",
      },
      readers: "everyone",
      position: 1,
    }),
  });
  const pointing = yield* staffContent.addArticle({
    payload: yield* given(ArticleInput, {
      categoryId: basics,
      readers: "everyone",
      publishedAt: DateTime.makeUnsafe("2026-01-12T09:00:00Z"),
      position: 0,
      tags: ["domains", "mail"],
      title: {
        en: "How to point a domain to us",
        de: "So leiten Sie eine Domain zu uns",
        fr: "Faire pointer un domaine vers nous",
        "pt-BR": "Como apontar um domínio para cá",
        ja: "ドメインを当社に向ける",
        "zh-Hans": "如何将域名指向我们",
        "zh-Hant": "如何將網域指向我們",
      },
      body: {
        en: "Sign in at your registrar, and open the settings of the domain.\n\nEnter our two name servers there.\n\nIt can take a day until everyone sees the change.",
        de: "Melden Sie sich bei Ihrem Registrar an, und öffnen Sie die Einstellungen der Domain.\n\nTragen Sie dort unsere beiden Nameserver ein.\n\nEs kann einen Tag dauern, bis alle die Änderung sehen.",
      },
    }),
  });
  // Since then the original says more than its translation.
  yield* staffContent.writeArticle({
    params: { id: pointing, language: "en" },
    payload: yield* given(ArticleTextInput, {
      title: "How to point a domain to us",
      body: `Sign in at your registrar, and open the settings of the domain.\n\nEnter our two name servers there. You find them at your service, under **Domain**.\n\n${way}\n\nIt can take a day until everyone sees the change.`,
    }),
  });
  yield* staffContent.publishArticle({ params: { id: pointing } });
  yield* staffContent.addArticle({
    payload: yield* given(ArticleInput, {
      categoryId: basics,
      readers: "everyone",
      publishedAt: null,
      position: 9,
      tags: ["domains"],
      title: { en: "Which letters a domain can have" },
      body: {
        en: "Most extensions take more than the letters a to z.\n\n## Mail\n\nSome old mail programs do not know such addresses. Take a second domain without them for your mail.",
      },
    }),
  });
  const mail = yield* staffContent.addCategory({
    payload: yield* given(CategoryInput, {
      parentId: null,
      name: {
        en: "Mail",
        de: "E-Mail",
        ja: "メール",
        fr: "E-mail",
        "pt-BR": "E-mail",
        "zh-Hans": "邮件",
        "zh-Hant": "郵件",
      },
      readers: "everyone",
      position: 2,
    }),
  });
  const programs = yield* staffContent.addCategory({
    payload: yield* given(CategoryInput, {
      parentId: mail,
      name: {
        en: "Mail programs",
        de: "E-Mail-Programme",
        ja: "メールソフト",
        fr: "Logiciels de messagerie",
        "pt-BR": "Programas de e-mail",
        "zh-Hans": "邮件程序",
        "zh-Hant": "郵件程式",
      },
      readers: "everyone",
      position: 0,
    }),
  });
  const sheet = yield* staffContent.addDownload({
    payload: yield* written(
      NewDownload,
      {
        categoryId: programs,
        title: {
          en: "Mail settings on one page",
          de: "E-Mail-Einstellungen auf einer Seite",
          fr: "Les paramètres de messagerie sur une page",
          "pt-BR": "Configurações de e-mail em uma página",
          ja: "メール設定のまとめ（1 ページ）",
          "zh-Hans": "邮件设置一页通",
          "zh-Hant": "郵件設定一頁通",
        },
        body: {
          en: "To print, or to pass on to whoever sets up the computer.",
          de: "Zum Ausdrucken oder für alle, die den Computer einrichten.",
          fr: "À imprimer ou à transmettre à la personne qui configure l’ordinateur.",
          "pt-BR": "Para imprimir ou passar a quem configura o computador.",
          ja: "印刷用、またはパソコンを設定する方へのお渡し用です。",
          "zh-Hans": "可打印，或转交给负责设置电脑的人。",
          "zh-Hant": "可列印，或轉交給負責設定電腦的人。",
        },
        access: { _tag: "Everyone" },
        position: 0,
        version: { number: "1.0", publishedOn: "2025-09-30", notes: {}, isAnnounced: false, url: null },
      },
      [settingsSheet()],
    ),
  });
  yield* staffContent.addDownloadVersion({
    params: { id: sheet },
    payload: yield* written(
      NewVersion,
      {
        number: "1.1",
        publishedOn: "2026-01-12",
        notes: {
          en: "Also says how to set up a phone.",
          de: "Nennt auch die Einstellungen für ein Telefon.",
          fr: "Indique aussi comment configurer un téléphone.",
          "pt-BR": "Também mostra como configurar um telefone.",
          ja: "スマートフォンの設定方法も記載しました。",
          "zh-Hans": "新增手机的设置方法。",
          "zh-Hant": "新增手機的設定方式。",
        },
        isAnnounced: false,
        isReplacing: false,
        url: null,
      },
      [settingsSheet("On a phone: choose IMAP, and enter the same values")],
    ),
  });
  const address = addressIn({ url: baseUrl }, pathOf(sheet));
  const reading = yield* staffContent.addArticle({
    payload: yield* given(ArticleInput, {
      categoryId: programs,
      readers: "everyone",
      publishedAt: DateTime.makeUnsafe("2026-01-12T09:00:00Z"),
      position: 0,
      tags: ["mail", "computer"],
      title: {
        en: "How to read your mail on a computer",
        de: "So lesen Sie Ihre E-Mails am Computer",
        fr: "Lire vos e-mails sur un ordinateur",
        "pt-BR": "Como ler seus e-mails no computador",
        ja: "パソコンでメールを読む",
        "zh-Hans": "如何在电脑上查看邮件",
        "zh-Hant": "如何在電腦上查看郵件",
      },
      body: {
        en: `Every mail program can read your mailbox. Choose **IMAP**, and enter these values:\n\n## Servers\n\n${mailSettings}\n\n## Thunderbird\n\n1. Open **Settings**, then **Account Settings**.\n2. Choose **Add Mail Account** under **Account Actions**.\n3. Enter your name, the address and the password of the mailbox.\n4. Compare what the program has found with the values above.\n\n## Outlook\n\nChoose **Advanced options** when you add the account, and then **IMAP**. Enter the values above.\n\n## If it does not work\n\n- The password is refused: set a new one at the service. It works at once.\n- The certificate does not fit: enter the server from above, and not your domain.\n- Mails come in and do not go out: compare the outgoing port.\n\nThere is also [a page to print](${address}).`,
        de: `Jedes E-Mail-Programm kann Ihr Postfach lesen. Wählen Sie **IMAP**, und geben Sie diese Werte ein:\n\n## Server\n\n${mailSettings}\n\n## Thunderbird\n\n1. Öffnen Sie **Einstellungen**, dann **Konten-Einstellungen**.\n2. Wählen Sie unter **Konten-Aktionen** den Eintrag **E-Mail-Konto hinzufügen**.\n3. Geben Sie Ihren Namen, die Adresse und das Passwort des Postfachs ein.\n4. Vergleichen Sie, was das Programm gefunden hat, mit den Werten oben.\n\n## Outlook\n\nWählen Sie beim Hinzufügen des Kontos **Erweiterte Optionen** und dann **IMAP**. Geben Sie die Werte von oben ein.\n\n## Wenn es nicht funktioniert\n\n- Das Passwort wird abgelehnt: Legen Sie beim Dienst ein neues fest. Es gilt sofort.\n- Das Zertifikat passt nicht: Geben Sie den Server von oben ein, nicht Ihre Domain.\n- E-Mails kommen an, gehen aber nicht hinaus: Vergleichen Sie den Port für den Ausgang.\n\nEs gibt auch [eine Seite zum Ausdrucken](${address}).`,
      },
    }),
  });
  yield* staffContent.setArticleCounts({
    params: { id: reading },
    payload: yield* given(ArticleCounts, { views: 214, useful: 38, useless: 4 }),
  });
  yield* Effect.forEach(articles, ({ category, views, ...article }, index) =>
    Effect.gen(function* () {
      const id = yield* staffContent.addArticle({
        payload: yield* given(ArticleInput, {
          ...article,
          categoryId: { basics, mail, programs }[category],
          readers: "everyone",
          publishedAt: DateTime.makeUnsafe("2026-01-12T09:00:00Z"),
          position: index + 1,
        }),
      });
      yield* staffContent.setArticleCounts({
        params: { id },
        payload: yield* given(ArticleCounts, { views, useful: Math.floor(views / 6), useless: Math.floor(views / 40) }),
      });
    }),
  );
  yield* staffContent.addDownload({
    payload: yield* written(NewDownload, {
      categoryId: mail,
      title: {
        en: "A free mail program",
        de: "Ein kostenloses E-Mail-Programm",
        fr: "Un logiciel de messagerie gratuit",
        "pt-BR": "Um programa de e-mail gratuito",
        ja: "無料のメールソフト",
        "zh-Hans": "免费的邮件程序",
        "zh-Hant": "免費的郵件程式",
      },
      body: { en: "Thunderbird runs on Windows, macOS and Linux." },
      access: { _tag: "Everyone" },
      position: 0,
      version: {
        number: null,
        publishedOn: "2026-01-12",
        notes: {},
        isAnnounced: false,
        url: "https://www.thunderbird.net/",
      },
    }),
  });
  const workday = { from: ClockTime.make("09:00"), until: ClockTime.make("18:00") };
  const today = yield* Company.today;
  yield* desk.setReplyTimes({
    payload: yield* given(ReplyTimesInput, {
      timeZone: null,
      week: {
        monday: workday,
        tuesday: workday,
        wednesday: workday,
        thursday: workday,
        friday: workday,
        saturday: { from: ClockTime.make("10:00"), until: ClockTime.make("14:00") },
        sunday: null,
      },
      restDays: [
        {
          day: CalendarDate.addDays(today, 20),
          name: { en: "Day out with everybody", de: "Betriebsausflug", ja: "社員旅行" },
          shift: null,
        },
      ],
      targets: noTargets,
      showsTargets: false,
      showsHours: true,
      departments: [],
      reminders: [],
    }),
  });
  // Two in the morning in Tokyo.
  const night = DateTime.add(DateTime.startOf(yield* DateTime.now, "day"), { hours: 17 });
  const [server] = yield* setup.servers();
  yield* staffContent.addNetworkIssue({
    payload: yield* given(NetworkIssueInput, {
      title: {
        en: "Mails arrive late",
        de: "E-Mails kommen verspätet an",
        fr: "E-mails en retard",
        "pt-BR": "E-mails com atraso",
        ja: "メールの遅延",
        "zh-Hans": "邮件延迟",
        "zh-Hant": "郵件延遲",
      },
      kind: "outage",
      serverId: server?.id ?? null,
      parts: ["mail"],
      priority: "medium",
      startsAt: DateTime.subtract(night, { days: 9, hours: 4 }),
      assigneeId: null,
      update: {
        status: "resolved",
        body: {
          en: "A queue was full. All mails that waited in it have arrived since.",
          de: "Eine Warteschlange war voll. Alle E-Mails, die darin warteten, sind inzwischen angekommen.",
          fr: "Une file d’attente était pleine. Tous les e-mails qui y attendaient sont arrivés depuis.",
          "pt-BR": "Uma fila estava cheia. Todos os e-mails que aguardavam nela já chegaram.",
          ja: "送信待ちの列がいっぱいになっていました。待機していたメールはすべて届いています。",
          "zh-Hans": "邮件队列曾满载。其中等待的邮件现已全部送达。",
          "zh-Hant": "郵件佇列曾滿載。其中等待的郵件現已全部送達。",
        },
        endsAt: DateTime.subtract(night, { days: 9, hours: 1 }),
        nextAt: null,
        isMailed: false,
      },
    }),
  });
  const maintenance = yield* staffContent.addNetworkIssue({
    payload: yield* given(NetworkIssueInput, {
      title: {
        en: "Maintenance of the storage",
        de: "Wartung des Speichers",
        ja: "ストレージのメンテナンス",
        fr: "Maintenance du stockage",
        "pt-BR": "Manutenção do armazenamento",
        "zh-Hans": "存储维护",
        "zh-Hant": "儲存設備維護",
      },
      kind: "maintenance",
      serverId: server?.id ?? null,
      parts: [],
      priority: "medium",
      startsAt: DateTime.add(night, { days: 5 }),
      assigneeId: null,
      update: {
        status: "scheduled",
        body: {
          en: "Sites may be slow for some minutes.",
          de: "Websites können einige Minuten lang langsam sein.",
          fr: "Les sites peuvent être lents pendant quelques minutes.",
          "pt-BR": "Os sites podem ficar lentos por alguns minutos.",
          ja: "数分間、サイトの表示が遅くなることがあります。",
          "zh-Hans": "网站可能会在几分钟内变慢。",
          "zh-Hant": "網站可能會在幾分鐘內變慢。",
        },
        endsAt: DateTime.add(night, { days: 5, hours: 2 }),
        nextAt: null,
        isMailed: false,
      },
    }),
  });
  yield* Effect.forEach(
    [
      {
        title: {
          en: "Sites may be slow for one night",
          de: "Websites können in einer Nacht langsam sein",
          fr: "Sites peut-être lents pendant une nuit",
          "pt-BR": "Sites podem ficar lentos por uma noite",
          ja: "夜間にサイトの表示が遅くなる可能性",
          "zh-Hans": "网站可能会在一夜间变慢",
          "zh-Hant": "網站可能會在一夜間變慢",
        },
        body: {
          en: "We work on the storage. Nothing has to be done on your side.",
          de: "Wir arbeiten am Speicher. Auf Ihrer Seite ist nichts zu tun.",
          fr: "Nous intervenons sur le stockage. Vous n’avez rien à faire.",
          "pt-BR": "Vamos trabalhar no armazenamento. Você não precisa fazer nada.",
          ja: "ストレージのメンテナンスを行います。お客様の作業は不要です。",
          "zh-Hans": "我们将维护存储设备。您无需任何操作。",
          "zh-Hant": "我們將維護儲存設備。您無需任何操作。",
        },
        publishedAt: DateTime.add(night, { days: 3 }),
        subject: { of: { _tag: "NetworkIssue", id: maintenance }, isAwaited: false },
      },
      {
        title: {
          en: "A plan for shops",
          ja: "ネットショップ向けプラン",
          de: "Ein Tarif für Shops",
          fr: "Une formule pour les boutiques",
          "pt-BR": "Um plano para lojas",
          "zh-Hans": "面向商店的套餐",
          "zh-Hant": "適合商店的方案",
        },
        body: {
          en: "More memory, more processes, and a backup every hour.",
          de: "Mehr Arbeitsspeicher, mehr Prozesse und jede Stunde eine Sicherung.",
          fr: "Plus de mémoire, plus de processus et une sauvegarde toutes les heures.",
          "pt-BR": "Mais memória, mais processos e um backup por hora.",
          ja: "メモリとプロセス数を増やし、1 時間ごとにバックアップします。",
          "zh-Hans": "更多内存、更多进程，每小时备份一次。",
          "zh-Hant": "更多記憶體、更多處理程序，每小時備份一次。",
        },
        publishedAt: null,
        subject: { of: { _tag: "Product", id: shop }, isAwaited: true },
      },
    ] as const,
    (news) =>
      Effect.flatMap(
        given(AnnouncementInput, { readers: "everyone", places: NewsPlace.literals, ...news }),
        (payload) => staffContent.addAnnouncement({ payload }),
      ),
    { discard: true },
  );
  yield* desk.addMailFilter({
    payload: yield* given(MailFilterInput, {
      field: "subject",
      operator: "begins",
      value: "[SPAM]",
      sparesCustomers: true,
    }),
  });
  yield* desk.addCannedReply({
    payload: {
      input: yield* given(CannedReplyInput, {
        category: "Websites",
        name: "Ask for the address",
        message: {
          en: "Could you tell us the address of the page that does not work?",
          de: "Könnten Sie uns die Adresse der Seite nennen, die nicht funktioniert?",
          ja: "表示されないページのアドレスを教えていただけますか。",
        },
      }),
    },
  });
  return yield* desk.addDepartment({
    payload: yield* given(DepartmentInput, {
      name: {
        en: "Technical help",
        de: "Technische Hilfe",
        ja: "技術サポート",
        fr: "Assistance technique",
        "pt-BR": "Suporte técnico",
        "zh-Hans": "技术支持",
        "zh-Hant": "技術支援",
      },
      email: helpAddress,
      aliases: [],
      description: {
        en: "Everything about your servers and sites.",
        de: "Alles zu Ihren Servern und Websites.",
        ja: "サーバーとウェブサイトに関するご質問はこちらです。",
        fr: "Tout ce qui concerne vos serveurs et vos sites.",
        "pt-BR": "Tudo sobre seus servidores e sites.",
        "zh-Hans": "关于服务器和网站的一切问题。",
        "zh-Hant": "關於伺服器和網站的一切問題。",
      },
      customersOnly: false,
      opensByMail: true,
      hidden: false,
      confirms: true,
      closedBy: "requester",
      asksOpinion: true,
      targets: noTargets,
      closesAfter: null,
    }),
  });
});

/** A campaign that is ready to go, and mails that go out by themselves. */
const mailings = Effect.fn("Sample.mailings")(function* ({ staff }: Browser, starter: ProductId) {
  yield* staff.followUps.add({
    payload: yield* given(FollowUpInput, {
      name: "Tips after the first week",
      sender: usualSender,
      enabled: true,
      conditions: { moment: { _tag: "Registered", days: 7 }, customers: anyCustomer },
      draft: {
        en: {
          subject: "Your first week with us",
          body: "{{greeting}}\n\nThree things that our customers find useful: daily backups, the status page and the help articles.\n\n{{signature}}",
        },
        de: {
          subject: "Ihre erste Woche bei uns",
          body: "{{greeting}}\n\nDrei Dinge, die unsere Kundschaft nützlich findet: tägliche Sicherungen, die Statusseite und die Hilfeartikel.\n\n{{signature}}",
        },
      },
      kind: "notice",
    }),
  });
  yield* staff.followUps.add({
    payload: yield* given(FollowUpInput, {
      name: "Starter is renewed soon",
      sender: usualSender,
      enabled: true,
      conditions: {
        moment: { _tag: "Renewal", days: 14, of: { ...anyService, products: [starter] } },
        customers: anyCustomer,
      },
      draft: {
        en: {
          subject: "Starter is renewed in two weeks",
          body: "{{greeting}}\n\nIf it has become too small, Business has five times the storage.\n\n{{signature}}",
        },
      },
      kind: "offer",
    }),
  });
  yield* staff.followUps.add({
    payload: yield* given(FollowUpInput, {
      name: "Still in the cart",
      sender: usualSender,
      enabled: true,
      conditions: { moment: { _tag: "CartLeft", days: 3 }, customers: anyCustomer },
      draft: {
        en: {
          subject: "Still interested?",
          body: "{{greeting}}\n\nThis is still in your cart: {{holdings}}. If something is unclear, answer this email.\n\n{{link}}\n\n{{signature}}",
        },
        de: {
          subject: "Noch interessiert?",
          body: "{{greeting}}\n\nDas liegt noch in Ihrem Warenkorb: {{holdings}}. Wenn etwas unklar ist, antworten Sie einfach auf diese E-Mail.\n\n{{link}}\n\n{{signature}}",
        },
      },
      kind: "offer",
    }),
  });
  const moving = yield* staff.campaigns.add({
    payload: yield* given(CampaignInput, {
      name: "New data centre",
      sender: usualSender,
      conditions: { ...anyCustomer, services: [{ ...anyService, statuses: ["active"], atLeast: 1, atMost: null }] },
      draft: {
        en: {
          subject: "Your site moves to a faster data centre",
          body: "{{greeting}}\n\nOn the first Sunday of next month, between two and four in the morning, your site moves. You need not do anything.\n\n{{signature}}",
        },
      },
      kind: "notice",
      portion: 50,
      minutes: 5,
      failureLimit: 10,
    }),
  });
  const files = new FormData();
  files.append(
    "files",
    new File(["First Sunday of next month, 02:00 to 04:00\n"], "dates.txt", { type: "text/plain" }),
  );
  yield* staff.campaigns.addFiles({ params: { id: moving }, payload: files });
  // The next time that servers move, it begins with the same.
  yield* staff.campaigns.copy({ params: { id: moving }, payload: { as: "template" } });
});

/** A virtual server is a fifth cheaper from today, and the store says so for some weeks. Who has it already pays what was agreed. */
const reducing = Effect.fn("Sample.reducing")(function* (
  { staff: { catalog } }: Browser,
  id: ProductId,
  today: CalendarDate.CalendarDate,
) {
  const { payment, ...product } = yield* catalog.product({ params: { id } });
  if (payment._tag !== "Recurring") return;
  const prices = Array.map(payment.prices, (one) => ({ ...one, price: Amount.scale(one.price, 4, 5) }));
  yield* catalog.editProduct({
    params: { id },
    payload: { ...product, payment: { ...payment, prices }, reducedUntil: CalendarDate.addDays(today, 30) },
  });
});

/** The smallest plan becomes dearer in a few weeks, and who has it already is told today. */
const raising = Effect.fn("Sample.raising")(function* (
  { staff: { catalog, priceChanges } }: Browser,
  starter: ProductId,
  today: CalendarDate.CalendarDate,
) {
  const { payment } = yield* catalog.product({ params: { id: starter } });
  if (payment._tag !== "Recurring" || !Array.isReadonlyArrayNonEmpty(payment.prices)) return;
  const terms = yield* given(PriceChangeTerms, {
    change: {
      _tag: "Product",
      productId: starter,
      prices: Array.map(payment.prices, ({ currency, cycle, price }) => ({
        currency,
        cycle,
        price: Math.round(price * 0.11) * 10,
      })),
      reach: "everybody",
    },
    day: CalendarDate.addDays(today, 45),
    sparesUnlisted: true,
    sparesPromoted: false,
  });
  const { count } = yield* priceChanges.preview({ payload: terms });
  const reason = {
    en: "Electricity has become a fifth dearer this year.",
    de: "Strom ist in diesem Jahr um ein Fünftel teurer geworden.",
    fr: "L’électricité a augmenté d’un cinquième cette année.",
    "pt-BR": "A eletricidade ficou um quinto mais cara este ano.",
    ja: "今年、電気料金が 2 割上がりました。",
    "zh-Hans": "今年电价上涨了五分之一。",
    "zh-Hant": "今年電價上漲了五分之一。",
  };
  yield* priceChanges.plan({ payload: { ...terms, count, notice: { on: today, reason, templateId: null } } });
});

/**
 * Somebody signs up, and shows that the address is theirs. Nobody here has a mailbox in which to read the code, so this is
 * written as wsctl would have written it, which only whoever holds its database can do.
 */
export const signUp = Effect.fn("Sample.signUp")(function* (
  baseUrl: string,
  { email, ...person }: typeof Introduction.Encoded,
) {
  const sql = yield* SqlClient.SqlClient;
  const visitor = yield* open(baseUrl);
  const { entrance } = visitor.shared;
  yield* entrance.requestAccountCode({ payload: yield* given(AccountRequest, { email, language: person.language }) });
  const shown = yield* sql`UPDATE sign_ins SET stage = 'new_account', new_user_id = uuidv7(), purpose = null,
    code_digest = null, tries_left = null, sent_at = null WHERE email = ${email} RETURNING email`;
  if (Array.isReadonlyArrayEmpty(shown)) {
    return yield* new Cause.NoSuchElementError(`The database has no ${email}. Is it that of ${baseUrl}?`);
  }
  yield* entrance.register({
    payload: yield* given(Registration, {
      ...person,
      ...(yield* termsRead(visitor, yield* given(Language, person.language))),
      key: { password: Redacted.make(password) },
    }),
  });
  return visitor;
});

/** A colleague who answers tickets, and for whom nothing waits that others look after. She asks another one something in a note. */
const helper = Effect.fn("Sample.helper")(function* (
  baseUrl: string,
  { staff: { admins } }: Browser,
  departmentId: DepartmentId,
  ticketId: TicketId,
  asked: string,
) {
  const support = yield* Effect.orDie(
    Effect.fromOption(Array.findFirst(yield* admins.roles(), ({ name }) => name === "Support")),
  );
  yield* admins.editRole({
    params: { id: support.id },
    payload: {
      name: support.name,
      permissions: support.permissions,
      leavesOut: ["Domain"],
    },
  });
  yield* admins.invite({
    payload: yield* given(Invitations, {
      emails: [colleagueEmail],
      language: "en",
      roleId: support.id,
      departments: [departmentId],
      days: 7,
    }),
  });
  // She would say what she is called and choose a password by the link in her mail.
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE admins SET (name, notices, password_hash, password_since) = (SELECT 'Grace Hopper', '{"assigned": "now"}'::jsonb, password_hash, password_since FROM admins WHERE email = ${staffEmail}) WHERE email = ${colleagueEmail}`;
  const colleague = yield* open(baseUrl);
  yield* signIn(colleague, "staff", colleagueEmail);
  yield* colleague.staff.staffTickets.answer({
    params: { id: ticketId },
    payload: yield* written(StaffReplyInput, {
      message: `@${asked}, Lena has called about this as well. Can you tell her what the name costs?`,
      internal: true,
    }),
  });
});

/** Fills the installation at an address, whose database this is. Answers the mails that people wrote meanwhile. */
export const furnish = Effect.fn("Sample.furnish")(function* (baseUrl: string) {
  const office = yield* open(baseUrl);
  yield* signIn(office, "staff", staffEmail);
  yield* office.staff.setup.openSite();
  const { machine, migration, shop, starter, storage } = yield* catalogue(office);
  const departmentId = yield* publications(baseUrl, office, shop);
  yield* ownPages(office, departmentId);
  yield* mailings(office, starter);
  yield* questions(office);

  const visitors = yield* Effect.forEach(people, (person) => signUp(baseUrl, person));
  const customers = yield* office.staff.customers.list({ query: {} });
  const exportId = yield* office.staff.reports.addExport({
    payload: yield* given(ExportInput, {
      name: "Customers in Germany",
      kind: "customers",
      columns: ["customer", "company", "email", "country", "registeredOn"],
      filters: [{ column: "country", test: "is", value: ["DE", "AT"] }],
    }),
  });
  // The accountant has the figures of each month on its first day.
  yield* office.staff.reports.addDispatch({
    payload: yield* given(DispatchInput, {
      reports: ["income", "aging"],
      exports: [exportId],
      rhythm: { _tag: "Monthly", day: 1 },
      hour: 8,
      period: "last_month",
      withFiles: true,
      invoices: null,
      colleagues: Array.map(yield* office.staff.reports.dispatchRecipients(), ({ id }) => id),
      addresses: ["accountant@example.net"],
      toServer: false,
    }),
  });
  yield* office.staff.expenses.add({
    payload: yield* written(
      ExpenseInput,
      {
        supplier: "Licence Depot",
        description: "Licences of the control panels",
        reference: "LD-2044",
        paidOn: yield* Company.today,
        currency: "EUR",
        amount: 5900,
        tax: 0,
        account: null,
        gateway: { other: "Bank transfer" },
        supplierInvoiceId: null,
        note: "",
      },
      [new File(["This sample has no real invoice here.\n"], "LD-2044.txt", { type: "text/plain" })],
    ),
  });
  const idOf = (email: string) =>
    Effect.orDie(
      Effect.map(Effect.fromOption(Array.findFirst(customers.entries, (each) => each.email === email)), ({ id }) => id),
    );
  const [visitor] = visitors;
  if (visitor === undefined) return [];

  // Who builds sites for others orders more, and pays less.
  const { customers: accounts } = office.staff;
  const groupId = yield* accounts.addGroup({
    payload: yield* given(GroupInput, {
      name: "Agencies",
      discount: 10_000,
      hourlyRate: 7500,
      taxExempt: false,
      chargeExempt: false,
      noticeExempt: false,
      lateFeeExempt: false,
      overdueExempt: true,
      separateInvoices: false,
      separateLines: false,
    }),
  });
  const id = yield* idOf(lena);
  yield* accounts.edit({ params: { id }, payload: { groupId } });

  // One of the family does the books, and the accountant only wants to have the invoices.
  const jonas = yield* visitor.customer.account.inviteMember({
    payload: yield* given(Invitation, {
      email: "jonas@example.com",
      language: "de",
      rights: {
        permissions: ["billing", "quotes", "services"],
        website: null,
        until: null,
        needsSecondStep: false,
      },
    }),
  });
  yield* visitor.customer.account.editContact({
    params: { id: jonas },
    payload: yield* given(ContactDetails, {
      name: "Jonas Schmidt",
      email: "jonas@example.com",
      phone: null,
      company: "",
      address: null,
      taxId: "",
      language: "de",
      copies: ["invoice"],
      isPayer: false,
    }),
  });
  yield* visitor.customer.account.addContact({
    payload: yield* given(ContactDetails, {
      name: "Kanzlei Aydın",
      email: "kanzlei@example.com",
      phone: null,
      company: "",
      address: null,
      taxId: "",
      language: "de",
      copies: ["invoice"],
      isPayer: false,
    }),
  });

  const today = yield* Company.today;
  const registrant = {
    givenName: "Lena",
    familyName: "Schmidt",
    organization: "Schmidt & Töchter GmbH",
    email: lena,
    phone: "+49 30 901820",
    address: people[0].address,
  };
  const placement = {
    ...(yield* termsRead(visitor, "de")),
    gateway: "banktransfer",
    notes: "",
    referrer: null,
    registrant: null,
  } as const;
  // The newsletter has brought her.
  const link = "spring";
  yield* visitor.customer.trackingLinks.follow({ params: { slug: Slug.make(link) } });
  yield* visitor.customer.trackingLinks.begin({ params: { slug: Slug.make(link) } });
  const placed = yield* visitor.customer.orders.place({
    payload: yield* given(Placement, {
      ...placement,
      link,
      registrant,
      notes: "Please start on Monday.",
      cart: {
        products: [
          {
            productId: starter,
            parentId: null,
            quantity: 1,
            cycle: "monthly",
            domain: "toechter.example",
            choices: [],
            addons: [{ productId: storage, quantity: 3 }],
          },
        ],
        domains: Array.map(["toechter.de", "schmidt-und-toechter.org"], (name) => ({
          name,
          kind: "register" as const,
          years: 1,
          authCode: null,
          extras: [],
          nameservers: [],
          language: null,
        })),
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: "WELCOME",
      },
    }),
  });
  const invoice = yield* office.staff.staffBilling.invoice({ params: { id: placed.invoice.id } });
  yield* Bank.readIn(
    office,
    [
      {
        on: invoice.issuedOn ?? today,
        name: people[0].company,
        text: `Rechnung ${invoice.number ?? ""}`,
        reference: "SEPA 4711",
        amount: Amount.format(invoice.total.amount, invoice.total.currency.decimals),
      },
    ],
    invoice.total.currency.code,
  );
  // One of the domains is registered by hand, the other is still to be.
  const { staffDomains } = office.staff;
  const domains = yield* staffDomains.list({ query: {} });
  yield* Effect.forEach(
    Array.filter(domains.entries, ({ name }) => name === "schmidt-und-toechter.org"),
    Effect.fnUntraced(function* ({ id: domainId }) {
      const params = { id: domainId };
      const { years } = yield* staffDomains.get({ params });
      yield* staffDomains.recordWork({
        params,
        payload: { work: "register", expiresOn: CalendarDate.addYears(today, years) },
      });
    }),
  );
  // A second order waits for its money.
  const waiting = yield* visitor.customer.orders.place({
    payload: yield* given(Placement, {
      ...placement,
      cart: {
        products: [
          {
            productId: machine,
            parentId: null,
            quantity: 1,
            cycle: "annually",
            domain: "vps1.toechter.example",
            choices: [],
            addons: [],
            answers: {},
          },
        ],
        domains: [],
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: null,
      },
    }),
  });
  // And so do those of the others, so that there is a queue to work off.
  yield* Effect.forEach(
    Array.zip(Array.drop(visitors, 1), ["hanako.example", "souza.example"]),
    Effect.fnUntraced(function* ([{ customer }, domain]) {
      yield* customer.orders.place({
        payload: yield* given(Placement, {
          ...placement,
          beginsAtOnce: true,
          cart: {
            products: [
              { productId: starter, parentId: null, quantity: 1, cycle: "monthly", domain, choices: [], addons: [] },
            ],
            domains: [],
            renewals: [],
            renewedServices: [],
            renewedNames: [],
            promotion: null,
          },
        }),
      });
    }),
    { discard: true },
  );
  yield* visitor.customer.affiliate.join({ payload: { code: "lena" } });
  yield* visitor.customer.affiliate.bill({
    payload: yield* given(SelfBillingChoice, { billing: { taxNumber: "DE136695976", isTaxed: true } }),
  });
  // She wants to know more than the copy of her data tells, which she can load herself.
  yield* visitor.customer.ownData.ask({
    payload: { kind: "access", words: "Which other companies have received our address?" },
  });

  yield* office.staff.fields.addField({
    payload: yield* given(NewField, {
      ...field,
      owner: { _tag: "Department", departmentId },
      key: "domain_name",
      name: {
        en: "Domain",
        de: "Domain",
        fr: "Domaine",
        ja: "ドメイン",
        "pt-BR": "Domínio",
        "zh-Hans": "域名",
        "zh-Hant": "網域",
      },
      description: {
        en: "If it is about one.",
        de: "Falls es um eine geht.",
        fr: "Si la demande en concerne un.",
        "pt-BR": "Se for sobre um deles.",
        ja: "ドメインに関する場合のみ。",
        "zh-Hans": "如与某个域名有关。",
        "zh-Hant": "如與某個網域有關。",
      },
      shape: { _tag: "Line", most: 253, pattern: null },
    }),
  });
  yield* office.staff.fields.addField({
    payload: yield* given(NewField, {
      ...field,
      owner: { _tag: "Department", departmentId },
      key: "call_back",
      name: {
        en: "Wants to be called",
        de: "Wünscht einen Anruf",
        fr: "Souhaite être rappelé",
        "pt-BR": "Deseja receber uma ligação",
        ja: "電話を希望",
        "zh-Hans": "希望接到来电",
        "zh-Hant": "希望接到來電",
      },
      shape: { _tag: "Tick" },
      staffOnly: true,
    }),
  });
  yield* office.staff.desk.addRule({
    payload: yield* given(TicketRuleInput, {
      name: "Nobody has answered for four hours",
      enabled: true,
      conditions: {
        needs: "all",
        of: [
          { _tag: "Meaning", isNot: false, meanings: ["waiting"] },
          { _tag: "Silence", isNot: false, minutes: 240, inWorkTime: false },
        ],
      },
      does: { ...noAction, priority: "high", note: "This one has waited **too long**." },
      tells: { ...noTelling, department: true },
    }),
  });
  yield* office.staff.desk.addCannedReply({
    payload: {
      input: yield* given(CannedReplyInput, {
        category: "Domains",
        name: "Domains with umlauts",
        message: {
          en: "Hello {{name}},\n\nyes, {{fields.domain_name}} can have umlauts. Mail programs may show another name that begins with `xn--`. Both are the same.",
          de: "Guten Tag {{name}},\n\nja, {{fields.domain_name}} kann Umlaute haben. In Mailprogrammen steht vielleicht ein anderer Name, der mit `xn--` beginnt. Beide sind derselbe.",
          ja: "{{name}} 様\n\nはい、{{fields.domain_name}} にはウムラウトをお使いいただけます。メールソフトでは `xn--` で始まる名前が表示されることがありますが、どちらも同じものです。",
        },
      }),
    },
  });
  const ticket = yield* visitor.customer.tickets.open({
    payload: yield* written(TicketInput, {
      departmentId,
      subject: "Umlaute im Domainnamen",
      message: "Guten Tag,\n\nkann ich auch töchter.de registrieren?\n\nLena Schmidt",
      priority: "medium",
      serviceId: null,
      answers: { domain_name: Redacted.make("töchter.de") },
    }),
  });
  yield* office.staff.staffTickets.answer({
    params: { id: ticket.id },
    payload: yield* written(StaffReplyInput, {
      message: `Ja, gern: [töchter.de](${baseUrl}/domain-search?name=töchter.de). Nur \`toechter.de\` ist schon **vergeben**.`,
    }),
  });
  yield* office.staff.staffTickets.answer({
    params: { id: ticket.id },
    payload: yield* written(StaffReplyInput, { message: "Waits for the registrar to list the name.", internal: true }),
  });
  yield* visitor.customer.tickets.reply({
    params: { number: ticket.number },
    payload: yield* written(ReplyInput, { message: "Vielen Dank!" }),
  });
  const [ada] = yield* office.staff.projects.colleagues();
  yield* office.staff.staffTickets.edit({
    params: { id: ticket.id },
    payload: yield* given(TicketEdit, { assigneeId: ada?.id ?? null, tags: ["umlaut", "registrar"] }),
  });
  if (ada !== undefined) yield* helper(baseUrl, office, departmentId, ticket.id, ada.name);
  yield* office.staff.staffTickets.watch({ params: { id: ticket.id }, payload: { watches: true } });
  // Two wait for Lena, one of them with an offer, and one is over.
  const design = yield* visitor.customer.tickets.open({
    payload: yield* written(TicketInput, {
      departmentId,
      subject: "Neue Startseite",
      message:
        "Guten Tag,\n\nkönnen Sie uns eine neue Startseite bauen? Die alte ist zu voll geworden.\n\nLena Schmidt",
      priority: "low",
      serviceId: null,
      answers: {},
    }),
  });
  yield* office.staff.staffTickets.bill({
    params: { id: design.id },
    payload: yield* given(TicketBill, {
      description: "Neue Startseite",
      terms: { _tag: "Hours", hours: 8, rate: 6000 },
      taxable: true,
      taxClassId: null,
      offer: { details: "Entwurf, Umsetzung und eine Runde mit Änderungen.", dueOn: null },
    }),
  });
  const overwritten = yield* visitor.customer.tickets.open({
    payload: yield* written(TicketInput, {
      departmentId,
      subject: "Alte Fassung einer Seite",
      message: "Guten Tag,\n\nich habe eine Seite überschrieben. Gibt es davon noch eine Sicherung?\n\nLena Schmidt",
      priority: "high",
      serviceId: null,
      answers: {},
    }),
  });
  yield* visitor.customer.tickets.share({
    params: { number: overwritten.number },
    payload: yield* given(CopiesInput, { copies: ["jonas@example.com"] }),
  });
  yield* office.staff.staffTickets.answer({
    params: { id: overwritten.id },
    payload: yield* written(StaffReplyInput, {
      message: "Ja, von jedem der letzten 30 Tage. **Welche Seite** ist es, und welchen Tag sollen wir zurückholen?",
    }),
  });
  const forwarded = yield* visitor.customer.tickets.open({
    payload: yield* written(TicketInput, {
      departmentId,
      subject: "Rechnungen an meine Kanzlei",
      message: "Können Sie die Rechnungen auch gleich an meine Kanzlei schicken?",
      priority: "low",
      serviceId: null,
      answers: {},
    }),
  });
  yield* office.staff.staffTickets.answer({
    params: { id: forwarded.id },
    payload: yield* written(StaffReplyInput, {
      message: "Gern. Tragen Sie die Kanzlei unter **Kontakte** ein, und wählen Sie dort die Kopien der Rechnungen.",
    }),
  });
  const over = { params: { number: forwarded.number } };
  yield* visitor.customer.tickets.close(over);
  const { opinion, replies } = yield* visitor.customer.tickets.get(over);
  yield* Effect.forEach(
    Array.filter(replies, ({ author }) => author === "staff"),
    ({ id: replyId }) =>
      visitor.customer.tickets.rate({ params: { ...over.params, replyId }, payload: { isUseful: true } }),
  );
  yield* visitor.customer.tickets.judge({
    ...over,
    payload: yield* given(OpinionInput, {
      scores: Array.map(opinion?.scores ?? [], ({ adminId }) => ({ adminId, score: 5 as const })),
      comment: "Schnell und klar.",
    }),
  });
  const asked = yield* office.staff.staffTickets.openForGuest({
    payload: yield* written(TicketForGuestInput, {
      departmentId,
      priority: "medium",
      subject: "Can I pay by invoice?",
      message: "We are a school and cannot pay by card.",
      name: "Amélie Laurent",
      email: "amelie@example.com",
      language: "fr",
      answers: {},
    }),
  });
  yield* office.staff.staffTickets.answer({
    params: { id: asked.id },
    payload: yield* written(StaffReplyInput, {
      message: "Oui, bien sûr. Choisissez « Virement bancaire » lors de la commande : la facture arrive par e-mail.",
    }),
  });
  yield* office.staff.staffTickets.plan({
    params: { id: asked.id },
    payload: yield* given(TicketPlanInput, {
      dueAt: DateTime.add(yield* DateTime.now, { days: 2 }),
      skipsRestDays: true,
      conditions: { needs: "all", of: [{ _tag: "Replied", isNot: true }] },
      tells: noTelling,
      does: {
        ...noAction,
        answer: "Avez-vous pu passer commande ? Si quelque chose vous manque encore, répondez simplement à ce message.",
      },
    }),
  });

  const advice = yield* office.staff.staffBilling.addInvoice({
    params: { id },
    payload: yield* given(Composition, {
      services: [],
      domains: [],
      billables: [],
      lines: [{ description: "Beratung, 2,5 Stunden", amount: 22_500, taxable: true, taxClassId: null }],
      due: CalendarDate.addDays(today, 14),
      notes: "",
      isDraft: false,
      notify: true,
    }),
  });
  // Half an hour too much was written down.
  const { lines } = yield* office.staff.staffBilling.invoice({ params: { id: advice } });
  yield* office.staff.staffBilling.addCreditNote({
    params: { id: advice },
    payload: yield* given(CreditNoteInput, {
      lines: Array.map(lines, (line) => ({ id: line.id, amount: 4500 })),
      reason: "Es waren nur 2 Stunden",
      time: null,
      notify: true,
    }),
  });
  // Lena says herself what her credit is used for. She was given something for the trouble, and wants to have most of it on
  // her bank account. What is left is less than any of her invoices, so that there is always a rest to pay.
  const charging = Struct.omit(yield* visitor.customer.billing.charging(), ["currency", "isByHand"]);
  yield* visitor.customer.billing.chooseCharging({ payload: { ...charging, usesCredit: false } });
  yield* office.staff.staffBilling.adjustCredit({
    params: { id },
    payload: yield* given(CreditChange, {
      _tag: "Given",
      cause: "compensation",
      amount: 2500,
      note: "Für den Ausfall am Wochenende",
      notify: true,
    }),
  });
  yield* visitor.customer.billing.requestPayout({
    payload: yield* given(PayoutWish, {
      amount: 2000,
      account: { holder: "Lena Schmidt", number: "DE89 3704 0044 0532 0130 00", bank: "", bic: "" },
    }),
  });
  // A program of hers fetches the invoices for the accountant, and can do nothing else.
  yield* visitor.customer.ownKeys.add({
    payload: yield* given(CustomerKeyInput, {
      description: "Belege für die Kanzlei",
      permissions: ["billing"],
      networks: [],
      days: 365,
      mayChange: false,
    }),
  });
  // Work by the hour comes with the next invoice that Lena gets anyway.
  yield* office.staff.staffBilling.addBillable({
    params: { id },
    payload: yield* given(BillableInput, {
      description: "Pflege der Websites",
      doneOn: null,
      worth: { _tag: "Hours", hours: 1.5, rate: 9000 },
      taxable: true,
      taxClassId: null,
      plan: { _tag: "NextInvoice" },
      note: "",
    }),
  });
  // What everybody who deals with Lena should know.
  yield* office.staff.customerNotes.add({
    params: { id },
    payload: yield* given(NoteInput, {
      text: "Pays by **bank transfer** only. Wants a call before anything on toechter.de changes.",
      sticky: true,
    }),
  });
  // Lena is asked to pay all that is open with one payment.
  yield* office.staff.staffBilling.gatherInvoices({
    params: { id },
    payload: yield* given(StaffPaymentLinkInput, {
      invoices: [waiting.invoice.id, advice],
      recipient: lena,
      days: 14,
      isEnclosed: true,
    }),
  });
  const quote = yield* office.staff.staffQuotes.add({
    payload: yield* given(QuoteInput, {
      recipient: { _tag: "Customer", id },
      subject: "Umzug von drei Websites",
      validUntil: CalendarDate.addDays(today, 30),
      introduction:
        "Gern übernehmen wir den Umzug Ihrer drei Websites. Vorher richten wir bei uns eine Kopie ein, die Sie in Ruhe prüfen können.",
      lines: [
        {
          description: "Umzug einer Website",
          details: "Mit Datenbank, Postfächern und Weiterleitungen",
          quantity: 3,
          unitPrice: 4900,
          discount: 10_000,
          taxable: true,
          taxClassId: null,
        },
      ],
      deposit: { share: 30_000, restAfter: 14 },
      steps: [
        { name: "Kopie einrichten", begins: "Zahlung der Anzahlung", takes: "2 Werktage" },
        { name: "Prüfen", begins: "Kopie ist fertig", takes: "1 Woche" },
        { name: "Domains umstellen", begins: "Freigabe", takes: "1 Wochenende" },
      ],
      notes: "Der Umzug findet an einem Wochenende statt.",
      staffNotes: "Die Zugangsdaten schickt uns die bisherige Agentur.",
    }),
  });
  yield* office.staff.staffQuotes.send({ params: { id: quote }, payload: {} });
  // Somebody without an account gets one as soon as this is accepted, and the machines are ordered with it.
  const offer = yield* office.staff.staffQuotes.add({
    payload: yield* given(QuoteInput, {
      recipient: {
        _tag: "Prospect",
        prospect: {
          name: "Samir Nasser",
          company: "Nasser Studio",
          email: samir,
          address: {
            country: "IE",
            area: "",
            locality: "Dublin",
            district: "",
            postcode: "D02 X285",
            sortingCode: "",
            lines: ["12 Fade Street"],
          },
          taxId: "",
          language: "en",
        },
        currency: "EUR",
      },
      subject: "Three servers for a shop",
      validUntil: CalendarDate.addDays(today, 21),
      introduction: "One server each for the shop, its database and its copies, as discussed on the phone.",
      lines: [
        {
          description: "VPS S",
          details: "2 cores, 4 GB of memory",
          quantity: 3,
          unitPrice: 9000,
          discount: 10_000,
          taxable: true,
          taxClassId: null,
          product: { productId: machine, cycle: "annually", domain: null },
        },
      ],
      deposit: null,
      steps: [],
      notes: "",
      staffNotes: "Wants to open in spring.",
    }),
  });
  yield* office.staff.staffQuotes.send({ params: { id: offer }, payload: {} });

  const { projects, projectSetup } = office.staff;
  // Whoever orders the move of a website gets a project with these tasks.
  yield* projectSetup.addTaskList({
    payload: yield* given(TaskListInput, {
      name: "Site migration",
      productId: migration,
      way: "Fixed",
      responsible: "fewest",
      tasks: [
        { title: "List the sites and mailboxes", days: 0, assigneeId: null },
        { title: "Set up the account", days: 1, assigneeId: null },
        { title: "Copy files and databases", days: 2, assigneeId: null },
        { title: "Customer checks the copy", days: 4, assigneeId: null },
        { title: "Switch the domain", days: 5, assigneeId: ada?.id ?? null },
        { title: "Watch for a week, then tidy up", days: 12, assigneeId: null },
      ],
    }),
  });
  yield* projectSetup.addTaskList({
    payload: yield* given(TaskListInput, {
      name: "Online shop",
      productId: null,
      way: "Hours",
      responsible: null,
      tasks: [
        { title: "Set up the shop", days: 3, assigneeId: null },
        { title: "Connect payments", days: 5, assigneeId: null },
        { title: "Place a test order", days: 6, assigneeId: null },
      ],
    }),
  });

  // The move is planned as a project, which Lena follows in her account.
  const moving = yield* projects.create({
    payload: yield* given(ProjectInput, {
      title: "Umzug von drei Websites",
      customerId: id,
      assigneeId: ada?.id ?? null,
      status: "open",
      startsOn: today,
      dueOn: CalendarDate.addDays(today, 21),
      serviceId: null,
      draft: "https://kopie.toechter.example/",
      costs: { terms: { _tag: "Hours", rate: null }, hours: 8 },
      ticketId: null,
      invoiceId: null,
      taskListId: null,
      tasks: Array.map(
        [
          { title: "Kopie der Websites einrichten", dueOn: CalendarDate.addDays(today, 7) },
          {
            title: "Kopie prüfen",
            dueOn: CalendarDate.addDays(today, 14),
            assigneeId: "customer",
            checklist: ["Alle Seiten sind da", "Bilder und Preise stimmen", "Eine Testbestellung kommt an"],
          },
          { title: "Umzug am Wochenende", dueOn: CalendarDate.addDays(today, 21) },
        ],
        (task) => ({ assigneeId: ada?.id ?? null, checklist: [], ...task }),
      ),
    }),
  });
  const {
    tasks: [copied],
  } = yield* projects.get({ params: { id: moving } });
  if (ada !== undefined && copied !== undefined) {
    yield* projects.enterTime({
      params: { id: moving },
      payload: yield* given(TimeInput, {
        adminId: ada.id,
        taskId: copied.id,
        span: { _tag: "Day", day: today, minutes: 105 },
        note: "Dateien, Datenbanken und die Umleitung alter Adressen",
        isCharged: true,
      }),
    });
    yield* projects.tick({ params: { id: moving, taskId: copied.id }, payload: { isDone: true } });
  }
  yield* projects.post({
    params: { id: moving },
    payload: yield* written(ProjectMessageInput, {
      message: "Die Kopie Ihrer Websites ist eingerichtet. Die Zugangsdaten zum Prüfen kommen gleich per E-Mail.",
      toCustomer: true,
    }),
  });
  yield* reducing(office, machine, today);
  yield* raising(office, starter, today);
  yield* office.staff.logs.orderDaily({ payload: { tasks: null } });
  // Somebody has moved websites, and looks where their names lead now.
  yield* office.staff.logs.orderDaily({ payload: { tasks: ["look"] } });
  return lettersAbout(ticket.number);
});

/**
 * Has the panel in Tokyo set up all hosting from now on, and Lena's website be there already. The sample leaves that out,
 * as only some who fill an installation with it have a panel that answers.
 */
export const placeHosting = Effect.fn("Sample.placeHosting")(function* ({
  staff: { catalog, setup, staffServices },
}: Browser) {
  const hosting = Array.filter(yield* catalog.products(), ({ kind }) => kind === "hosting");
  const placed = yield* Effect.forEach(hosting, ({ id, place }) =>
    Effect.gen(function* () {
      const params = { id };
      const before = yield* catalog.product({ params });
      const settings = {
        package: place?.slug ?? "",
        dedicatedIp: false,
        reseller: false,
        resellerAccounts: null,
        resellerDiskGigabytes: null,
        resellerTrafficGigabytes: null,
        oversell: false,
        keepDns: false,
      };
      const delivery = { _tag: "Account", plan: { name: "cpanel", settings }, serverGroup: "shared" } as const;
      yield* catalog.editProduct({ params, payload: { ...before, delivery, upgrades: [] } });
      return { params, payload: { ...before, delivery } };
    }),
  );
  // Customers can switch between them once all are at the panel.
  yield* Effect.forEach(placed, (product) => catalog.editProduct(product), { discard: true });
  const [server] = yield* setup.servers();
  const { entries } = yield* staffServices.list({ query: { search: "toechter.example", status: "active" } });
  yield* Effect.forEach(entries, ({ id }) =>
    Effect.gen(function* () {
      const params = { id };
      const { billing: _, ...service } = yield* staffServices.get({ params });
      // Its add-on has the same domain, and is not at the panel.
      if (service.parent !== null) return;
      const place = { serverId: server?.id ?? null, username: "toechter" };
      yield* staffServices.edit({ params, payload: { ...service, ...place, firstAmount: service.first.amount } });
    }),
  );
});
