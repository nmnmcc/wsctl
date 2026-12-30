/**
 * What the fields of a record said and say, as the log keeps it: the values themselves and no words for them, so that
 * everybody reads them in their own language.
 */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Cycle } from "./Cycle.ts";
import { AdminId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { HostName } from "./Text.ts";
import { TranslatedNotes } from "./Translated.ts";
import {
  Closers,
  DomainStatus,
  PriceInvoicing,
  Priority,
  ProjectPart,
  ProjectTermsKind,
  ServiceStatus,
} from "./Vocabulary.ts";

export const LoggedValue = Schema.TaggedUnion({
  /** What somebody has written, or what is the same in every language. */
  Text: { text: Schema.String },
  /** Somebody among the staff. */
  Colleague: { id: AdminId, name: Schema.String },
  Texts: { texts: Schema.Array(Schema.String) },
  /** What the operator has given a name, in the languages in which it has one. */
  Name: { name: TranslatedNotes },
  /** A service by its product, how many of it there are, and the domain that it is for. */
  Service: { product: TranslatedNotes, quantity: Schema.Int, domain: Schema.NullOr(HostName) },
  /** The name of a domain, which everybody reads in its own script. */
  Host: { host: HostName },
  Number: { number: Schema.Finite },
  Money: { money: Money },
  Day: { day: CalendarDate },
  Answer: { isSo: Schema.Boolean },
  /** The code of a language. */
  Language: { language: Schema.String },
  /** A payment provider or a registrar. */
  Module: { module: Schema.String },
  /** A status of tickets or projects. Its name is empty if wsctl has a word for it. */
  TicketStatus: { status: Schema.String, name: TranslatedNotes },
  ProjectStatus: { status: Schema.String, name: TranslatedNotes },
  ServiceStatus: { status: ServiceStatus },
  DomainStatus: { status: DomainStatus },
  Cycle: { cycle: Cycle },
  Priority: { priority: Priority },
  Closers: { closers: Closers },
  Terms: { terms: ProjectTermsKind },
  Invoicing: { invoicing: PriceInvoicing },
  Parts: { parts: Schema.Array(ProjectPart) },
});
export type LoggedValue = typeof LoggedValue.Type;
