/** Whether mail servers can tell the mails from a domain from forged ones: by its DNS, and by the last test mail. */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { Breaking, Facts, Moment, Status } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { recordFor, SenderProof, type SenderRecord } from "#domain/MailAccounts";
import type { MailDomain, MailTrial, TrialState } from "#domain/MailDomains";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** What there is of each proof, with the text that the DNS could have where it has none. */
export const ProofTable = <M>(
  h: Html.H<M>,
  words: Wording,
  { setup }: StaffTexts,
  {
    address,
    domain,
    records,
    service,
    trial,
  }: Pick<MailDomain, "address" | "domain" | "records" | "service" | "trial">,
) => {
  const { mailAccounts: own, mailDomains } = setup;
  const inDns = (record: SenderRecord | undefined) => {
    if (records === null) return "–";
    // Without the name of the key nobody can look for it.
    if (record === undefined) return Status(h, "quiet", own.noSelector);
    return record.text === null ? Status(h, "warn", own.missing) : Status(h, "good", own.found);
  };
  const held = (proof: SenderProof) => {
    const result = trial?.found?.[proof];
    if (result === undefined) return "–";
    if (result === null) return Status(h, "quiet", mailDomains.unsaid);
    return result ? Status(h, "good", mailDomains.passed) : Status(h, "bad", mailDomains.failed);
  };
  const rows = Array.map(SenderProof.literals, (proof) => ({
    proof,
    record: Option.getOrUndefined(Array.findFirst(records ?? [], (one) => one.proof === proof)),
  }));
  return Table(h, words, {
    rows,
    key: ({ proof }) => `${domain} ${proof}`,
    empty: { add: null },
    columns: [
      { name: own.record, isShort: true, cell: ({ proof }) => proof },
      { name: setup.name, cell: ({ record }) => (record === undefined ? "–" : Breaking(h, record.name)) },
      {
        name: own.value,
        cell: ({ proof, record }) => {
          const value = record === undefined ? null : (record.text ?? recordFor(proof, address, service));
          return value === null ? "–" : h.code(Copyable(h, { key: proof, props: { text: value } }));
        },
      },
      { name: mailDomains.dns, isShort: true, cell: ({ record }) => inDns(record) },
      // As long as no mail was sent there is nothing to read in one.
      ...(trial === null
        ? []
        : [{ name: mailDomains.held, isShort: true, cell: (row: (typeof rows)[number]) => held(row.proof) }]),
    ],
  });
};

const moods = { waiting: "quiet", late: "warn", arrived: "good" } as const satisfies Record<TrialState, string>;

/** Where the last test mail went, and who looked at the last one that has arrived. */
export const TrialFacts = <M>(h: Html.H<M>, words: Wording, { setup }: StaffTexts, trial: MailTrial) => {
  const own = setup.mailDomains;
  const { found, recipient, sentAt, state } = trial;
  return Facts(h, [
    [
      own.last,
      h.div.children(
        h.p(own.sentTo(recipient, words.format.instant(sentAt))),
        h.p(Status(h, moods[state], own.states[state])),
      ),
    ],
    [own.resultFrom, found === null ? null : Moment(h, words, found.arrivedAt)],
    [own.server, found?.server ?? null],
    [
      own.signed,
      found === null || Array.isReadonlyArrayEmpty(found.signatures)
        ? null
        : words.format.list(Array.map(found.signatures, ({ domain, selector }) => `${selector}._domainkey.${domain}`)),
    ],
  ]);
};
