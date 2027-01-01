/** How the pages look and what they say: the files of the operator, and what is said instead of the texts of wsctl. */
import { Schema } from "effect";
import { Multipart } from "effect/http";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { ListedPages, StartContents } from "../Front.ts";
import { LookFile, LookFileKind, ThemeView } from "../Look.ts";
import { OwnTextInput, TextSearch, TextsFound } from "../OwnWords.ts";
import { DocumentPreview, DocumentTrial } from "../Preview.ts";
import { expects } from "../Problem.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway, WhileLooking } from "./Access.ts";

const error = [Refused, NotFound];

const file = Schema.NonEmptyArray(Multipart.PersistedFileSchema).check(Schema.isMaxLength(1, expects("one_file")));

/** A little more than is accepted arrives, so that people are told that it is too large. */
const oneFile = Schema.Struct({ file }).pipe(HttpApiSchema.asMultipart({ maxParts: 2, maxTotalSize: "4 MiB" }));

/** Each of its files can be as large as when it is sent alone, and is a third longer as text. */
const onePackage = Schema.Struct({ file }).pipe(HttpApiSchema.asMultipart({ maxParts: 2, maxTotalSize: "12 MiB" }));

export class LookApi extends HttpApiGroup.make("look")
  .add(
    /**
     * Sends a file for the look, such as the logo, as a form with the field `file`. What it is follows from what is in it, not from
     * its name. It changes nothing by itself: what is answered here goes into the rule of the same name, and a file that
     * no rule names is removed after a day.
     */
    HttpApiEndpoint.post("sendFile", "/look/files/:kind", {
      params: { kind: LookFileKind },
      payload: oneFile,
      success: LookFile,
      error,
    }).annotate(NeedsOfStaff, "settings.change"),
    /**
     * The themes that the pages for customers can wear, of the plugins that are on. The rule `theme` names one of them. What each of
     * them begins with goes into the rules `brandColor`, `brandPalette` and `brandCorners`.
     */
    HttpApiEndpoint.get("themes", "/look/themes", { success: Schema.Array(ThemeView), error }),
    /**
     * The look as one file: the rules under Branding, Pages and menus, and Page texts as they are in the draft, and the
     * files that they name. It has nothing secret.
     */
    HttpApiEndpoint.get("exportLook", "/look/package", {
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/json" }),
      error,
    }).annotate(TakesAway, "nobody"),
    /**
     * Takes in the look of another installation, as a form with the field `file`. All of it waits in the draft, and customers see
     * it once that is published. Rules that the file does not have stay as they are.
     */
    HttpApiEndpoint.post("importLook", "/look/package", { payload: onePackage, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
    /**
     * How much there is on the first page of what is written elsewhere, as whoever is not signed in would find it. A part without
     * anything is not on the page, whatever the rules say.
     */
    HttpApiEndpoint.get("startContents", "/look/start", { success: StartContents, error }),
    /** How many pages search engines find in the map of the site, which is at `/sitemap.xml` as long as they may list them. */
    HttpApiEndpoint.get("listedPages", "/look/listed-pages", { success: ListedPages, error }),
    /**
     * Shows how a document would be printed with some rules that are tried. Nothing is kept. Staff who may not see the
     * documents of customers get one that is made up, as does everyone before there is any.
     */
    HttpApiEndpoint.post("tryDocument", "/look/document", {
      payload: DocumentTrial,
      success: DocumentPreview,
      error,
    })
      .annotate(NeedsOfStaff, "settings")
      .annotate(WhileLooking, true),
    /**
     * The texts of wsctl in some languages beside each other, with what is said instead: those of a view, up to 100. Without
     * a view they are those that are said differently.
     */
    HttpApiEndpoint.get("texts", "/look/texts", {
      query: TextSearch,
      success: TextsFound,
      error,
    }),
    /**
     * Has a text on the pages wait in the draft in the words of the operator, in one language or in several at once. It
     * holds once the rule `ownWords` is published.
     */
    HttpApiEndpoint.put("saveText", "/look/texts", { payload: OwnTextInput, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
  )
  .annotate(AreaOfStaff, "settings")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
