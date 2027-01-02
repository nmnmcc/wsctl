import { Array, Effect, Redacted } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import type { CustomerSession } from "#domain/Access";
import { CurrentCustomer } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { needsOfMail } from "#domain/Message";
import { type Attempt, needOfTemplate, type TemplateKey } from "#domain/Templates";

import * as Following from "../Following.ts";
import * as Mails from "../Mails.ts";
import { inquiry, operation } from "../Operation.ts";
import * as OwnMails from "../OwnMails.ts";
import * as Previews from "../Previews.ts";
import * as Pushes from "../Pushes.ts";
import * as SenderProofs from "../SenderProofs.ts";
import { unsubscribePage } from "../Site.ts";
import * as Templates from "../Templates.ts";
import { permitted } from "./Access.ts";
import { changeOwn, readOwn } from "./Account.ts";
import { forReader } from "./Content.ts";
import { send as sendFile } from "./Documents.ts";
import { explained } from "./Elsewhere.ts";
import { keeping } from "./Files.ts";

const mayWrite = (template: TemplateKey) => permitted(needOfTemplate(template));

/** Words with the facts of a mail say what there is to know of a customer, also what that mail did not say. */
const mayUse = ({ purpose, specimen }: Pick<Attempt, "purpose" | "specimen">) =>
  permitted(...(specimen === null ? [] : (["customers", needsOfMail[purpose]] as const)));

export const MailTemplatesLive = HttpApiBuilder.group(Api, "mailTemplates", (handlers) =>
  handlers.handleAll({
    list: () => inquiry(Templates.list),
    get: ({ params }) => inquiry(Templates.view(params.message)),
    change: ({ payload }) =>
      Effect.andThen(
        permitted(...Array.dedupe(Array.map(payload.messages, needOfTemplate))),
        operation(Templates.change(payload)),
      ),
    find: ({ query }) => inquiry(Templates.saying(query.text)),
    versions: ({ params }) => inquiry(Templates.versions(params.template)),
    save: ({ params, payload }) =>
      Effect.andThen(mayWrite(params.message), operation(Templates.save(params.message, params.language, payload))),
    reset: ({ params }) =>
      Effect.andThen(mayWrite(params.message), operation(Templates.reset(params.message, params.language))),
    deliver: ({ params, payload }) =>
      Effect.andThen(
        mayWrite(params.template),
        keeping(payload, (input, files) => Templates.deliver(params.template, input, files), "mails"),
      ),
    proofs: ({ query }) => inquiry(SenderProofs.of(query.address)),
    own: () => inquiry(Templates.own()),
    getOwn: ({ params }) => inquiry(Templates.viewOwn(params.id)),
    add: ({ payload }) => operation(Templates.add(payload)),
    edit: ({ params, payload }) => operation(Templates.edit(params.id, payload)),
    remove: ({ params }) => operation(Templates.remove(params.id)),
    specimens: ({ query }) => inquiry(Previews.specimens(query.purpose)),
    known: ({ payload }) => Effect.andThen(mayUse(payload), inquiry(Previews.known(payload))),
    preview: ({ payload }) => Effect.andThen(mayUse(payload), inquiry(Previews.preview(payload))),
    sendTest: ({ payload }) => Effect.andThen(mayUse(payload), explained(inquiry(Previews.sendTest(payload)))),
  }),
);

export const MailingsLive = HttpApiBuilder.group(Api, "mailings", (handlers) =>
  handlers.handleAll({
    send: ({ payload }) => keeping(payload, (input, files) => Mails.send(input, files), "accounts"),
    takeBack: ({ params }) => operation(Mails.takeBack(params.id)),
    count: ({ payload }) => inquiry(Mails.count(payload)),
    belongings: ({ payload }) => inquiry(Mails.belongings(payload)),
    beginnings: ({ query }) => inquiry(Templates.beginnings(query.topic)),
    again: ({ params, payload }) => operation(Mails.again(params.customerId, params.id, payload)),
    previewAgain: ({ params, payload }) => inquiry(Mails.previewAgain(params.customerId, params.id, payload)),
  }),
);

export const MailLogLive = HttpApiBuilder.group(Api, "mailLog", (handlers) =>
  handlers.handleAll({
    ofCustomer: ({ params, query }) => inquiry(Mails.log(query, params.customerId)),
    getOfCustomer: ({ params }) => inquiry(Mails.mail(params.id, params.customerId)),
    file: ({ params }) => Effect.flatMap(inquiry(Mails.file(params.id)), sendFile),
    fileOf: ({ params }) => Effect.flatMap(inquiry(Mails.fileIn(params.id, params.name)), sendFile),
  }),
);

/** Reads mails for whoever is signed in. */
const readFor = <A, E, R>(mails: (session: CustomerSession) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(CurrentCustomer, ({ session }) => readOwn(mails(session)));

export const OwnMailsLive = HttpApiBuilder.group(Api, "ownMails", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => readFor((session) => OwnMails.list(query, session)),
    summary: () => readFor(OwnMails.summary),
    get: ({ params }) => readFor((session) => OwnMails.view(params.id, session)),
    repeat: ({ params }) => changeOwn(OwnMails.repeat(params.id)),
  }),
);

export const FollowingLive = HttpApiBuilder.group(Api, "following", (handlers) =>
  handlers.handleAll({
    get: () => readOwn(Following.view),
    choose: ({ payload }) => changeOwn(Following.choose(payload)),
    pushKey: () => operation(Pushes.key),
    ofIssue: ({ params }) => readOwn(Following.ofIssue(params.id)),
    followIssue: ({ params, payload }) => changeOwn(Following.follow(params.id, payload.isFollowed)),
  }),
);

export const NewsLive = HttpApiBuilder.group(Api, "news", (handlers) =>
  handlers
    .handleRaw("showUnsubscribe", ({ params }) =>
      Effect.map(unsubscribePage(Redacted.value(params.token)), (page) => HttpServerResponse.redirect(page)),
    )
    .handle("unsubscribe", ({ params }) => Mails.unsubscribe(Redacted.value(params.token)))
    .handle("subscription", ({ params }) => inquiry(Mails.subscription(Redacted.value(params.token))))
    .handle("chooseNews", ({ params, payload }) => Mails.chooseNews(Redacted.value(params.token), payload.choice))
    .handle("follow", ({ payload }) => forReader(payload.language, (reader) => Following.invite(payload, reader)))
    .handle("confirmFollowing", ({ payload }) => Following.confirm(payload.token)),
);
