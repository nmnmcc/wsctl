/** What the pages for follow-ups share. */
import { Array, Option, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { Reach } from "#domain/Campaigns";
import { anyService, type Choices } from "#domain/Conditions";
import { FollowUpInput, Moment, Outlook, topics } from "#domain/FollowUps";
import { FollowUpId } from "#domain/Ids";
import { needsConsent } from "#domain/Message";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { CustomerInputs, Fit, ServiceInputs } from "./Conditions.ts";
import { FollowUpOutlook } from "./FollowUpOutlook.ts";
import { FromTemplate } from "./FromTemplate.ts";
import { KindInput } from "./Kinds.ts";
import { SenderInput } from "./Senders.ts";
import { SubstituteInput, Writing, type Writes } from "./Writing.ts";

const group = "followUps";

export class GetFollowUp extends UiHttpApi.QueryService<GetFollowUp>()("staff/GetFollowUp", {
  ...queries,
  group,
  endpoint: "get",
}) {}
export class AddFollowUp extends UiHttpApi.CommandService<AddFollowUp>()("staff/AddFollowUp", {
  ...commands,
  group,
  endpoint: "add",
}) {}
export class ChangeFollowUp extends UiHttpApi.CommandService<ChangeFollowUp>()("staff/EditFollowUp", {
  ...commands,
  group,
  endpoint: "edit",
}) {}

export const AddForm = Form.make("AddForm", {
  input: FollowUpInput,
  command: AddFollowUp,
  args: (payload) => ({ payload }),
});
export const EditForm = Form.about("EditForm", FollowUpId, {
  input: FollowUpInput,
  command: ChangeFollowUp,
  args: (payload, id) => ({ params: { id }, payload }),
});

export const filled = Form.filled(FollowUpInput);

type Typed = typeof Moment.Encoded;
type Kind = Typed["_tag"];

/** The same number of days at another moment, and the services that were named if it has some. */
const movedTo = (moment: Typed, kind: Kind): Typed => {
  const of = "of" in moment ? moment.of : anyService;
  const { days } = moment;
  return kind === "Registered" || kind === "CartLeft" ? { _tag: kind, days } : { _tag: kind, days, of };
};

const readReach = Schema.decodeOption(Reach);
const readOutlook = Schema.decodeOption(Outlook);

export const FollowUpInputs = <M, Whole extends typeof FollowUpInput.Encoded>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Whole>,
  choices: Choices,
  writing: Writes<M>,
  /** The one that is changed, unless it is new. */
  id: FollowUpId | null,
) => {
  const { campaigns } = texts;
  const own = campaigns.followUps;
  const fields = Fields.of(h, words, form);
  const conditions = fields.cell("conditions");
  const moment = Form.at(conditions, "moment");
  const customersMeant = Form.at(conditions, "customers");
  const category = fields.cell("kind");
  const { value } = moment;
  return fields.form(
    h.div
      .class("columns columns-s")
      .children(fields.text(fields.cell("name"), { label: campaigns.name }), KindInput(texts, fields, category)),
    fields.checkbox(fields.cell("enabled"), { label: own.enabled }),
    h.div.class("stack").children(
      h.div.class("row").children(
        fields.select(
          {
            path: `${moment.path}._tag`,
            value: value._tag,
            // A cart is reminded of only with consent.
            set: (kind) => ({
              ...moment.set(movedTo(value, kind)),
              ...(kind === "CartLeft" && !needsConsent(category.value) ? { kind: "offer" } : {}),
            }),
          },
          {
            label: own.moment,
            options: Array.map(Struct.keys(Moment.cases), (kind) => ({ value: kind, label: own.moments[kind] })),
          },
        ),
        fields.integer(
          { path: `${moment.path}.days`, value: value.days, set: (days) => moment.set({ ...value, days }) },
          { label: own.days },
        ),
      ),
      "of" in value &&
        fields.group(
          `${moment.path}.of`,
          { label: own.of },
          ...ServiceInputs(
            h,
            words,
            texts,
            fields,
            { path: `${moment.path}.of`, value: value.of, set: (of) => moment.set({ ...value, of }) },
            choices,
          ),
        ),
    ),
    CustomerInputs(h, words, texts, fields, customersMeant, choices),
    Option.match(readReach({ conditions: customersMeant.value, kind: category.value }), {
      onNone: () => null,
      onSome: (reach) => Fit(h, { props: reach }),
    }),
    Option.match(readOutlook({ conditions: conditions.value, kind: category.value, id }), {
      onNone: () => null,
      onSome: (outlook) => FollowUpOutlook(h, { props: outlook }),
    }),
    h.h2(campaigns.mail),
    SenderInput(h, texts, fields, fields.cell("sender")),
    FromTemplate(h, texts, fields, fields.cell("draft"), topics[value._tag]),
    Writing(h, texts, words, form, fields, fields.cell("draft"), { ...writing, purpose: topics[value._tag] }),
    SubstituteInput(texts, fields, fields.cell("substitute"), fields.cell("draft")),
    fields.save(),
  );
};
