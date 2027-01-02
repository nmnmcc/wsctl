/** What is asked about a contact of an account, and what is shown of one. It is the same for customers and for staff. */
import { Array, pipe } from "effect";
import type { Html } from "effect/ui/html";

import { includesAll } from "#domain/Access";
import type { ContactDetails } from "#domain/Accounts";
import {
  completed,
  isOfWebsites,
  permissionsOf,
  type Rights as RightsGiven,
  type RightsForm,
  setOf,
  sets,
  without,
} from "#domain/ContactRights";
import type { CountryCode } from "#domain/Text";
import {
  type AccountMailKind,
  ContactPermission,
  PermissionArea,
  type PermissionSet,
  PermissionSet as Sets,
} from "#domain/Vocabulary";
import { taxIdField } from "#localization/TaxId";

import { AddressFields, blankAddress, OptionalAddressFields } from "./Address.ts";
import type { Fields } from "./Fields.ts";
import * as Form from "./Form.ts";
import { dialled } from "./Phone.ts";
import { Status } from "./Show.ts";
import type { Wording } from "./Words.ts";

type Rights = typeof RightsForm.Encoded;
type Choice = Rights["permissions"];
type Permissions = ReadonlyArray<ContactPermission>;

/** Nobody has said yet what somebody may do. */
export const undecided: Rights = {
  permissions: { set: null, chosen: [] },
  website: null,
  until: null,
  needsSecondStep: false,
};

/** The permissions that a choice stands for. */
const givenBy = ({ chosen, set }: Choice): Permissions => (set === null || set === "chosen" ? chosen : sets[set]);

/** The roles of which whoever gives them holds all, and the way to choose one by one. */
const rolesOf = ({ messages: { vocabulary } }: Wording, held: Permissions) =>
  pipe(
    Sets.literals,
    Array.filter((set) => set === "chosen" || includesAll(held, sets[set])),
    Array.map((value) => ({ value, label: vocabulary.permissionSet[value] })),
  );

const roleOf = <Whole>({ path, set, value }: Form.Cell<Choice, Whole>): Form.Cell<PermissionSet | null, Whole> => ({
  path: `${path}.set`,
  value: value.set,
  // Whoever then chooses one by one goes on from the role.
  set: (role) => set({ set: role, chosen: role === null || role === "chosen" ? givenBy(value) : sets[role] }),
});

/** The role in one field, where the permissions that it has stand beside it. */
export const RoleSelect = <M, Whole extends object>(
  words: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<Choice, Whole>,
  held: Permissions,
) => {
  const role = roleOf(cell);
  return fields.select<PermissionSet>(
    { ...role, value: role.value ?? "chosen" },
    { label: words.messages.rights.role, options: rolesOf(words, held) },
  );
};

/** Each permission for itself, in a row for each area. What is not offered cannot be given. */
export const PermissionBoxes = <M, Whole extends object, P extends ContactPermission>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<ReadonlyArray<P>, Whole>,
  { all, offered }: { readonly all: ReadonlyArray<P>; readonly offered: ReadonlyArray<P> },
) => {
  const { common, rights: own, vocabulary } = words.messages;
  const isAll = Array.isReadonlyArrayEmpty(Array.difference(offered, value));
  const cell: Form.Cell<ReadonlyArray<P>, Whole> = {
    path,
    value,
    set: (next) => {
      const left = Array.reduce(Array.difference(value, next), completed(next), without);
      return set(Array.filter(all, (each) => Array.contains(left, each)));
    },
  };
  return fields.composed(
    cell,
    { label: own.permissions },
    h.div
      .class("allowed-all")
      .children(fields.changes(isAll ? common.several.none : common.several.all, set(isAll ? [] : offered))),
    h.div.class("allowed").children(
      ...Array.map(PermissionArea.literals, (area) =>
        h.div
          .key(area)
          .class("allowed-area")
          .attrs({ role: "group", "aria-label": vocabulary.permissionArea[area] })
          .children(
            h.span.class("field-label").children(vocabulary.permissionArea[area]),
            ...Array.map(
              Array.filter(all, (each) => Array.contains(permissionsOf(area), each)),
              (each) =>
                fields.member(cell, each, {
                  label: vocabulary.permissionInArea[each],
                  isOff: !Array.contains([...offered, ...value], each),
                }),
            ),
          ),
      ),
    ),
  );
};

/** The same for somebody who is let into an account. Whoever does not hold a permission cannot give it. */
export const PermissionRows = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  whole: Form.Cell<Rights, Whole>,
  held: Permissions,
) => {
  const { path, set, value } = Form.at(whole, "permissions");
  return PermissionBoxes(
    h,
    words,
    fields,
    {
      path: `${path}.chosen`,
      value: givenBy(value),
      set: (permissions) => set({ set: setOf(permissions), chosen: permissions }),
    },
    {
      all: ContactPermission.literals,
      // What a website is let with says nothing about the rest of the account.
      offered: Array.filter(held, (each) => whole.value.website === null || isOfWebsites(each)),
    },
  );
};

/** How far somebody gets, until when, and with what. */
export const LimitFields = <M, Whole extends object>(
  h: Html.H<M>,
  { messages: { rights: own } }: Wording,
  fields: Fields<M, Whole>,
  whole: Form.Cell<Rights, Whole>,
  /** The websites to choose from. Without a list the name of one is written. */
  websites: ReadonlyArray<string> | null,
) => {
  const website = Form.at(whole, "website");
  return [
    h.div.class("form-pairs").children(
      h.div.class("stack").children(
        websites === null
          ? fields.optionalText(website, { label: own.scope, none: own.whole })
          : fields.optionalSelect(website, {
              label: own.scope,
              none: own.whole,
              // One that the account does not have any more is still the one that somebody gets to.
              options: Array.map(Array.dedupe([...Array.fromNullishOr(website.value), ...websites]), (value) => ({
                value,
                label: value,
              })),
            }),
        fields.optionalDay(Form.at(whole, "until"), { label: own.until }),
      ),
    ),
    fields.checkbox(Form.at(whole, "needsSecondStep"), { label: own.needsSecondStep, isSwitch: true }),
  ] as const;
};

/** What somebody may do: a role that many want, or each thing for itself, and what limits them. */
export const RightsFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  whole: Form.Cell<Rights, Whole>,
  { held, websites }: { readonly held: Permissions; readonly websites: ReadonlyArray<string> | null },
) => {
  const role = roleOf(Form.at(whole, "permissions"));
  return h.div.class("stack").children(
    fields.radios<PermissionSet | null>(role, {
      label: words.messages.rights.role,
      options: rolesOf(words, held),
    }),
    role.value === "chosen"
      ? PermissionRows(h, words, fields, whole, held)
      : role.value !== null && PermissionList(h, words, sets[role.value]),
    ...LimitFields(h, words, fields, whole, websites),
  );
};

/** What somebody may do and what not, by the parts of the account. */
export const PermissionList = <M>(h: Html.H<M>, words: Pick<Wording, "messages">, permissions: Permissions) => {
  const { rights: own, vocabulary } = words.messages;
  return h.ul.children(
    ...Array.map(PermissionArea.literals, (area) => {
      const all = permissionsOf(area);
      const given = Array.intersection(all, permissions);
      const name = vocabulary.permissionArea[area];
      const names = Array.map(given, (each) => vocabulary.permissionInArea[each]);
      return h.li
        .key(area)
        .children(
          given.length === 0
            ? Status(h, "quiet", own.inArea(name, own.noAccess))
            : Status(h, "good", given.length === all.length ? name : own.inArea(name, Array.join(names, " · "))),
        );
    }),
  );
};

/** The kinds of mail that are chosen for a contact. Who hears of the network is chosen where its state is. */
export const copiedKinds: ReadonlyArray<AccountMailKind> = [
  "invoice",
  "product",
  "domain",
  "support",
  "affiliate",
  "general",
];

/** What is on record besides the name, which not everybody has to know. */
type Described = Omit<typeof ContactDetails.Encoded, "isPayer" | "name">;

/** Of which mails a contact gets copies. */
export const CopiesField = <M, Whole extends object>(
  h: Html.H<M>,
  { messages: { vocabulary } }: Wording,
  fields: Fields<M, Whole>,
  copies: Form.Cell<Described["copies"], Whole>,
  label: string,
) =>
  fields.group(
    copies.path,
    { label },
    h.div
      .class("boxes")
      .children(...Array.map(copiedKinds, (kind) => fields.member(copies, kind, { label: vocabulary.mailKind[kind] }))),
  );

/** Who a contact is, as invoices need it that are written to them. */
export const WhoFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  whole: Form.Cell<Omit<Described, "copies" | "email" | "language">, Whole>,
  {
    labels,
    payer,
    country,
  }: {
    /** Where the customer is, as far as anybody knows, for an address that is not there yet. */
    readonly country: CountryCode | null;
    /** Whether invoices are written to the contact, if that is said here. For that they need an address. */
    readonly payer: { readonly cell: Form.Cell<boolean, Whole>; readonly label: string } | null;
    readonly labels: Readonly<Record<"company" | "hasAddress" | "phone" | "taxId", string>>;
  },
) => {
  const address = Form.at(whole, "address");
  const phone = Form.at(whole, "phone");
  const blank = blankAddress(country);
  return [
    payer !== null && fields.checkbox(payer.cell, { label: payer.label, isSwitch: true }),
    payer?.cell.value === true && address.value !== null
      ? AddressFields(h, words, fields, { ...address, value: address.value })
      : OptionalAddressFields(h, words, fields, address, { blank, label: labels.hasAddress }),
    h.div
      .class("form-pairs")
      .children(
        h.div
          .class("stack")
          .children(
            fields.text(Form.at(whole, "company"), { label: labels.company }),
            fields.optionalText(phone, { label: labels.phone, ...dialled(words, phone.value, address.value) }),
          ),
      ),
    fields.text(Form.at(whole, "taxId"), taxIdField(address.value?.country, { label: labels.taxId })),
  ] as const;
};

/** What somebody may do in a few words: the role, or the parts of the account of which they may do something. */
export const permissionsText = (
  { messages: { vocabulary } }: Pick<Wording, "messages">,
  permissions: Permissions,
): string => {
  const set = setOf(permissions);
  const areas = Array.filter(PermissionArea.literals, (area) =>
    Array.isReadonlyArrayNonEmpty(Array.intersection(permissionsOf(area), permissions)),
  );
  return set === "chosen"
    ? Array.join(
        Array.map(areas, (area) => vocabulary.permissionArea[area]),
        " · ",
      )
    : vocabulary.permissionSet[set];
};

/** Whether somebody gets to a part of the account only, for some time only, or only with a second step. */
export const isLimited = ({ needsSecondStep, until, website }: RightsGiven): boolean =>
  website !== null || until !== null || needsSecondStep;

/** In one line what limits somebody. */
export const limitsIn = (
  { format, messages: { rights: own } }: Wording,
  { needsSecondStep, until, website }: RightsGiven,
): string =>
  Array.join(
    [
      website ?? own.whole,
      ...(until === null ? [] : [own.untilDay(format.day(until))]),
      ...(needsSecondStep ? [own.needsSecondStep] : []),
    ],
    " · ",
  );
