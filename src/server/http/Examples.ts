/**
 * A value for each schema of the API, as somebody could send or get it. A
 * field gets what its name stands for, or else the first of a few plain values
 * that its schema takes. So an example is never one that would be refused.
 */
import { Array, Option, pipe, Predicate, Record, Schema, SchemaAST, String, Struct } from "effect";

import { exactly } from "#domain/api/Protocol";
import { Settings, SettingsForm } from "#domain/Settings";

type Json = Schema.Json;

const id = "0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708";
const another = "0193b2c4-6a1b-7c2d-83e4-f5061728394a";

const letter: Json = { en: { subject: "News of your website", body: "It is faster now." } };

/** What fields stand for, by their names. Where a name has several meanings, what has the field comes before it. */
const meant: Readonly<Record<string, ReadonlyArray<Json>>> = {
  about: [{ en: "Customers pay on a page of Stripe, by card or in any other way that you switch on there." }],
  accessKey: ["AKIAIOSFODNN7EXAMPLE"],
  account: ["example"],
  "account.number": ["DE02 1203 0000 0000 2020 51"],
  "activity.order": ["6388789524"],
  "activity.ticket": ["GTXLKQ97"],
  "addon.product": [{ en: "Backups" }],
  address: ["192.0.2.10"],
  admin: ["Ada"],
  "admin.name": ["Ada"],
  "affiliate.code": ["7kxq2m"],
  amount: [18_000],
  "application.name": ["Forum"],
  area: ["BE", ""],
  "area.name": ["Bavaria"],
  assignee: ["Ada"],
  "assignee.name": ["Ada"],
  "attachment.name": ["error.log"],
  authCode: ["Kx7-29fQ-m4Tz"],
  author: ["Ada"],
  "author.name": ["Ada"],
  backup: ["kim.2026-12-20_05-10-02.tar"],
  bank: ["Example Bank"],
  bic: ["BYLADEM1001"],
  billingAddress: ["Invalidenstraße 116, 10115 Berlin, Germany"],
  body: ["Every page has taken ten seconds since this morning."],
  brandColor: ["#0a6549"],
  "buyer.address": [["Invalidenstraße 116", "10115 Berlin"]],
  by: ["Ada"],
  "by.name": ["Ada"],
  "campaign.name": ["News in spring"],
  "cart.promotion": ["SPRING"],
  category: ["Invoices"],
  certificate: [Array.join(Array.replicate("0A", 32), ":")],
  changedBy: ["Ada"],
  code: ["EUR", "407118"],
  "colleague.name": ["Ada"],
  column: ["customer"],
  "column.name": ["Amount"],
  company: ["Lee Consulting"],
  companyEmail: ["billing@example.com"],
  companyName: ["Example Hosting"],
  companyTaxId: ["DE136695976"],
  "correction.number": ["CN-1024"],
  "correction.total": [1_800],
  country: ["DE"],
  createdBy: ["Ada"],
  credit: [0],
  currency: ["EUR"],
  "customer file.name": ["contract.pdf"],
  "customer group.name": ["Resellers"],
  cycle: ["monthly"],
  decimals: [2],
  department: [{ en: "Support" }],
  "department.name": ["Support", { en: "Support" }],
  description: ["Web hosting"],
  "desk.name": ["Support", { en: "Support" }],
  digest: ["3A7F91C40E5BD28644AF17E9B0C358D16E02B7D9F4138CA5570B2E61C98D4AF3"],
  district: [""],
  domain: ["example.com"],
  "domain.code": ["Kx7-29fQ-m4Tz"],
  draft: [letter],
  drafts: [letter],
  "editor.name": ["Ada"],
  email: ["kim@example.com"],
  endedAt: ["2026-12-20T10:00:00.000Z"],
  endsAt: ["10:00", "2026-12-20T04:00:00.000Z"],
  error: ["The connection failed (ECONNREFUSED)."],
  events: [["checkout.session.completed"]],
  "export.name": ["Customers in Germany"],
  extension: [".com"],
  familyName: ["Lee"],
  "field.hint": [{ en: "In the Stripe Dashboard under Developers > API keys. It begins with sk_ or rk_." }],
  "field.input": [{ _tag: "Secret", lines: false }],
  "field.label": [{ en: "Secret key" }],
  "field.name": ["secretKey"],
  fingerprint: ["SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU"],
  "file.name": ["error.log"],
  "follow up.name": ["Three days after an order"],
  format: ["INV-{NUMBER}"],
  gateway: ["banktransfer"],
  givenName: ["Kim"],
  "group.name": ["Resellers"],
  holder: ["Example Hosting"],
  "hook.name": ["Accounting"],
  "hook.secret": ["whsec_C2FVsBQIhrscChlQIMV+b5sSYspob7oD"],
  host: ["server1.example.com"],
  hostName: ["server1.example.com"],
  hostname: ["server1.example.com"],
  "identity provider.name": ["Example ID"],
  invoice: ["INV-1024"],
  "invoice.hold": [null],
  "invoice.number": ["INV-1024"],
  "invoice.status": ["unpaid"],
  invoices: [[id, another]],
  ip: ["203.0.113.7"],
  isConfirmed: [true],
  isLast: [true],
  "item.name": ["Web hosting"],
  // The checksum of this key is wrong, so that nobody takes it for one that has leaked.
  key: [
    "tax_office",
    "wsctl_exampleexampleexampleexampleexampleexamplee000000",
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExampleExampleE",
  ],
  "key.id": ["office"],
  "key.name": ["office"],
  "key.type": ["ED25519"],
  label: [{ en: "Stripe" }],
  "label.name": ["To check"],
  language: ["en"],
  leitwegId: ["04011000-1234512345-06"],
  limitMegabytes: [1024],
  line: ["Invalidenstraße 116"],
  "line.name": ["Web hosting"],
  link: ["https://my.example.com/admin/invoices/0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708"],
  locality: ["Berlin"],
  location: ["Frankfurt"],
  "mail template.name": ["Planned work"],
  mandate: ["7KXQ2MB4T9WA"],
  "mandate.number": ["DE02 1203 0000 0000 2020 51"],
  mailbox: ["info@example.com", "info"],
  "mailbox.address": ["info@example.com"],
  message: ["Every page has taken ten seconds since this morning."],
  messages: [["InvoiceReminder", "InvoiceOverdue"]],
  "method.name": ["Bank transfer"],
  minutes: [30],
  month: ["2026-11"],
  name: ["Kim Lee", "stripe"],
  note: [""],
  notes: [""],
  "notifications.before": ["webhookSecret"],
  now: [["ns1.example.org", "ns2.example.org"]],
  number: ["INV-1024", "ABCD2345"],
  "order.number": ["6388789524"],
  organization: ["Lee Consulting"],
  origin: ["@nmnmcc/wsctl-stripe"],
  owner: ["Kim Lee"],
  "package.name": ["starter"],
  packageName: ["starter"],
  paid: [0],
  password: ["correct horse battery staple"],
  "payee.number": ["DE02 1203 0000 0000 2020 51"],
  "payment.method": [""],
  phone: ["+4930123456"],
  pin: ["407118"],
  "plan.name": ["Starter"],
  plugin: ["stripe"],
  postal: ["Lee Consulting\nInvalidenstraße 116\n10115 Berlin"],
  postcode: ["10115"],
  postcodes: ["\\d{5}"],
  "project.name": ["New website"],
  promotion: ["SPRING"],
  "promotion.code": ["SPRING"],
  // The example of an event comes again, and what is published takes place once.
  publish: [null],
  purchaseOrder: ["PO-2026-118"],
  quotaMegabytes: [1024],
  "quote.number": ["QU-1024"],
  rate: [19_000],
  reason: ["Kim Lee has asked for it on the phone"],
  "recipient.name": ["Kim Lee"],
  "reduction.code": ["SPRING"],
  reference: ["2026-12-20/0042"],
  referrer: ["7kxq2m"],
  region: ["eu-central-1"],
  registeredOn: ["2025-12-20"],
  secret: ["JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"],
  "secret.name": ["secretKey"],
  "seller.address": [["Kastanienallee 5", "10435 Berlin"]],
  "seller.company": ["Example Hosting"],
  "seller.name": [""],
  "selling.number": ["6388789524"],
  secrets: [["secretKey", "webhookSecret"]],
  "server.name": ["Server 1"],
  "service.status": ["active"],
  "sign in.code": ["407118"],
  signature: ["Kind regards\nAda"],
  slug: ["web-hosting"],
  sortingCode: [""],
  startedAt: ["2026-12-20T09:00:00.000Z"],
  startsAt: ["09:00", "2026-12-20T02:00:00.000Z"],
  "store.name": ["Backups"],
  subject: ["The website is slow"],
  subtotal: [15_126],
  tag: ["urgent"],
  target: [["ns1.example.net", "ns2.example.net"]],
  "tax id check.number": ["DE136695976"],
  "tax.amount": [2_874],
  "tax.base": [15_126],
  "tax.name": ["VAT", { en: "VAT" }],
  taxId: ["DE136695976", ""],
  "ticket.number": ["GTXLKQ97"],
  tickets: [[id, another]],
  timeZone: ["Europe/Berlin"],
  title: [{ en: "Web hosting" }, "Web hosting"],
  token: ["8zJ0c1Yx5sQvT2mKp7Lh"],
  trouble: ["The connection failed (ECONNREFUSED)."],
  "trouble.detail": ["The connection failed (ECONNREFUSED)."],
  until: ["2026-12-20"],
  url: ["https://my.example.com/invoices"],
  usedMegabytes: [312.5],
  username: ["kimlee"],
  usualPackage: ["starter"],
  value: ["kim@example.com"],
  version: ["0.1.0"],
  website: ["example.com"],
  // One entry of the plan of the daily work: a task and the record that it is for.
  what: [[`remind~${id}`]],
  year: ["2026"],
};

/** The rest, with what is most telling first. */
const plain: ReadonlyArray<Json> = [
  "Web hosting",
  { en: "Web hosting" },
  id,
  "2026-12-20T13:43:49.553Z",
  "2026-12-20",
  "example.com",
  "kim@example.com",
  "https://example.com/",
  "192.0.2.10",
  "192.0.2.0/24",
  "DE",
  "EUR",
  "en",
  "example",
  "12:00",
  "+4930123456",
  "0123456789abcdef0123456789abcdef",
  "123456",
  "1",
  "false",
  1,
  18_000,
  0,
  false,
  true,
  null,
  "",
  {},
  [],
  // The settings with which an installation begins, as the form has them.
  ...Option.toArray(
    Option.flatMap(Schema.decodeOption(Settings)({}), (settings) =>
      Schema.encodeOption(Schema.toCodecJson(SettingsForm))(Struct.omit(settings, ["sendMails"])),
    ),
  ),
];

/** What contains itself ends here. */
const deepest = 12;

const takes = (ast: SchemaAST.AST): ((value: Json) => boolean) => {
  const decode = Schema.decodeUnknownOption(Schema.make<Schema.Codec<unknown>>(ast), exactly);
  return (value) => Option.isSome(decode(value));
};

/** What one of several is called that have a name together, such as an address among addresses. */
export const singular = (name: string): string =>
  pipe(name, String.replace(/ies$/, "y"), String.replace(/(?<=ss|x)es$|(?<!s)s$/, ""));

/** The names of the fields that lead to a value, the last first. */
type Names = ReadonlyArray<string>;

const valueFor = (ast: SchemaAST.AST, names: Names): Option.Option<Json> => {
  const isTaken = takes(ast);
  const [name = "", ...holders] = names;
  return pipe(
    // What is nearest says most: the number of an entry in a list of orders is that of an order.
    Array.findFirst(
      [...Array.flatMap(holders, (holder) => meant[`${holder}.${name}`] ?? []), ...(meant[name] ?? [])],
      isTaken,
    ),
    Option.orElse(() => Option.filter(composed(ast, names), isTaken)),
    Option.orElse(() => Array.findFirst(plain, isTaken)),
  );
};

/** What consists of other values gets one of each. What may be left out is. */
const composed = (ast: SchemaAST.AST, names: Names): Option.Option<Json> => {
  if (names.length > deepest) return Option.none();
  const sent = ast.encoding === undefined ? ast : SchemaAST.toEncoded(ast);
  const [name = "", ...holders] = names;
  switch (sent._tag) {
    case "Suspend":
      return valueFor(sent.thunk(), names);
    case "Union": {
      // Something shows more than nothing does.
      const types = [
        ...Array.filter(sent.types, Predicate.not(SchemaAST.isNull)),
        ...Array.filter(sent.types, SchemaAST.isNull),
      ];
      return Option.firstSomeOf(Array.map(types, (type) => valueFor(type, names)));
    }
    case "Arrays": {
      const one = [singular(name), ...holders];
      // What may follow those that have to be there would only be the same again.
      const parts = Array.isReadonlyArrayNonEmpty(sent.elements) ? sent.elements : sent.rest;
      return Option.some(Array.getSomes(Array.map(parts, (part) => valueFor(part, one))));
    }
    case "Objects":
      return Option.map(
        Option.all(
          Array.flatMap(sent.propertySignatures, ({ name: key, type }) => {
            const field = globalThis.String(key);
            return SchemaAST.isOptional(type)
              ? []
              : [Option.map(valueFor(type, [field, ...names]), (value) => [field, value] as const)];
          }),
        ),
        Record.fromEntries,
      );
    case "Literal":
      return Schema.is(Schema.Json)(sent.literal) ? Option.some(sent.literal) : Option.none();
    default:
      return Option.none();
  }
};

/** `about` is what the whole is, such as an `order`, by which its own fields get what they stand for. */
export const exampleOf = (schema: Schema.Constraint, about = ""): Option.Option<Json> =>
  valueFor(Schema.toCodecJson(schema).ast, about === "" ? [] : [about]);
