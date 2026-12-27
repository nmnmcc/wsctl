/**
 * The values that calls take and answer, in one place: each is a schema with
 * the name of its type. `make` takes what is right already, such as
 * `Email.make("kim@example.com")`, and `Schema.decodeEffect` tidies up and checks
 * what somebody has typed in. The modules below `domain/` have the rest: how to
 * calculate with amounts and days, and the schemas of whole records.
 */
export { Amount, Positive, Price } from "#domain/Amount";
export { CalendarDate } from "#domain/CalendarDate";
export { Cycle } from "#domain/Cycle";
export * from "#domain/Ids";
export { Language } from "#domain/Language";
export { Money } from "#domain/Money";
export { Rate, Share } from "#domain/Rate";
export {
  Body,
  Code,
  CountryCode,
  CurrencyCode,
  Email,
  Extension,
  HostName,
  Line,
  NameLanguage,
  Notes,
  OptionalCode,
  OptionalLine,
  SecureAddress,
  Slug,
  Tag,
  WebAddress,
  ZoneName,
} from "#domain/Text";
