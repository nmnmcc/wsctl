/** What the payment processors have in common. */
import { Array, Effect, Option, Schema } from "effect";

import { PayableId } from "#domain/Ids";
import { isOwn, type OwnLanguage } from "#domain/Language";
import { CountryCode } from "#domain/Text";

import type { Event, Notification, Payable } from "../Gateway.ts";
import { ModuleError, refused, unreachable } from "../ModuleError.ts";

/**
 * Processors keep a word of ours with a payment and bring it back with what
 * they report. That is what it pays. A payment without it is not ours: the
 * operator may use the same account elsewhere.
 */
export const payableIn = Schema.decodeUnknownOption(PayableId);

/** An address that a customer may be sent to. A page on their own computer needs no encryption, as whoever tries a plugin has one. */
export const Page = Schema.URLFromString.check(
  Schema.makeFilter(
    ({ hostname, protocol }) =>
      protocol === "https:" || (protocol === "http:" && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(hostname)),
    { expected: "an address with https" },
  ),
);

/** Reads a name that came from outside. It becomes part of an address, so it must have the shape of a name. */
export const named = <T>(name: Schema.ConstraintCodec<T, string>, text = "") =>
  Schema.decodeEffect(name)(text).pipe(
    Effect.mapError(() => new ModuleError({ reason: "Refused", detail: "The processor does not use such names." })),
  );

/** Something came to the address for notifications that the provider would not send there. */
export const undocumentedNotice = unreachable(
  "This is no notification as the provider documents them. Check which address and which version of its API it uses.",
);

/** Reads a notification. */
export const notice =
  <S extends Schema.Constraint>(schema: S) =>
  ({ body }: Pick<Notification, "body">): Effect.Effect<S["Type"], ModuleError, S["DecodingServices"]> =>
    Effect.catch(Schema.decodeEffect(Schema.fromJsonString(schema))(body), () => undocumentedNotice);

/** What became of several attempts to pay the same, all of which were asked about: one that was paid counts, and no other. */
export const amongAttempts = (events: ReadonlyArray<Event>): ReadonlyArray<Event> => {
  const paid = Array.filter(events, ({ _tag }) => _tag === "Paid");
  return Array.isReadonlyArrayNonEmpty(paid) ? paid : events;
};

/** What a payment says of where its card is from, as the processor writes the country. Many know none. */
export const cardFrom = (country: string | null | undefined): { readonly cardCountry?: CountryCode } =>
  Option.match(Schema.decodeUnknownOption(CountryCode)(country), {
    onNone: () => ({}),
    onSome: (cardCountry) => ({ cardCountry }),
  });

/** Tells a refusal from a failure that will pass: a conflict with another request, too many of them, or an outage. */
export const failure = (status: number, detail: string): Effect.Effect<never, ModuleError> =>
  status === 409 || status === 424 || status === 429 || status >= 500 ? unreachable(detail) : refused(detail);

/** The language of a page, out of those that a processor has. Traditional characters are written in two ways. */
export const localeOf = <Locale extends string>(
  locales: Readonly<Record<OwnLanguage, Locale>>,
  { country, language }: Pick<Payable["payer"], "country" | "language">,
): Locale | "zh-HK" =>
  language === "zh-Hant" && (country === "HK" || country === "MO")
    ? "zh-HK"
    : locales[isOwn(language) ? language : "en"];
