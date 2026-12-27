/** The forwards of panels that keep everything to which an address goes together. */
import { Array, pipe, Record, Schema, String, Struct } from "effect";

import { SiteForward, type SiteForwardsChange } from "#domain/SiteMail";

/** What stands before the @ of an address. */
export const mailboxIn = (address: string): string => String.replace(/@[^@]*$/, "")(address);

/** Where mail goes, by what stands before the @ of the address that it is for. */
export type Targets = Readonly<Record<string, ReadonlyArray<string>>>;

const read = Schema.decodeOption(SiteForward);

/** Each forward by itself. A target that is no address, such as a program, is left out. */
export const forwardsIn = (targets: Targets): ReadonlyArray<SiteForward> =>
  Array.flatMap(Record.toEntries(targets), ([mailbox, all]) =>
    Array.getSomes(Array.map(all, (target) => read({ mailbox, target }))),
  );

/** What a change makes of the targets of an address, those that are no addresses among them. */
export interface Retargeted {
  readonly mailbox: string;
  readonly before: ReadonlyArray<string>;
  readonly after: ReadonlyArray<string>;
  readonly added: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
}

/** The addresses whose targets a change touches. What is there already is not added once more. */
export const retargeted = (targets: Targets, { added, removed }: SiteForwardsChange): ReadonlyArray<Retargeted> =>
  pipe(
    Array.dedupe(Array.map([...added, ...removed], Struct.get("mailbox"))),
    Array.map((mailbox) => {
      const of = (all: ReadonlyArray<SiteForward>): ReadonlyArray<string> =>
        Array.flatMap(all, (one) => (one.mailbox === mailbox ? [one.target] : []));
      const before = targets[mailbox] ?? [];
      const fresh = Array.difference(of(added), before);
      const gone = Array.intersection(before, of(removed));
      return {
        mailbox,
        before,
        after: [...Array.difference(before, gone), ...fresh],
        added: fresh,
        removed: gone,
      };
    }),
  );
