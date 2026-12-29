/** The domains from which mails come: what their DNS says, and whether a test mail held as genuine where it arrived. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";
import { type MailDomain, MailHeaders, MailTrialInput } from "#domain/MailDomains";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ProofTable, TrialFacts } from "./MailDomainParts.ts";

const group = "setup";

const isUnderWay = ({ trial }: MailDomain) => trial !== null && trial.isRead && trial.state === "waiting";

class ListMailDomains extends UiHttpApi.QueryService<ListMailDomains>()("staff/ListMailDomains", {
  ...queries,
  group,
  endpoint: "mailDomains",
  // A test mail arrives without anybody doing something here.
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && Array.some(result.value, isUnderWay) ? "10 seconds" : undefined,
}) {}
class TestMailDomain extends UiHttpApi.CommandService<TestMailDomain>()("staff/TestMailDomain", {
  ...commands,
  group,
  endpoint: "testMailDomain",
}) {}
class ReadMailHeaders extends UiHttpApi.CommandService<ReadMailHeaders>()("staff/ReadMailHeaders", {
  ...commands,
  group,
  endpoint: "readMailHeaders",
}) {}

const TestForm = Form.about("TestMailDomainForm", Schema.String, {
  input: MailTrialInput,
  command: TestMailDomain,
  args: (payload, domain) => ({ params: { domain }, payload }),
});
const HeadersForm = Form.make("MailHeadersForm", {
  input: MailHeaders,
  command: ReadMailHeaders,
  args: (payload) => ({ payload }),
});

const Message = UiSchema.TaggedEnum({ Done: { name: Schema.Literals(["test", "do"]) } });

export const MailDomains = Html.component({
  name: "MailDomains",
  props: Schema.Struct({ route: StaffRoute.subset(["MailDomains"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { domains: { query: ListMailDomains, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Done: ($, { name }) => $.run(Close.make({ name }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { mailDomains: own, sending } = texts.setup;
      const { common } = words.messages;
      const { search } = h.props.route;
      const mayTest = visit.may("settings.change");
      const back = StaffRoute.MailDomains.href();

      const testing = ({ domain, mailbox }: MailDomain) =>
        TestForm(h, {
          props: { subject: domain, initial: { recipient: mailbox ?? "" }, success: sending.tested },
          onEmit: { Sent: () => Message.Done({ name: "test" }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.text(fields.cell("recipient"), {
                label: texts.logs.mails.to,
                hint: own.recipientHint,
                type: "email",
              }),
              fields.finish(sending.test, back),
            );
          },
        });

      const entering = () =>
        HeadersForm(h, {
          props: { subject: null, initial: { source: "" }, success: own.entered },
          onEmit: { Sent: () => Message.Done({ name: "do" }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.area(fields.cell("source"), { label: own.source, hint: own.sourceHint, rows: 12 }),
              fields.finish(common.save, back),
            );
          },
        });

      return LoadedPage(h, words, h.queries.domains, (domains) => {
        const tested = Array.findFirst(domains, ({ domain }) => domain === search.test);
        // Of a mail that somebody else has, only they can say what is in it.
        const isElsewhere = Array.some(
          domains,
          ({ trial }) => trial !== null && !trial.isRead && trial.state !== "arrived",
        );
        return Page(h, {
          props: { title: texts.titles.MailDomains },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                actions: [
                  mayTest &&
                    isElsewhere &&
                    Opening(h, {
                      props: {
                        label: own.headers,
                        href: StaffRoute.MailDomains.href({ search: { do: "headers" } }),
                        look: "main",
                      },
                    }),
                ],
              }),
              Array.isReadonlyArrayEmpty(domains) && Empty(h, { text: own.none }),
              ...Array.map(domains, (one) =>
                Part(
                  h,
                  {
                    title: one.domain,
                    more:
                      mayTest &&
                      Opening(h, {
                        key: "test",
                        props: {
                          label: sending.test,
                          href: StaffRoute.MailDomains.href({ search: { test: one.domain } }),
                          look: "side",
                        },
                      }),
                  },
                  h.div
                    .class("stack")
                    .children(
                      ProofTable(h, words, texts, one),
                      one.trial !== null && TrialFacts(h, words, texts, one.trial),
                    ),
                ),
              ),
              Front(h, {
                props: { title: Option.isSome(tested) ? sending.test : null, name: "test" },
                slots: {
                  form: h.div.key(search.test ?? "none").children(Option.isSome(tested) ? testing(tested.value) : null),
                },
              }),
              Front(h, {
                props: { title: search.do === undefined ? null : own.headers, name: "do" },
                slots: { form: search.do === undefined ? null : entering() },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([ListMailDomains.layer, TestMailDomain.layer, ReadMailHeaders.layer, Close.layer]));
