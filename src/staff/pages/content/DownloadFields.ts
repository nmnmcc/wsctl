/** What a file to download and its versions are made of, for new ones as well as for those that are there. */
import { Array, Option, Schema, SchemaIssue } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import { Enclosures } from "#components/Files";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { CategoryRecord } from "#domain/Content";
import { DownloadAccess, type DownloadInput, NewVersion, type VersionInput } from "#domain/Downloads";
import type { FileLimits } from "#domain/Files";
import type { PictureView } from "#domain/Pictures";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { ProductChecks, type Shelves } from "../catalog/Parts.ts";
import { picturesIn } from "./PictureForm.ts";
import { choicesOf, placesOf } from "./Sections.ts";

const place = Schema.Struct({ url: NewVersion.fields.url, enclosures: Enclosures });

/** One of the two parts is needed, and as long as there is neither, both are missing. */
const needed = (...path: ReadonlyArray<string>) =>
  Schema.makeFilter<typeof place.Type>(
    ({ enclosures, url }) =>
      url !== null ||
      Array.isReadonlyArrayNonEmpty(enclosures.files) || { path, issue: new SchemaIssue.MissingKey(undefined) },
  );

/** Where a version is: a file that comes with the form, or an address. */
export const Source = place.check(needed("enclosures", "files"), needed("url"));
type Source = typeof Source.Encoded;
type Access = typeof DownloadAccess.Encoded;

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

/** What can be in a package or not. Not everyone who writes the help may see the catalogue. */
export type Goods = Option.Option<Shelves>;

interface Found<E> {
  readonly groups: AsyncResult.AsyncResult<Shelves["groups"], E>;
  readonly products: AsyncResult.AsyncResult<Shelves["products"], E>;
}
/** What was found of the catalogue. */
export const goodsIn = <E>({ groups, products }: Found<E>): Goods =>
  AsyncResult.value(AsyncResult.all({ groups, products }));

/** For whom a file is at first, if others than before shall have it. */
const blankAccess = (tag: Access["_tag"]): Access => (tag === "Owners" ? { _tag: tag, products: [] } : { _tag: tag });

const isSame = Schema.toEquivalence(Schema.toEncoded(DownloadAccess));

/** What a file is called, where it stands and who can have it. */
export const downloadFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  download: Form.Cell<typeof DownloadInput.Encoded, Whole>,
  {
    categories,
    goods,
    known,
  }: {
    readonly categories: ReadonlyArray<CategoryRecord>;
    readonly goods: Goods;
    /** Who can have it now, and for how many services that is. */
    readonly known: { readonly access: DownloadAccess; readonly services: number | null } | null;
  },
) => {
  const { announcements, articles, categories: sections, downloads: own } = texts.content;
  const { format, messages } = words;
  const { readers } = messages.vocabulary;
  const access = Form.at(download, "access");
  const { value } = access;
  // How many services that are is known of those who have it now, and not of others that are being chosen.
  const services = known !== null && isSame(known.access, value) ? known.services : null;
  return [
    fields.translated(Form.at(download, "title"), { label: announcements.title }),
    fields.select(Form.at(download, "categoryId"), {
      label: articles.category,
      options: choicesOf(placesOf(words, categories)),
    }),
    fields.translated(Form.at(download, "body"), { label: own.description, rows: 3 }),
    fields.select(
      { path: access.path, value: value._tag, set: (tag) => access.set(blankAccess(tag)) },
      {
        label: own.access,
        options: [
          { value: "Everyone", label: readers.everyone },
          { value: "Customers", label: readers.customers },
          ...(Option.isSome(goods) || value._tag === "Owners" ? [{ value: "Owners", label: own.owners } as const] : []),
          { value: "Nobody", label: readers.nobody },
        ],
      },
    ),
    value._tag === "Owners" &&
      Option.match(goods, {
        onNone: () => null,
        onSome: (shelves) =>
          h.div.key("owners").children(
            ProductChecks(h, words, texts, fields, Form.at({ ...access, value }, "products"), shelves, {
              label: own.products,
              ...(services === null ? {} : { hint: own.services(format.count(services)) }),
            }),
          ),
      }),
    fields.integer(Form.at(download, "position"), { label: sections.position }),
  ] as const;
};

/** Where a version is. */
export const sourceFields = <M, Whole extends object>(
  { texts }: Pick<Reads, "texts">,
  fields: Fields.Fields<M, Whole>,
  source: Form.Cell<Source, Whole>,
) => {
  const { downloads: own } = texts.content;
  return [
    fields.files(Form.at(source, "enclosures"), { label: own.file }),
    fields.optionalText(Form.at(source, "url"), { label: own.url, type: "url" }),
  ] as const;
};

/** A version that nothing is said of yet, from today. */
export const blankVersion = ({ today }: Wording): typeof VersionInput.Encoded => ({
  number: null,
  publishedOn: today,
  notes: {},
  isAnnounced: false,
});

export const noSource = (limits: FileLimits): Source => ({ url: null, enclosures: { files: [], limits } });

/** What is said of a version. */
export const versionFields = <M, Whole extends object>(
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  version: Form.Cell<typeof VersionInput.Encoded, Whole>,
  {
    isTold,
    pictures,
    services,
  }: {
    readonly pictures: ReadonlyArray<PictureView>;
    /** Whether there is somebody to be told of it, who has not been told yet. */
    readonly isTold: boolean;
    /** How many services have the file. */
    readonly services: number | null;
  },
) => {
  const { downloads: own } = texts.content;
  return [
    fields.optionalText(Form.at(version, "number"), { label: own.version }),
    fields.day(Form.at(version, "publishedOn"), { label: own.publishedOn }),
    fields.translated(Form.at(version, "notes"), {
      label: own.notes,
      rows: 5,
      markdown: picturesIn(texts, words, pictures),
    }),
    isTold &&
      fields.checkbox(Form.at(version, "isAnnounced"), {
        label: own.announce,
        ...(services === null ? {} : { hint: own.services(words.format.count(services)) }),
      }),
  ] as const;
};
