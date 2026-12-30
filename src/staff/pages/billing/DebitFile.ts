/** A file of debits: staff load it down, hand it in at the bank, and note what came back of it. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton } from "#components/Button";
import { Loaded, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Day } from "#components/Show";
import { Words } from "#components/Words";
import { DebitFileId } from "#domain/Ids";
import { moduleName } from "#localization/Cells";

import { addresses, commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DebitFileBadge, DebitTable, GiveBack, LeaveOut, Returning } from "./DebitTable.ts";

const group = "debits";

class GetFile extends UiHttpApi.QueryService<GetFile>()("staff/GetDebitFile", {
  ...queries,
  group,
  endpoint: "file",
}) {}
class ListContent extends UiHttpApi.QueryService<ListContent>()("staff/ListDebitsOfFile", {
  ...queries,
  group,
  endpoint: "list",
}) {}
class HandIn extends UiHttpApi.CommandService<HandIn>()("staff/HandInDebitFile", {
  ...commands,
  group,
  endpoint: "handIn",
}) {}
class Withdraw extends UiHttpApi.CommandService<Withdraw>()("staff/WithdrawDebitFile", {
  ...commands,
  group,
  endpoint: "withdraw",
}) {}

const HandingIn = Action.make("HandInDebitFile", DebitFileId, {
  command: HandIn,
  args: (id) => ({ params: { id } }),
  needs: "billing.change",
});
const Withdrawing = Action.make("WithdrawDebitFile", DebitFileId, {
  command: Withdraw,
  args: (id) => ({ params: { id } }),
  needs: "billing.change",
  backTo: () => StaffRoute.Debits.href(),
});

const Message = UiSchema.TaggedEnum({ Returned: {} });

const { DebitFile: address } = Router.navigable(StaffRoute);

export const DebitFile = Html.component({
  name: "DebitFile",
  props: Schema.Struct({ route: StaffRoute.subset(["DebitFile"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    file: { query: GetFile, args: ({ props: { route } }) => ({ params: route.params }) },
    debits: {
      query: ListContent,
      args: ({ props: { route } }) => ({
        query: {
          file: route.params.id,
          ...(route.search.before === undefined ? {} : { before: route.search.before }),
        },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: { Returned: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { document } = messages;
      const { billing } = texts;
      const { debits: own } = billing;
      const { params, search } = h.props.route;
      const back = StaffRoute.DebitFile.href({ params });
      const mayChange = visit.may("billing.change");

      return LoadedPage(
        h,
        words,
        h.queries.file,
        ({ count, day, gateway, handInBy, id, name, returned, state, total }) => {
          const isMade = state === "made";
          return Page(h, {
            props: { title: name },
            view: (page) =>
              h.div.class("as-is").children(
                Detail(
                  h,
                  {
                    title: page.title(h.h1),
                    state: DebitFileBadge(h, texts, state),
                    actions: [
                      mayChange &&
                        DownloadButton(h, visit.site, {
                          label: own.download,
                          look: isMade ? "main" : "side",
                          path: addresses.debits.content({ params }),
                        }),
                      isMade && HandingIn(h, { props: { subject: id, label: own.handedIn } }),
                      isMade &&
                        Withdrawing(h, {
                          props: {
                            subject: id,
                            label: own.discard,
                            look: "bad",
                            doubt: { question: own.question(name), consequence: own.consequence },
                          },
                        }),
                    ],
                    aside: [],
                    figures: Figures(h, [
                      [own.day, Day(h, words, day)],
                      [own.handInBy, isMade ? Day(h, words, handInBy) : null],
                      [document.total, format.money(total)],
                      [own.returned, returned.amount === 0 ? null : format.money(returned)],
                      [own.debits, format.number(count)],
                      [billing.money.processor, moduleName(gateway, words.naming)],
                    ]),
                  },
                  Part(
                    h,
                    { title: own.debits },
                    Loaded(h, words, h.queries.debits, (debits) =>
                      h.div.class("stack").children(
                        DebitTable(h, h.reads, {
                          debits: debits.entries,
                          returning: (debit) =>
                            StaffRoute.DebitFile.href({ params, search: { ...search, returned: debit } }),
                        }),
                        Pager(h, search.before, debits, (more) => StaffRoute.DebitFile.href({ params, search: more })),
                      ),
                    ),
                  ),
                ),
                Returning(h, h.reads, {
                  id: mayChange ? search.returned : undefined,
                  back,
                  onSent: Message.Returned(),
                }),
              ),
          });
        },
      );
    },
  })
  .pipe(
    Component.provide([GetFile.layer, ListContent.layer, HandIn.layer, Withdraw.layer, LeaveOut.layer, GiveBack.layer]),
  );
