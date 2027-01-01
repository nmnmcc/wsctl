/** A quote: what became of it, what can be done about it, and what it offers. */
import { Array, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { type Effect, Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { OrderedWith } from "#components/OrderedWith";
import { Page } from "#components/Page";
import { Prose } from "#components/Prose";
import { QuoteLines } from "#components/QuoteLines";
import { QuoteMessages } from "#components/QuoteMessages";
import { QuoteSteps } from "#components/QuoteSteps";
import { type Content, Detail, Figures, Part } from "#components/Record";
import { Breaking, Day, Facts, Status } from "#components/Show";
import { Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import type { Amount } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { InvoiceId, QuoteId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import { perhaps } from "#domain/Money";
import { placesOrder, QuoteAcceptance, QuoteInput, QuoteNote, QuoteSetback, StaffQuoteView } from "#domain/Quotes";
import { addressIn } from "#domain/Site";
import { AcceptanceWay } from "#domain/Vocabulary";
import { counted } from "#localization/Counted";
import { firstOf } from "#localization/Purchases";

import { addresses, commands, queries } from "../../Client.ts";
import { CustomerBeside, CustomerFront, Sticking } from "../../CustomerBar.ts";
import { customerQueries } from "../../CustomerField.ts";
import { History } from "../../History.ts";
import { CustomerLink, InvoiceLink, OrderLink, ServiceLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { ListProductOffers } from "../../ProductField.ts";
import { StaffRoute } from "../../routes.ts";
import { isOver, QuoteState } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf, watching, WatchRecord } from "../../Watch.ts";
import { FoundAccounts, KnownNotice, KnownUser, ListUsers } from "../customers/UserAccounts.ts";
import { EditQuote, inputOf, SendQuote } from "./EditQuote.ts";
import { QuoteAnswer } from "./QuoteAnswer.ts";
import { QuoteDraft } from "./QuoteDraft.ts";
import { QuoteFields } from "./QuoteFields.ts";

class GetQuote extends UiHttpApi.QueryService<GetQuote>()("staff/GetQuote", {
  ...queries,
  group: "staffQuotes",
  endpoint: "get",
}) {}
class NoteOnQuote extends UiHttpApi.CommandService<NoteOnQuote>()("staff/NoteOnQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "note",
}) {}
class AcceptQuote extends UiHttpApi.CommandService<AcceptQuote>()("staff/AcceptQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "accept",
}) {}
class SetQuoteBack extends UiHttpApi.CommandService<SetQuoteBack>()("staff/SetQuoteBack", {
  ...commands,
  group: "staffQuotes",
  endpoint: "setBack",
}) {}
class DuplicateQuote extends UiHttpApi.CommandService<DuplicateQuote>()("staff/DuplicateQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "duplicate",
}) {}
class RemoveQuote extends UiHttpApi.CommandService<RemoveQuote>()("staff/RemoveQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "remove",
}) {}

const args = (id: QuoteId) => ({ params: { id } });
const Deeds = More.make("QuoteDeeds", QuoteId, {
  ...watching((id: QuoteId) => ({ _tag: "Quote", id })),
  send: More.doing({ command: SendQuote, args: (id: QuoteId) => ({ params: { id }, payload: {} }) }),
  duplicate: More.doing({
    command: DuplicateQuote,
    args,
    leadsTo: (id) => StaffRoute.Quote.href({ params: { id } }),
  }),
  remove: More.doing({
    command: RemoveQuote,
    needs: "billing.delete",
    args,
    backTo: () => StaffRoute.Quotes.href(),
  }),
});

const EditForm = Form.about("QuoteForm", QuoteId, {
  input: QuoteInput,
  command: EditQuote,
  args: (payload, id) => ({ params: { id }, payload }),
});

const NoteForm = Form.about("QuoteNoteForm", QuoteId, {
  input: QuoteNote,
  command: NoteOnQuote,
  args: (payload, id) => ({ params: { id }, payload }),
});

const ClosingForm = Form.about("QuoteClosingForm", QuoteId, {
  input: QuoteSetback,
  command: SetQuoteBack,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Offered = Schema.Struct(Struct.pick(StaffQuoteView.fields, ["id", "version", "total"]));
const AcceptanceForm = Form.about("QuoteAcceptanceForm", Offered, {
  input: Schema.Struct({ ...Struct.omit(QuoteAcceptance.fields, ["total", "version"]), beginsAtOnce: Schema.Boolean }),
  command: AcceptQuote,
  args: (acceptance, { id, ...read }) => ({ params: { id }, payload: { ...acceptance, ...read } }),
});

const filled = Form.filled(QuoteInput);
const isDay = Schema.is(CalendarDate.CalendarDate);

const Message = UiSchema.TaggedEnum({
  Finished: {},
  Accepted: { invoice: InvoiceId },
  Settled: {},
});

const { Invoice: invoices, Quote: address } = Router.navigable(StaffRoute);

/** Whether it changes a service. */
const isOfChange = ({ lines }: Pick<StaffQuoteView, "lines">): boolean =>
  Array.some(lines, ({ isChange }) => isChange === true);

export const Quote = Html.component({
  name: "Quote",
  props: Schema.Struct({ route: StaffRoute.subset(["Quote"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    quote: { query: GetQuote, args: ({ props: { route } }) => ({ params: route.params }) },
    watched: { query: ListWatched, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)),
      Accepted: ($, { invoice }) => $.run(invoices.push({ params: { id: invoice } }).pipe(Command.asNoop)),
      Settled: ($) => $.model,
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document, vocabulary } = messages;
      const { billing, customers, sales, titles } = texts;
      const own = billing.quote;
      const { form: open } = h.props.route.search;

      const actions = (quote: StaffQuoteView) => {
        const { id, isExpired, order, recipient, stage, subject } = quote;
        const isOpen = stage !== "accepted";
        const isOut = stage === "delivered" || stage === "on_hold";
        // It is sent, looked at and changed where it is written.
        const isWritten = stage === "draft" && order === null;
        const accepting = isOpen &&
          // Whoever has no account gets one with that.
          (recipient._tag === "Customer" || visit.may("customers.change")) && {
            label: own.accept,
            icon: "check" as const,
            isMain: isOut,
            href: StaffRoute.Quote.href({ params: { id }, search: { form: "accept" } }),
          };
        return Deeds(h, {
          props: {
            subject: id,
            shown: isWritten ? 0 : isOut ? 4 : 3,
            entries: [
              isOut && accepting,
              isOpen &&
                !isExpired &&
                !isWritten && {
                  name: "send",
                  label: stage === "draft" ? own.send : own.sendAgain,
                  icon: "send",
                  isMain: stage === "draft",
                  success: own.sent,
                },
              // What a customer made of a cart is theirs, and is accepted as it stands.
              isOpen &&
                !isWritten &&
                order === null && {
                  label: common.edit,
                  icon: "edit",
                  href: StaffRoute.Quote.href({ params: { id }, search: { form: "edit" } }),
                },
              !isOut && accepting,
              !isWritten && {
                label: billing.pdf,
                icon: "download",
                isFile: true,
                href: addressIn(visit.site, addresses.staffDocuments.quote({ params: { id } })),
              },
              order === null && !isOfChange(quote) && { name: "duplicate", label: own.duplicate, icon: "copy" },
              watchEntryOf(texts, h.queries.watched, id),
              isOut && {
                label: own.close,
                icon: "close",
                href: StaffRoute.Quote.href({ params: { id }, search: { form: "close" } }),
              },
              isOpen && {
                name: "remove",
                label: own.remove,
                icon: "delete",
                isBad: true,
                doubt: { question: own.removeQuestion(subject), consequence: own.removeConsequence },
              },
            ],
          },
          onEmit: { Done: () => Message.Settled() },
        });
      };

      /** The invoices that it becomes, on the day that staff name or else on the usual one. */
      const invoicesOn = (
        { currency, deposit, dueOn, total }: StaffQuoteView,
        due: string | null,
      ): ReadonlyArray<Effect> => {
        const invoice = (amount: Amount, on: CalendarDate.CalendarDate | null): Effect => ({
          icon: "invoice",
          name: on === null ? titles.Invoice : own.dueInvoice(format.day(on)),
          end: format.money({ amount, currency }),
        });
        const day = isDay(due) ? due : dueOn;
        if (deposit === null) return [invoice(total, day)];
        return [
          invoice(deposit.now, day),
          invoice(deposit.rest, day === null ? null : CalendarDate.addDays(day, deposit.restAfter)),
        ];
      };

      /** What is ordered with it, by the names of its lines. */
      const orderOf = ({ lines, order, subject }: StaffQuoteView): ReadonlyArray<Effect> => {
        const sold = Array.filter(lines, ({ product }) => product !== null);
        const names = Array.map(sold, ({ description, quantity }) => counted(words, description, quantity));
        return order !== null
          ? [{ icon: "order", name: titles.Order, end: subject }]
          : Array.isReadonlyArrayEmpty(names)
            ? []
            : [{ icon: "order", name: titles.Order, end: firstOf(words, Array.take(names, 1), names.length) }];
      };

      const accepting = (quote: StaffQuoteView) =>
        AcceptanceForm(h, {
          props: {
            subject: Struct.pick(quote, ["id", "version", "total"]),
            initial: {
              purchaseOrder: "",
              notify: true,
              beginsAtOnce: false,
              told: {
                way: "phone",
                name: quote.recipient._tag === "Customer" ? quote.recipient.name : quote.recipient.prospect.name,
                on: words.today,
                note: "",
              },
              due: quote.dueOn,
            },
          },
          onEmit: { Sent: ({ result }) => Message.Accepted({ invoice: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const told = fields.cell("told");
            const due = fields.cell("due");
            const known = fields.cell("isKnown");
            const stranger = quote.recipient._tag === "Prospect" ? quote.recipient.prospect : null;
            return fields.form(
              stranger !== null &&
                KnownUser(h, {
                  props: { email: stranger.email },
                  view: ({ known: user }) =>
                    h.div.children(
                      user !== null &&
                        h.section
                          .class("stack")
                          .children(
                            KnownNotice(h, h.reads),
                            FoundAccounts(h, { key: user, props: { id: user } }),
                            fields.checkbox({ ...known, value: known.value === true }, { label: customers.add.link }),
                          ),
                    ),
                }),
              h.div.class("columns columns-s").children(
                fields.select(Form.at(told, "way"), {
                  label: own.told.way,
                  options: Array.map(AcceptanceWay.literals, (value) => ({ value, label: own.told.ways[value] })),
                }),
                fields.text(Form.at(told, "name"), { label: own.told.name }),
                fields.day(Form.at(told, "on"), { label: own.told.on }),
                fields.optionalDay(due, { label: document.dueOn }),
              ),
              fields.area(Form.at(told, "note"), { label: own.staffNotes }),
              fields.text(fields.cell("purchaseOrder"), { label: document.purchaseOrder }),
              fields.checkbox(fields.cell("notify"), { label: billing.refunding.notify }),
              visit.site.withdrawals &&
                (placesOrder(quote) || isOfChange(quote)) &&
                fields.checkbox(fields.cell("beginsAtOnce"), {
                  label: sales.order.withdrawal.asked,
                  hint: sales.order.withdrawal.askedHint,
                }),
              Effects(h, words, [
                ...(stranger === null
                  ? []
                  : [{ icon: "customer" as const, name: titles.NewCustomer, end: stranger.email }]),
                ...invoicesOn(quote, due.value),
                ...orderOf(quote),
              ]),
              fields.finish(own.accept, StaffRoute.Quote.href({ params: { id: quote.id } })),
            );
          },
        });

      const editing = <Title extends Content<typeof Message.Type>>(quote: StaffQuoteView, title: Title) =>
        EditForm(h, {
          props: { subject: quote.id, initial: filled(inputOf(quote)) },
          onEmit: { Sent: () => Message.Finished() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.page(
              fields.head({
                title,
                state: QuoteState(h, h.reads, quote),
                label: common.save,
                back: StaffRoute.Quote.href({ params: { id: quote.id } }),
              }),
              QuoteFields(h, { texts, visit, words }, form),
            );
          },
        });

      /** What is noted of one that its reader has not accepted. */
      const closing = ({ closedFor, id, stage }: StaffQuoteView) =>
        ClosingForm(h, {
          props: { subject: id, initial: { stage: stage === "delivered" ? "on_hold" : "lost", reason: closedFor } },
          onEmit: { Sent: () => Message.Finished() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.radios(fields.cell("stage"), {
                label: sales.state,
                options: Array.map(QuoteSetback.fields.stage.literals, (value) => ({
                  value,
                  label: vocabulary.quoteStage[value],
                })),
              }),
              fields.text(fields.cell("reason"), { label: own.reason }),
              Effects(h, words, [
                { icon: "close", name: own.ended },
                { icon: "mail", name: own.unsaid },
              ]),
              fields.finish(own.close, StaffRoute.Quote.href({ params: { id } })),
            );
          },
        });

      const noting = ({ id, staffNotes }: StaffQuoteView) =>
        NoteForm(h, {
          props: { subject: id, initial: { staffNotes } },
          onEmit: { Sent: () => Message.Finished() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.area(fields.cell("staffNotes"), { label: own.staffNotes }),
              fields.finish(common.save, StaffRoute.Quote.href({ params: { id } })),
            );
          },
        });

      return LoadedPage(h, words, h.queries.quote, (quote) => {
        const { deposit, id, introduction, notes, openedAt, openings, recipient, staffNotes, stage, subject } = quote;
        const prospect = recipient._tag === "Prospect" ? recipient.prospect : null;
        const isOpen = open !== undefined && stage !== "accepted";
        return Page(h, {
          props: { title: subject },
          view: (page) => {
            /** What it is at this moment, unless its reader has answered or never got it. */
            const now = isOver(quote)
              ? billing.quotes.expired
              : stage === "delivered" || stage === "on_hold"
                ? vocabulary.quoteStage[stage]
                : null;
            const head = {
              title: page.title(h.h1),
              state: QuoteState(h, h.reads, quote),
              actions: [actions(quote)],
            };
            const isDraft = stage === "draft" && quote.order === null;
            const isEditing = isOpen && !isDraft && quote.order === null && open === "edit";
            const isAccepting = isOpen && open === "accept";
            const isClosing = open === "close" && (stage === "delivered" || stage === "on_hold");
            const isNoting = open === "note";
            return h.div.class("as-is").children(
              // It needs the whole page, and there is nothing to see beside it.
              isDraft
                ? h.article
                    .class("stack stack-l")
                    .children(
                      QuoteDraft(h, { key: id, props: { quote }, slots: { title: head.title, menu: actions(quote) } }),
                      quote.service !== null &&
                        Part(h, { title: titles.Service }, ServiceLink(h, words, visit, quote.service)),
                      NotesAbout(h, { props: { about: { _tag: "Quote", id } } }),
                      History(h, { props: { kind: "Quote", id } }),
                    )
                : isEditing
                  ? editing(quote, head.title)
                  : Detail(
                      h,
                      {
                        ...head,
                        notices: [Sticking(h, recipient._tag === "Customer" ? recipient.id : null)],
                        figures: Figures(h, [
                          [
                            titles.Customer,
                            recipient._tag === "Customer"
                              ? CustomerLink(h, words, visit, recipient)
                              : recipient.prospect.name,
                          ],
                          [own.number, quote.number],
                          [own.version, format.number(quote.version)],
                          // Whoever has no account gets it as a file, of which nobody knows that.
                          [
                            own.opened,
                            prospect !== null || quote.sentOn === null ? null : own.times(format.count(openings)),
                          ],
                          [
                            document.total,
                            format.money(perhaps(quote.isEstimate, { amount: quote.total, currency: quote.currency })),
                          ],
                        ]),
                        timeline: Timeline(h, words, now, [
                          [document.quotedOn, quote.createdOn],
                          [own.sent, quote.sentOn],
                          [own.lastOpened, openedAt === null ? null : format.dayOf(openedAt)],
                          [own.reminder, quote.remindOn],
                          [document.validUntil, quote.validUntil],
                        ]),
                        aside: [
                          Part(
                            h,
                            { title: own.payment },
                            Facts(h, [
                              [own.deposit, deposit === null ? null : format.rate(deposit.share)],
                              [
                                own.dueIfNow,
                                stage === "accepted" || quote.dueOn === null ? null : Day(h, words, quote.dueOn),
                              ],
                              [own.contact, quote.contact],
                            ]),
                          ),
                          quote.told !== null &&
                            Part(
                              h,
                              { title: own.told.title },
                              Facts(h, [
                                [own.told.way, own.told.ways[quote.told.way]],
                                [own.told.name, quote.told.name],
                                [own.told.on, Day(h, words, quote.told.on)],
                                [own.staffNotes, quote.told.note],
                              ]),
                            ),
                          quote.closedFor !== "" && Part(h, { title: own.reason }, h.p(quote.closedFor)),
                          quote.placed !== null && Part(h, { title: titles.Order }, OrderLink(h, visit, quote.placed)),
                          quote.service !== null &&
                            Part(h, { title: titles.Service }, ServiceLink(h, words, visit, quote.service)),
                          Array.isReadonlyArrayNonEmpty(quote.invoices) &&
                            Part(
                              h,
                              { title: titles.Invoices },
                              h.ul
                                .class("lines")
                                .children(
                                  ...Array.map(quote.invoices, (invoice) =>
                                    h.li.key(invoice.id).children(InvoiceLink(h, words, visit, invoice)),
                                  ),
                                ),
                            ),
                          prospect !== null &&
                            Part(
                              h,
                              { title: document.quoteFor },
                              Facts(h, [
                                [customers.fields.company, prospect.company],
                                [
                                  messages.entrance.signIn.email,
                                  h.a.attr("href", `mailto:${prospect.email}`).children(Breaking(h, prospect.email)),
                                ],
                                [customers.fields.language, endonymOf(prospect.language)],
                              ]),
                            ),
                          Part(
                            h,
                            {
                              title: own.staffNotes,
                              more: Opening(h, {
                                props: {
                                  label: common.edit,
                                  about: own.staffNotes,
                                  look: "text",
                                  href: StaffRoute.Quote.href({ params: { id }, search: { form: "note" } }),
                                },
                              }),
                            },
                            staffNotes === "" ? null : h.p.class("written").children(staffNotes),
                          ),
                          recipient._tag === "Customer" && CustomerBeside(h, { props: { customer: recipient } }),
                          NotesAbout(h, { props: { about: { _tag: "Quote", id: quote.id } } }),
                          History(h, { props: { kind: "Quote", id: quote.id } }),
                        ],
                      },
                      introduction !== "" && Prose(h, introduction),
                      QuoteLines(h, words, quote),
                      OrderedWith(h, words, quote),
                      Array.isReadonlyArrayNonEmpty(quote.steps) &&
                        Part(h, { title: document.steps }, QuoteSteps(h, words, quote.steps)),
                      recipient._tag === "Customer" &&
                        stage !== "draft" &&
                        (quote.messages.length > 0 || visit.may("billing.change")) &&
                        Part(
                          h,
                          { title: own.messages, more: quote.isAsked && Status(h, "warn", own.asked) },
                          Array.isReadonlyArrayNonEmpty(quote.messages) &&
                            QuoteMessages(h, words, quote.messages, {
                              href: (fileId) =>
                                addressIn(
                                  visit.site,
                                  addresses.staffQuotes.download({ params: { id: quote.id, fileId } }),
                                ),
                              operator: visit.site.companyName,
                            }),
                          QuoteAnswer(h, { props: { id: quote.id } }),
                        ),
                      notes !== "" && Part(h, { title: document.notes }, h.p.class("written").children(notes)),
                    ),
              CustomerFront(h, recipient._tag === "Customer" ? recipient.id : null, {
                props: {
                  name: "form",
                  title: isAccepting ? own.accept : isClosing ? own.close : isNoting ? own.staffNotes : null,
                },
                slots: {
                  form: isAccepting ? accepting(quote) : isClosing ? closing(quote) : isNoting ? noting(quote) : null,
                },
              }),
            );
          },
        });
      });
    },
  })
  .pipe(
    Component.provide([
      customerQueries,
      ListUsers.layer,
      ListProductOffers.layer,
      GetQuote.layer,
      ListWatched.layer,
      WatchRecord.layer,
      EditQuote.layer,
      NoteOnQuote.layer,
      SendQuote.layer,
      AcceptQuote.layer,
      SetQuoteBack.layer,
      DuplicateQuote.layer,
      RemoveQuote.layer,
    ]),
  );
