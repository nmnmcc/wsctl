import { Effect, Predicate } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentCustomer, CurrentVisitor } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as Automation from "../Automation.ts";
import * as Desk from "../Desk.ts";
import { ticketPdf } from "../documents/Documents.ts";
import * as Drafts from "../Drafts.ts";
import * as Filing from "../Filing.ts";
import * as GuestTickets from "../GuestTickets.ts";
import * as Inbound from "../Inbound.ts";
import * as Incoming from "../Incoming.ts";
import * as Network from "../Network.ts";
import { inquiry, operation, withAccount } from "../Operation.ts";
import * as ReadyTexts from "../ReadyTexts.ts";
import * as ReplyTimes from "../ReplyTimes.ts";
import * as RuleTrial from "../RuleTrial.ts";
import * as Sendings from "../Sendings.ts";
import * as Staff from "../Staff.ts";
import * as Support from "../Support.ts";
import * as TicketBills from "../TicketBills.ts";
import * as TicketFields from "../TicketFields.ts";
import * as TicketStatuses from "../TicketStatuses.ts";
import { permitted } from "./Access.ts";
import { changeOwn, readOwn, withOwn } from "./Account.ts";
import { send } from "./Documents.ts";
import { download, keeping, uploadsOf } from "./Files.ts";

export const TicketsLive = HttpApiBuilder.group(Api, "tickets", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => readOwn(Support.list(query)),
    summary: ({ query }) => readOwn(Support.summary(query)),
    open: ({ payload }) => keeping(payload, (input, files) => withOwn(Support.open(input, files)), "attachments"),
    get: ({ params }) => readOwn(Support.asCustomer(Support.view(params.number))),
    reply: ({ params, payload }) =>
      keeping(
        payload,
        (input, files) => withOwn(Support.asCustomer(Support.reply(params.number, input, files))),
        "attachments",
      ),
    rate: ({ params, payload }) =>
      changeOwn(Support.asCustomer(Support.rate(params.number, params.replyId, payload.isUseful))),
    fill: ({ params, payload }) => changeOwn(Support.asCustomer(Support.fill(params.number, payload))),
    share: ({ params, payload }) => changeOwn(Support.asCustomer(Filing.share(params.number, payload))),
    close: ({ params }) => changeOwn(Support.asCustomer(Support.close(params.number))),
    reopen: ({ params }) => changeOwn(Support.asCustomer(Support.reopen(params.number))),
    judge: ({ params, payload }) => changeOwn(Support.asCustomer(Support.judge(params.number, payload))),
    fee: ({ params }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) =>
        readOwn(Support.asCustomer(TicketBills.view(params.number, params.id, session))),
      ),
    acceptFee: ({ params, payload }) =>
      changeOwn(Support.asCustomer(TicketBills.accept(params.number, params.id, payload.total))),
    declineFee: ({ params }) => changeOwn(Support.asCustomer(TicketBills.decline(params.number, params.id))),
    download: ({ params }) =>
      Effect.map(readOwn(Support.asCustomer(Support.attachment(params.number, params.id))), download),
  }),
);

export const GuestTicketsLive = HttpApiBuilder.group(Api, "guestTickets", (handlers) =>
  handlers.handleAll({
    departments: () =>
      Effect.flatMap(CurrentVisitor, ({ customer }) =>
        inquiry(Support.departmentChoices(Predicate.isNull(customer) ? "guest" : "customer")),
      ),
    hours: () => inquiry(ReplyTimes.hours),
    open: ({ payload }) => Effect.flatMap(uploadsOf(payload), (uploads) => Support.openAsGuest(payload.input, uploads)),
    sendLinks: ({ payload }) => GuestTickets.sendLinks(payload),
    get: ({ params, query }) => inquiry(Support.asGuest(query.key)(Support.view(params.number))),
    reply: ({ params, payload, query }) =>
      keeping(
        payload,
        (input, files) => Support.asGuest(query.key)(Support.reply(params.number, input, files)),
        "attachments",
      ),
    rate: ({ params, payload, query }) =>
      operation(Support.asGuest(query.key)(Support.rate(params.number, params.replyId, payload.isUseful))),
    fill: ({ params, payload, query }) => operation(Support.asGuest(query.key)(Support.fill(params.number, payload))),
    close: ({ params, query }) => operation(Support.asGuest(query.key)(Support.close(params.number))),
    reopen: ({ params, query }) => operation(Support.asGuest(query.key)(Support.reopen(params.number))),
    judge: ({ params, payload, query }) => operation(Support.asGuest(query.key)(Support.judge(params.number, payload))),
    download: ({ params, query }) =>
      Effect.map(inquiry(Support.asGuest(query.key)(Support.attachment(params.number, params.id))), download),
  }),
);

export const StaffTicketsLive = HttpApiBuilder.group(Api, "staffTickets", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Support.staffList(query)),
    counts: () => inquiry(Support.counts),
    desk: () => inquiry(Desk.own),
    desks: () => inquiry(Desk.ofColleagues),
    takers: () => inquiry(Desk.takers),
    openFor: ({ params, payload }) =>
      keeping(payload, (input, files) => withAccount(params.id)(Support.openFor(input, files)), "attachments"),
    openForGuest: ({ payload }) =>
      keeping(payload, (input, files) => Support.openForGuest(input, files), "attachments"),
    openFromMail: ({ params, payload }) =>
      Effect.andThen(
        payload.asker._tag === "Customer" && payload.asker.keepsSender
          ? permitted("logs", "customers.change")
          : permitted("logs"),
        operation(Inbound.openFrom(params.id, payload)),
      ),
    get: ({ params }) => inquiry(Support.staffView(params.id)),
    document: ({ params }) => Effect.flatMap(inquiry(ticketPdf(params.id)), send),
    edit: ({ params, payload }) => operation(Filing.edit(params.id, payload)),
    handOver: ({ params, payload }) => operation(Filing.handOver(params.id, payload)),
    involve: ({ params, payload }) => operation(Filing.involve(params.id, payload)),
    foreseeMove: ({ params, payload }) => Filing.foreseeMove(params.id, payload),
    fill: ({ params, payload }) => operation(Support.staffFill(params.id, payload)),
    showPassword: ({ params }) => operation(Support.showPassword(params.id, params.field)),
    remove: ({ params }) => operation(Filing.remove(params.id)),
    merge: ({ payload }) => operation(Filing.merge(payload)),
    separate: ({ payload }) => Filing.separateSome(payload),

    editSome: ({ payload }) => Filing.editSome(payload),
    answerSome: ({ payload }) => Filing.answerSome(payload),
    handOverSome: ({ payload }) => Filing.handOverSome(payload),
    removeSome: ({ payload }) => Filing.removeSome(payload),
    foreseeRemoval: ({ payload }) => inquiry(Filing.foreseeRemoval(payload)),
    watch: ({ params, payload }) => operation(Support.watch(params.id, payload.watches)),
    tags: () => inquiry(Support.tagList),
    nextWaiting: () => inquiry(Support.nextWaiting),
    foreseeSplit: ({ params, payload }) => inquiry(Filing.foreseeSplit(params.id, payload)),
    split: ({ params, payload }) => operation(Filing.split(params.id, payload)),
    redact: ({ params, payload }) => operation(Filing.redact(params.id, payload)),
    foreseeRedaction: ({ params, payload }) => inquiry(Filing.foreseeRedaction(params.id, payload)),
    removeReply: ({ params }) => operation(Filing.removeReply(params.id, params.replyId)),
    answer: ({ params, payload }) =>
      keeping(payload, (input, files) => Drafts.answer(params.id, input, files), "attachments"),
    answerSoon: ({ params, payload }) =>
      keeping(payload, (input, files) => Sendings.add(params.id, input, files), "attachments"),
    takeBack: ({ params }) => operation(Sendings.undo(params.id)),
    issues: ({ params }) => inquiry(Network.issuesAt(params.id)),
    issue: ({ params }) => inquiry(Network.issueAsAnswer(params.id)),
    drafts: ({ params }) => inquiry(Drafts.view(params.id)),
    saveDraft: ({ params, payload }) => operation(Drafts.save(params.id, params.draftId, payload)),
    readyTexts: ({ params, query }) => inquiry(ReadyTexts.inTicket(params.id, query)),
    facts: ({ params }) => inquiry(ReadyTexts.factsOf(params.id)),
    readyTextsFor: ({ query }) => inquiry(ReadyTexts.toBegin(query)),
    factsFor: ({ query }) => inquiry(ReadyTexts.factsFor(query)),
    takeDraft: ({ params, payload }) => operation(Drafts.take(params.id, payload.adminId)),
    arrive: ({ params }) => operation(Drafts.arrive(params.id)),
    leave: ({ params }) => operation(Drafts.leave(params.id)),
    present: () => inquiry(Drafts.present),
    strangers: ({ params }) => inquiry(Incoming.strangers(params.id)),
    admit: ({ params, payload }) => operation(Support.admit(params.id, params.reply, payload)),
    dismissMail: ({ params }) => operation(Support.dismissMail(params.id, params.reply)),
    payer: ({ params }) => inquiry(TicketBills.payer(params.id)),
    bill: ({ params, payload }) => operation(TicketBills.bill(params.id, payload)),
    withdrawFee: ({ params }) => operation(TicketBills.withdraw(params.id, params.feeId)),
    plan: ({ params, payload }) => operation(Automation.plan(params.id, payload)),
    dropPlan: ({ params }) => operation(Automation.drop(params.id, params.planId)),
    download: ({ params }) => Effect.map(inquiry(Support.staffAttachment(params.id)), download),
  }),
);

export const DeskLive = HttpApiBuilder.group(Api, "desk", (handlers) =>
  handlers.handleAll({
    departments: () => inquiry(Support.departmentList),
    addDepartment: ({ payload }) => operation(Support.addDepartment(payload)),
    editDepartment: ({ params, payload }) => operation(Support.editDepartment(params.id, payload)),
    departmentCounts: () => inquiry(Support.departmentCounts),
    department: ({ params }) => inquiry(Support.departmentDetail(params.id)),
    departmentMembers: () => inquiry(Staff.departmentMembers),
    arrangeDepartments: ({ payload }) => operation(Support.arrangeDepartments(payload)),
    departmentUses: ({ params }) => inquiry(Support.departmentUses(params.id)),
    removeDepartment: ({ params, query }) => operation(Support.removeDepartment(params.id, query)),
    replyTimes: () => inquiry(ReplyTimes.view),
    setReplyTimes: ({ payload }) => operation(ReplyTimes.save(payload)),
    colleagues: () => inquiry(Support.colleagueList),
    statuses: () => inquiry(TicketStatuses.list),
    statusCounts: () => inquiry(TicketStatuses.counts),
    statusUses: ({ params }) => inquiry(TicketStatuses.uses(params.id)),
    addStatus: ({ payload }) => operation(TicketStatuses.add(payload)),
    arrangeStatuses: ({ payload }) => operation(TicketStatuses.arrange(payload)),
    editStatus: ({ params, payload }) => operation(TicketStatuses.edit(params.id, payload)),
    removeStatus: ({ params, query }) => operation(TicketStatuses.remove(params.id, query)),
    rules: () => inquiry(Automation.ruleList),
    rule: ({ params }) => inquiry(Automation.ruleView(params.id)),
    addRule: ({ payload }) => operation(Automation.addRule(payload)),
    arrangeRules: ({ payload }) => operation(Automation.arrangeRules(payload)),
    // Whoever tries a rule reads what the tickets are about.
    tryRule: ({ payload }) => Effect.andThen(permitted("support"), inquiry(RuleTrial.trial(payload))),
    editRule: ({ params, payload }) => operation(Automation.editRule(params.id, payload)),
    removeRule: ({ params }) => operation(Automation.removeRule(params.id)),
    cannedReplies: () => inquiry(Support.cannedReplyList),
    placeholders: () => inquiry(TicketFields.placeholders),
    addCannedReply: ({ payload }) =>
      keeping(payload, (input, files) => Support.addCannedReply(input, files), "attachments"),
    editCannedReply: ({ params, payload }) =>
      keeping(payload, (input, files) => Support.editCannedReply(params.id, input, files), "attachments"),
    cannedFile: ({ params }) => Effect.map(inquiry(Support.cannedFile(params.id, params.fileId)), download),
    removeCannedReply: ({ params }) => operation(Support.removeCannedReply(params.id)),
    mailFilters: () => inquiry(Incoming.filters),
    addMailFilter: ({ payload }) => operation(Incoming.addFilter(payload)),
    tryMailFilter: ({ payload }) => inquiry(Incoming.matchesOf(payload)),
    filteredMails: ({ query }) => inquiry(Incoming.filtered(query)),
    removeMailFilter: ({ params }) => operation(Incoming.removeFilter(params.id)),
  }),
);
