/** What the operator publishes, for everyone who reads it. Each text comes in the language of the reader, if there is one. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  AnnouncementFilter,
  AnnouncementMonth,
  AnnouncementPage,
  AnnouncementView,
  ArticleView,
  DownloadView,
  Findings,
  Section,
  SectionView,
  Wanted,
} from "../Content.ts";
import { VersionView } from "../Downloads.ts";
import { NotFound, Refused, Unauthorized } from "../Errors.ts";
import { StartView } from "../Front.ts";
import { AnnouncementId, CategoryId, DownloadId, DownloadVersionId, NetworkIssueId, PictureId } from "../Ids.ts";
import { Language } from "../Language.ts";
import { IssueNotice, NetworkIssuePage, NetworkIssueView, NetworkServer } from "../NetworkIssues.ts";
import { OwnPageView } from "../OwnPages.ts";
import { inParts, Page } from "../Page.ts";
import { Slug } from "../Text.ts";
import { VersionInAddress } from "../Versions.ts";
import { NewsPlace } from "../Vocabulary.ts";
import { VisitorAccess, WhileLooking } from "./Access.ts";
import { Calendar, Download } from "./Files.ts";

const error = [Refused, NotFound];
const Feed = Schema.String.pipe(HttpApiSchema.asText({ contentType: "application/atom+xml" }));
/** Some of it is only for whoever is signed in. */
const guarded = [...error, Unauthorized];
const query = { language: Language };
/** What programs of readers ask for, without saying a language if whoever set them up left it out. */
const asked = { language: Schema.optionalKey(Language) };
const article = { slug: Slug };

export class ContentApi extends HttpApiGroup.make("content")
  .add(
    /** What is written on the first page. */
    HttpApiEndpoint.get("start", "/start", { query, success: StartView, error }),
    /** The announcements that the reader may see, the newest first: all of them, or those for the first page or for feeds. */
    HttpApiEndpoint.get("announcements", "/announcements", {
      query: { ...query, ...AnnouncementFilter.fields, place: Schema.optionalKey(NewsPlace) },
      success: Page(AnnouncementView),
      error,
    }),
    /** The months that have news, the latest first. */
    HttpApiEndpoint.get("announcementMonths", "/announcement-months", {
      success: Schema.Array(AnnouncementMonth),
      error,
    }),
    /** The latest news for feed readers, as Atom, in the language of the operator if none is asked for. */
    HttpApiEndpoint.get("newsFeed", "/feeds/news", { query: asked, success: Feed, error }),
    /** An announcement, who has written it, and those around it. */
    HttpApiEndpoint.get("announcement", "/announcements/:id", {
      params: { id: AnnouncementId },
      query,
      success: AnnouncementPage,
      error: guarded,
    }),
    /** Notes that an announcement was read, once a day for each visitor. */
    HttpApiEndpoint.post("countAnnouncementView", "/announcements/:id/views", {
      params: { id: AnnouncementId },
      error: guarded,
    }).annotate(WhileLooking, true),
    /** A page that the operator has written, such as the terms of service, with what it is made of from the top. */
    HttpApiEndpoint.get("page", "/pages/:slug", {
      params: article,
      query: {
        ...query,
        /** One of its versions. Without it, that is the newest. Only what somebody can have accepted is read as it was. */
        version: Schema.optionalKey(VersionInAddress),
      },
      success: OwnPageView,
      error: guarded,
    }),
    /** The categories of the knowledge base that the reader may see, with the articles and files in each. */
    HttpApiEndpoint.get("sections", "/knowledge-base", { query, success: Schema.Array(Section), error }),
    /** A category of the knowledge base with its articles. */
    HttpApiEndpoint.get("section", "/knowledge-base/:id", {
      params: { id: CategoryId },
      query,
      success: SectionView,
      error: guarded,
    }),
    /** The articles and files that have the words that somebody looks for in their titles, tags or texts, the best first. */
    HttpApiEndpoint.get("search", "/articles", { query: { ...query, search: Wanted }, success: Findings, error }),
    /** Tells staff what somebody has looked for, if there is neither an article nor a file for it. Not who it was. */
    HttpApiEndpoint.post("missed", "/missed-searches", {
      payload: Schema.Struct({ ...query, search: Wanted }),
      error,
    }).annotate(WhileLooking, true),
    /** An article of the knowledge base, by the end of the address of its page. */
    HttpApiEndpoint.get("article", "/articles/:slug", { params: article, query, success: ArticleView, error: guarded }),
    /** Counts that somebody has read an article. */
    HttpApiEndpoint.post("countView", "/articles/:slug/views", { params: article, error: guarded }).annotate(
      WhileLooking,
      true,
    ),
    /** Says whether an article helped. */
    HttpApiEndpoint.post("vote", "/articles/:slug/votes", {
      params: article,
      payload: Schema.Struct({ isUseful: Schema.Boolean }),
      error: guarded,
    }),
    /** A file with its latest version, and the categories around it. */
    HttpApiEndpoint.get("downloadView", "/downloads/:id", {
      params: { id: DownloadId },
      query,
      success: DownloadView,
      error: guarded,
    }),
    /** The versions of a file, the latest first, with what is new in each. */
    HttpApiEndpoint.get("downloadVersions", "/downloads/:id/versions", {
      params: { id: DownloadId },
      query: { ...query, ...inParts(DownloadVersionId) },
      success: Page(VersionView),
      error: guarded,
    }),
    /** The versions of a file that everyone can have for feed readers, as Atom, in the language of the operator if none is asked for. */
    HttpApiEndpoint.get("downloadFeed", "/feeds/downloads/:id", {
      params: { id: DownloadId },
      query: asked,
      success: Feed,
      error: guarded,
    }),
    /** Answers with the file in its latest version, or in the one that `version` names, or leads to where it is. */
    HttpApiEndpoint.get("download", "/downloads/:id/file", {
      params: { id: DownloadId },
      query: { version: Schema.optionalKey(DownloadVersionId) },
      success: Download,
      error: guarded,
    }),
    /**
     * A picture that stands in an announcement or an article. Another one can take its place at the same address. `since`
     * changes nothing in the answer: with the moment from which on this one is there, a browser does not show the former one.
     */
    HttpApiEndpoint.get("picture", "/pictures/:id", {
      params: { id: PictureId },
      query: { since: Schema.optionalKey(Schema.DateTimeUtcFromString) },
      success: Download,
      error,
    }),
    /** What disturbs the operation, and what will. What begins first comes first. */
    HttpApiEndpoint.get("networkIssues", "/network-issues", {
      query,
      success: Schema.Array(NetworkIssueView),
      error: guarded,
    }),
    /** What disturbed the operation and is over, ten at a time. What began last comes first. */
    HttpApiEndpoint.get("pastNetworkIssues", "/past-network-issues", {
      query: { ...query, ...inParts(NetworkIssueId) },
      success: Page(NetworkIssueView),
      error: guarded,
    }),
    /**
     * An outage or planned work with all that was told of it. Whoever has a service on the server that it is about sees
     * it, even if the state of the network is not for them.
     */
    HttpApiEndpoint.get("networkIssue", "/network-issues/:id", {
      params: { id: NetworkIssueId },
      query,
      success: NetworkIssuePage,
      error: guarded,
    }),
    /**
     * What is wrong now, and what is planned for the next days: with the servers of the reader's own services, and
     * with what has no server. Visitors learn of all of it, if the state of the network is for them.
     */
    HttpApiEndpoint.get("issueNotices", "/issue-notices", { query, success: Schema.Array(IssueNotice), error }),
    /** The servers that have a public name, how they are, and what was told of them in the last 90 days. */
    HttpApiEndpoint.get("networkServers", "/network-servers", {
      success: Schema.Array(NetworkServer),
      error: guarded,
    }),
    /** The latest outages and maintenance for feed readers, as Atom, in the language of the operator if none is asked for. */
    HttpApiEndpoint.get("networkFeed", "/feeds/network", { query: asked, success: Feed, error: guarded }),
    /**
     * The planned work for calendar programs, as iCalendar: all of it, or only the one that is named. It is in the
     * language of the operator if none is asked for.
     */
    HttpApiEndpoint.get("maintenanceCalendar", "/calendars/maintenance", {
      query: { ...asked, issue: Schema.optionalKey(NetworkIssueId) },
      success: Calendar,
      error: guarded,
    }),
  )
  .middleware(VisitorAccess) {}
