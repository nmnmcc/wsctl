/** A mail to one customer: one text, in the language that they read, which can be taken back for a moment. */
import { Array, Equal, Option, Schema, SchemaTransformation, Struct } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { languageOptions } from "#components/Profile";
import { Words } from "#components/Words";
import { Addressee } from "#domain/Job";
import { Language } from "#domain/Language";
import { Audience, type Belongings, Destination, Mailing } from "#domain/Mailings";
import { Chosen, Draft, Sender, usualSender } from "#domain/Message";
import { find } from "#domain/Translated";

import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { blankDraft, Drafting } from "../setup/Drafts.ts";
import { GetBelongings, keyOf, peopleIn } from "./Belongings.ts";
import { LatestMails } from "./LatestMails.ts";
import { begun, Keep, SendMailing, TemplateInput, Went } from "./MailingParts.ts";
import { SenderInput } from "./Senders.ts";

const { to, files } = Audience.cases.Customer.fields;

const Letter = Schema.Struct({
  /** The form can hold nobody, and is not sent like that. */
  to: Schema.Array(Addressee).pipe(
    Schema.decodeTo(Schema.toType(to.schema), SchemaTransformation.passthroughSupertype()),
  ),
  language: Language,
  draft: Draft,
  templateId: Mailing.fields.templateId,
  sender: Sender,
  /** Files of the account that go along. */
  along: files.schema,
  ...begun,
});
type Typed = typeof Letter.Encoded;
type Someone = (typeof Addressee)["Encoded"];

const LetterForm = Form.about("LetterForm", Chosen, {
  input: Letter,
  command: SendMailing,
  args: ({ along, draft, enclosures, language, sender, templateId, to: people }, about) => ({
    mailing: {
      audience: { ...about, to: people, files: along },
      draft: { [language]: draft },
      templateId,
      sender,
      kind: "notice" as const,
    },
    files: enclosures.files,
  }),
});

/** The language in which the first of some people reads. */
const languageOf = ({ people }: Belongings, chosen: ReadonlyArray<Someone>, otherwise: Language): Language => {
  const [first] = chosen;
  return Option.getOrElse(
    Option.map(
      Array.findFirst(people, ({ addressee }) => first !== undefined && keyOf(addressee) === keyOf(first)),
      ({ language }) => language,
    ),
    () => otherwise,
  );
};

/** Those who get it unless staff choose others: all who get such mails and may know of it. */
const usualOf = ({ people }: Belongings): ReadonlyArray<Someone> =>
  Array.flatMap(people, ({ addressee, isUsual, mayKnow }) => (isUsual && mayKnow ? [addressee] : []));

export const WriteToOne = Html.component({
  name: "WriteToOne",
  props: Schema.Struct({ about: Chosen }),
  /** What stands above it is the head of the form, with what sends it. */
  slots: ["title"],
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Sent: Went }),
  events: UiSchema.TaggedEnum({ Sent: Went }),
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { found: { query: GetBelongings, args: ({ props: { about } }) => ({ payload: about }) } },
}).make({
  init: () => null,
  update: ($, sent) => $.emit(sent),
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const { mailing: own } = texts.customers;
    const { about } = h.props;
    return LoadedPage(h, words, h.queries.found, (found) => {
      const usual = usualOf(found);
      const initial: Typed = {
        to: usual,
        language: languageOf(found, usual, words.house),
        draft: blankDraft,
        templateId: null,
        sender: usualSender,
        along: [],
        begun: null,
        enclosures: { files: [], limits: visit.site.files.messages },
      };
      return LetterForm(h, {
        props: { success: null, subject: about, initial },
        onEmit: { Sent: ({ result }) => ({ _tag: "Sent", mailed: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { value: values } = form.whole;
          const chosen = Array.map(values.to, keyOf);
          const people = fields.checks(
            {
              path: "to",
              value: chosen,
              set: (keys) => {
                const next = Array.filter(Array.map(found.people, Struct.get("addressee")), (one) =>
                  Array.contains(keys, keyOf(one)),
                );
                return {
                  ...values,
                  to: next,
                  // What is written already is in the language that it is in.
                  language: Equal.equals(values.draft, blankDraft)
                    ? languageOf(found, next, values.language)
                    : values.language,
                };
              },
            },
            {
              label: own.audience,
              isDemanded: true,
              options: Array.zipWith(peopleIn(texts, found.people), found.people, (choice, { mayKnow }) =>
                mayKnow ? choice : { ...choice, about: own.outsider },
              ),
            },
          );
          const template = TemplateInput(h, texts, words, fields, {
            topic: about._tag,
            value: values,
            write: (picked) => {
              const ready = find(picked?.drafts ?? {}, [values.language, words.house]);
              return {
                ...values,
                templateId: picked?.templateId ?? null,
                begun: picked?.begun ?? null,
                sender: picked?.sender ?? values.sender,
                language: ready?.language ?? values.language,
                draft: ready?.text ?? values.draft,
              };
            },
          });
          const [reader] = values.to;
          const owner = Array.findFirst(found.people, ({ addressee }) => addressee._tag === "Owner");
          return fields.page(
            fields.head({
              title: h.slots.title,
              about: CustomerLink(h, words, visit, {
                id: found.customerId,
                name: Option.getOrElse(Option.flatMapNullishOr(owner, Struct.get("name")), () => ""),
              }),
              label: own.send,
              back: StaffRoute.Customer.href({ params: { id: found.customerId } }),
            }),
            Drafting(
              h,
              texts,
              words,
              fields,
              fields.cell("draft"),
              {
                language: values.language,
                purpose: about._tag,
                destination:
                  reader === undefined
                    ? null
                    : Option.getOrNull(Schema.decodeOption(Destination)({ about, to: reader })),
              },
              ({ preview, text }) =>
                h.div.class("beside mail-beside").children(
                  h.div.class("stack stack-l").children(
                    h.section.class("card stack").children(people),
                    h.section.class("card stack").children(
                      h.div.class("columns columns-s").children(
                        template,
                        fields.select(fields.cell("language"), {
                          label: words.messages.common.language,
                          options: languageOptions(words.languages, [
                            ...Array.map(found.people, ({ language }) => language),
                            values.language,
                          ]),
                        }),
                      ),
                      SenderInput(h, texts, fields, fields.cell("sender")),
                      text,
                      Keep(h, texts, {
                        name: values.draft.subject,
                        topic: about._tag,
                        drafts: { [values.language]: values.draft },
                      }),
                    ),
                    h.section.class("card stack").children(
                      Array.isReadonlyArrayNonEmpty(found.files) &&
                        fields.checks(fields.cell("along"), {
                          label: own.along,
                          options: Array.map(found.files, ({ id, name, title }) => ({
                            value: id,
                            label: title === name ? name : `${title} · ${name}`,
                          })),
                        }),
                      fields.files(fields.cell("enclosures"), { label: own.added }),
                    ),
                  ),
                  h.div
                    .class("stack stack-l")
                    .children(
                      h.div.class("card").children(preview),
                      h.section.class("card").children(LatestMails(h, { props: { customerId: found.customerId } })),
                    ),
                ),
            ),
          );
        },
      });
    });
  },
});
