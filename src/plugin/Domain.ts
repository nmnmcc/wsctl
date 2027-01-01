/**
 * What modules read of wsctl and write back: languages, countries, those of
 * the European Union, addresses, days, texts in several languages, the forms of
 * names and addresses, and those in which Unicode can write a text.
 *
 * @since 0.1.0
 */
export type { Address } from "#domain/Address";
export { CalendarDate } from "#domain/CalendarDate";
export { TransferStep } from "#domain/Domains";
export { memberStates } from "#domain/EuropeanUnion";
export * as Days from "#domain/CalendarDate";
export type { ServiceId } from "#domain/Ids";
export { Language } from "#domain/Language";
export * as Phone from "#domain/Phone";
export { nameOf, namesOf } from "#domain/Registrant";
export { SshKey } from "#domain/SshKey";
export { LiveServiceStatus, OpenDomainStatus } from "#domain/Vocabulary";
export { CountryCode, CurrencyCode, Email, HostName } from "#domain/Text";
export type { InEach, Translated } from "#domain/Translated";
export { normalized } from "#domain/Unicode";
export { Ipv4, Ipv6 } from "#domain/Zone";
