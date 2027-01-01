/** The first step: the company as customers see it on invoices and pages, and the taxes that it charges. */
import { Array, Function, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { blankAddress, CountryField, PartFields } from "#components/Address";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { dialled } from "#components/Phone";
import { saying } from "#components/Saying";
import { Words } from "#components/Words";
import { CompanyForm, CompanySoFar } from "#domain/CompanyStart";
import { LookFile } from "#domain/Look";
import * as TaxId from "#domain/TaxId";
import { isInUnion } from "#domain/TaxRules";
import { taxIdField } from "#localization/TaxId";

import { commands, queries } from "../../Client.ts";
import { companyRefused } from "../../CompanyCountry.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { FindTaxId } from "../customers/FindTaxId.ts";
import { ColorField } from "../setup/LookFields.ts";
import { saying as sayingOf } from "../setup/SectionForm.ts";
import { LogoField } from "./LogoField.ts";

const group = "setup";
class GetCompanyStart extends UiHttpApi.QueryService<GetCompanyStart>()("staff/GetCompanyStart", {
  ...queries,
  group,
  endpoint: "companyStart",
}) {}
class ListPublishedRates extends UiHttpApi.QueryService<ListPublishedRates>()("staff/ListPublishedRates", {
  ...queries,
  group,
  endpoint: "publishedTaxRates",
}) {}
class SaveCompanyStart extends UiHttpApi.CommandService<SaveCompanyStart>()("staff/SaveCompanyStart", {
  ...commands,
  group,
  endpoint: "saveCompanyStart",
}) {}

const StartForm = Form.make("CompanyStartForm", {
  input: CompanyForm,
  command: SaveCompanyStart,
  args: (payload) => ({ payload }),
});
const filled = Form.filled(CompanySoFar);

const readLogo = Schema.decodeOption(Schema.NullOr(LookFile));

/** The tax number that is being typed, which an authority may know. */
const Said = Schema.Struct({ taxId: Schema.String, country: Schema.String });
const Saying = saying(Said);

/** What was chosen as the logo the last time, of which the form is told once it has been sent. */
const Logo = Schema.NullOr(Schema.Struct({ file: Schema.NullOr(LookFile) }));
const Arriving = saying(Logo);

const Message = UiSchema.TaggedEnum({ Did: {}, Said: { said: Said }, Chosen: { file: Schema.NullOr(LookFile) } });
const Did = UiSchema.TaggedEnum({ Did: {} });

export const CompanyStep = Html.component({
  name: "CompanyStep",
  model: Schema.Struct({ said: Said, logo: Logo }),
  message: Message,
  events: Did,
  reads: { words: Words, texts: Texts, visit: Visit },
  slots: ["title", "steps"],
  queries: {
    company: { query: GetCompanyStart, args: () => ({}) },
    rates: { query: ListPublishedRates, args: () => ({}) },
    /** Nobody is asked about a number before all of it is there. */
    registered: {
      query: FindTaxId,
      args: ({
        model: {
          said: { country, taxId },
        },
        reads: { visit },
      }) =>
        visit.sees("NewCustomer") && TaxId.isWhole(taxId, country)
          ? Option.getOrUndefined(Option.map(TaxId.read(taxId, country), ({ text }) => ({ params: { number: text } })))
          : undefined,
    },
  },
})
  .make({
    init: () => ({ said: { taxId: "", country: "" }, logo: null }),
    update: {
      Did: ($) => $.emit(Did.Did()),
      Said: ($, { said }) => ({ ...$.model, said }),
      Chosen: ($, { file }) => ({ ...$.model, logo: { file } }),
    },
    view: (h, { logo, said: { country: home, taxId } }) => {
      const { texts, visit, words } = h.reads;
      const {
        settings,
        setup: { taxRules: rules },
      } = texts;
      const own = texts.health.first.company;
      const said = sayingOf(texts);
      const rates = Option.getOrElse(AsyncResult.value(h.queries.rates), () => []);
      const usualIn = (country: string) =>
        Option.map(
          Array.findFirst(rates, (one) => one.country === country),
          ({ rate }) => rate,
        );
      const registered = pipe(
        AsyncResult.value(h.queries.registered),
        Option.flatMap(Option.fromNullOr),
        // The answer to the number before stays until there is another one.
        Option.filter(({ number }) => Option.exists(TaxId.read(taxId, home), ({ text }) => text === number)),
        Option.getOrNull,
      );
      return Loaded(h, words, h.queries.company, (company) => {
        const known = filled(company);
        return StartForm(h, {
          props: {
            subject: null,
            initial: {
              ...known,
              companyEmail: known.companyEmail ?? "",
              companyAddress: known.companyAddress ?? blankAddress(visit.reading.region),
            },
          },
          onEmit: { Sent: () => Message.Did() },
          view: (form) => {
            const fields = Fields.of(h, words, form, "pairs");
            const { cell } = fields;
            const { value } = form.whole;
            const address = cell("companyAddress");
            const at = address.value;
            const taxes = cell("taxes");
            const body = () =>
              fields.page(
                fields.head({
                  title: h.slots.title,
                  label: words.messages.common.save,
                  back: StaffRoute.FirstSteps.href(),
                }),
                h.div.class("stepwise").children(
                  h.slots.steps,
                  h.div.class("form-pairs stack stack-l").children(
                    fields.group(
                      "details",
                      { label: own.details },
                      fields.text(cell("companyName"), { ...said("companyName"), autocomplete: "organization" }),
                      fields.text(cell("companyEmail"), {
                        ...said("companyEmail"),
                        type: "email",
                        isDemanded: true,
                      }),
                      CountryField(h, words, fields, {
                        ...Form.at(address, "country"),
                        refused: companyRefused(words, at.country),
                        set: (country) => ({
                          // The areas of another country have other codes.
                          ...address.set({ ...at, country, area: "" }),
                          taxes:
                            taxes.value === null
                              ? null
                              : {
                                  ...taxes.value,
                                  rate: Option.getOrElse(usualIn(country), () => taxes.value?.rate ?? 0),
                                  elsewhere: isInUnion(country) ? (taxes.value.elsewhere ?? "ours") : null,
                                },
                        }),
                      }),
                      PartFields(h, words, fields, address, true),
                      fields.optionalText(cell("companyPhone"), {
                        ...said("companyPhone"),
                        ...dialled(words, value.companyPhone, at),
                      }),
                      fields.optionalText(cell("companyWebsite"), { ...said("companyWebsite"), type: "url" }),
                    ),
                    fields.group(
                      "tax",
                      { label: own.taxes },
                      fields.text(cell("companyTaxId"), {
                        ...taxIdField(at.country, said("companyTaxId")),
                        ...(registered === null
                          ? {}
                          : { unit: words.messages.document.taxIds.states[registered.state] }),
                      }),
                      taxes.value !== null &&
                        fields.rate(Form.at({ ...taxes, value: taxes.value }, "rate"), { label: own.rate }),
                      fields.checkbox(
                        {
                          path: "charged",
                          value: taxes.value !== null,
                          set: (isOn) =>
                            taxes.set(
                              isOn
                                ? {
                                    rate: Option.getOrElse(usualIn(at.country), () => 0),
                                    inclusive: false,
                                    elsewhere: isInUnion(at.country) ? "ours" : null,
                                  }
                                : null,
                            ),
                        },
                        { label: own.vat, isSwitch: true },
                      ),
                      taxes.value !== null &&
                        fields.checkbox(Form.at({ ...taxes, value: taxes.value }, "inclusive"), {
                          label: settings.setting.taxInclusive.label,
                          isSwitch: true,
                        }),
                      taxes.value !== null &&
                        isInUnion(at.country) &&
                        fields.radios(Form.at({ ...taxes, value: taxes.value }, "elsewhere"), {
                          label: rules.unionSales,
                          options: [
                            { value: "theirs", label: rules.ofDestination },
                            { value: "ours", label: own.ours },
                            { value: "none", label: rules.unsold },
                          ],
                        }),
                    ),
                    fields.group(
                      "look",
                      { label: own.logo },
                      LogoField(h, {
                        props: {
                          file: Option.getOrNull(Option.flatMapNullishOr(readLogo(value.logo), Function.identity)),
                        },
                        onEmit: { Chosen: ({ file }) => Message.Chosen({ file }) },
                      }),
                      form.control(h, "logo", (within, tell) =>
                        Arriving(within, {
                          props: { said: logo },
                          onEmit: { Said: ({ said: arrived }) => tell(cell("logo").set(arrived?.file ?? null)) },
                          view: () => within.span.attr("hidden", ""),
                        }),
                      ),
                      ColorField(h, form, fields, cell("brandColor"), said("brandColor")),
                    ),
                  ),
                ),
              );
            return Saying(h, {
              props: { said: { taxId: value.companyTaxId, country: value.companyAddress.country } },
              onEmit: { Said: ({ said: now }) => Message.Said({ said: now }) },
              view: body,
            });
          },
        });
      });
    },
  })
  .pipe(Component.provide([GetCompanyStart.layer, ListPublishedRates.layer, SaveCompanyStart.layer, FindTaxId.layer]));
