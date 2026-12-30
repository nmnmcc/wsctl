/** What is kept about the customer: a copy of it at once, and what they ask staff to do with it. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Download } from "#components/Download";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Prose, Unlinked } from "#components/Prose";
import { Head, Part } from "#components/Record";
import { Moment } from "#components/Show";
import { DataRequestBadge } from "#components/Status";
import { Words } from "#components/Words";
import {
  DataRequestKind,
  DataWish,
  type GivenCopy,
  type OwnDataRequest,
  type OwnFileQuery,
} from "#domain/DataRequests";
import { DataRequestId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses, commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetOwnData extends UiHttpApi.QueryService<GetOwnData>()("customer/GetOwnData", {
  ...queries,
  group: "ownData",
  endpoint: "get",
}) {}
class AskAboutData extends UiHttpApi.CommandService<AskAboutData>()("customer/AskAboutData", {
  ...commands,
  group: "ownData",
  endpoint: "ask",
}) {}
class WithdrawRequest extends UiHttpApi.CommandService<WithdrawRequest>()("customer/WithdrawDataRequest", {
  ...commands,
  group: "ownData",
  endpoint: "withdraw",
}) {}

const AskForm = Form.about("DataRequestForm", DataRequestKind, {
  input: DataWish.mapFields(({ words }) => ({ words })),
  command: AskAboutData,
  args: (input, kind) => ({ payload: { ...input, kind } }),
  isOnceOnly: true,
});
const WithdrawButton = Action.make("WithdrawDataRequestButton", DataRequestId, {
  command: WithdrawRequest,
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Sent: {} });

const { OwnData: address } = Router.navigable(CustomerRoute);

export const OwnData = Html.component({
  name: "OwnData",
  props: Schema.Struct({ route: CustomerRoute.subset(["OwnData"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { data: { query: GetOwnData, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { vocabulary } = messages;
      const { data: own } = texts.account;
      const back = CustomerRoute.OwnData.href();
      /** The same copy in both forms: one for people to read, and one with every detail. */
      const files = (query: OwnFileQuery, object?: string) =>
        h.div.class("row").children(
          Download(h, {
            key: "pdf",
            props: {
              label: own.pdf,
              href: addressIn(visit.site, addresses.ownData.document({ query })),
              ...(object === undefined ? {} : { object, isPlain: true }),
            },
          }),
          Download(h, {
            key: "json",
            props: {
              label: own.download,
              href: addressIn(visit.site, addresses.ownData.file({ query })),
              isPlain: true,
              ...(object === undefined ? {} : { object }),
            },
          }),
        );

      const given = ({ id, parts, until }: GivenCopy) => {
        const contents = format.list(Array.map(parts, (part) => vocabulary.dataPart[part]));
        return Part(
          h,
          { title: own.given },
          h.p(contents),
          h.p.class("faint").children(own.until(format.instant(until))),
          files({ request: id }, contents),
        ).key(id);
      };

      const asking = (kind: DataRequestKind) =>
        AskForm(h, {
          key: kind,
          props: { subject: kind, initial: { words: "" }, success: own.sent },
          onEmit: { Sent: () => Message.Sent() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              h.p(kind === "access" ? own.accessHint : own.erasureHint),
              fields.area(fields.cell("words"), { label: kind === "access" ? own.question : own.erasureWords }),
              fields.finish(own.send, back),
            );
          },
        });

      const answered = ({ answer, at }: NonNullable<OwnDataRequest["answered"]>) =>
        answer._tag === "Withdrawn"
          ? null
          : h.div
              .class("stack")
              .children(
                answer._tag === "Declined" &&
                  h.ul.children(
                    ...Array.map(answer.grounds, (ground) =>
                      h.li.key(ground).children(vocabulary.erasureGround[ground]),
                    ),
                  ),
                answer.words !== "" && Prose(h, answer.words),
                h.p.class("faint small").children(Moment(h, words, at)),
              );

      const entry = ({
        answered: end,
        askedAt,
        dueOn,
        erasesOn,
        id,
        kind,
        postponedFor,
        state,
        words: said,
      }: OwnDataRequest) =>
        h.article
          .key(id)
          .class("card stack")
          .children(
            h.header.class("head").children(
              h.div
                .class("head-text")
                .children(
                  h.div
                    .class("head-title")
                    .children(h.h3(vocabulary.dataRequestKind[kind]), DataRequestBadge(h, words, state)),
                  h.div
                    .class("head-about")
                    .children(
                      Array.join(
                        [
                          own.asked(format.day(format.dayOf(askedAt))),
                          ...(state === "waiting" ? [own.within(format.day(dueOn))] : []),
                          ...(erasesOn === null ? [] : [own.erasesOn(format.day(erasesOn))]),
                        ],
                        " · ",
                      ),
                    ),
                ),
              state === "waiting" &&
                h.div.class("head-actions").children(
                  WithdrawButton(h, {
                    key: id,
                    props: {
                      subject: id,
                      label: own.withdraw,
                      look: "text",
                      object: vocabulary.dataRequestKind[kind],
                      success: own.withdrawn,
                    },
                  }),
                ),
            ),
            said !== "" && Unlinked(h, said),
            state === "waiting" && postponedFor !== null && Prose(h, postponedFor),
            end !== null && answered(end),
          );

      return LoadedPage(h, words, h.queries.data, ({ copies, open, requests }) => {
        const { ask } = h.props.route.search;
        const asked = ask !== undefined && Array.contains(open, ask) ? ask : null;
        return Page(h, {
          props: { title: texts.titles.OwnData, isPrivate: true },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, { title: page.title(h.h1) }),
              Part(h, { title: own.copy }, h.p(own.copyHint), files({})),
              ...Array.map(copies, given),
              Part(
                h,
                { title: own.requests },
                Array.isReadonlyArrayEmpty(requests)
                  ? h.p.class("faint").children(own.none)
                  : h.div.class("stack").children(...Array.map(requests, entry)),
                h.div.class("row").children(
                  ...Array.map(open, (kind) =>
                    LinkButton(h, {
                      label: own[kind],
                      href: CustomerRoute.OwnData.href({ search: { ask: kind } }),
                    }).key(kind),
                  ),
                ),
              ),
              Front(h, {
                props: { name: "ask", title: asked === null ? null : own[asked] },
                slots: { form: asked === null ? null : asking(asked) },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetOwnData.layer, AskAboutData.layer, WithdrawRequest.layer]));
