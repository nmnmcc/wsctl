/** What is filled in for a new account, whether or not its owner has signed in here before. */
import { Array, Function, Option, Schema, Struct } from "effect";
import { Command, Component, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { blankAddress, CountryField, PartFields, wholly } from "#components/Address";
import { QuestionFields } from "#components/CustomFields";
import type { Fields } from "#components/Fields";
import { at, type Cell, inLines, inNotation, orNone } from "#components/Form";
import { Icon } from "#components/Icon";
import { dialled } from "#components/Phone";
import { currencyChoices, ReadingField } from "#components/Profile";
import { Choose } from "#components/Rereading";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import { AccountOpening, located } from "#domain/Accounts";
import { givenTo } from "#domain/CustomFields";
import { withAnswers, withQuestions } from "#domain/Questions";
import type { CustomerVisit, SiteView } from "#domain/Site";
import * as TaxId from "#domain/TaxId";
import type { TaxIdState } from "#domain/TaxId";
import { CountryCode, Line } from "#domain/Text";
import type { ProfileField } from "#domain/Vocabulary";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { taxIdField } from "#localization/TaxId";

import { Visit } from "../../Visit.ts";

/** What a form asks for an account. Only whoever says that it is for a company is asked for its name. */
export const OpeningInput = located(
  Schema.Struct({ ...withQuestions(AccountOpening.to.fields).fields, company: Schema.NullOr(Line) }),
);
export type OpeningWritten = typeof OpeningInput.Encoded;

/** What such a form sends. */
export const openingOf = (values: typeof OpeningInput.Type) => ({
  ...withAnswers(values),
  company: values.company ?? "",
});

/** A field that may be left out, as the text that stands in it. */
const textOf = <Whole>(cell: Cell<string | undefined, Whole>): Cell<string, Whole> => ({
  ...cell,
  value: cell.value ?? "",
});

/**
 * What a browser keeps of it until it is sent. What the operator asks besides may be a secret, so nothing of that is among
 * it.
 */
export const writtenIn = <Whole>(account: Cell<OpeningWritten, Whole>): ReadonlyArray<Cell<string, Whole>> => {
  const { address, company } = account.value;
  const place = at(account, "address");
  return [
    at(account, "name"),
    textOf(at(account, "reading")),
    // Whoever says that it is for a company may not have said for which one yet.
    {
      path: `${account.path}.buyer`,
      value: company === null ? "person" : "company",
      set: (buyer) => account.set({ ...account.value, company: buyer === "person" ? null : (company ?? "") }),
    },
    {
      ...at(account, "company"),
      value: company ?? "",
      set: (name) => account.set({ ...account.value, company: name }),
    },
    at(account, "taxId"),
    inNotation(at(account, "phone"), orNone),
    inNotation(at(account, "marketing"), {
      show: Function.identity<string>,
      read: (text) => (text === "none" ? "none" : "all"),
    }),
    at(place, "country"),
    at(place, "area"),
    ...(address.lines === undefined
      ? []
      : [
          ...Array.map(["postcode", "sortingCode", "locality", "district"] as const, (part) => at(wholly(place), part)),
          inNotation(at(wholly(place), "lines"), inLines),
        ]),
  ];
};

/** Whether the operator has to know something of every customer. */
export const demands = ({ requiredFields }: SiteView, field: ProfileField): boolean =>
  Array.contains(requiredFields, field);

/** The same visit for an account of which more has to be known than the operator asks of everyone. */
export const demanding = (visit: CustomerVisit, fields: ReadonlyArray<ProfileField>): CustomerVisit => ({
  ...visit,
  site: { ...visit.site, requiredFields: Array.union(visit.site.requiredFields, fields) },
});

/** What such a form begins with, with what the address of the page gives. */
export const beginningOf = (visit: CustomerVisit, name: string, given: ReadonlyArray<string> = []): OpeningWritten => {
  const { reading, site } = visit;
  const { country } = reading;
  return {
    name,
    reading: "",
    company: demands(site, "company") ? "" : null,
    // No country is proposed that they have not chosen, as people may not notice that it is wrong.
    address: demands(site, "address") ? blankAddress(country) : { country: country ?? "", area: "" },
    phone: null,
    taxId: "",
    language: reading.language,
    timeZone: null,
    // Only what somebody ticks themselves is consent.
    marketing: "none",
    currency: reading.currency ?? "",
    questions: givenTo(site.signUpFields, given),
  };
};

const readCountry = Schema.decodeOption(CountryCode);

/**
 * Has the country that somebody new gives in a form hold for all pages, as the one does that they choose in the store. So
 * nothing costs one thing here and another thing there.
 */
const Settling = Html.component({
  name: "Settling",
  props: Schema.Struct({ country: Schema.String }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Settled: { country: CountryCode } }),
  reads: { visit: Visit },
})
  .make({
    init: () => null,
    onPropsChange: ({ country }, previous) =>
      country === previous.country
        ? undefined
        : Option.getOrUndefined(
            Option.map(readCountry(country), (settled) => ({ _tag: "Settled" as const, country: settled })),
          ),
    update: {
      Settled: ($, { country }) => {
        const { reading, session } = $.reads.visit;
        return session !== null || country === reading.country
          ? $.model
          : $.run(Choose.make({ choice: "country", value: country }).pipe(Command.asNoop));
      },
    },
    view: (h) => h.div.attr("hidden", ""),
  })
  .pipe(Component.provide(Choose.layer));

/** Where whoever has the account is. */
export const PlaceFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  { entrance: { register } }: CustomerTexts,
  { site }: CustomerVisit,
  fields: Fields<M, Whole>,
  account: Cell<OpeningWritten, Whole>,
  /** Whether it is settled already with what one pays, as it is by the prices of an order. */
  isPriced = false,
) => {
  const { address, currency } = account.value;
  const isAmongSeveral = site.currencies.length > 1;
  const choosesCurrency = !isPriced && isAmongSeveral;
  const isOffered = (code: string) => Array.some(site.currencies, (offered) => offered.code === code);
  return h.div.class("stack").children(
    h.div.class("columns").children(
      CountryField(h, words, fields, {
        path: `${account.path}.address.country`,
        value: address.country,
        // Another country can mean another currency, and the prices are then somewhere else on the page.
        hint: isPriced && isAmongSeveral && currency !== "" ? register.pricesIn(currency) : undefined,
        set: (country, local = "") =>
          account.set({
            ...account.value,
            // The areas of another country have other codes.
            address: { ...address, country, area: "" },
            currency: choosesCurrency && isOffered(local) ? local : currency,
          }),
      }),
      choosesCurrency &&
        fields.select(at(account, "currency"), {
          label: register.currency,
          hint: register.currencyHint,
          options: currencyChoices(words, site.currencies),
        }),
    ),
    demands(site, "address") && PartFields(h, words, fields, wholly(at(account, "address")), true),
    Settling(h, { props: { country: address.country } }),
  );
};

/** Who has the account, with where they are unless that is asked elsewhere. */
export const PersonFields = <M, Whole extends object, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  { account: { profile } }: CustomerTexts,
  { site }: CustomerVisit,
  fields: Fields<M, Whole>,
  account: Cell<OpeningWritten, Whole>,
  place: C,
) => {
  const { address, phone } = account.value;
  return h.div.class("stack").children(
    fields.text(at(account, "name"), { label: profile.name, autocomplete: "name" }),
    ReadingField(fields, at(account, "reading"), address, profile.nameReading),
    place,
    demands(site, "phone") &&
      fields.optionalText(at(account, "phone"), {
        label: profile.phone,
        ...dialled(words, phone, address),
        autocomplete: "tel",
        isDemanded: true,
      }),
    ...QuestionFields(h, words, fields, at(account, "questions"), site.signUpFields),
  );
};

/** What the company is called that the account is for, or that it is for none. */
export const companyIn = <Whole extends object>(
  { site }: CustomerVisit,
  account: Cell<OpeningWritten, Whole>,
): Cell<string | null, Whole> => ({
  path: `${account.path}.company`,
  value: account.value.company,
  set: (company) =>
    account.set({
      ...account.value,
      company,
      // Only that of a company is asked for besides, and what is out of sight is not sent.
      taxId: company === null && !demands(site, "taxId") ? "" : account.value.taxId,
    }),
});

/** The company if the account is for one, and the tax ID where one is asked for, which can tell what the company is. */
export const CompanyFields = <M, Whole extends object>(
  h: Html.H<M>,
  { account: { profile }, entrance: { register } }: CustomerTexts,
  visit: CustomerVisit,
  fields: Fields<M, Whole>,
  account: Cell<OpeningWritten, Whole>,
  /** What is known of the number, where somebody is asked about it at once. */
  known: TaxIdState | null = null,
) => {
  const company = companyIn(visit, account);
  const isDemanded = demands(visit.site, "taxId");
  const { address, taxId } = account.value;
  return h.div.class("stack").children(
    (company.value !== null || isDemanded) &&
      fields.text(
        {
          path: `${account.path}.taxId`,
          value: taxId,
          set: (written) =>
            account.set({
              ...account.value,
              taxId: written,
              address:
                address.country === ""
                  ? {
                      ...address,
                      country: Option.match(TaxId.read(written, null), {
                        onNone: () => "",
                        onSome: Struct.get("country"),
                      }),
                    }
                  : address,
            }),
        },
        {
          ...taxIdField(account.value.address.country, { label: profile.taxId, hint: profile.taxIdHint }),
          ...(known === null ? {} : { hint: profile.taxIdState[known] }),
          isDemanded,
        },
      ),
    company.value !== null &&
      fields.text({ ...company, value: company.value }, { label: register.companyName, autocomplete: "organization" }),
  );
};

/** Whom the account is for. What else belongs to it, such as how they sign in, stands around these. */
export const AccountFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  visit: CustomerVisit,
  fields: Fields<M, Whole>,
  account: Cell<OpeningWritten, Whole>,
  /** Whether it is settled already with what one pays. */
  isPriced = false,
) => {
  const inquiry = CompanyFields(h, texts, visit, fields, account);
  const company = companyIn(visit, account);
  return h.div.class("stack").children(
    PersonFields(
      h,
      words,
      texts,
      visit,
      fields,
      account,
      PlaceFields(h, words, texts, visit, fields, account, isPriced),
    ),
    // Where there has to be one, nobody is asked whether.
    !demands(visit.site, "company") &&
      fields.switched(company, { label: texts.entrance.register.company, start: "", isSwitch: true }, () => inquiry),
    (company.value === null || demands(visit.site, "company")) && inquiry,
  );
};

/** The address that is known to be theirs. */
export const Confirmed = <M>(
  h: Html.H<M>,
  { messages }: Pick<Wording, "messages">,
  texts: CustomerTexts,
  email: string,
) =>
  Facts(h, [
    [
      messages.entrance.signIn.email,
      h.span
        .class("row")
        .children(
          h.span(email),
          h.span.class("with-icon").children(Icon(h, "check"), h.span(texts.entrance.register.confirmed)),
        ),
    ],
  ]);

/** Whether they want news and offers, if the operator asks for that. How many of them, each mail with some lets them choose. */
export const ConsentField = <M, Whole extends object>(
  { account: { profile } }: CustomerTexts,
  words: Wording,
  { site: { consent } }: CustomerVisit,
  fields: Fields<M, Whole>,
  account: Cell<OpeningWritten, Whole>,
) => {
  const { path, set, value } = at(account, "marketing");
  return (
    consent.isAsked &&
    fields.checkbox(
      { path, value: value !== "none", set: (isWanted) => set(isWanted ? "all" : "none") },
      { label: words.translate(consent.text) || profile.marketing },
    )
  );
};
