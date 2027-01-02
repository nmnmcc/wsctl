/**
 * The Invoice Registration Portals of India. What a company above a certain turnover sells to a business or abroad is no
 * invoice before one of them has given it an Invoice Reference Number (IRN) and a signed code, which belongs on the document.
 *
 * The IRN follows from the document, so it is known beforehand, and no portal gives it twice. If an answer was lost, the
 * portal says that it has the document, and gives it once more by its IRN.
 *
 * @see https://einvoice.gst.gov.in
 */
import { Domain, Failure, InvoiceSystem, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Equal, Option, pipe, Result, Schema, Stream, String } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import { bare, fill, financialYearOf, gstinForm, numberOf, types } from "./Form.ts";
import { connect, type Denied, Irn, type Registered, troubled } from "./Portal.ts";

/** What NIC publishes of its calls. Other portals, and those between them and a company, may have other paths. */
export const paths = { signIn: "eivital/v1.04/auth", invoice: "eicore/v1.03/Invoice" };
const Path = Setting.OptionalLine.check(
  Schema.isPattern(/^(?:\/?[\w.~-]+(?:\/[\w.~-]+)*\/?)?$/u, Setting.like(paths.invoice)),
);
const pathOr = (usual: string, path: string): string => `/${String.replace(/^\/|\/$/gu, "")(path) || usual}`;

/** From a turnover of ten crore rupees on, the portals take a document for thirty days, of which its own is the first. */
const daysToTell = 30;

/** A portal shows for so long what it has registered. */
const showing = { days: 3 };

const Memory = Schema.Struct({ irn: Irn });
const remembered = Schema.decodeUnknownOption(Memory);

/** The document that a signed text is about, as far as it tells one from another that has the same number. */
const Facts = Schema.Struct({ BuyerGstin: Schema.String, DocDt: Schema.String, TotInvVal: Schema.Finite });
const signedFacts = Schema.decodeOption(Schema.fromJsonString(Schema.Struct({ data: Schema.fromJsonString(Facts) })));
const factsSigned = (token: string): Option.Option<typeof Facts.Type> =>
  pipe(
    Array.get(String.split(".")(token), 1),
    Option.flatMap((payload) => Result.getSuccess(Base64Url.decodeString(payload))),
    Option.flatMap(signedFacts),
    Option.map(({ data }) => data),
  );

const Told = Schema.Struct({
  DocDtls: Schema.Struct({ Dt: Schema.String }),
  BuyerDtls: Schema.Struct({ Gstin: Schema.String }),
  ValDtls: Schema.Struct({ TotInvVal: Schema.Finite }),
});
const factsTold = (content: string): Effect.Effect<typeof Facts.Type> =>
  Effect.orDie(
    Effect.map(
      Schema.decodeEffect(Schema.fromJsonString(Told))(content),
      ({ BuyerDtls, DocDtls, ValDtls }): typeof Facts.Type => ({
        BuyerGstin: BuyerDtls.Gstin,
        DocDt: DocDtls.Dt,
        TotInvVal: ValDtls.TotInvVal,
      }),
    ),
  );

/** What the document shows once the portal has registered it. */
const accepted = ({ AckDt, AckNo, Irn: irn, SignedQRCode }: Registered): InvoiceSystem.Outcome => ({
  state: "accepted",
  registered: irn,
  mark: {
    code: SignedQRCode,
    above: "",
    below: "",
    isOnTop: false,
    facts: [
      { label: "IRN", value: irn },
      { label: "Ack. No.", value: `${AckNo}` },
      { label: "Ack. Date", value: AckDt },
    ],
  },
});
const waiting: InvoiceSystem.Outcome = { state: "waiting" };
const refused = (detail: string): InvoiceSystem.Outcome => ({ state: "refused", detail });

/** The number is taken: at this portal, at another one, or by a document that was cancelled. */
const taken = ["2150", "2295"];
const cancelled = "2278";
const spent =
  "It was cancelled at the portal, and its number cannot be used again in the same financial year. Take the invoice back with a credit note, and issue another one.";
/** The portal does not know an IRN. */
const unknown = ["2148", "2154"];

const has = ({ codes }: Denied, some: ReadonlyArray<string>): boolean =>
  Array.some(codes, (code) => Array.contains(some, code));

export const irp = InvoiceSystem.make({
  country: Domain.CountryCode.make("IN"),
  currency: Domain.CurrencyCode.make("INR"),
  isAwaited: true,
  isChained: false,
  isAddressed: false,
  // They go one after the other, and are sent again together if the portal stops answering.
  most: 20,
  settings: Schema.Struct({
    address: Setting.Address,
    signInPath: Path,
    invoicePath: Path,
    gstin: Setting.Line.check(
      Schema.makeFilter((entered) => gstinForm.test(bare(entered)), Setting.like("27AAPFU0939F1ZV")),
    ),
    user: Setting.Line,
    password: Setting.Secret,
    clientId: Setting.Line,
    clientSecret: Setting.Secret,
    publicKey: Setting.Text,
    headers: Schema.optionalKey(Setting.SecretText),
    isLarge: Setting.Flag,
  }),
  open: Effect.fnUntraced(function* (settings) {
    const { isLarge } = settings;
    const gstin = bare(settings.gstin);
    const { digestHex } = yield* Digest.Digest;
    const portal = yield* connect({
      ...settings,
      gstin,
      signInPath: pathOr(paths.signIn, settings.signInPath),
      invoicePath: pathOr(paths.invoice, settings.invoicePath),
    });

    /** The number is taken, by this document if an answer was lost, or by another one. */
    const settled = Effect.fnUntraced(function* ({ content, memory, writtenAt }: InvoiceSystem.Record, denied: Denied) {
      const { known, words } = denied;
      const own = Option.map(remembered(memory), ({ irn }) => irn);
      const irn = yield* Option.match(
        Option.orElse(Option.fromNullishOr(known?.Irn), () => own),
        {
          onNone: () => troubled(Failure.undocumented),
          onSome: Effect.succeed,
        },
      );
      const found = yield* portal.find(irn, known?.IrnDtl?.RegIrp ?? null).pipe(
        Effect.asSome,
        Effect.catchTag("Denied", (missing) =>
          Effect.map(DateTime.now, (now) => {
            const isFresh = DateTime.isGreaterThan(DateTime.addDuration(writtenAt, showing), now);
            // What was registered a moment ago may not be shown yet.
            return isFresh && has(denied, ["2150"]) && has(missing, unknown) ? null : Option.none();
          }),
        ),
      );
      if (found === null) return waiting;
      if (Option.isNone(found)) {
        return refused(
          `${words}\nA document with this number is registered under the IRN ${irn}, and the portal does not show it any more. If it is this one, mark this one as accepted under its IRN, and give the customer the signed document from https://einvoice.gst.gov.in.`,
        );
      }
      const registered = found.value;
      if (registered.Status === "CNL") return refused(`${words}\n${spent}`);
      if (registered.Status === "REJ") {
        return refused(`${words}\nAnother portal has registered the document, and this one has withdrawn its own IRN.`);
      }
      const facts = yield* Option.match(factsSigned(registered.SignedQRCode), {
        onNone: () => troubled(Failure.undocumented),
        onSome: Effect.succeed,
      });
      return Equal.equals(facts, yield* factsTold(content))
        ? accepted(registered)
        : refused(`${words}\nThe portal has another document under this number.`);
    });

    const tell = (record: InvoiceSystem.Record) =>
      portal.register(record.content).pipe(
        Effect.map(accepted),
        Effect.catchTag("Denied", (denied) => {
          if (has(denied, taken)) return settled(record, denied);
          return Effect.succeed(refused(has(denied, [cancelled]) ? `${denied.words}\n${spent}` : denied.words));
        }),
      );

    return {
      inbox: null,
      trial: Effect.asVoid(portal.signIn),
      write: Effect.fnUntraced(function* (document, before) {
        const content = yield* fill(document, before, gstin);
        if (content === null) return null;
        const { issuedOn, kind } = document;
        const named = `${gstin}${financialYearOf(issuedOn)}${types[kind]}${numberOf(document)}`;
        return {
          content,
          memory: { irn: yield* digestHex(Digest.sha256, new TextEncoder().encode(named)) },
          until: isLarge ? Domain.Days.addDays(issuedOn, daysToTell - 1) : null,
          mark: null,
        };
      }),
      submit: Effect.fnUntraced(function* (records) {
        const results = yield* Stream.fromIterable(records).pipe(
          Stream.mapEffect((record) => Effect.result(tell(record))),
          // Something is wrong with one document at times, and with everything if there is no answer.
          Stream.takeUntil((result) => Result.isFailure(result) && result.failure._tag === "ModuleError"),
          Stream.runCollect,
        );
        const trouble = Array.findFirst(results, Result.isFailure);
        if (Option.isSome(trouble) && Array.every(results, Result.isFailure)) {
          const { failure } = trouble.value;
          return yield* failure._tag === "Troubled" ? failure.failure : failure;
        }
        return {
          outcomes: Array.map(
            results,
            Result.getOrElse(() => waiting),
          ),
          rest: null,
        };
      }),
      // The portal answers at once, so nothing is ever on its way.
      progress: () => Effect.succeed([]),
    };
  }),
});
