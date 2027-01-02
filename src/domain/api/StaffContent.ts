/** What the operator publishes, in every language, for the staff who write it. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { ArticleTextInput } from "../ArticleTexts.ts";
import { CompensationInput, CompensationOutlook, CompensationQuery } from "../Compensations.ts";
import {
  AnnouncementFigures,
  AnnouncementInput,
  AnnouncementRecord,
  ArticleCounts,
  ArticleFigures,
  ArticleFilter,
  ArticleInput,
  ArticleRecord,
  ArticleSettings,
  CategoryInput,
  CategoryRecord,
  MissedSearch,
  NewArticle,
  NewsSubjectView,
  StaffAnnouncementEntry,
  StaffAnnouncementFilter,
  StaffArticleEntry,
  TicketByNumber,
} from "../Content.ts";
import {
  DownloadFigures,
  DownloadFilter,
  DownloadInput,
  DownloadRecord,
  NewDownload,
  NewVersion,
  VersionInput,
  VersionRecord,
} from "../Downloads.ts";
import { NotFound, Refused } from "../Errors.ts";
import {
  AnnouncementId,
  ArticleId,
  CategoryId,
  DownloadId,
  DownloadVersionId,
  NetworkIssueId,
  OwnPageId,
  PictureId,
  TicketId,
} from "../Ids.ts";
import {
  DisturbedServer,
  AudienceQuery,
  IssueAudience,
  IssueCounts,
  NetworkIssueDetail,
  NetworkIssueFilter,
  NetworkIssueRecord,
} from "../IssueRecords.ts";
import { Language } from "../Language.ts";
import { IssueSummaryInput, IssueUpdateInput, NetworkIssueEdit, NetworkIssueInput } from "../NetworkIssues.ts";
import { NewPage, OwnPageEntry, OwnPageRecord, PageChoices, PagePlacement, PageTexts } from "../OwnPages.ts";
import { inParts, Page } from "../Page.ts";
import { PictureFigures, PictureFilter, PictureInput, PictureOrder, PictureView } from "../Pictures.ts";
import { Refusals, some } from "../Several.ts";
import { Colleague } from "../Support.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";
import { orderOf } from "./Catalog.ts";
import { Download, FilesFor, OnlyFiles, UploadLimit, withFiles } from "./Files.ts";

const error = [Refused, NotFound];
const announcement = { id: AnnouncementId };
const category = { id: CategoryId };
const article = { id: ArticleId };
const articleText = { ...article, language: Language };
const download = { id: DownloadId };
const version = { ...download, version: DownloadVersionId };
const picture = { id: PictureId };
const networkIssue = { id: NetworkIssueId };
const ownPage = { id: OwnPageId };

export class StaffContentApi extends HttpApiGroup.make("staffContent")
  .add(
    /** The announcements, drafts first, then those that are planned, and then the others from the latest on. */
    HttpApiEndpoint.get("announcements", "/announcements", {
      query: StaffAnnouncementFilter,
      success: Page(StaffAnnouncementEntry),
      error,
    }),
    /** How many announcements there are in each state and month, and who has written them. */
    HttpApiEndpoint.get("announcementFigures", "/announcement-figures", { success: AnnouncementFigures, error }),
    /** What an announcement can be linked to: products, and the latest price changes and network issues. */
    HttpApiEndpoint.get("announcementSubjects", "/announcement-subjects", {
      success: Schema.Array(NewsSubjectView),
      error,
    }),
    /** Writes an announcement. */
    HttpApiEndpoint.post("addAnnouncement", "/announcements", {
      payload: AnnouncementInput,
      success: AnnouncementId,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** An announcement with its texts in every language. */
    HttpApiEndpoint.get("announcement", "/announcements/:id", {
      params: announcement,
      success: AnnouncementRecord,
      error,
    }),
    /** Changes an announcement. Readers see it at once if it is published. */
    HttpApiEndpoint.put("editAnnouncement", "/announcements/:id", {
      params: announcement,
      payload: AnnouncementInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Publishes an announcement now, whatever was planned for it. */
    HttpApiEndpoint.post("publishAnnouncement", "/announcements/:id/publications", {
      params: announcement,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Makes a draft of an announcement again, which only staff see. */
    HttpApiEndpoint.delete("withdrawAnnouncement", "/announcements/:id/publications", {
      params: announcement,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Deletes an announcement. */
    HttpApiEndpoint.delete("removeAnnouncement", "/announcements/:id", { params: announcement, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
    /** The pages that the operator has written, the oldest first. */
    HttpApiEndpoint.get("pages", "/pages", { success: Schema.Array(OwnPageEntry), error }),
    /** Begins a page, which readers do not see before it is published. Its address is made from its title. */
    HttpApiEndpoint.post("addPage", "/pages", { payload: NewPage, success: OwnPageId, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** The groups of products that a page can show, and the departments to which readers can write on it. */
    HttpApiEndpoint.get("pageChoices", "/page-choices", { success: PageChoices, error }),
    /** A page with its draft in every language, and all of its versions. */
    HttpApiEndpoint.get("page", "/pages/:id", { params: ownPage, success: OwnPageRecord, error }),
    /**
     * Changes the address of a page, for whom it is and where it is linked, which holds at once. A page that so far only
     * customers read and that becomes the terms of service or the page about privacy is a draft until it is published.
     */
    HttpApiEndpoint.put("placePage", "/pages/:id/placement", {
      params: ownPage,
      payload: PagePlacement,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Saves the draft of a page. Readers see it once it is published. */
    HttpApiEndpoint.put("writePage", "/pages/:id/draft", { params: ownPage, payload: PageTexts, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /**
     * Publishes the draft of a page as its next version. One that says the same as the last is shown again as it is, unless the
     * page has become the terms of service or the page about privacy since.
     */
    HttpApiEndpoint.post("publishPage", "/pages/:id/publications", { params: ownPage, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Takes a page away from readers. Versions that somebody has accepted can still be read by their number. */
    HttpApiEndpoint.delete("withdrawPage", "/pages/:id/publications", { params: ownPage, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Deletes a page with its versions, unless somebody has accepted one of them. */
    HttpApiEndpoint.delete("removePage", "/pages/:id", { params: ownPage, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
    /** The categories of the knowledge base and of the downloads, and how much there is in each. */
    HttpApiEndpoint.get("categories", "/categories", { success: Schema.Array(CategoryRecord), error }),
    /** Adds a category. */
    HttpApiEndpoint.post("addCategory", "/categories", { payload: CategoryInput, success: CategoryId, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Changes a category. */
    HttpApiEndpoint.put("editCategory", "/categories/:id", {
      params: category,
      payload: CategoryInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Puts categories into the order in which readers see them. They are all in the same place. */
    HttpApiEndpoint.put("arrangeCategories", "/categories", { payload: orderOf(CategoryId), error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /**
     * Deletes a category. Its articles, files and categories go to the one that `into` names. Without it, only a category that
     * has none of them can be deleted.
     */
    HttpApiEndpoint.delete("removeCategory", "/categories/:id", {
      params: category,
      query: { into: Schema.optionalKey(CategoryId) },
      error,
    }).annotate(NeedsOfStaff, "content.delete"),
    /** The articles of the knowledge base, with those that nobody can read yet, the newest first. */
    HttpApiEndpoint.get("articles", "/articles", { query: ArticleFilter, success: Page(StaffArticleEntry), error }),
    /** How many articles are drafts, planned, published or have an outdated translation, and who has written them. */
    HttpApiEndpoint.get("articleFigures", "/article-figures", { success: ArticleFigures, error }),
    /** Writes an article for the knowledge base. */
    HttpApiEndpoint.post("addArticle", "/articles", { payload: NewArticle, success: ArticleId, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** An article in all its languages, with what each translation was made from and what waits to be published. */
    HttpApiEndpoint.get("article", "/articles/:id", { params: article, success: ArticleRecord, error }),
    /** Changes an article as a whole, for its readers at once. A translation with another text is one of the original as it is then. */
    HttpApiEndpoint.put("editArticle", "/articles/:id", { params: article, payload: ArticleInput, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Changes where an article stands, who sees it and from when on, and what it is found by. Its texts stay. */
    HttpApiEndpoint.put("editArticleSettings", "/articles/:id/settings", {
      params: article,
      payload: ArticleSettings,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Writes the text of an article in one language. If readers see the article, they see that text once it is published. */
    HttpApiEndpoint.put("writeArticle", "/articles/:id/texts/:language", {
      params: articleText,
      payload: ArticleTextInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Deletes a translation of an article, with what was written of it and not published. The original stays. */
    HttpApiEndpoint.delete("removeArticleText", "/articles/:id/texts/:language", {
      params: articleText,
      error,
    }).annotate(NeedsOfStaff, "content.delete"),
    /** Takes back what was written of an article in one language and not published. */
    HttpApiEndpoint.delete("undoArticleText", "/articles/:id/drafts/:language", {
      params: articleText,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Has readers see an article from now on, with all that was written of it since. */
    HttpApiEndpoint.post("publishArticle", "/articles/:id/publications", { params: article, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Links a ticket to an article, by the number of the ticket. */
    HttpApiEndpoint.post("linkArticleTicket", "/articles/:id/tickets", {
      params: article,
      payload: TicketByNumber,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Takes the link between an article and a ticket away. Both stay. */
    HttpApiEndpoint.delete("unlinkArticleTicket", "/articles/:id/tickets/:ticket", {
      params: { ...article, ticket: TicketId },
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Deletes an article. */
    HttpApiEndpoint.delete("removeArticle", "/articles/:id", { params: article, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
    /** Says how often an article was read and found helpful, such as after it has moved here from elsewhere. */
    HttpApiEndpoint.put("setArticleCounts", "/articles/:id/counts", {
      params: article,
      payload: ArticleCounts,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** What readers looked for in the help in the last thirty days and did not find, the most frequent first. */
    HttpApiEndpoint.get("missedSearches", "/missed-searches", { success: Schema.Array(MissedSearch), error }),
    /** The files for customers and visitors, the newest first. */
    HttpApiEndpoint.get("downloads", "/downloads", { query: DownloadFilter, success: Page(DownloadRecord), error }),
    /** How many files for customers and visitors there are, and how many for whom. */
    HttpApiEndpoint.get("downloadFigures", "/download-figures", { success: DownloadFigures, error }),
    /** Adds a file with its first version. Takes one file, unless `url` of the version says where it is. */
    HttpApiEndpoint.post("addDownload", "/downloads", {
      payload: withFiles(NewDownload),
      success: DownloadId,
      error,
    })
      .annotate(NeedsOfStaff, "content.change")
      .annotate(FilesFor, "downloads")
      .middleware(UploadLimit),
    /** A file for customers and visitors, who may have it, and its latest version. */
    HttpApiEndpoint.get("download", "/downloads/:id", { params: download, success: DownloadRecord, error }),
    /** Changes what is said of a file, and who may have it. Its versions stay as they are. */
    HttpApiEndpoint.put("editDownload", "/downloads/:id", {
      params: download,
      payload: DownloadInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** The file itself in its latest version, or in the one that `version` names. One that is elsewhere is loaded from there. */
    HttpApiEndpoint.get("downloadFile", "/downloads/:id/file", {
      params: download,
      query: { version: Schema.optionalKey(DownloadVersionId) },
      success: Download,
      error,
    }),
    /** The versions of a file, the latest first, those included that were withdrawn within the last 30 days. */
    HttpApiEndpoint.get("downloadVersions", "/downloads/:id/versions", {
      params: download,
      query: inParts(DownloadVersionId),
      success: Page(VersionRecord),
      error,
    }),
    /**
     * Adds a version to a file. Takes one file, unless `url` says where it is. The address of the file leads to it from
     * then on, if it is the one that came out last.
     */
    HttpApiEndpoint.post("addDownloadVersion", "/downloads/:id/versions", {
      params: download,
      payload: withFiles(NewVersion),
      success: DownloadVersionId,
      error,
    })
      .annotate(NeedsOfStaff, "content.change")
      .annotate(FilesFor, "downloads")
      .middleware(UploadLimit),
    /** Changes what is said of a version. Another file is another version. */
    HttpApiEndpoint.put("editDownloadVersion", "/downloads/:id/versions/:version", {
      params: version,
      payload: VersionInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Offers a version again that was withdrawn. */
    HttpApiEndpoint.post("offerDownloadVersion", "/downloads/:id/versions/:version/publications", {
      params: version,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /**
     * Withdraws a version, so that customers and visitors have the one before it. It is deleted after 30 days, and can be
     * offered again until then. Nobody sees a file of which all versions are withdrawn.
     */
    HttpApiEndpoint.delete("withdrawDownloadVersion", "/downloads/:id/versions/:version/publications", {
      params: version,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Deletes a file for customers and visitors with all its versions. */
    HttpApiEndpoint.delete("removeDownload", "/downloads/:id", { params: download, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
    /** The pictures that texts can show, with how many texts of each kind do. */
    HttpApiEndpoint.get("pictures", "/pictures", {
      query: PictureFilter,
      success: PictureOrder.Part(PictureView),
      error,
    }),
    /** How many pictures there are, and how many of them no text shows. */
    HttpApiEndpoint.get("pictureFigures", "/picture-figures", { success: PictureFigures, error }),
    /** Adds pictures that texts can show. */
    HttpApiEndpoint.post("addPictures", "/pictures", { payload: OnlyFiles, success: Schema.Array(PictureId), error })
      .annotate(NeedsOfStaff, "content.change")
      .annotate(FilesFor, "pictures")
      .middleware(UploadLimit),
    /** Shows what there is to know of a picture, with how many texts and products of each kind have it. */
    HttpApiEndpoint.get("picture", "/pictures/:id", { params: picture, success: PictureView, error }),
    /** Gives a picture another name. In texts that show it already, the name stays as it was. */
    HttpApiEndpoint.put("editPicture", "/pictures/:id", { params: picture, payload: PictureInput, error }).annotate(
      NeedsOfStaff,
      "content.change",
    ),
    /** Puts another file in the place of a picture. Its address stays, so every text shows the new one at once. */
    HttpApiEndpoint.put("replacePicture", "/pictures/:id/file", { params: picture, payload: OnlyFiles, error })
      .annotate(NeedsOfStaff, "content.change")
      .annotate(FilesFor, "pictures")
      .middleware(UploadLimit),
    /** Deletes several pictures. One that a text shows by now is left. */
    HttpApiEndpoint.post("removePictures", "/picture-removals", {
      payload: Schema.Struct({ pictures: some(PictureId) }),
      success: Refusals(PictureId),
      error,
    }).annotate(NeedsOfStaff, "content.delete"),
    /** Deletes a picture. Texts that show it have only its name from then on. */
    HttpApiEndpoint.delete("removePicture", "/pictures/:id", { params: picture, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
    /** What disturbs the operation or will, and what did. What began last comes first. */
    HttpApiEndpoint.get("networkIssues", "/network-issues", {
      query: NetworkIssueFilter,
      success: Page(NetworkIssueRecord),
      error,
    }),
    /** How many disturbances there are now, how many are planned or over, and of how many nobody was told yet. */
    HttpApiEndpoint.get("networkIssueCounts", "/network-issue-counts", { success: IssueCounts, error }),
    /**
     * How many would get a mail about a disturbance now, by their language: the customers who follow its server, which are
     * those with a service there unless they have chosen otherwise, and everybody else who follows the network.
     */
    HttpApiEndpoint.get("networkIssueAudience", "/network-issue-audience", {
      query: AudienceQuery,
      success: IssueAudience,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** The administrators who can look after an issue: those who may tell of one. */
    HttpApiEndpoint.get("networkIssueColleagues", "/network-issue-colleagues", {
      success: Schema.Array(Colleague),
      error,
    }),
    /** What was told of each server in the last 90 days, from which it follows how much of that time it was there. */
    HttpApiEndpoint.get("disturbedServers", "/disturbed-servers", { success: Schema.Array(DisturbedServer), error }),
    /** Writes down something that disturbs the operation or will. Customers learn of it as soon as something is told. */
    HttpApiEndpoint.post("addNetworkIssue", "/network-issues", {
      payload: NetworkIssueInput,
      success: NetworkIssueId,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** An outage or planned work with all that was told of it, what became of the mails, and what else happened then. */
    HttpApiEndpoint.get("networkIssue", "/network-issues/:id", {
      params: networkIssue,
      success: NetworkIssueDetail,
      error,
    }),
    /** Tells how a disturbance goes on, such as that it is over. What was told before stays. */
    HttpApiEndpoint.post("tellOfNetworkIssue", "/network-issues/:id/updates", {
      params: networkIssue,
      payload: IssueUpdateInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Who would get credit for a disturbance, and how much, if each got a share of what their services cost in a month. */
    HttpApiEndpoint.get("foreseeCompensation", "/network-issues/:id/compensation", {
      params: networkIssue,
      query: CompensationQuery,
      success: CompensationOutlook,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Gives those credit whose services run on the server that had trouble and were there before it was over: a share of
     * what each costs in a month. It is given once for a disturbance, to one customer after the other.
     */
    HttpApiEndpoint.post("compensate", "/network-issues/:id/compensation", {
      params: networkIssue,
      payload: CompensationInput,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Writes what was learned from a disturbance. Customers read it once it is published. */
    HttpApiEndpoint.put("summarizeNetworkIssue", "/network-issues/:id/summary", {
      params: networkIssue,
      payload: IssueSummaryInput,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Changes what a disturbance is about. */
    HttpApiEndpoint.put("editNetworkIssue", "/network-issues/:id", {
      params: networkIssue,
      payload: NetworkIssueEdit,
      error,
    }).annotate(NeedsOfStaff, "content.change"),
    /** Deletes what was told of a disturbance. */
    HttpApiEndpoint.delete("removeNetworkIssue", "/network-issues/:id", { params: networkIssue, error }).annotate(
      NeedsOfStaff,
      "content.delete",
    ),
  )
  .annotate(AreaOfStaff, "content")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
