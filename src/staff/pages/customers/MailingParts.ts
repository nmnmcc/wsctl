/** What the forms share in which staff write a mail to one customer, or the same one to some. */
import { Array, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import type * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import { Loaded } from "#components/Loaded";
import type { Wording } from "#components/Words";
import { Mailed, Mailing } from "#domain/Mailings";
import type { Sender, Topic, TranslatedDraft } from "#domain/Message";
import { OwnTemplateInput, TemplateName } from "#domain/Templates";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { Beginnings } from "../setup/TemplateParts.ts";

const pack = packing(Mailing);

/** A mail with the files that are not kept in the account yet. */
export const Sending = Schema.Struct({ mailing: Mailing, files: Files });

export class SendMailing extends UiHttpApi.CommandService<SendMailing>()("staff/SendMailing", {
  ...commands,
  group: "mailings",
  endpoint: "send",
  args: Sending.fields,
  request: ({ files, mailing }) => ({ payload: pack(mailing, files) }),
}) {}

export class KeepTemplate extends UiHttpApi.CommandService<KeepTemplate>()("staff/KeepTemplate", {
  ...commands,
  group: "mailTemplates",
  endpoint: "add",
}) {}

/** What a mail began with: a template, or a message of wsctl, which nothing but the page needs to know. */
export const begun = { begun: Schema.NullOr(TemplateName), enclosures: Enclosures };

/** What has become of a mail, for the page that it was written on. */
export const Went = { mailed: Mailed };

const KeepButton = Action.make("KeepButton", OwnTemplateInput, {
  command: KeepTemplate,
  args: (payload) => ({ payload }),
  needs: "settings.change",
});

/** Keeps what was written for the next time, once it could be sent. */
export const Keep = <M>(
  h: Html.H<M>,
  { customers: { mailing: own } }: StaffTexts,
  template: typeof OwnTemplateInput.Encoded,
) =>
  Option.match(Schema.decodeOption(OwnTemplateInput)(template), {
    onNone: () => null,
    onSome: (subject) =>
      h.div.children(KeepButton(h, { props: { subject, label: own.keep, look: "text", success: own.kept } })),
  });

/** The words with which a mail begins. */
interface Picked {
  readonly templateId: (typeof Mailing.Encoded)["templateId"];
  readonly begun: TemplateName | null;
  readonly drafts: typeof TranslatedDraft.Encoded;
  /** Who sends it, if the template says so. */
  readonly sender: typeof Sender.Encoded | null;
}

/** Chooses what a mail begins with, and says what goes along with it from there. */
export const TemplateInput = <M, Whole extends object>(
  h: Html.H<M>,
  texts: StaffTexts,
  words: Wording,
  fields: Fields.Fields<M, Whole>,
  {
    topic,
    value,
    write,
  }: {
    readonly topic: Topic;
    readonly value: Pick<Picked, "begun" | "templateId">;
    /** What the form holds then. Without a template all that was written stays. */
    readonly write: (picked: Picked | null) => Whole;
  },
) => {
  const { mailing: own } = texts.customers;
  return Beginnings(h, {
    props: { topic },
    view: ({ found, templates }) =>
      Loaded(h, words, templates, (all) => {
        const ready = Array.filter(all, (template) => template.topic === topic);
        const beginnings = Option.getOrElse(AsyncResult.value(found), () => []);
        const picked = (key: string | null) =>
          pipe(
            Array.findFirst(ready, ({ id }) => id === key),
            Option.map(({ delivery, drafts, id }) => ({
              templateId: id,
              begun: null,
              drafts,
              sender: { name: delivery.senderName, address: delivery.senderAddress },
            })),
            Option.orElse(() =>
              Option.map(
                Array.findFirst(beginnings, ({ message }) => message === key),
                ({ drafts, message }) => ({ templateId: null, begun: message, drafts, sender: null }),
              ),
            ),
            Option.getOrNull,
          );
        const chosen = Array.findFirst(ready, ({ id }) => id === value.templateId);
        return h.div.class("stack").children(
          fields.optionalSelect<string>(
            { path: "templateId", value: value.templateId ?? value.begun, set: (key) => write(picked(key)) },
            {
              label: own.template,
              hint: own.templateHint,
              none: own.noTemplate,
              options: [
                ...Array.map(ready, ({ id, name }) => ({ value: id, label: name })),
                ...Array.map(beginnings, ({ message }) => ({
                  value: message,
                  label: own.wsctl(texts.templates.title[message]),
                })),
              ],
            },
          ),
          ...Option.match(chosen, {
            onNone: () => [],
            onSome: ({ delivery, files }) => {
              const copies = [...delivery.copies, ...delivery.blindCopies];
              return [
                files.length > 0 && h.p(own.files, " ", words.format.list(Array.map(files, Struct.get("name")))),
                copies.length > 0 && h.p(own.copied, " ", words.format.list(copies)),
              ];
            },
          }),
        );
      }),
  });
};
