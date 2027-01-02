/** What the registry of an extension says of a name, as customers and staff see it. */
import { Array, Match } from "effect";
import type { Html } from "effect/ui/html";

import type { DomainRecord } from "#domain/Whois";

import { Copyable } from "./Copyable.ts";
import { Part } from "./Record.ts";
import { Facts, Moment, scrolled } from "./Show.ts";
import { Unfold } from "./Unfold.ts";
import type { Wording } from "./Words.ts";

type Registered = Extract<DomainRecord, { readonly _tag: "Registered" }>;

/** Words and names of the registry, each in a line of its own. */
const Codes = <M>(h: Html.H<M>, codes: ReadonlyArray<string>) =>
  Array.isReadonlyArrayNonEmpty(codes)
    ? h.div.attr("lang", "en").children(...Array.map(codes, (code) => h.div.key(code).children(h.code(code))))
    : null;

/** What there is to know of a domain beside who has it. */
export const recordFacts = <M>(h: Html.H<M>, words: Wording, found: Registered) => {
  const { format, messages } = words;
  const { whois } = messages.registry;
  return [
    [whois.registeredOn, found.registeredOn === null ? null : format.day(found.registeredOn)],
    [whois.changedOn, found.changedOn === null ? null : format.day(found.changedOn)],
    [whois.transferredOn, found.transferredOn === null ? null : format.day(found.transferredOn)],
    [whois.expiresOn, found.expiresOn === null ? null : format.day(found.expiresOn)],
    [whois.statuses, Codes(h, found.statuses)],
    [whois.nameservers, Codes(h, Array.map(found.nameservers, format.host))],
    ["DNSSEC", found.isSigned ? whois.signed : whois.unsigned],
    [whois.abuse, found.abuseContact],
    [whois.askedAt, Moment(h, words, found.askedAt)],
  ] as const;
};

/** What a registry wrote. It is text, and keeps its lines. */
const Lines = <M>(h: Html.H<M>, label: string, answer: string) =>
  h.pre
    .class("card answer")
    .attrs({ ...scrolled(label), translate: "no" })
    .children(answer);

/** The answer of a registry as it wrote it, on a ground of its own. */
export const RawAnswer = <M>(h: Html.H<M>, { messages }: Wording, answer: string) => {
  const { common, registry } = messages;
  return Part(
    h,
    {
      title: registry.whois.answer,
      more: Copyable(h, { props: { text: answer, label: common.copy, look: "text" } }),
    },
    Lines(h, registry.whois.answer, answer),
  );
};

export const Whois = <M>(h: Html.H<M>, words: Wording, record: DomainRecord) => {
  const { whois } = words.messages.registry;
  return Match.valueTags(record, {
    Unregistered: () => h.p(whois.unregistered),
    Unknown: () => h.p(whois.unknown),
    Written: ({ answer }) => RawAnswer(h, words, answer),
    Registered: (found) =>
      h.div
        .class("stack")
        .children(
          Facts(h, [
            [whois.registrar, found.registrar ?? whois.hidden],
            [whois.registrant, found.registrant ?? whois.hidden],
            ...recordFacts(h, words, found),
          ]),
          Unfold(h, whois.answer, Lines(h, whois.answer, found.answer)),
        ),
  });
};
