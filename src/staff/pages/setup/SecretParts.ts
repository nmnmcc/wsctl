/** The secrets that other programs share with wsctl: which of them work, a new one, and how long the one before does. */
import { Array, Redacted, Schema } from "effect";
import { Command, Component, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { Opening } from "#components/Opening";
import { OverlapField } from "#components/Overlap";
import { Part } from "#components/Record";
import { Day, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { Replacement, type SecretView } from "#domain/Secrets";
import { Step } from "#entrance/Step";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { Texts } from "../../Texts.ts";

/** Those that work now. The present one can be replaced, and the others can be ended. */
export const SecretList = <M, C extends View.Content<M, any>>(
  h: Html.H<M>,
  words: Wording,
  { connections: own }: StaffTexts,
  {
    ending,
    name,
    replacing,
    secrets,
  }: {
    readonly secrets: ReadonlyArray<SecretView>;
    /** What it is called at the program. */
    readonly name: string;
    /** Where the form for another one is. */
    readonly replacing: string;
    /** The button that ends one. */
    readonly ending: (secret: SecretView) => C;
  },
) => {
  const {
    format,
    messages: { keys },
  } = words;
  return Part(
    h,
    { title: name },
    Table(h, words, {
      rows: secrets,
      key: ({ id }) => id,
      empty: { add: null },
      columns: [
        { name: keys.createdAt, cell: ({ createdAt }) => Day(h, words, format.dayOf(createdAt)) },
        { name: own.shared.createdBy, cell: ({ createdBy }) => createdBy ?? "–" },
        ...(Array.some(secrets, ({ lastUsedAt }) => lastUsedAt !== null)
          ? [
              {
                name: keys.lastUsedAt,
                cell: ({ lastUsedAt }: SecretView) => (lastUsedAt === null ? keys.never : Recent(h, words, lastUsedAt)),
              },
            ]
          : []),
        { name: keys.expiresAt, cell: ({ endsAt }) => (endsAt === null ? keys.endless : Recent(h, words, endsAt)) },
        {
          name: null,
          isShort: true,
          cell: (secret) =>
            h.div.children(
              secret.endsAt !== null
                ? ending(secret)
                : Opening(h, { key: secret.id, props: { label: own.replace, href: replacing, look: "text" } }),
            ),
        },
      ],
    }),
  );
};

/**
 * A secret that was just made and is not shown again, with what goes with it, or only that if a program can keep no
 * secret. `next` is what one does once it is in its place.
 */
export const FreshSecret = <M, C extends View.Content<M, any>>(
  h: Html.H<M>,
  { connections: { shared } }: StaffTexts,
  {
    beside = [],
    name,
    next,
    secret,
  }: {
    readonly name: string;
    readonly secret: Redacted.Redacted | null;
    /** What else the program has to know. */
    readonly beside?: ReadonlyArray<readonly [string, string]>;
    readonly next: C;
  },
) =>
  Step(h, {
    slots: {
      step: h.div
        .class("stack")
        .attr("role", "status")
        .children(
          h.dl.children(
            ...Array.flatMap(
              [...beside, ...(secret === null ? [] : [[name, Redacted.value(secret)] as const])],
              ([label, text]) => [
                h.dt.key(`${label} name`).children(label),
                h.dd.key(label).children(h.code(Copyable(h, { key: label, props: { text, about: label } }))),
              ],
            ),
          ),
          secret !== null && h.p.class("faint").children(shared.onlyOnce),
          next,
        ),
    },
  });

const Fresh = Schema.Struct({ secret: Schema.Redacted(Schema.String) });
const Message = UiSchema.TaggedEnum({ Replaced: Fresh.fields, Kept: {} });

/**
 * In front of a page, the form for another secret, and then that secret. It is no part of the page itself: the browser
 * makes whatever holds a secret anew, and a page that did would be empty for a moment after it had arrived.
 */
export const replacing = <Id, IdCode, R>(
  subject: Schema.Codec<Id, IdCode>,
  command: Form.Sender<{ readonly params: { readonly id: Id }; readonly payload: Replacement }, typeof Fresh.Type, R>,
) => {
  const ReplaceForm = Form.about("ReplaceForm", subject, {
    input: Replacement,
    command,
    args: (payload, id) => ({ params: { id }, payload }),
    isOnceOnly: true,
  });
  return Html.component({
    name: "Replacing",
    props: Schema.Struct({
      subject,
      /** What the program calls the secret. */
      label: Schema.String,
      /** Where the page is without this in front of it. */
      back: Schema.String,
    }),
    model: Schema.Struct({ fresh: Schema.NullOr(Fresh) }),
    message: Message,
    reads: { words: Words, texts: Texts },
  })
    .make({
      init: () => ({ fresh: null }),
      update: {
        Replaced: (_, { secret }) => ({ fresh: { secret } }),
        Kept: ($) => $.run(Close.make({ name: "do" }).pipe(Command.asNoop)),
      },
      view: (h, { fresh }) => {
        const { texts, words } = h.reads;
        const { shared, replace } = texts.connections;
        const { back, label, subject: whose } = h.props;
        return fresh === null
          ? ReplaceForm(h, {
              props: { subject: whose, initial: { days: 7 }, success: null },
              onEmit: { Sent: ({ result }) => Message.Replaced(result) },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  OverlapField(words, fields, fields.cell("days"), { label: shared.former, endsAnyway: null }),
                  fields.finish(replace, back),
                );
              },
            })
          : FreshSecret(h, texts, {
              name: label,
              secret: fresh.secret,
              next: h.div(Button(h, { label: shared.kept, onPress: Message.Kept() })),
            });
      },
    })
    .pipe(Component.provide(Close.layer));
};
