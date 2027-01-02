/** The pages that the operator writes, such as one about the company, its terms of service, or one that leads to some products. */
import { Array, Schema, Struct } from "effect";
import { UrlParams } from "effect/http";

import { NewsReaders, Publication } from "./Content.ts";
import { AdminId, DepartmentId, OwnPageId, ProductGroupId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { SearchTexts, SearchTextsView } from "./SearchTexts.ts";
import { Slug } from "./Text.ts";
import { FoundText, languagesOf, TranslatedBody, TranslatedLine } from "./Translated.ts";

/** Where a page can be linked on every page for customers: in the menu, or at the foot. */
export const PagePlace = Schema.Literals(["menu", "footer"]);
export type PagePlace = typeof PagePlace.Type;

/** What a page is for. There is one page with the terms of service at most, and one about privacy, which everyone reads. */
export const PageUse = Schema.TaggedUnion({
  Ordinary: {
    readers: NewsReaders,
    /** Where it is linked. Whoever has its address reads it anyway. */
    places: Schema.UniqueArray(PagePlace),
  },
  /** What whoever orders or becomes a customer accepts. It takes the place of the address in the settings. */
  Terms: {},
  /** What is done with the data of customers. It takes the place of the address in the settings as well. */
  Privacy: {},
});
export type PageUse = typeof PageUse.Type;

/** What a page is for that everyone reads in each of its versions. */
export const keepsVersions = ({ _tag }: PageUse): boolean => _tag !== "Ordinary";

/** A part of a page: a text, or something that wsctl fills with what there is at the moment. */
export const PageBlock = Schema.TaggedUnion({
  /** Text in Markdown. */
  Text: { text: TranslatedBody },
  /** The products of a group with their prices, line by line. */
  Products: { groupId: ProductGroupId },
  /** The products of a group beside each other, with all that they are compared by. */
  Comparison: { groupId: ProductGroupId },
  /** The search for a domain, with what the extensions cost. */
  Domains: {},
  /** How the network is, for those who may see it. */
  Status: {},
  /** A form with which readers write to a department. */
  Contact: { departmentId: DepartmentId },
});
export type PageBlock = typeof PageBlock.Type;

/** What a page says. */
export const PageTexts = Schema.Struct({
  title: TranslatedLine,
  /** What it is made of, from the top. */
  blocks: Schema.Array(PageBlock).check(Schema.isMaxLength(50)),
  searchTexts: SearchTexts,
});
export type PageTexts = typeof PageTexts.Type;

/** The languages in which a page says something. In any other, readers find the words of the operator's own one. */
export const languagesIn = ({ blocks, title }: Pick<PageTexts, "blocks" | "title">): ReadonlyArray<Language> =>
  Array.dedupe(
    Array.flatMap([title, ...Array.flatMap(blocks, (block) => (block._tag === "Text" ? [block.text] : []))], (text) =>
      languagesOf(text),
    ),
  );

/**
 * Where a page is, and for whom. It holds as soon as it is saved. Only what so far customers alone could read does not
 * become the terms of service or the page about privacy by that: everyone reads those, so it is a draft until it is published.
 */
export const PagePlacement = Schema.Struct({
  /** The end of its address, such as `about` in `/pages/about`. */
  slug: Slug,
  use: PageUse,
});
export type PagePlacement = typeof PagePlacement.Type;

/** What a page can show besides texts: the groups of products, and the departments that can be written to. */
export const PageChoices = Schema.Struct({
  groups: Schema.Array(Schema.Struct({ id: ProductGroupId, name: TranslatedLine })),
  departments: Schema.Array(Schema.Struct({ id: DepartmentId, name: TranslatedLine })),
});
export type PageChoices = typeof PageChoices.Type;

/** A page that is begun, with an address made from its title. */
export const NewPage = Schema.Struct({ title: TranslatedLine, use: PageUse });
export type NewPage = typeof NewPage.Type;

/** Whether readers see a page. None has a time from which they do. */
export const PageState = Publication.pick(["draft", "published"]);
export type PageState = typeof PageState.Type;

/** What a page has said from some moment on. A version is never changed. */
export const PageVersion = Schema.Struct({
  /** The first one has the number 1. */
  number: Schema.Int,
  publishedAt: Schema.DateTimeUtc,
  /** Who of the staff has published it, as long as they have an account. */
  author: Schema.NullOr(Schema.Struct({ id: AdminId, name: Schema.String })),
  /** How often somebody has accepted it as the terms of service. */
  acceptances: Schema.Int,
  /** The languages in which it says something else than the version before. The first one does in all that it has. */
  changedIn: Schema.Array(Language),
  /**
   * Whether readers of the page can open it by its number: the newest one, what was published as the terms of service or as
   * the page about privacy while the page is for that, and whatever somebody has accepted.
   */
  isOpen: Schema.Boolean,
});
export type PageVersion = typeof PageVersion.Type;

export const OwnPageRecord = Schema.Struct({
  ...PagePlacement.fields,
  id: OwnPageId,
  state: PageState,
  /** The texts as they are written at the moment. Readers see them once they are published. */
  draft: PageTexts,
  /** Whether they say something else than what was published last. */
  isChanged: Schema.Boolean,
  /** The languages in which readers find something else once they are published. */
  changedIn: Schema.Array(Language),
  /** When the draft was saved last. */
  savedAt: Schema.DateTimeUtc,
  /** What was published, the newest first. */
  versions: Schema.Array(PageVersion),
});
export type OwnPageRecord = typeof OwnPageRecord.Type;

/** A line in the list of the pages. */
export const OwnPageEntry = Schema.Struct({
  ...Struct.pick(OwnPageRecord.fields, ["id", "slug", "use", "state", "isChanged"]),
  title: TranslatedLine,
  /** When its newest version was published, if there is one. */
  publishedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type OwnPageEntry = typeof OwnPageEntry.Type;

/** A part of a page for a reader. */
export const PageBlockView = Schema.TaggedUnion({
  Text: { text: FoundText },
  /** The end of the address of the group, by which its products are read. */
  Products: { group: Slug },
  Comparison: { group: Slug },
  Domains: {},
  Status: {},
  Contact: { departmentId: DepartmentId },
});
export type PageBlockView = typeof PageBlockView.Type;

/** A page for a reader. */
export const OwnPageView = Schema.Struct({
  slug: Slug,
  title: FoundText,
  blocks: Schema.Array(PageBlockView),
  searchTexts: SearchTextsView,
  /**
   * Which version it is. The terms of service and the page about privacy have that since which they say the same in the
   * language of the reader: a later one that changed something only in others is no new one to them.
   */
  version: Schema.Int,
  publishedAt: Schema.DateTimeUtc,
  /**
   * Every version that was published as the terms of service or as the page about privacy and said something new in the
   * language of the reader, the newest first. Other pages do not tell theirs, nor what they said before they were that.
   */
  versions: Schema.Array(Schema.Struct({ number: Schema.Int, publishedAt: Schema.DateTimeUtc })),
});
export type OwnPageView = typeof OwnPageView.Type;

/** What the address of a page says that staff look at before readers do. */
export const OwnPagePreview = Schema.Struct({
  id: OwnPageId,
  language: Language,
  mode: Schema.Literals(["light", "dark"]),
});
export type OwnPagePreview = typeof OwnPagePreview.Type;

export const ownPagePreviewPath = "/admin/preview/page";

/** Where the draft of a page is seen, below the address of the installation. */
export const ownPagePreviewOf = ({ id, language, mode }: OwnPagePreview): `/${string}` =>
  `${ownPagePreviewPath}?${UrlParams.toString({ id, language, mode })}`;
