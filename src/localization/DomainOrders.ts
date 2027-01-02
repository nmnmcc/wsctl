/** What is ordered for a domain, name by name, in the mail with the order and on its page. */
import { Array, pipe, String } from "effect";

import type { DomainOrder, OrderedContact, OrderedSetup } from "#domain/DomainOrders";
import { Role } from "#domain/Registrant";

import type { Messages } from "./Messages.ts";
import { shownText } from "./Shown.ts";
import type { Words } from "./Words.ts";

type Wording = Words<Pick<Messages, "document" | "vocabulary">>;

/** A name and what stands behind it, in as many lines as it has. */
type Fact = readonly [name: string, value: string];

const lines = (...all: ReadonlyArray<string>) => pipe(all, Array.filter(String.isNonEmpty), Array.join("\n"));

const person = (
  { format }: Wording,
  { country, email, familyName, givenName, organization, phone, postal }: OrderedContact,
) =>
  lines(
    pipe([givenName, familyName], Array.filter(String.isNonEmpty), Array.join(" ")),
    organization,
    ...postal,
    format.country(country),
    email,
    phone,
  );

/** What there is to do, in a few words. */
export const orderTitle = ({ format, messages }: Wording, { name, work }: Pick<DomainOrder, "name" | "work">): string =>
  messages.vocabulary.leftWork[work](format.host(name));

/** What is to be done for which domain, and for how long. */
export const orderFacts = ({ format, messages }: Wording, order: DomainOrder): ReadonlyArray<Fact> => {
  const { domainFact, domainOrder } = messages.vocabulary;
  const { expiresOn, expiresThen, name, years } = order;
  return [
    [domainOrder.domain, format.host(name)],
    // Registries know a name in other letters by this one.
    ...(format.host(name) === name ? [] : [[domainOrder.ascii, name] as const]),
    [domainOrder.years, format.number(years)],
    ...(expiresOn === null ? [] : [[domainFact.expiresOn, format.day(expiresOn)] as const]),
    [domainOrder.expiresThen, format.day(expiresThen)],
  ];
};

/** What the domain gets. */
export const setupFacts = (words: Wording, setup: OrderedSetup): ReadonlyArray<Fact> => {
  const { format, messages } = words;
  const { contactRole, domainExtra, domainFact, domainOrder } = messages.vocabulary;
  const { answers, contacts, idProtection, nameservers } = setup;
  return [
    ...Array.map(contacts, (contact): Fact => [
      contact.roles.length === Role.literals.length
        ? domainOrder.everyRole
        : format.list(Array.map(contact.roles, (role) => contactRole[role])),
      person(words, contact),
    ]),
    ...(Array.isReadonlyArrayEmpty(nameservers) ? [] : [[domainFact.nameservers, lines(...nameservers)] as const]),
    ...(idProtection ? [[domainExtra.idProtection, messages.document.ticked] as const] : []),
    ...Array.map(answers, ({ name, value }): Fact => [words.translate(name), shownText(words, value)]),
  ];
};
