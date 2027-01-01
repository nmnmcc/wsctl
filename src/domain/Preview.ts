/** How the pages for customers would be if the draft of the rules held, which is shown beside the forms for them. */
import { Schema, Struct } from "effect";
import { UrlParams } from "effect/http";

import { PagePicture } from "./Documents.ts";
import { CorrectionId, InvoiceId, LookFileId, QuoteId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Color, Corners, noTheme, Palette } from "./Look.ts";
import { ModuleName } from "./Modules.ts";
import { Settings } from "./Settings.ts";

/**
 * What is shown: a page as visitors find it, the first page or an invoice as a customer does who does not exist, a cart
 * with the first product of the store, or a mail.
 */
export const PreviewPage = Schema.Literals([
  "home",
  "overview",
  "store",
  "cart",
  "signIn",
  "signUp",
  "invoice",
  "mail",
]);
export type PreviewPage = typeof PreviewPage.Type;

/** What the address of a preview says. */
export const Preview = Schema.Struct({
  page: PreviewPage,
  language: Language,
  mode: Schema.Literals(["light", "dark"]),
  // The theme and the colours are seen while they are chosen. All else is as it waits in the draft.
  theme: Schema.optionalKey(Schema.Union([ModuleName, Schema.Literal(noTheme)])),
  brandColor: Schema.optionalKey(Color),
  brandPalette: Schema.optionalKey(Palette),
  brandCorners: Schema.optionalKey(Corners),
  /** Every text of wsctl has its key behind it, for whoever chooses one there. */
  texts: Schema.optionalKey(Schema.Literal("marked")),
});
export type Preview = typeof Preview.Type;

export const previewPath = "/admin/preview";

/**
 * Where a preview is, below the address of the installation. Its parts always
 * have the same order, as a frame loads whatever has another address anew.
 */
export const previewOf = ({
  brandColor,
  brandCorners,
  brandPalette,
  language,
  mode,
  page,
  texts,
  theme,
}: Preview): `/${string}` =>
  `${previewPath}?${UrlParams.toString({ page, language, mode, theme, brandColor, brandPalette, brandCorners, texts })}`;

/** The rules for how documents are printed. */
const DocumentRules = Schema.Struct(
  Struct.pick(Settings.fields, [
    "documentPaper",
    "documentLogoWidth",
    "documentHeader",
    "documentFooter",
    "documentsNameAccount",
    "documentFileName",
  ]),
);

/** Which document is shown: one that was issued, or the newest of its kind if none is named. */
export const ShownDocument = Schema.TaggedUnion({
  Invoice: { id: Schema.NullOr(InvoiceId) },
  Quote: { id: Schema.NullOr(QuoteId) },
  CreditNote: { id: Schema.NullOr(CorrectionId) },
});
export type ShownDocument = typeof ShownDocument.Type;

/** A document, and the rules that it is tried with. The other rules are as they wait in the draft. */
export const DocumentTrial = Schema.Struct({ document: ShownDocument, rules: DocumentRules });
export type DocumentTrial = typeof DocumentTrial.Type;

/** How a document would be printed. */
export const DocumentPreview = Schema.Struct({
  picture: PagePicture,
  /** The file of the logo on it. */
  logo: Schema.NullOr(LookFileId),
  /** What its file would be called. */
  fileName: Schema.String,
  /** What it is, with its number. */
  title: Schema.String,
  /** Which one it is. One that is made up has no ID. */
  document: ShownDocument,
  /** The newest ones of its kind, for staff who may see them, with their numbers and whom they are for. */
  newest: Schema.Array(Schema.Struct({ document: ShownDocument, label: Schema.String })),
});
export type DocumentPreview = typeof DocumentPreview.Type;
