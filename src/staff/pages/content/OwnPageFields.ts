/** The fields of the operator's own pages: what each is for, and what it is made of. */
import { Array, Schema, Struct } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Fields } from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { Ready } from "#components/Writing";
import { NewsReaders } from "#domain/Content";
import type { Language } from "#domain/Language";
import { PageBlock, type PageChoices, PagePlace, type PageTexts, PageUse } from "#domain/OwnPages";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { searchFields } from "../../SearchFields.ts";
import { TextTabs } from "../setup/Drafts.ts";

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
}

const Uses = Schema.Literals(Struct.keys(PageUse.cases));

/** What a page is for if nobody says anything else. */
export const ordinary: PageUse = { _tag: "Ordinary", readers: "everyone", places: ["footer"] };

/** What a page is for, and for whom and where it is unless that follows from it. */
export const useFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<PageUse, Whole>,
) => {
  const { articles, pages: own } = texts.content;
  const { readers } = words.messages.vocabulary;
  return h.div.class("stack").children(
    fields.radios(
      {
        path: `${path}._tag`,
        value: value._tag,
        set: (tag) => set(tag === "Ordinary" ? ordinary : { _tag: tag }),
      },
      { label: own.use, options: Array.map(Uses.literals, (tag) => ({ value: tag, label: own.uses[tag] })) },
    ),
    value._tag === "Ordinary" &&
      h.div.class("stack").children(
        fields.select(Form.at({ path, set, value }, "readers"), {
          label: articles.readers,
          options: Array.map(NewsReaders.literals, (each) => ({ value: each, label: readers[each] })),
        }),
        fields.composed(
          Form.at({ path, set, value }, "places"),
          { label: own.places },
          ...Array.map(PagePlace.literals, (place) =>
            fields.member(Form.at({ path, set, value }, "places"), place, { label: own.place[place] }),
          ),
        ),
      ),
  );
};

type Written = typeof PageTexts.Encoded;
type Block = Written["blocks"][number];
type Kind = Block["_tag"];

const Kinds = Schema.Literals(Struct.keys(PageBlock.cases));

/** A part of each kind before anything is said of it. */
const blank = {
  Text: { _tag: "Text", text: {} },
  Products: { _tag: "Products", groupId: "" },
  Comparison: { _tag: "Comparison", groupId: "" },
  Domains: { _tag: "Domains" },
  Status: { _tag: "Status" },
  Contact: { _tag: "Contact", departmentId: "" },
} as const satisfies { readonly [Tag in Kind]: Extract<Block, { readonly _tag: Tag }> };

/** What a page says in a language, and what stands between its texts in all of them. */
export const PageSheet = <M, Aside extends View.Children<M>[number]>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields<M, Written>,
  form: Parameters<typeof TextTabs<M, Written, []>>[3] & { readonly whole: Form.Cell<Written, Written> },
  {
    aside,
    changed,
    choices,
    language,
    open,
    pictures,
  }: {
    readonly language: Language;
    readonly open: (language: Language) => { readonly href: string };
    /** The languages in which it says something else than what readers find. */
    readonly changed: ReadonlyArray<Language>;
    readonly choices: PageChoices;
    readonly pictures: ReadonlyArray<Ready>;
    /** How readers will find it. */
    readonly aside: Aside;
  },
) => {
  const { announcements, articles, pages: own } = texts.content;
  const blocks = fields.cell("blocks");
  const inBlock = ({ path, set, value }: Form.Cell<Block, Written>) => {
    const choose = (key: Form.Cell<string, Written>, label: string, from: PageChoices[keyof PageChoices]) =>
      fields.select(key, {
        label,
        isDemanded: true,
        options: Array.map(from, ({ id, name }) => ({ value: id, label: words.translate(name) })),
      });
    if (value._tag === "Text") {
      return fields.inLanguage(Form.at({ path, set, value }, "text"), language, {
        label: announcements.body,
        hint: articles.bodyHint,
        rows: 8,
        markdown: pictures,
      });
    }
    if (value._tag === "Products" || value._tag === "Comparison") {
      return choose(Form.at({ path, set, value }, "groupId"), texts.catalog.products.group, choices.groups);
    }
    return value._tag === "Contact"
      ? choose(Form.at({ path, set, value }, "departmentId"), texts.titles.Department, choices.departments)
      : null;
  };
  return fields.beside(
    h.div.class("over").children(
      TextTabs(h, words, texts, form, {
        language,
        open,
        changed,
        cells: [
          fields.cell("title"),
          ...Array.flatMap(Form.entriesOf(blocks), ({ path, set, value }) =>
            value._tag === "Text" ? [Form.at({ path, set, value }, "text")] : [],
          ),
        ],
      }),
    ),
    h.div.class("form form-sheet").children(
      fields.inLanguage(fields.cell("title"), language, { label: announcements.title }),
      fields.entries(blocks, {
        label: own.blocks,
        add: own.addBlock,
        blank: blank.Text,
        isOrdered: true,
        named: ({ _tag }) => own.kinds[_tag],
        entry: (entry) =>
          h.div.class("stack").children(
            fields.select(
              {
                path: `${entry.path}._tag`,
                value: entry.value._tag,
                set: (kind) => entry.set(blank[kind]),
              },
              {
                label: own.block,
                options: Array.map(Kinds.literals, (kind) => ({ value: kind, label: own.kinds[kind] })),
              },
            ),
            inBlock(entry),
          ),
      }),
      searchFields(fields, texts.catalog, fields.cell("searchTexts")),
      fields.save(),
    ),
    aside,
  );
};
