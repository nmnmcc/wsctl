import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentVisitor } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import type { Language } from "#domain/Language";

import * as Announcements from "../Announcements.ts";
import * as Articles from "../Articles.ts";
import * as Categories from "../Categories.ts";
import * as Colleagues from "../Colleagues.ts";
import * as Compensations from "../Compensations.ts";
import * as Content from "../Content.ts";
import * as Downloads from "../Downloads.ts";
import * as DownloadVersions from "../DownloadVersions.ts";
import * as Feeds from "../Feeds.ts";
import * as Following from "../Following.ts";
import * as Front from "../Front.ts";
import * as Network from "../Network.ts";
import { inquiry, office, operation } from "../Operation.ts";
import * as OwnPages from "../OwnPages.ts";
import * as Pictures from "../Pictures.ts";
import { type Reader, readerOf } from "../Readers.ts";
import * as Several from "../Several.ts";
import { download, keeping, picture } from "./Files.ts";

/** Does something for whoever reads, in the language that they want. */
export const forReader = <A, E, R>(language: Language, run: (reader: Reader) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(CurrentVisitor, ({ customer }) => run(readerOf(language, customer)));

/** The same where no text is read. */
const forAnyone = <A, E, R>(run: (reader: Reader) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(office, ({ settings }) => forReader(settings.language, run));

/** The same for a program that may not say a language. */
const forProgram = <A, E, R>(language: Language | undefined, run: (reader: Reader) => Effect.Effect<A, E, R>) =>
  language === undefined ? forAnyone(run) : forReader(language, run);

export const ContentLive = HttpApiBuilder.group(Api, "content", (handlers) =>
  handlers.handleAll({
    start: ({ query }) => inquiry(Front.start(query.language)),
    announcements: ({ query }) => forReader(query.language, (reader) => inquiry(Announcements.shown(reader, query))),
    announcementMonths: () => forAnyone((reader) => inquiry(Announcements.months(reader))),
    newsFeed: ({ query }) => forProgram(query.language, ({ language }) => inquiry(Feeds.news(language))),
    announcement: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(Announcements.page(params.id, reader))),
    countAnnouncementView: ({ params }) => forAnyone((reader) => Announcements.countView(params.id, reader)),
    page: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(OwnPages.shown(params.slug, reader, query.version))),
    sections: ({ query }) => forReader(query.language, (reader) => inquiry(Content.knowledgeBase(reader))),
    section: ({ params, query }) => forReader(query.language, (reader) => inquiry(Content.section(params.id, reader))),
    search: ({ query: { language, search } }) =>
      forReader(language, (reader) => inquiry(Content.search(search, reader))),
    missed: ({ payload: { language, search } }) => forReader(language, (reader) => Content.missed(search, reader)),
    article: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(Content.article(params.slug, reader))),
    countView: ({ params }) => forAnyone((reader) => Content.countView(params.slug, reader)),
    vote: ({ params, payload }) => forAnyone((reader) => Content.vote(params.slug, payload.isUseful, reader)),
    downloadView: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(Downloads.view(params.id, reader))),
    downloadVersions: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(Downloads.versionsFor(params.id, reader, query))),
    downloadFeed: ({ params, query }) =>
      forProgram(query.language, ({ language }) => inquiry(Feeds.versions(params.id, language))),
    download: ({ params, query }) =>
      forAnyone((reader) =>
        Effect.gen(function* () {
          const found = yield* inquiry(Downloads.find(params.id, reader, query.version));
          yield* Downloads.count(found.id);
          return found._tag === "Here"
            ? download(found.file)
            : HttpServerResponse.redirect(found.url, { status: 303, headers: { "cache-control": "no-store" } });
        }),
      ),
    picture: ({ params }) => Effect.flatMap(inquiry(Pictures.sending(params.id)), picture),
    networkIssues: ({ query }) => forReader(query.language, (reader) => inquiry(Network.openIssues(reader))),
    pastNetworkIssues: ({ query }) => forReader(query.language, (reader) => inquiry(Network.pastIssues(reader, query))),
    networkIssue: ({ params, query }) =>
      forReader(query.language, (reader) => inquiry(Network.issue(params.id, reader))),
    issueNotices: ({ query }) => forReader(query.language, (reader) => inquiry(Network.notices(reader))),
    networkServers: () => forAnyone((reader) => inquiry(Network.serverList(reader))),
    networkFeed: ({ query }) => forProgram(query.language, (reader) => inquiry(Feeds.network(reader))),
    maintenanceCalendar: ({ query }) =>
      forProgram(query.language, (reader) => inquiry(Feeds.maintenance(reader, query.issue))),
  }),
);

export const StaffContentLive = HttpApiBuilder.group(Api, "staffContent", (handlers) =>
  handlers.handleAll({
    announcements: ({ query }) => inquiry(Announcements.list(query)),
    announcementFigures: () => inquiry(Announcements.figures),
    announcementSubjects: () => inquiry(Announcements.subjects),
    addAnnouncement: ({ payload }) => operation(Announcements.add(payload)),
    announcement: ({ params }) => inquiry(Announcements.view(params.id)),
    editAnnouncement: ({ params, payload }) => operation(Announcements.edit(params.id, payload)),
    publishAnnouncement: ({ params }) => operation(Announcements.publish(params.id)),
    withdrawAnnouncement: ({ params }) => operation(Announcements.withdraw(params.id)),
    removeAnnouncement: ({ params }) => operation(Announcements.remove(params.id)),
    pages: () => inquiry(OwnPages.list),
    addPage: ({ payload }) => operation(OwnPages.add(payload)),
    pageChoices: () => inquiry(OwnPages.choices),
    page: ({ params }) => inquiry(OwnPages.view(params.id)),
    placePage: ({ params, payload }) => operation(OwnPages.place(params.id, payload)),
    writePage: ({ params, payload }) => operation(OwnPages.write(params.id, payload)),
    publishPage: ({ params }) => operation(OwnPages.publish(params.id)),
    withdrawPage: ({ params }) => operation(OwnPages.withdraw(params.id)),
    removePage: ({ params }) => operation(OwnPages.remove(params.id)),
    categories: () => inquiry(Categories.list),
    addCategory: ({ payload }) => operation(Categories.add(payload)),
    editCategory: ({ params, payload }) => operation(Categories.edit(params.id, payload)),
    arrangeCategories: ({ payload }) => operation(Categories.arrange(payload)),
    removeCategory: ({ params, query }) => operation(Categories.remove(params.id, query.into)),
    articles: ({ query }) => inquiry(Articles.list(query)),
    articleFigures: () => inquiry(Articles.figures),
    addArticle: ({ payload }) => operation(Articles.add(payload)),
    linkArticleTicket: ({ params, payload }) => operation(Articles.linkTicket(params.id, payload.number)),
    unlinkArticleTicket: ({ params }) => operation(Articles.unlinkTicket(params.id, params.ticket)),
    article: ({ params }) => inquiry(Articles.view(params.id)),
    editArticle: ({ params, payload }) => operation(Articles.edit(params.id, payload)),
    editArticleSettings: ({ params, payload }) => operation(Articles.settle(params.id, payload)),
    writeArticle: ({ params, payload }) => operation(Articles.write(params.id, params.language, payload)),
    removeArticleText: ({ params }) => operation(Articles.removeText(params.id, params.language)),
    undoArticleText: ({ params }) => operation(Articles.undo(params.id, params.language)),
    publishArticle: ({ params }) => operation(Articles.publish(params.id)),
    removeArticle: ({ params }) => operation(Articles.remove(params.id)),
    setArticleCounts: ({ params, payload }) => operation(Articles.setCounts(params.id, payload)),
    missedSearches: () => inquiry(Content.missedSearchList),
    downloads: ({ query }) => inquiry(Downloads.records(query)),
    addDownload: ({ payload }) => keeping(payload, (input, [file]) => Downloads.add(input, file), "downloads"),
    downloadFigures: () => inquiry(Downloads.figures),
    download: ({ params }) => inquiry(Downloads.record(params.id)),
    downloadFile: ({ params, query }) =>
      Effect.map(inquiry(DownloadVersions.sendingOwn(params.id, query.version)), download),
    editDownload: ({ params, payload }) => operation(Downloads.edit(params.id, payload)),
    downloadVersions: ({ params, query }) => inquiry(DownloadVersions.records(params.id, query)),
    addDownloadVersion: ({ params, payload }) =>
      keeping(payload, (input, [file]) => DownloadVersions.add(params.id, input, file), "downloads"),
    editDownloadVersion: ({ params, payload }) => operation(DownloadVersions.edit(params.id, params.version, payload)),
    offerDownloadVersion: ({ params }) => operation(DownloadVersions.offer(params.id, params.version)),
    withdrawDownloadVersion: ({ params }) => operation(DownloadVersions.withdraw(params.id, params.version)),
    removeDownload: ({ params }) => operation(Downloads.remove(params.id)),
    pictures: ({ query }) => inquiry(Pictures.list(query)),
    pictureFigures: () => inquiry(Pictures.figures),
    addPictures: ({ payload }) =>
      keeping({ input: null, ...payload }, (_, files) => Effect.forEach(files, Pictures.add), "pictures"),
    picture: ({ params }) => inquiry(Pictures.view(params.id)),
    editPicture: ({ params, payload }) => operation(Pictures.rename(params.id, payload)),
    replacePicture: ({ params, payload }) =>
      keeping({ input: null, ...payload }, (_, [file]) => Pictures.replace(params.id, file), "pictures"),
    removePictures: ({ payload }) => Several.each(payload.pictures, (id) => operation(Pictures.removeUnused(id))),
    removePicture: ({ params }) => operation(Pictures.remove(params.id)),
    networkIssues: ({ query }) => inquiry(Network.issueRecords(query)),
    networkIssueCounts: () => inquiry(Network.issueCounts),
    networkIssueAudience: ({ query }) => inquiry(Following.audience(query)),
    disturbedServers: () => inquiry(Network.disturbedServers),
    networkIssueColleagues: () => inquiry(Colleagues.granted("content.change")),
    addNetworkIssue: ({ payload }) => operation(Network.addIssue(payload)),
    networkIssue: ({ params }) => inquiry(Network.issueRecord(params.id)),
    foreseeCompensation: ({ params, query }) => inquiry(Compensations.outlook(params.id, query.share)),
    compensate: ({ params, payload }) => operation(Compensations.give(params.id, payload)),
    tellOfNetworkIssue: ({ params, payload }) => operation(Network.tell(params.id, payload)),
    summarizeNetworkIssue: ({ params, payload }) => operation(Network.summarize(params.id, payload)),
    editNetworkIssue: ({ params, payload }) => operation(Network.editIssue(params.id, payload)),
    removeNetworkIssue: ({ params }) => operation(Network.removeIssue(params.id)),
  }),
);
