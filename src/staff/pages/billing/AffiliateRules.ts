/** What holds for all affiliates. Without a programme, this is how one begins. */
import { Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import type { Currency } from "#domain/Money";

import { choiceOf, CommissionFields, earnedIn } from "../../CommissionFields.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ChargeFields } from "../setup/ChargeFields.ts";
import { GetSettingsDraft } from "../setup/Parts.ts";
import {
  BeginForm,
  DraftSettings,
  filled,
  SaveSettings,
  saying,
  SectionForm,
  type Values,
} from "../setup/SectionForm.ts";

const subject = { section: "affiliates" } as const;

export const AffiliateRules = Html.component({
  name: "AffiliateRules",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    draft: { query: GetSettingsDraft, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { billing, setup } = texts;
      const { affiliate: own } = billing;
      const { groups, units } = setup.settings;
      const { count } = words.format;
      const { commissionFor } = words.messages.vocabulary;
      const said = saying(texts);

      const inputs = (fields: Fields.Fields<never, Values>, currency: Currency) => {
        const { cell } = fields;
        const renews = cell("commissionRenews");
        const ofDomains = cell("domainCommission");
        const days = (rule: "affiliatesRememberedFor" | "commissionMaturesAfter") =>
          fields.integer(cell(rule), { ...said(rule), unit: units.days(count(cell(rule).value)) });
        return [
          fields.group(
            "commission",
            said("commission"),
            ChargeFields(h, texts, fields, cell("commission"), currency),
            fields.select(
              {
                path: renews.path,
                value: renews.value ? "every" : "first",
                set: (which) => renews.set(which === "every"),
              },
              {
                label: own.earnedBy,
                options: [
                  { value: "first", label: commissionFor.first },
                  { value: "every", label: commissionFor.every },
                ],
              },
            ),
            fields.checkbox(cell("commissionAddons"), said("commissionAddons")),
          ),
          fields.group(
            "domainCommission",
            said("domainCommission"),
            ...CommissionFields(
              fields,
              texts,
              currency,
              {
                path: ofDomains.path,
                value: earnedIn(ofDomains.value),
                set: (earned) => ofDomains.set(choiceOf(earned)),
              },
              { canBeNothing: true, usual: own.asProducts },
            ),
          ),
          fields.group(
            "payout",
            { label: groups.payout },
            days("commissionMaturesAfter"),
            fields.amount(cell("minimumPayout"), currency, said("minimumPayout")),
            fields.checkbox(cell("commissionToBank"), said("commissionToBank")),
            fields.checkbox(cell("affiliatesBilled"), said("affiliatesBilled")),
          ),
          fields.group(
            "joining",
            { label: groups.joining },
            fields.amount(cell("affiliatesGift"), currency, said("affiliatesGift")),
            days("affiliatesRememberedFor"),
            fields.checkbox(cell("affiliatesJoin"), said("affiliatesJoin")),
            fields.checkbox(cell("affiliatesTold"), said("affiliatesTold")),
          ),
        ] as const;
      };

      return h.div.children(
        Loaded(h, words, h.queries.draft, ({ now: settings, rules }) => {
          // The first one is the default one, in which the operator thinks.
          const [currency] = visit.site.currencies;
          if (currency === undefined) return h.div;
          return settings.affiliates
            ? SectionForm(h, {
                key: "on",
                props: {
                  subject,
                  initial: filled({ ...settings, ...rules }),
                  success: setup.versions.waits,
                  successOtherwise: setup.versions.holds,
                },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.sheet(
                    fields.checkbox(fields.cell("affiliates"), said("affiliates")),
                    ...inputs(fields, currency),
                    fields.save("main", setup.versions.atOnce),
                  );
                },
              })
            : BeginForm(h, {
                key: "off",
                props: { subject, initial: filled({ ...settings, ...rules, affiliates: true }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.sheet(...inputs(fields, currency), fields.submit(billing.affiliates.begin, "main"));
                },
              });
        }),
      );
    },
  })
  .pipe(Component.provide([GetSettingsDraft.layer, DraftSettings.layer, SaveSettings.layer]));
