/** All that is known of a mail below its subject: to whom and when it went, what it says, its files, and what it is about. */
import { Array, type DateTime, Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { Lines } from "#components/Lines";
import { Beside, Figures, Part } from "#components/Record";
import { Facts, Moment, Recent, scrolled } from "#components/Show";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { endonymOf } from "#domain/Language";
import { StaffMailView } from "#domain/MailLog";
import { addressIn, type SiteView } from "#domain/Site";
import { TemplateName } from "#domain/Templates";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { addresses } from "../../Client.ts";
import { HitLink, relatedOf } from "../../Hits.ts";
import { CustomerLink, pageOf } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { MailHtml, MailTrouble } from "./MailParts.ts";

/** As its reader sees it with or without HTML, or as mail servers do. */
const Look = Schema.Literals(["html", "text", "source"]);

const isTemplate = Schema.is(TemplateName);

export const MailSheet = Html.component({
  name: "MailSheet",
  props: Schema.Struct({ mail: StaffMailView }),
  model: Schema.Struct({ look: Look }),
  message: UiSchema.TaggedEnum({ Opened: { look: Look } }),
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => ({ look: "html" as const }),
  update: { Opened: (_, { look }) => ({ look }) },
  view: (h, { look }) => {
    const { mail } = h.props;
    const { texts, visit, words } = h.reads;
    const { mails: own } = texts.logs;
    const { format } = words;
    const { about, account, customer, files, id, language, message, template } = mail;
    const to = (tag: StaffRoute["_tag"], href: string, name: string) =>
      visit.sees(tag) ? h.a.attr("href", href).children(name) : name;
    const templateLink =
      template !== null
        ? to("OwnTemplate", StaffRoute.OwnTemplate.href({ params: { id: template.id } }), template.name)
        : isTemplate(message)
          ? to("MailTemplate", StaffRoute.MailTemplate.href({ params: { message } }), texts.templates.title[message])
          : null;
    const looks = {
      html: () => MailHtml(h, own.content, mail.html),
      text: () =>
        h.pre
          .class("mail-text")
          .attrs({ ...scrolled(texts.setup.mails.looks.text), lang: language })
          .children(mail.body),
      source: () =>
        h.pre
          .class("mail-text")
          .attrs(scrolled(texts.setup.mails.looks.source))
          .children(Array.join([...mail.headers, "", mail.html], "\n")),
    };
    const event = (name: string, at: DateTime.Utc, said = "") => ({
      key: name,
      name,
      about: said,
      end: Recent(h, words, at),
    });
    const course = [
      ...(mail.returnedAt === null ? [] : [event(own.states.returned, mail.returnedAt, mail.returned ?? "")]),
      ...(mail.sentAt === null
        ? []
        : [event(own.states.sent, mail.sentAt, account === null ? "" : own.through(account.address))]),
      event(own.written, mail.createdAt),
    ];
    const related = Option.fromNullishOr(about).pipe(
      Option.flatMap((hit) =>
        Option.map(Option.fromNullishOr(relatedOf(hit)), (matter) => [texts.titles[pageOf(matter).tag], hit] as const),
      ),
    );
    return h.div.class("stack stack-l").children(
      MailTrouble(h, h.reads, mail),
      Figures(h, [
        [own.to, mail.recipient],
        [own.states.sent, mail.sentAt === null ? null : Moment(h, words, mail.sentAt)],
        [own.states.returned, mail.returnedAt === null ? null : Moment(h, words, mail.returnedAt)],
        [own.language, endonymOf(language)],
        [own.template, templateLink],
      ]),
      Beside(
        h,
        [
          Array.isReadonlyArrayNonEmpty(files) &&
            Part(
              h,
              { title: own.files },
              h.ul.class("files").children(
                ...Array.map(files, ({ name, size }) => {
                  const href = addressIn(visit.site, addresses.mailLog.fileOf({ params: { id, name } }));
                  return h.li.key(name).children(
                    // Those of a mail that is for one person alone are not made once more.
                    Array.isReadonlyArrayNonEmpty(mail.languages)
                      ? h.a.attrs({ href, rel: "external", download: name }).children(name)
                      : h.span(name),
                    h.span.class("faint small").children(format.fileSize(size)),
                  );
                }),
              ),
            ),
          (customer !== null || Option.isSome(related)) &&
            Part(
              h,
              { title: own.about },
              Facts(h, [
                [texts.titles.Customer, customer === null ? null : CustomerLink(h, words, visit, customer)],
                ...Option.toArray(Option.map(related, ([name, hit]) => [name, HitLink(h, words, hit)] as const)),
              ]),
            ),
          Part(h, { title: own.course }, Lines(h, own.course, course)),
        ],
        h.section
          .class("stack")
          .attr("aria-label", own.content)
          .children(
            Views(
              h,
              own.content,
              Array.map(Look.literals, (each) => ({
                label: texts.setup.mails.looks[each],
                isCurrent: each === look,
                onPress: { _tag: "Opened" as const, look: each },
              })),
            ),
            looks[look](),
          ),
      ),
    );
  },
});

/** Has a mail as a file, which mail programs open. */
export const MailDownload = <M>(
  h: Html.H<M>,
  { texts, visit }: { readonly texts: StaffTexts; readonly visit: { readonly site: Pick<SiteView, "url"> } },
  id: StaffMailView["id"],
) =>
  DownloadButton(h, visit.site, {
    label: texts.logs.mails.download,
    look: "side",
    path: addresses.mailLog.file({ params: { id } }),
  });
