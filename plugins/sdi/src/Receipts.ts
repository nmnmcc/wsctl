/**
 * What SdI answers, as it lies in the mailbox. Certified mail (PEC) delivers a mail wrapped in another one, which the
 * providers of both sides vouch for: the outer one says who has sent it, and the original lies in it with its files.
 * https://www.rfc-editor.org/rfc/rfc6109
 *
 * Whoever knows the mailbox can write to it. A receipt counts if the providers vouch that it comes from SdI, and if it has
 * the name and the hash of one of our files, which nobody else knows before SdI has taken it.
 */
import { type Mailbox, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, String } from "effect";

/** Where the mails of SdI come from. */
export const domain = "pec.fatturapa.it";

/** What SdI says of a file. */
export interface Receipt {
  /** The name of the file, and its SHA-256 in hexadecimal digits. */
  readonly name: string;
  readonly hash: string;
  /** The number that SdI gave it (IdentificativoSdI). */
  readonly id: string;
  readonly verdict:
    | { readonly _tag: "Issued"; readonly isDelivered: boolean }
    | {
        readonly _tag: "Rejected";
        readonly errors: ReadonlyArray<{ readonly code: string; readonly description: string }>;
      };
}

/** What the mailbox tells: receipts of SdI, and the letters that certified mail could not deliver, by their Message-ID. */
export interface Told {
  readonly receipts: ReadonlyArray<Receipt>;
  readonly undelivered: ReadonlyArray<string>;
}

type Element = Parameters<typeof Xml.elementsIn>[0];

const root = (file: Mailbox.Mail["files"][number]): Effect.Effect<Option.Option<Element>> =>
  Xml.elementsAt(["*"], new TextDecoder().decode(file.content)).pipe(
    Effect.option,
    Effect.map(Option.flatMap(Array.head)),
  );

/** The name of an element without its prefix. */
const nameOf = ({ name }: Element): string => String.replace(/^.*:/u, "")(name);

const children = (name: string) => (parent: Element) =>
  Array.filter(Xml.elementsIn(parent), (child) => nameOf(child) === name);

/** The text at a path below an element, or nothing. */
const textAt = (parent: Element, ...path: ReadonlyArray<string>): string => {
  const content = pipe(
    Array.reduce(path, [parent], (some: ReadonlyArray<Element>, name) => Array.flatMap(some, children(name))),
    Array.head,
    Option.map(Xml.contentOf),
  );
  return Option.isSome(content) && String.isString(content.value) ? content.value : "";
};

const headerOf = ({ headers }: Mailbox.Mail, name: string): string =>
  pipe(
    Array.findFirst(headers, (header) => header.name === name),
    Option.match({ onNone: () => "", onSome: ({ value }) => String.toLowerCase(String.trim(value)) }),
  );

/** Whether the providers vouch that a mail was sent by SdI. */
const isFromSdi = Effect.fnUntraced(function* (mail: Mailbox.Mail) {
  if (headerOf(mail, "x-trasporto") !== "posta-certificata") return false;
  const certificate = Array.findFirst(mail.files, ({ name }) => String.toLowerCase(name) === "daticert.xml");
  if (Option.isNone(certificate)) return false;
  const data = yield* root(certificate.value);
  return (
    Option.isSome(data) &&
    data.value.attributes["tipo"] === "posta-certificata" &&
    String.endsWith(`@${domain}`)(String.toLowerCase(textAt(data.value, "intestazione", "mittente")))
  );
});

/** What a receipt says. Its form is not checked, as the samples of the authority do not keep to it either. */
const receiptIn = (element: Element): Option.Option<Receipt> => {
  const receipt = (verdict: Receipt["verdict"]) =>
    Option.some({
      name: textAt(element, "NomeFile"),
      hash: String.toLowerCase(textAt(element, "Hash")),
      id: textAt(element, "IdentificativoSdI"),
      verdict,
    });
  switch (nameOf(element)) {
    case "RicevutaConsegna":
      return receipt({ _tag: "Issued", isDelivered: true });
    case "RicevutaImpossibilitaRecapito":
      return receipt({ _tag: "Issued", isDelivered: false });
    case "RicevutaScarto":
      return receipt({
        _tag: "Rejected",
        errors: pipe(
          children("ListaErrori")(element),
          Array.flatMap(children("Errore")),
          Array.map((error) => ({ code: textAt(error, "Codice"), description: textAt(error, "Descrizione") })),
        ),
      });
    default:
      return Option.none();
  }
};

/** The files of the mails that lie in a mail, however deep. */
const enclosedIn = ({ enclosed }: Mailbox.Mail): ReadonlyArray<Mailbox.Mail["files"][number]> =>
  Array.flatMap(enclosed, (mail) => [...mail.files, ...enclosedIn(mail)]);

/** What providers say of a letter that has not come there and will not. */
const failures: ReadonlyArray<string> = ["non-accettazione", "errore-consegna", "rilevazione-virus"];

/** By what the server finds the mails that count: those from SdI, and those of the providers about a letter that failed. */
export const among = [
  { header: "From", contains: domain },
  { header: "Reply-To", contains: domain },
  ...Array.map(failures, (kind) => ({ header: "X-Ricevuta", contains: kind })),
] as const;

/** What a mail tells, or nothing. */
export const toldBy = Effect.fnUntraced(function* (mail: Mailbox.Mail): Effect.fn.Return<Told> {
  if (Array.contains(failures, headerOf(mail, "x-ricevuta"))) {
    const id = headerOf(mail, "x-riferimento-message-id");
    return { receipts: [], undelivered: id === "" ? [] : [id] };
  }
  if (!(yield* isFromSdi(mail))) return { receipts: [], undelivered: [] };
  const files = yield* Effect.forEach(enclosedIn(mail), root);
  return { receipts: Array.getSomes(Array.map(Array.getSomes(files), receiptIn)), undelivered: [] };
});
