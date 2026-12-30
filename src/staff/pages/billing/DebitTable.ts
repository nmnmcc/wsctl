/** Debits in a list, with what staff do about one: they leave it out of the next file, or note that it came back. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Opening } from "#components/Opening";
import { Day, type Mood, Status } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { type DebitEntry, type DebitFileState, DebitReturn, DebitReturned, type DebitState } from "#domain/Debits";
import { DebitId } from "#domain/Ids";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { CustomerLink, InvoiceNumber, type Reader } from "../../Links.ts";

export class LeaveOut extends UiHttpApi.CommandService<LeaveOut>()("staff/LeaveOutDebit", {
  ...commands,
  group: "debits",
  endpoint: "leaveOut",
}) {}
export class GiveBack extends UiHttpApi.CommandService<GiveBack>()("staff/GiveBackDebit", {
  ...commands,
  group: "debits",
  endpoint: "giveBack",
}) {}

const LeavingOut = Action.make("LeaveOutDebit", DebitId, {
  command: LeaveOut,
  args: (id) => ({ params: { id } }),
  needs: "billing.change",
});

const ReturnForm = Form.about("DebitReturnForm", DebitId, {
  input: DebitReturned,
  command: GiveBack,
  args: (payload, id) => ({ params: { id }, payload }),
});

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

const moods: Readonly<Record<DebitState, Mood>> = {
  waiting: "info",
  filed: "info",
  taken: "good",
  returned: "bad",
  dropped: "quiet",
};

const moodsOfFiles: Readonly<Record<DebitFileState, Mood>> = { made: "warn", handedIn: "info", collected: "good" };

export const DebitFileBadge = <M>(h: Html.H<M>, texts: StaffTexts, state: DebitFileState) =>
  Status(h, moodsOfFiles[state], texts.billing.debits.files[state]);

/** What of a debit can still come back: what is with the bank, or was taken. */
const canReturn = ({ state }: DebitEntry): boolean => state === "filed" || state === "taken";

export const DebitTable = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  {
    debits,
    returning,
  }: {
    readonly debits: ReadonlyArray<DebitEntry>;
    /** The address at which it is asked why one came back. */
    readonly returning: (id: DebitId) => string;
  },
) => {
  const { billing, sales, titles } = texts;
  const { debits: own } = billing;
  const { document } = words.messages;
  return Table(h, words, {
    rows: debits,
    key: ({ id }) => id,
    empty: { text: own.none, add: null },
    columns: [
      { name: titles.Customer, isName: true, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
      {
        name: titles.Invoice,
        cell: ({ invoices }) =>
          h.div.class("row").children(...Array.map(invoices, (invoice) => InvoiceNumber(h, words, visit, invoice))),
      },
      {
        name: own.account,
        cell: ({ account, mandate }) => h.div(account, h.div.class("faint small").children(mandate)),
      },
      { name: own.dueOn, cell: ({ dueOn }) => Day(h, words, dueOn) },
      {
        name: sales.state,
        cell: ({ returned, state }) =>
          h.div(
            Status(h, moods[state], own.states[state]),
            returned !== null && h.div.class("faint small").children(own.reasons[returned]),
          ),
      },
      { name: document.amount, isNumber: true, cell: ({ amount }) => words.format.money(amount) },
      {
        name: null,
        cell: (debit) => {
          const { id, reference, state } = debit;
          if (state === "waiting") {
            return LeavingOut(h, {
              key: id,
              props: { subject: id, label: own.leaveOut, look: "text", object: reference },
            });
          }
          return canReturn(debit)
            ? Opening(h, {
                key: id,
                props: {
                  label: own.giveBack,
                  look: "text",
                  href: returning(id),
                  about: reference,
                  needs: "billing.change",
                },
              })
            : null;
        },
      },
    ],
  });
};

/** Asks why a debit came back. */
export const Returning = <M>(
  h: Html.H<M>,
  { texts, words }: Pick<Reads, "texts" | "words">,
  {
    back,
    id,
    onSent,
  }: {
    readonly id: DebitId | undefined;
    /** The page without it, to which somebody goes back, and what it hears once that is noted. */
    readonly back: string;
    readonly onSent: M;
  },
) => {
  const { debits: own } = texts.billing;
  return Front(h, {
    props: { title: id === undefined ? null : own.giveBack, name: "returned" },
    slots: {
      form:
        id !== undefined &&
        ReturnForm(h, {
          key: id,
          props: { subject: id, initial: { reason: "funds" } },
          onEmit: { Sent: () => onSent },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.radios(fields.cell("reason"), {
                label: own.reason,
                options: Array.map(DebitReturn.literals, (value) => ({ value, label: own.reasons[value] })),
              }),
              fields.finish(own.giveBack, back),
            );
          },
        }),
    },
  });
};
