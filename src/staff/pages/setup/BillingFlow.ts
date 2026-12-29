/** What happens around the day on which a renewal is due, as long as nobody pays: every step with its day. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { noNumber } from "#domain/Problem";
import { Renewed, type SettingsForm } from "#domain/Settings";
import type { TemplateName } from "#domain/Templates";
import type { Term } from "#domain/Terms";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { blankCharge, ChargeFields } from "./ChargeFields.ts";
import { type DayStep, DaySteps, stepFields } from "./DaySteps.ts";
import { FlowTimeline, nameOfRenewed } from "./FlowTimeline.ts";
import { MovedSuspensions } from "./MovedSuspensions.ts";
import { GetSettingsDraft } from "./Parts.ts";
import {
  DraftSettings,
  filled,
  misfitIn,
  read,
  SaveSettings,
  saying,
  SectionForm,
  type Values,
} from "./SectionForm.ts";
import { SectionHead } from "./SectionHead.ts";

class GetTerms extends UiHttpApi.QueryService<GetTerms>()("staff/GetCustomerTerms", {
  ...queries,
  group: "customers",
  endpoint: "terms",
}) {}

/** What is agreed with some customers so that a step is not done for them. */
const sparing = {
  cancelInvoicesAfter: null,
  remindDaysBefore: null,
  suspendAfter: "overdueExempt",
  terminateAfter: "overdueExempt",
} as const;

export const BillingFlow = Html.component({
  name: "BillingFlow",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    draft: { query: GetSettingsDraft, args: () => ({}) },
    terms: { query: GetTerms, args: ({ reads: { visit } }) => (visit.sees("Customers") ? {} : undefined) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { settings: labels, setup, titles } = texts;
      const own = setup.settings.flow;
      const { count, days: daysOf } = words.format;
      const changes = Option.match(AsyncResult.value(h.queries.draft), {
        onNone: () => [],
        onSome: (draft) => draft.changes,
      });
      const said = saying(texts);
      const spared = AsyncResult.value(h.queries.terms);
      /** The way to those with whom it is agreed that a step is not done, if there are any. */
      const exceptFor = (term: Term | null) =>
        term === null
          ? null
          : Option.match(
              Option.filter(Option.map(spared, Struct.get(term)), (some) => some > 0),
              {
                onNone: () => null,
                onSome: (some) =>
                  h.a
                    .attr("href", StaffRoute.Customers.href({ search: { status: "open", term } }))
                    .children(own.except(count(some))),
              },
            );

      /** All steps, placed as they were when the page was opened, so that none moves while its day is typed. */
      const stepsOf = (
        fields: Fields.Fields<never, Values>,
        published: SettingsForm,
        known: Values,
        misfit: ReturnType<typeof misfitIn>,
      ) => {
        const { cell } = fields;
        const before = filled(published);
        const { dayField, once } = stepFields(h, words, texts, fields, {
          currencies: visit.site.currencies,
          published,
        });

        /** A step on a day that is null as long as it is not done. */
        const possibly = (
          rule: "cancelInvoicesAfter" | "remindDaysBefore" | "suspendAfter" | "terminateAfter",
          start: number,
          side: "after" | "before",
          mail: TemplateName | null,
        ) => {
          const { path, set, value } = cell(rule);
          const { hint: about, label } = said(rule);
          return {
            key: rule,
            name: label,
            about,
            except: exceptFor(sparing[rule]),
            mail,
            place: (side === "before" ? -1 : 1) * (known[rule] ?? start),
            day: value === null ? null : dayField({ path, set, value }, side, label, misfit(rule)),
            before: once(rule),
            isOn: fields.rowSwitch(cell(rule), { label, start }),
          };
        };

        const invoiced = Array.map(Renewed.literals, (what) => {
          const day = Form.at(cell("invoiceDaysBefore"), what);
          const { label } = said("invoiceDaysBefore");
          const about = nameOfRenewed(texts, what);
          return {
            key: `invoice ${what}`,
            name: label,
            about,
            mail: "InvoiceCreated" as const,
            place: -known.invoiceDaysBefore[what],
            day: dayField(day, "before", words.messages.common.about(label, about)),
            before:
              day.value === before.invoiceDaysBefore[what]
                ? null
                : h.div
                    .class("row")
                    .children(
                      daysOf(before.invoiceDaysBefore[what]),
                      fields.undo(words.messages.common.about(label, about), day.set(before.invoiceDaysBefore[what])),
                    ),
            isOn: null,
          };
        });
        const again = cell("chargeAgain");
        const { every } = known.chargeAgain ?? { every: 3 };
        const fee = cell("lateFee");
        const notices = cell("overdueNoticeDays");
        const announced = cell("deletionNoticeBefore");
        // It counts from the deletion, so that it comes before that whenever that is.
        const deletionNotice: ReadonlyArray<DayStep> =
          cell("terminateAfter").value === null
            ? []
            : [
                {
                  key: "deletionNoticeBefore",
                  name: said("deletionNoticeBefore").label,
                  about: own.fromDeletion,
                  except: exceptFor(sparing.terminateAfter),
                  mail: "DeletionAhead",
                  place: (known.terminateAfter ?? 30) - (known.deletionNoticeBefore ?? 7),
                  day:
                    announced.value === null
                      ? null
                      : h.div.class("cell-field").children(
                          fields.integer(
                            { ...announced, value: announced.value },
                            {
                              label: said("deletionNoticeBefore").label,
                              unit: own.daysBefore(count(announced.value)),
                            },
                          ),
                        ),
                  before: once("deletionNoticeBefore"),
                  isOn: fields.rowSwitch(announced, { label: said("deletionNoticeBefore").label, start: 7 }),
                },
              ];
        const steps: ReadonlyArray<DayStep> = [
          ...invoiced,
          possibly("remindDaysBefore", 7, "before", "InvoiceReminder"),
          {
            key: "charge",
            name: said("chargeDaysBefore").label,
            except: exceptFor("chargeExempt"),
            mail: "PaymentFailed" as const,
            place: -known.chargeDaysBefore,
            day: dayField(cell("chargeDaysBefore"), "before", said("chargeDaysBefore").label),
            before: once("chargeDaysBefore"),
            isOn: null,
          },
          {
            key: "again",
            name: said("chargeAgain").label,
            except: exceptFor("chargeExempt"),
            mail: "PaymentFailed" as const,
            place: every - known.chargeDaysBefore,
            day:
              again.value === null
                ? null
                : h.div.class("cell-fields").children(
                    fields.integer(Form.at({ ...again, value: again.value }, "every"), {
                      label: setup.settings.againEvery,
                      unit: setup.settings.units.days(count(again.value.every)),
                    }),
                    fields.integer(Form.at({ ...again, value: again.value }, "times"), {
                      label: setup.settings.againTimes,
                      unit: setup.settings.units.times(count(again.value.times)),
                    }),
                  ),
            before: once("chargeAgain"),
            isOn: fields.rowSwitch(again, { label: said("chargeAgain").label, start: { every: 3, times: 3 } }),
          },
          ...Array.map(Form.entriesOf(notices), (day, index) => ({
            key: `notice ${index}`,
            name: words.messages.vocabulary.pursuitStep.notice,
            except: exceptFor("noticeExempt"),
            mail: "InvoiceOverdue" as const,
            // One that was just added stands last.
            place: known.overdueNoticeDays[index] ?? Number.POSITIVE_INFINITY,
            day: dayField(day, "after", words.messages.vocabulary.pursuitStep.notice),
            before: null,
            isOn: fields.changesBeside(
              "delete",
              own.removeNotice,
              fields.numberOf(index),
              Form.removed(notices, index),
            ),
          })),
          {
            key: "fee",
            name: said("lateFee").label,
            except: exceptFor("lateFeeExempt"),
            mail: null,
            place: known.lateFee?.after ?? 10,
            day:
              fee.value === null
                ? null
                : dayField(Form.at({ ...fee, value: fee.value }, "after"), "after", said("lateFee").label),
            before: once("lateFee"),
            isOn: fields.rowSwitch(fee, {
              label: said("lateFee").label,
              start: { after: noNumber, fee: blankCharge.Share, minimum: null },
            }),
          },
          possibly("suspendAfter", 3, "after", "ServiceSuspended"),
          ...deletionNotice,
          possibly("terminateAfter", 30, "after", "ServiceEnded"),
          possibly("cancelInvoicesAfter", 90, "after", null),
        ];
        return steps;
      };

      return Page(h, {
        props: { title: labels.section.flow },
        view: (page) =>
          h.section.class("stack stack-l").children(
            SectionHead(h, words, texts, {
              title: page.title(h.h1),
              section: "flow",
              changes,
              more: [
                LinkButton(h, {
                  label: titles.FlowSimulation,
                  href: StaffRoute.FlowSimulation.href(),
                  icon: "play",
                }),
              ],
            }),
            Loaded(h, words, h.queries.draft, ({ now: settings, rules }) => {
              const wanted = { ...settings, ...rules };
              const known = filled(wanted);
              return h.div.class("stack stack-l").children(
                // The first one is the default one, in which the operator thinks.
                Option.match(Array.head(visit.site.currencies), {
                  onNone: () => null,
                  onSome: (currency) =>
                    SectionForm(h, {
                      props: {
                        subject: { section: "flow" },
                        initial: known,
                        success: texts.setup.versions.waits,
                        successOtherwise: texts.setup.versions.holds,
                      },
                      view: (form) => {
                        const fields = Fields.of(h, words, form, "rows");
                        const { cell } = fields;
                        const fee = cell("lateFee");
                        return h.div.class("stack stack-l").children(
                          FlowTimeline(h, words, texts, {
                            now: settings,
                            // As long as something is no value, it stands there as it was.
                            next: Option.getOrElse(read(form.whole.value), () => wanted),
                          }),
                          fields.sheet(
                            h.section
                              .class("card stack")
                              .children(
                                h.div
                                  .class("row-apart")
                                  .children(
                                    h.h2(own.steps),
                                    fields.changes(own.addNotice, Form.added(cell("overdueNoticeDays"), noNumber)),
                                  ),
                                DaySteps(
                                  h,
                                  words,
                                  texts,
                                  own.from,
                                  stepsOf(fields, settings, known, misfitIn(words, form.whole.value)),
                                ),
                              ),
                            fields.group(
                              "rules",
                              { label: own.rules },
                              fields.checkbox(cell("unsuspendWhenPaid"), said("unsuspendWhenPaid")),
                              fields.checkbox(cell("sparesUnreached"), said("sparesUnreached")),
                              fields.integer(cell("paymentWaitDays"), {
                                ...said("paymentWaitDays"),
                                unit: setup.settings.units.days(count(cell("paymentWaitDays").value)),
                              }),
                              fee.value !== null &&
                                ChargeFields(h, texts, fields, Form.at({ ...fee, value: fee.value }, "fee"), currency),
                              // A share of a small invoice may be less than what it costs to ask for it.
                              fee.value?.fee._tag === "Share" &&
                                fields.optionalAmount(Form.at({ ...fee, value: fee.value }, "minimum"), currency, {
                                  label: setup.settings.lateFeeMinimum,
                                  hint: setup.settings.lateFeeMinimumHint,
                                }),
                            ),
                            fields.save("main", texts.setup.versions.atOnce),
                          ),
                        );
                      },
                    }),
                }),
                visit.may("billing") && MovedSuspensions(h, { props: { version: null } }),
              );
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetSettingsDraft.layer, GetTerms.layer, DraftSettings.layer, SaveSettings.layer]));
