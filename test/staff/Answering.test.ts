/** What becomes of what staff write in a ticket, while time goes by. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, DateTime, Effect, Latch, Layer, Option, Ref, Schema, String, Struct } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { TestClock } from "effect/testing";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { ToasterRelay } from "effect/ui/kit";
import { Locator, TestHost } from "effect/ui/testing";

import { Telling } from "#components/Frame";
import * as GoingOn from "#components/GoingOn";
import { storage } from "#components/Storage";
import { Undo } from "#components/Undo";
import { Words } from "#components/Words";
import { blankDraft, Drafts, DraftSave, DraftView, isBlank, Sending } from "#domain/Drafts";
import { AdminId, DraftId, TicketId } from "#domain/Ids";
import { shared } from "#localization/catalogs/de/shared";
import { texts } from "#localization/catalogs/de/staff/index";
import * as Answering from "#staff/Answering";
import { clients } from "#staff/Client";
import { Pad } from "#staff/Pad";
import * as Sheets from "#staff/Sheets";
import { Texts } from "#staff/Texts";

import { reader, router } from "../support/reader.ts";

const ticketId = TicketId.make("0198f000-0000-7000-8000-000000000001");
const neighbour = TicketId.make("0198f000-0000-7000-8000-000000000004");
const owner = AdminId.make("0198f000-0000-7000-8000-000000000002");
/** One that the server made. */
const itsOwn = { id: DraftId.make("0198f000-0000-7000-8000-000000000003"), number: 0 };

const Message = UiSchema.TaggedEnum({
  Typed: { message: Schema.String },
  Answered: {},
  /** They have answered another ticket as well. */
  AnsweredNeighbour: {},
  Undid: { id: Schema.String },
});

/** A ticket with a field and nothing else. It says what would be lost of what is written there with which step. */
const Page = Component.provide(
  Html.component({
    name: "Page",
    props: Schema.Struct({ sending: Sending }),
    model: Schema.Null,
    message: Message,
    reads: {
      words: Words,
      sheets: { provider: Sheets.Sheets, report: () => ticketId },
      answering: { provider: Answering.Answering, report: () => ({ ticketId, sending: null }) },
    },
  }).make({
    init: () => null,
    update: {
      Typed: ($, { message }) =>
        $.send(Sheets.Sheets, Sheets.Wrote({ ticketId, draft: { ...blankDraft, message }, takesIn: [] })),
      Answered: ($) =>
        $.send(
          Sheets.Sheets,
          Sheets.Finished({ takesIn: Sheets.takenIn(Sheets.writtenHere($.reads.sheets, ticketId)) }),
        ).send(Answering.Answering, Answering.Sent({ ticketId, sending: $.props.sending })),
      AnsweredNeighbour: ($) =>
        $.send(Answering.Answering, Answering.Sent({ ticketId: neighbour, sending: $.props.sending })),
      Undid: ($, { id }) => $.run(Undo.make({ id }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { answering, sheets, words } = h.reads;
      const found = Array.map(Sheets.writtenBefore(sheets, [ticketId]), ({ draft }) => draft.message);
      const returned = Array.map(answering.returned?.drafts ?? [], Struct.get("message"));
      return Telling(h, words, { pressed: (id) => Message.Undid({ id }), hasKey: true }, () =>
        h.main(
          ToasterRelay(h, {}),
          h.input.attr("aria-label", "Antwort").on("input", ({ value }) => Message.Typed({ message: value })),
          h.button.on("click", Message.Answered()).children("Senden"),
          h.button.on("click", Message.AnsweredNeighbour()).children("Nebenan senden"),
          h.output(Sheets.holdingOf(sheets, Sheets.writtenHere(sheets, ticketId))),
          h.blockquote(Array.join([...found, ...returned], "\n")),
        ),
      );
    },
  }),
  [
    { provider: Words, props: () => reader },
    { provider: Texts, props: () => ({ texts }) },
    { provider: Sheets.Sheets, props: () => ({ owner }) },
    Answering.Answering,
    Sheets.layer,
    Answering.layer.pipe(Layer.provideMerge(Undo.layer), Layer.provideMerge(GoingOn.layer)),
  ],
);

const answer = { ...blankDraft, message: "Guten Tag, Frau Schmidt" };

/** The server, of which a test says whether it is there and what it has. */
class Server extends Context.Service<Server>()("wsctl/test/Server", {
  make: Effect.gen(function* () {
    return {
      told: yield* Ref.make(Array.empty<string>()),
      isDown: yield* Ref.make(false),
      /** Whether all that is saved is a part of an answer already. */
      isAnswered: yield* Ref.make(false),
      /** It answers nobody who saves something until this is open. */
      answers: yield* Latch.make(true),
      drafts: yield* Ref.make<Drafts>({ own: [], sending: null, others: [] }),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}

const json = <S extends Schema.Top>(schema: S, value: S["Type"]) =>
  Effect.map(Schema.encodeEffect(Schema.toCodecJson(schema))(value), (body) => Response.json(body));

const http = Layer.effect(
  HttpClient.HttpClient,
  Server.useSync(({ answers, drafts, isAnswered, isDown, told }) =>
    HttpClient.make((request, url) =>
      Effect.gen(function* () {
        const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
        const [, draftId] = /drafts\/(.+)$/.exec(url.pathname) ?? [];
        const [, about = ""] = /tickets\/([^/]+)/.exec(url.pathname) ?? [];
        const asks =
          draftId === undefined ? `${request.method} ${String.replace(/.*\//, "")(url.pathname)}` : "PUT draft";
        const init = Option.getOrUndefined(yield* Effect.serviceOption(FetchHttpClient.RequestInit));
        yield* Ref.update(told, Array.append(`${asks} ${about} ${init?.keepalive === true ? "last " : ""}${body}`));
        if (yield* Ref.get(isDown)) return new Response(null, { status: 503 });
        if (asks === "PUT presence") return Response.json([]);
        if (asks === "PUT draft") yield* answers.await;
        if (asks === "GET drafts") return yield* json(Drafts, yield* Ref.get(drafts));
        const changedAt = yield* DateTime.now;
        if (asks === "DELETE sending") {
          return yield* json(DraftView, { ...answer, ...itsOwn, changedAt, unsent: null });
        }
        if (draftId === undefined) return new Response(null, { status: 204 });
        const { takesIn: _, ...draft } = yield* Schema.decodeEffect(Schema.fromJsonString(DraftSave))(body);
        const id = yield* Schema.decodeEffect(DraftId)(draftId);
        const isGone = isBlank(draft) || (yield* Ref.get(isAnswered));
        return yield* json(Schema.NullOr(DraftView), isGone ? null : { ...draft, id, changedAt, unsent: null });
      }).pipe(
        Effect.orDie,
        Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
      ),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example"))),
  ),
);

const field = HtmlLocator.role("textbox", { name: "Antwort" });
const button = (name: string) => HtmlLocator.role("button", { name });
const place = Locator.tag("output");
const returned = Locator.tag("blockquote");

/** Lets time go by, and the page do what it does then. */
const pass = (seconds: number) =>
  Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), TestHost.settle), { times: seconds - 1 });

const askedOf = (what: string) =>
  Server.use(({ told }) => Effect.map(Ref.get(told), Array.filter(String.startsWith(what))));
const saves = askedOf("PUT draft");
/** The texts that the server was given to keep. */
const saved = Effect.map(
  saves,
  Array.map((save) => /"message":"([^"]*)"/.exec(save)?.[1]),
);

/** Whether this device has nothing of anybody. */
const isEmpty = KeyValueStore.KeyValueStore.use(({ isEmpty: is }) => is);

/** The page of somebody who has an answer that is sent in half a minute. */
const come = Effect.gen(function* () {
  const sending = {
    ...answer,
    files: 0,
    sendsAt: DateTime.add(yield* DateTime.now, { seconds: 30 }),
    status: null,
    assigneeId: null,
  };
  return yield* HtmlPlay.make(Page, { sending });
});

const on = <E>(browser: Layer.Layer<KeyValueStore.KeyValueStore, E>) =>
  Layer.merge(clients, Pad.layer).pipe(
    Layer.provide(http),
    Layer.provideMerge(Server.layer),
    Layer.provideMerge(browser),
    Layer.provideMerge(router),
    Layer.provideMerge(TestHost.layer()),
  );

layer(on(KeyValueStore.layerMemory), { buildPerTest: true })("What staff write in a ticket", ({ effect }) => {
  effect("is saved while they write, and not with every letter", () =>
    Effect.gen(function* () {
      const play = yield* come;
      yield* play.type(field, "Guten");
      yield* play.expect(place).toHaveText("session");
      yield* pass(1);
      yield* play.type(field, "Guten Tag");
      yield* pass(1);
      yield* play.expect(place).toHaveText("nothing");
      assert.deepStrictEqual(yield* saved, ["Guten Tag"]);
      yield* pass(60);
      assert.lengthOf(yield* saved, 1);
      // It is there now, and nowhere else.
      assert.isTrue(yield* isEmpty);
    }),
  );

  effect("is saved again while what came before is still on its way", () =>
    Effect.gen(function* () {
      const { answers } = yield* Server;
      const play = yield* come;
      yield* answers.close;
      yield* play.type(field, "Guten");
      yield* pass(2);
      yield* play.type(field, "Guten Tag");
      yield* pass(2);
      assert.deepStrictEqual(yield* saved, ["Guten", "Guten Tag"]);
      yield* play.expect(place).toHaveText("session");
      yield* answers.open;
      yield* TestHost.settle;
      yield* play.expect(place).toHaveText("nothing");
      yield* pass(60);
      assert.lengthOf(yield* saved, 2);
    }),
  );

  effect("is sent at once when they turn away, also what is still on its way, and outlives the window", () =>
    Effect.gen(function* () {
      const { answers } = yield* Server;
      const play = yield* come;
      yield* answers.close;
      yield* play.type(field, "Guten");
      yield* pass(2);
      yield* TestHost.setVisible(false);
      yield* TestHost.settle;
      yield* TestHost.setVisible(true);
      yield* play.type(field, "Guten Tag");
      yield* TestHost.setVisible(false);
      yield* TestHost.settle;
      assert.deepStrictEqual(yield* saved, ["Guten", "Guten", "Guten Tag"]);
      assert.deepStrictEqual(Array.map(yield* saves, String.includes("last")), [false, true, true]);
      yield* answers.open;
      yield* TestHost.settle;
      yield* play.expect(place).toHaveText("nothing");
    }),
  );

  effect("does not ask more of the browser when they turn away than it does for a page that is gone", () =>
    Effect.gen(function* () {
      const play = yield* come;
      yield* play.type(field, String.repeat(20_000)("我"));
      yield* TestHost.setVisible(false);
      yield* TestHost.settle;
      assert.deepStrictEqual(Array.map(yield* saves, String.includes("last")), [false]);
    }),
  );

  effect("is brought to the server by the next page if the window was closed before", () =>
    Effect.gen(function* () {
      const { answers } = yield* Server;
      yield* (yield* come).type(field, "Guten Tag");
      yield* answers.close;
      const next = yield* come;
      assert.deepStrictEqual(yield* saved, ["Guten Tag"]);
      yield* next.expect(returned).toHaveText("");
      yield* answers.open;
      yield* TestHost.settle;
      yield* next.expect(returned).toHaveText("Guten Tag");
      assert.isTrue(yield* isEmpty);
    }),
  );

  effect("does not come back if it was sent before the window was closed", () =>
    Effect.gen(function* () {
      const { isAnswered } = yield* Server;
      yield* (yield* come).type(field, "Guten Tag");
      yield* Ref.set(isAnswered, true);
      const next = yield* come;
      yield* TestHost.settle;
      assert.lengthOf(yield* saved, 1);
      yield* next.expect(returned).toHaveText("");
      assert.isTrue(yield* isEmpty);
    }),
  );

  effect("is found on this device by the next page while nobody is there to take it", () =>
    Effect.gen(function* () {
      const { isDown } = yield* Server;
      yield* (yield* come).type(field, "Guten Tag");
      yield* Ref.set(isDown, true);
      const next = yield* come;
      yield* TestHost.settle;
      yield* next.expect(returned).toHaveText("Guten Tag");
      assert.isFalse(yield* isEmpty);
    }),
  );

  effect("is seen by colleagues for as long as they have the ticket open", () =>
    Effect.gen(function* () {
      yield* come;
      assert.lengthOf(yield* askedOf("PUT presence"), 1);
      yield* pass(45);
      assert.lengthOf(yield* askedOf("PUT presence"), 3);
    }),
  );

  effect("stays on this device while nobody is there to take it, and is saved later", () =>
    Effect.gen(function* () {
      const { isDown } = yield* Server;
      const play = yield* come;
      yield* Ref.set(isDown, true);
      yield* play.type(field, "Guten Tag");
      yield* pass(2);
      yield* play.expect(place).toHaveText("session");
      assert.isFalse(yield* isEmpty);
      yield* Ref.set(isDown, false);
      yield* pass(15);
      yield* play.expect(place).toHaveText("nothing");
      assert.lengthOf(yield* saved, 2);
    }),
  );

  effect("comes back if they take it back, and is not saved once more as a draft meanwhile", () =>
    Effect.gen(function* () {
      const play = yield* come;
      yield* play.type(field, answer.message);
      yield* play.click(button("Senden"));
      yield* pass(2);
      assert.deepStrictEqual(yield* saved, []);
      assert.isTrue(yield* isEmpty);
      yield* play.click(button(shared.common.undo));
      yield* play.expect(returned).toHaveText(answer.message);
      assert.deepStrictEqual(yield* askedOf("DELETE sending"), [`DELETE sending ${ticketId} `]);
      // There is nothing to take back any more.
      yield* TestHost.settle;
      yield* play.expect(Locator.attr("data-ending-style")).toExist();
    }),
  );

  effect("comes back from the ticket that was answered last, and the one before it goes out", () =>
    Effect.gen(function* () {
      const play = yield* come;
      yield* play.click(button("Senden"));
      yield* pass(2);
      yield* play.click(button("Nebenan senden"));
      yield* play.click(button(shared.common.undo));
      yield* TestHost.settle;
      assert.deepStrictEqual(yield* askedOf("DELETE sending"), [`DELETE sending ${neighbour} `]);
    }),
  );

  effect("comes back and is told of if the server could not send it", () =>
    Effect.gen(function* () {
      const { drafts } = yield* Server;
      const play = yield* come;
      yield* play.click(button("Senden"));
      const since = yield* DateTime.now;
      yield* pass(20);
      yield* play.expect(returned).toHaveText("");
      yield* Ref.set(drafts, {
        own: [{ ...answer, ...itsOwn, changedAt: since, unsent: { rule: "ticket_changed", since } }],
        sending: null,
        others: [],
      });
      yield* pass(20);
      yield* play.expect(returned).toHaveText(answer.message);
      yield* play.expect(Locator.text(texts.support.composer.unsent)).toExist();
    }),
  );
});

/** Nothing is kept outside of a browser, as in one that must not do so. */
layer(on(storage), { buildPerTest: true })("What staff write in a browser that keeps nothing", ({ effect }) => {
  effect("goes with the window until the server has it, and with the page while nobody is there", () =>
    Effect.gen(function* () {
      const { isDown } = yield* Server;
      const play = yield* come;
      yield* Ref.set(isDown, true);
      yield* play.type(field, "Guten Tag");
      yield* TestHost.settle;
      yield* play.expect(place).toHaveText("window");
      yield* pass(2);
      yield* play.expect(place).toHaveText("page");
      yield* Ref.set(isDown, false);
      yield* pass(15);
      yield* play.expect(place).toHaveText("nothing");
    }),
  );
});
