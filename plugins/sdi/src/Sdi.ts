/**
 * The Sistema di Interscambio (SdI) of the tax administration of Italy. No invoice of a company in Italy is issued before it
 * has gone through it. wsctl speaks to it by certified mail (PEC), which is the only way without an accreditation: a mail
 * with the file goes there, and receipts come back into the same mailbox.
 *
 * https://www.fatturapa.gov.it and https://www.agenziaentrate.gov.it/portale/schede/comunicazioni/fatture-e-corrispettivi
 */
import { Domain, InvoiceSystem, Mailbox, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Cache, DateTime, Duration, Effect, Exit, Option, pipe, Schema, Stream, String, Struct } from "effect";
import { Digest } from "effect/crypto";

import * as Invoice from "./Invoice.ts";
import * as Receipts from "./Receipts.ts";
import { italy, schemes } from "./Taxes.ts";

const settings = Schema.Struct({
  fiscalCode: Setting.Line.check(
    Schema.isPattern(/^(?:\d{11}|[A-Z0-9]{16})$/u, {
      expected: "a codice fiscale of 11 digits, or of 16 letters and digits",
    }),
  ),
  regime: Setting.Choice(schemes),
  oneStopShop: Setting.Flag,
  rea: Setting.OptionalLine.check(
    Schema.isPattern(/^(?:[A-Z]{2}-\d{1,20})?$/u, { expected: "an office and a number such as MI-1234567" }),
  ),
  sdiAddress: Setting.Email.check(
    Schema.isPattern(new RegExp(`@${String.replaceAll(".", "\\.")(Receipts.domain)}$`, "u"), {
      expected: `an address that ends with @${Receipts.domain}`,
    }),
  ),
  address: Setting.Email,
  username: Setting.OptionalLine,
  password: Setting.Secret,
  smtpHost: Setting.Host,
  imapHost: Setting.Host,
});

/** A file that was made: its name, and its SHA-256, by which receipts tell it from others. */
const File = Schema.Struct({ name: Schema.String, hash: Schema.String });

/** What is kept of a file, beside its text. */
const Memory = Schema.Struct({
  ...File.fields,
  /** It counts up with every file, whatever document it is of. */
  order: Schema.Int,
  /** The other files of the same document, which SdI has refused or never answered for. */
  earlier: Schema.Array(File),
  /** When the first one was made. */
  since: Domain.CalendarDate,
});
type Memory = typeof Memory.Type;
const remembered = (memory: Schema.Json) => Schema.decodeUnknownOption(Memory)(memory);
const recalled = (memory: Schema.Json) => Effect.orDie(Schema.decodeUnknownEffect(Memory)(memory));

/**
 * The five signs that tell the files of a company apart. They count up and begin far from zero, where the programs begin
 * from which the company has sent before.
 */
const signOf = (order: number): string =>
  String.toUpperCase((globalThis.Number.parseInt("W0000", 36) + order).toString(36));

const nameOf = (fiscalCode: string, order: number): string => `IT${fiscalCode}_${signOf(order)}.xml`;

/** SdI answers within five days. */
const patience = Duration.days(5);

/** The law gives twelve days for an invoice. */
const daysToSend = 12;

/** What SdI says to a file whose name it has seen already, and to a document whose number it has taken already. */
const nameKnown = "00002";
const documentKnown = "00404";

const portal = "“Fatture e corrispettivi” of the Agenzia delle Entrate";

/** What has come of a file, as far as the mailbox tells. */
type Fate =
  | { readonly _tag: "Unknown" }
  | { readonly _tag: "Issued"; readonly id: string | null; readonly isDelivered: boolean }
  | { readonly _tag: "Rejected"; readonly words: string }
  /** It was refused only for what was sent before, which can have been the same file. */
  | { readonly _tag: "Repeated"; readonly codes: ReadonlyArray<string>; readonly words: string };

const isBefore = (code: string): boolean => code === nameKnown || code === documentKnown;

const fateIn = ({ id, verdict }: Receipts.Receipt): Fate => {
  if (verdict._tag === "Issued") return { _tag: "Issued", id: id || null, isDelivered: verdict.isDelivered };
  const codes = Array.map(verdict.errors, ({ code }) => code);
  const words = Array.join(
    Array.map(verdict.errors, ({ code, description }) => `${code} ${description}`),
    "; ",
  );
  return Array.isReadonlyArrayNonEmpty(codes) && Array.every(codes, isBefore)
    ? { _tag: "Repeated", codes, words }
    : { _tag: "Rejected", words: words === "" ? "SdI has refused the file and says no reason." : words };
};

/**
 * What has come of a file. The same one is sent twice if nobody knows whether the first mail has gone out, and is then taken
 * once and refused once. So a receipt counts by what it says, and not by when it came.
 */
const fateOf =
  (receipts: ReadonlyArray<Receipts.Receipt>) =>
  ({ hash, name }: typeof File.Type): Fate => {
    const fates = Array.map(
      Array.filter(receipts, (receipt) => receipt.name === name && receipt.hash === hash),
      fateIn,
    );
    const first = (tag: Fate["_tag"]) => Array.findFirst(fates, ({ _tag }) => _tag === tag);
    return pipe(
      first("Issued"),
      Option.orElse(() => first("Rejected")),
      Option.orElse(() => first("Repeated")),
      Option.getOrElse((): Fate => ({ _tag: "Unknown" })),
    );
  };

/** Whether SdI can have issued the document by this file without anybody here knowing it. */
const isOpen = (fate: Fate): boolean =>
  fate._tag === "Unknown" || (fate._tag === "Repeated" && Array.contains(fate.codes, nameKnown));

/** What the copy of the customer says, which is not the invoice itself. */
const markOf = (id: string | null, isAway: boolean): InvoiceSystem.Mark => ({
  code: "",
  above: "",
  below: `Copia della fattura elettronica trasmessa al Sistema di Interscambio.${
    isAway
      ? " Non è stato possibile recapitare l'originale, che è a disposizione nell'area riservata del sito dell'Agenzia delle Entrate."
      : ""
  }`,
  isOnTop: false,
  facts: id === null ? [] : [{ label: "Identificativo SdI", value: id }],
});

/** Where servers for mail with TLS listen, those for certified mail as well. */
const ports = { smtp: 465, imap: 993 };

/** What tells a mail from another one with the same file. */
const letterOf = (file: string, sentAt: DateTime.Utc): string =>
  `${String.replace(/\.xml$/u, "")(file)}.${DateTime.toEpochMillis(sentAt)}`;

export const sdi = InvoiceSystem.make({
  country: italy,
  currency: Domain.CurrencyCode.make("EUR"),
  isAwaited: true,
  isChained: false,
  isAddressed: true,
  most: 1,
  settings,
  open: Effect.fnUntraced(function* ({
    address,
    fiscalCode,
    imapHost,
    oneStopShop,
    password,
    rea,
    regime,
    sdiAddress,
    smtpHost,
    username,
  }) {
    const mailbox = yield* Mailbox.Mailbox;
    const digest = yield* Digest.Digest;
    const account: Mailbox.Account = {
      address,
      smtp: { hostname: smtpHost, port: ports.smtp },
      imap: { hostname: imapHost, port: ports.imap },
      user: username || address,
      password,
    };

    /** What the mailbox tells since a day. Documents are asked for one after the other, and it is read once for all of them. */
    const told = yield* Cache.makeWith(
      (since: Domain.CalendarDate) =>
        mailbox.read(account, { since, among: Receipts.among }).pipe(
          Stream.mapEffect(Receipts.toldBy),
          Stream.runCollect,
          Effect.map((all) => ({
            receipts: Array.flatMap(all, ({ receipts }) => receipts),
            undelivered: Array.flatMap(all, ({ undelivered }) => undelivered),
          })),
        ),
      { capacity: 16, timeToLive: (exit) => (Exit.isSuccess(exit) ? "1 minute" : 0) },
    );

    const outcomeOf = Effect.fnUntraced(function* ({ document, memory, reference }: InvoiceSystem.Sent) {
      const file = yield* recalled(memory);
      const { receipts, undelivered } = yield* Cache.get(told, Domain.Days.addDays(file.since, -1));
      const own = fateOf(receipts)(file);
      const earlier = Array.map(file.earlier, fateOf(receipts));
      const isHere = document.buyer.address.country === italy;
      for (const fate of [own, ...earlier]) {
        if (fate._tag === "Issued") {
          const mark = markOf(fate.id, isHere && !fate.isDelivered);
          return { state: "accepted", registered: fate.id, mark } satisfies InvoiceSystem.Outcome;
        }
      }
      const sentAt = DateTime.makeUnsafe(reference);
      const isLate = Duration.isGreaterThanOrEqualTo(DateTime.distance(sentAt, yield* DateTime.now), patience);
      const sent = { state: "sent", reference } satisfies InvoiceSystem.Outcome;
      switch (own._tag) {
        case "Rejected":
          return { state: "refused", detail: own.words } satisfies InvoiceSystem.Outcome;
        case "Repeated": {
          const isKnown = Array.contains(own.codes, documentKnown);
          if (isKnown && !Array.some([own, ...earlier], isOpen)) {
            const detail = `${own.words}. SdI has another document with this number, which wsctl did not send. Look for it in ${portal}.`;
            return { state: "refused", detail } satisfies InvoiceSystem.Outcome;
          }
          if (!isLate) return sent;
          return isKnown
            ? // It has taken the document, and only its receipt is lost.
              ({ state: "accepted", registered: null, mark: markOf(null, false) } satisfies InvoiceSystem.Outcome)
            : ({
                state: "refused",
                detail: `${own.words}. SdI has had this file before, and its receipt has not come for 5 days. Look for it in ${portal}, and mark it as accepted with its number there if it was issued. Otherwise try again, which never issues a document twice.`,
              } satisfies InvoiceSystem.Outcome);
        }
        case "Unknown": {
          const letter = String.toLowerCase(Mailbox.messageIdOf(account, letterOf(file.name, sentAt)));
          // If it has come there after all, SdI says of the same file that it knows its name.
          return isLate || Array.contains(undelivered, letter)
            ? ({ state: "waiting" } satisfies InvoiceSystem.Outcome)
            : sent;
        }
        default:
          return sent;
      }
    });

    return {
      inbox: null,
      trial: mailbox.check(account),
      write: Effect.fnUntraced(function* (document, { last, now, refused }) {
        const order = Option.match(Option.flatMap(Option.fromNullOr(last), remembered), {
          onNone: () => 1,
          onSome: (before) => before.order + 1,
        });
        const seller = { fiscalCode, regime, rea, isOneStop: oneStopShop };
        const content = yield* Invoice.write(document, seller, signOf(order));
        const before = Array.getSomes(Array.map(refused, remembered));
        const memory: Memory = {
          name: nameOf(fiscalCode, order),
          hash: yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(content)),
          order,
          earlier: Array.map(before, Struct.pick(["name", "hash"])),
          since: before[0]?.since ?? Domain.Days.fromMidnight(DateTime.startOf(now, "day")),
        };
        return {
          content,
          memory,
          until: document.kind === "credit_note" ? null : Domain.Days.addDays(document.issuedOn, daysToSend),
          mark: null,
        };
      }),
      submit: Effect.fnUntraced(function* ([{ content, memory }]) {
        const { name } = yield* recalled(memory);
        const now = yield* DateTime.now;
        yield* mailbox.send(account, {
          id: letterOf(name, now),
          to: sdiAddress,
          subject: name,
          text: "In allegato una fattura elettronica.",
          file: { name, type: "application/xml", content: new TextEncoder().encode(content) },
        });
        return { outcomes: [{ state: "sent", reference: DateTime.formatIso(now) }], rest: null };
      }),
      progress: (records) => Effect.forEach(records, outcomeOf),
    };
  }),
});
