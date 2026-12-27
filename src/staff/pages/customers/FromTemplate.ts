/** The words that a mail to many can begin with: those of a template of the operator or of a message of wsctl. */
import { Array, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { Unfold } from "#components/Unfold";
import type { Topic, TranslatedDraft } from "#domain/Message";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { draftLayers } from "../setup/Drafts.ts";
import { Beginnings, ListBeginnings, ListOwnTemplates } from "../setup/TemplateParts.ts";

/** Pages with such a mail provide this. */
export const writingLayers = [...draftLayers, ListBeginnings.layer, ListOwnTemplates.layer] as const;

/** Each takes the place of the text that stands there, in all languages that it has. */
export const FromTemplate = <M, Whole extends object>(
  h: Html.H<M>,
  { customers, templates: names }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  draft: Form.Cell<typeof TranslatedDraft.Encoded, Whole>,
  topic: Topic,
) => {
  const own = customers.mailing;
  return Beginnings(h, {
    props: { topic },
    view: ({ found, templates }) => {
      const written = Array.filter(
        Option.getOrElse(AsyncResult.value(templates), () => []),
        (template) => template.topic === topic,
      );
      const offered = [
        ...Array.map(written, ({ drafts, id, name }) => ({ drafts, name, key: id })),
        ...Array.map(
          Option.getOrElse(AsyncResult.value(found), () => []),
          ({ drafts, message }) => ({ drafts, name: own.wsctl(names.title[message]), key: message }),
        ),
      ];
      return h.div.children(
        Array.isReadonlyArrayNonEmpty(offered) &&
          Unfold(
            h,
            own.fromTemplate,
            h.p.class("faint small").children(own.templateHint),
            h.ul
              .class("plain stack")
              .children(
                ...Array.map(offered, ({ drafts, key, name }) =>
                  h.li.key(key).children(fields.changes(name, draft.set(drafts))),
                ),
              ),
          ),
      );
    },
  });
};
