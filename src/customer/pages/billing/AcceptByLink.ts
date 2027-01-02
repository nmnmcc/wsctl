/** The form in front of a quote with which somebody without an account accepts it. They get an account with that. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { saying } from "#components/Saying";
import { Words } from "#components/Words";
import { FirstAccount } from "#domain/Accounts";
import { addressIn } from "#domain/Address";
import { InvoiceId, QuoteId } from "#domain/Ids";
import { QuoteKey } from "#domain/QuoteLinks";
import { OwnQuoteAcceptance, Prospect, QuoteView } from "#domain/Quotes";
import { InvoiceName } from "#domain/Reference";
import type { CustomerVisit } from "#domain/Site";
import { Stranger } from "#domain/Store";
import { AcceptingTerms } from "#domain/TermsOfService";

import { Agreed, Agreement, termsRead } from "../../Agreement.ts";
import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  AccountFields,
  beginningOf,
  ConsentField,
  demanding,
  demands,
  OpeningInput,
  openingOf,
  type OpeningWritten,
} from "../entrance/Opening.ts";
import { strangerOf } from "../store/Priced.ts";
import { WithdrawalPart } from "../withdrawals/Told.ts";
import { ComingInvoices, comingInvoices } from "./QuoteParts.ts";

class AcceptByLinkCommand extends UiHttpApi.CommandService<AcceptByLinkCommand>()("customer/AcceptByLink", {
  ...commands,
  group: "quoteLinks",
  endpoint: "accept",
}) {}
/** What it comes to where they say that they are. */
class PriceQuote extends UiHttpApi.QueryService<PriceQuote>()("customer/PriceQuote", {
  ...queries,
  group: "quoteLinks",
  endpoint: "price",
}) {}

const { total, version } = QuoteView.fields;

const Body = Form.about(
  "AcceptByLinkForm",
  Schema.Struct({ id: QuoteId, token: QuoteKey, version, total, ...AcceptingTerms }),
  {
    input: Schema.Struct({
      account: OpeningInput,
      ...Struct.pick(FirstAccount.to.fields, ["email"]),
      ...Struct.pick(OwnQuoteAcceptance.fields, ["purchaseOrder"]),
      isAgreed: Agreed,
      /** Whether it is to begin before the time is over in which a private customer can withdraw. */
      beginsAtOnce: Schema.Boolean,
    }),
    command: AcceptByLinkCommand,
    args: ({ account, beginsAtOnce, email, purchaseOrder }, { id, token, ...read }) => ({
      params: { id, token },
      payload: {
        account: { ...Struct.omit(openingOf(account), ["currency"]), email },
        // Only a company is asked for its number, and what is out of sight is not sent.
        acceptance: { ...read, purchaseOrder: account.company === null ? "" : purchaseOrder, beginsAtOnce },
      },
    }),
    isOnceOnly: true,
  },
);

const Saying = saying(Schema.NullOr(Stranger));

/** What the operator knows of them already. An address is asked for as a whole if the quote has one. */
const beginning = (visit: CustomerVisit, { address, company, name, taxId }: Prospect): OpeningWritten => {
  const usual = beginningOf(visit, name);
  return {
    ...usual,
    company: company === "" ? usual.company : company,
    taxId,
    address: addressIn(address) ?? { ...usual.address, ...Struct.pick(address, ["area", "country"]) },
  };
};

const Message = UiSchema.TaggedEnum({ Said: { said: Schema.NullOr(Stranger) }, Sent: { result: InvoiceName } });
const Events = UiSchema.TaggedEnum({ Accepted: { invoice: InvoiceId } });

export const AcceptByLink = Html.component({
  name: "AcceptByLink",
  props: Schema.Struct({
    quote: QuoteView,
    reader: Prospect,
    token: QuoteKey,
    /** The page that this is in front of. */
    back: Schema.String,
  }),
  /** Where they say that they are, as soon as the form is there. */
  model: Schema.Struct({ said: Schema.NullOr(Stranger) }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    priced: {
      query: PriceQuote,
      args: ({ model: { said }, props: { quote, token } }) =>
        said === null ? undefined : { params: { id: quote.id, token }, payload: said },
      debounce: "300 millis",
    },
  },
})
  .make({
    init: () => ({ said: null }),
    update: {
      Said: (_, { said }) => ({ said }),
      Sent: ($, { result }) => $.emit(Events.Accepted({ invoice: result.id })),
    },
    view: (h) => {
      const { texts, words, ...reads } = h.reads;
      const { format, messages } = words;
      const { billing, entrance } = texts;
      const { back, reader, token } = h.props;
      const visit = addressIn(reader.address) === null ? reads.visit : demanding(reads.visit, ["address"]);
      const { privacyUrl, terms } = visit.frame;
      const priced = Option.getOrNull(AsyncResult.value(h.queries.priced));
      const quote = priced?._tag === "Found" ? priced.quote : h.props.quote;
      const { currency } = quote;
      return Body(h, {
        props: {
          success: null,
          subject: { token, ...Struct.pick(quote, ["id", "version", "total"]), ...termsRead(visit.frame) },
          initial: {
            account: beginning(visit, reader),
            email: reader.email,
            purchaseOrder: "",
            isAgreed: terms === null,
            beginsAtOnce: false,
          },
        },
        onEmit: { Sent: Message.Sent },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const account = fields.cell("account");
          const { company } = account.value;
          return fields.form(
            fields.text(fields.cell("email"), {
              label: messages.entrance.signIn.email,
              hint: entrance.register.accountHint,
              type: "email",
              autocomplete: "email",
            }),
            AccountFields(h, words, texts, visit, fields, account, true),
            (company !== null || demands(visit.site, "company")) &&
              fields.text(fields.cell("purchaseOrder"), { label: messages.document.purchaseOrder }),
            Saying(h, {
              props: { said: strangerOf(account.value) },
              onEmit: { Said: Message.Said },
              view: () => ComingInvoices(h, words, texts, quote),
            }),
            // A company has no such right.
            WithdrawalPart(h, words, texts, company === null ? quote.withdrawal : null, (box) =>
              fields.checkbox(fields.cell("beginsAtOnce"), box),
            ),
            Agreement(texts, fields, fields.cell("isAgreed"), { terms, privacyUrl }),
            ConsentField(texts, words, visit, fields, account),
            Effects(h, words, [
              { icon: "customer", name: texts.store.checkout.withoutAccount, end: fields.cell("email").value },
              ...Array.map(comingInvoices(texts, quote), ({ amount, name }) => ({
                icon: "invoice" as const,
                name,
                end: format.money({ amount, currency }),
              })),
            ]),
            fields.finish(billing.owing.whole(format.money({ amount: quote.total, currency })), back),
          );
        },
      });
    },
  })
  .pipe(Component.provide([AcceptByLinkCommand.layer, PriceQuote.layer]));
