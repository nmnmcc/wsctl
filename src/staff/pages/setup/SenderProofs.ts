/** Whether mail servers can tell the mails from an address from forged ones, said while somebody enters it. */
import { Array, Function, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Figures } from "#components/Record";
import { Status } from "#components/Show";
import { Words } from "#components/Words";
import { MailServiceName, SenderProof } from "#domain/MailAccounts";
import { Email, mailDomainOf } from "#domain/Text";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { ProofTable } from "./MailDomainParts.ts";

class GetSenderProofs extends UiHttpApi.QueryService<GetSenderProofs>()("staff/GetSenderProofs", {
  ...queries,
  group: "mailTemplates",
  endpoint: "proofs",
}) {}

/** Nothing as long as there is no address. */
const proofsOf = (address: Option.Option<Email>) =>
  Option.getOrUndefined(Option.map(address, (given) => ({ query: { address: given } })));

export const SenderProofs = Html.component({
  name: "SenderProofs",
  props: Schema.Struct({ address: Schema.Option(Email) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
  queries: {
    proofs: {
      query: GetSenderProofs,
      args: ({ props: { address } }) => proofsOf(address),
      debounce: "600 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const own = h.reads.texts.setup.mailAccounts;
      const known = Option.flatMapNullishOr(AsyncResult.value(h.queries.proofs), Function.identity);
      return h.div.attr("role", "status").children(
        Option.match(Option.isSome(h.props.address) ? known : Option.none(), {
          onNone: () => null,
          onSome: (records) =>
            Figures(
              h,
              Array.map(
                SenderProof.literals,
                (proof) =>
                  [
                    proof,
                    Option.match(
                      Array.findFirst(records, (record) => record.proof === proof),
                      {
                        // Without the name of the key nobody can look for it.
                        onNone: () => Status(h, "quiet", own.noSelector),
                        onSome: ({ text }) =>
                          text === null ? Status(h, "warn", own.missing) : Status(h, "good", own.found),
                      },
                    ),
                  ] as const,
              ),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide([GetSenderProofs.layer]));

/** The records that the DNS of the domain of an address has or lacks, each with its value to copy. */
export const SenderRecords = Html.component({
  name: "SenderRecords",
  props: Schema.Struct({
    address: Schema.Option(Email),
    /** At which service the account is that sends, if it is one. */
    service: Schema.NullOr(MailServiceName),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, words: Words },
  queries: {
    proofs: {
      query: GetSenderProofs,
      args: ({ props: { address } }) => proofsOf(address),
      debounce: "600 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { address, service } = h.props;
      return h.div.attr("role", "status").children(
        Option.match(address, {
          onNone: () => null,
          onSome: (given) =>
            ProofTable(h, words, texts, {
              address: given,
              domain: mailDomainOf(given),
              records: Option.getOrNull(AsyncResult.value(h.queries.proofs)),
              service,
              trial: null,
            }),
        }),
      );
    },
  })
  .pipe(Component.provide([GetSenderProofs.layer]));
