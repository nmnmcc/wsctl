/** What staff say of a program in which people sign in with their sign-in here, and what the program is told. */
import { Array, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import type { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { ApplicationInput } from "#domain/Applications";
import type { CatalogChoices } from "#domain/Catalog";
import { addressIn, type SiteView } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { GetCatalogChoices, ListProductGroups, ListProducts, ProductChecks, type Shelves } from "../catalog/Parts.ts";

export type Values = typeof ApplicationInput.Encoded;

/** What the groups that a program learns of are made from. */
export const membersQueries = {
  groups: { query: ListProductGroups, args: () => ({}) },
  products: { query: ListProducts, args: () => ({}) },
  choices: { query: GetCatalogChoices, args: () => ({}) },
} as const;
export const membersLayers = [ListProductGroups.layer, ListProducts.layer, GetCatalogChoices.layer] as const;

/** From whom one can choose, or nothing for whoever may not see what is on sale. */
export const membersOf = ({
  choices,
  groups,
  products,
}: {
  readonly choices: AsyncResult.AsyncResult<CatalogChoices, Failure>;
  readonly groups: AsyncResult.AsyncResult<Shelves["groups"], Failure>;
  readonly products: AsyncResult.AsyncResult<Shelves["products"], Failure>;
}) => AsyncResult.value(AsyncResult.all({ choices, groups, products }));

export const ApplicationInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  members: ReturnType<typeof membersOf>,
  back: string,
) => {
  const { applications: own, name } = texts.setup;
  const fields = Fields.of(h, words, form);
  const keepsSecret = fields.cell("keepsSecret");
  return fields.form(
    fields.text(fields.cell("name"), { label: name }),
    fields.text(fields.cell("address"), { label: own.address, type: "url" }),
    fields.segments(
      {
        path: keepsSecret.path,
        value: keepsSecret.value ? "server" : "device",
        set: (place) => keepsSecret.set(place === "server"),
      },
      {
        label: own.runs,
        hint: keepsSecret.value ? undefined : own.withoutSecret,
        options: [
          { value: "server", label: own.places.server },
          { value: "device", label: own.places.device },
        ],
      },
    ),
    fields.lines(fields.cell("returnAddresses"), {
      label: own.returnAddresses,
      hint: own.returnAddressesHint,
      rows: 3,
    }),
    fields.lines(fields.cell("signOutAddresses"), {
      label: own.signOutAddresses,
      hint: own.returnAddressesHint,
      rows: 2,
    }),
    fields.optionalText(fields.cell("noticeAddress"), {
      label: own.noticeAddress,
      hint: own.noticeAddressHint,
      type: "url",
    }),
    Option.isSome(members) &&
      fields.entries(fields.cell("groups"), {
        label: own.groups,
        hint: own.groupsHint,
        add: own.addGroup,
        blank: { name: "", products: [], customerGroups: [] },
        entry: (group) => {
          const { choices, ...shelves } = members.value;
          return h.div.class("stack").children(
            fields.text(Form.at(group, "name"), { label: own.groupName }),
            ProductChecks(h, words, texts, fields, Form.at(group, "products"), shelves, { label: own.members }),
            Array.isReadonlyArrayNonEmpty(choices.customerGroups) &&
              fields.checks(Form.at(group, "customerGroups"), {
                label: texts.titles.CustomerGroups,
                options: Array.map(choices.customerGroups, ({ id, name: label }) => ({ value: id, label })),
              }),
          );
        },
      }),
    fields.finish(words.messages.common.save, back),
  );
};

/** From there a program learns every other address of wsctl. */
export const discoveryIn = (site: SiteView): string => addressIn(site, "/.well-known/openid-configuration");
