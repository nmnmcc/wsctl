/** What a sign shows is also said, as nobody who listens to a page sees one. */
import { layer } from "@effect/vitest";
import { DateTime, Effect, Layer, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { PermissionList } from "#components/Contact";
import { ProjectMessage } from "#components/Projects";
import { Words } from "#components/Words";
import { ProjectMessageId } from "#domain/Ids";
import { OwnProjectMessageView } from "#domain/Projects";
import { ContactPermission } from "#domain/Vocabulary";

import { reader, router } from "../support/reader.ts";

const Permissions = Component.provide(
  Html.component({
    name: "Permissions",
    props: Schema.Struct({ permissions: Schema.Array(ContactPermission) }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.main(PermissionList(h, h.reads.words, h.props.permissions)),
  }),
  [{ provider: Words, props: () => reader }],
);

const Message = Component.provide(
  Html.component({
    name: "Message",
    props: Schema.Struct({ message: OwnProjectMessageView }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.main(ProjectMessage(h, h.reads.words, h.props.message, { operator: "Aoi" })),
  }),
  [{ provider: Words, props: () => reader }],
);

layer(router.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("What only a sign shows", (test) => {
  test.effect("is that somebody may do nothing in a part of an account", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Permissions, { permissions: ["services"] });
      yield* play.expect(Locator.tag("main")).toHaveText(/Domains: kein Zugriff/u);
      yield* play.expect(Locator.tag("main")).toHaveText(/Konto: kein Zugriff/u);
    }),
  );

  test.effect("is that a line of a checklist was not ticked", () =>
    Effect.gen(function* () {
      const checklist = [
        { text: "Name servers", isTicked: true },
        { text: "Mail", isTicked: false },
      ];
      const play = yield* HtmlPlay.make(Message, {
        message: {
          id: ProjectMessageId.make("0198f000-0000-7000-8000-000000000001"),
          name: "Lena Schmidt",
          message: "",
          isStaff: false,
          createdAt: DateTime.makeUnsafe("2027-01-02T10:00:00Z"),
          answer: { task: "Move", isConfirmed: false, checklist, wishedFor: null },
        },
      });
      yield* play.expect(Locator.tag("main")).toHaveText(/Erledigt\s*Name servers/u);
      yield* play.expect(Locator.tag("main")).toHaveText(/Nicht erledigt\s*Mail/u);
    }),
  );
});
