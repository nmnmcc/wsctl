/** The groups of customers, and the fields that say what holds for everyone in one. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";

import type { Fields } from "#components/Fields";
import type { Wording } from "#components/Words";
import type { GroupInput } from "#domain/Accounts";
import { GroupTerm } from "#domain/Terms";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";

export class ListGroups extends UiHttpApi.QueryService<ListGroups>()("staff/ListCustomerGroups", {
  ...queries,
  group: "customers",
  endpoint: "groups",
}) {}

export class ListGroupSavings extends UiHttpApi.QueryService<ListGroupSavings>()("staff/ListGroupSavings", {
  ...queries,
  group: "customers",
  endpoint: "groupSavings",
}) {}

export class RemoveGroup extends UiHttpApi.CommandService<RemoveGroup>()("staff/RemoveCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "removeGroup",
}) {}

/** What a group is, and what holds for its customers beside the discount. */
export const groupFields = <M, Whole extends typeof GroupInput.Encoded>(
  fields: Fields<M, Whole>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
) => {
  const { groups: own } = texts.customers;
  const { term } = words.messages.vocabulary;
  return {
    basics: [
      fields.text(fields.cell("name"), { label: own.name }),
      fields.rate(fields.cell("discount"), { label: own.discount, hint: own.discountHint }),
    ],
    terms: Array.map(GroupTerm.literals, (one) =>
      fields.checkbox(fields.cell(one), { label: term[one], isSwitch: true }),
    ),
  };
};
