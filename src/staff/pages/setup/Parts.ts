/** What several pages of the setup ask for. */
import { UiHttpApi } from "effect/ui";

import type { Need } from "#domain/Permission";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import type { Count } from "#localization/Plural";

import { commands, queries } from "../../Client.ts";

export class GetSettings extends UiHttpApi.QueryService<GetSettings>()("staff/GetSettings", {
  ...queries,
  group: "setup",
  endpoint: "settings",
}) {}
/** What of the rules waits to be published. */
export class GetSettingsDraft extends UiHttpApi.QueryService<GetSettingsDraft>()("staff/GetSettingsDraft", {
  ...queries,
  group: "setup",
  endpoint: "settingsDraft",
}) {}
/** What the way to the draft is called: whoever may publish goes there for that, and anybody else to look at it. */
export const draftLabel = ({ setup, titles }: StaffTexts, may: (needed: Need) => boolean, count: Count): string =>
  may("settings.change") ? setup.versions.publish(count) : titles.SettingsDraft;
/** What is set up besides the rules. */
export class GetSetupState extends UiHttpApi.QueryService<GetSetupState>()("staff/GetSetupState", {
  ...queries,
  group: "setup",
  endpoint: "state",
}) {}
export class ListAdmins extends UiHttpApi.QueryService<ListAdmins>()("staff/ListAdmins", {
  ...queries,
  group: "admins",
  endpoint: "list",
}) {}
export class ListRoles extends UiHttpApi.QueryService<ListRoles>()("staff/ListRoles", {
  ...queries,
  group: "admins",
  endpoint: "roles",
}) {}
export class ListTaxRules extends UiHttpApi.QueryService<ListTaxRules>()("staff/ListTaxRules", {
  ...queries,
  group: "setup",
  endpoint: "taxRules",
}) {}
export class ListTaxServices extends UiHttpApi.QueryService<ListTaxServices>()("staff/ListTaxServices", {
  ...queries,
  group: "setup",
  endpoint: "taxServices",
}) {}
/** The rules that the European Union asks for and that are not there yet. */
export class GetUnionRules extends UiHttpApi.QueryService<GetUnionRules>()("staff/GetUnionTaxRules", {
  ...queries,
  group: "setup",
  endpoint: "unionTaxRules",
}) {}
/** Everything at which plugins let the operator have an account. */
export class ListOffers extends UiHttpApi.QueryService<ListOffers>()("staff/ListOffers", {
  ...queries,
  group: "connections",
  endpoint: "offers",
}) {}
export class ListGateways extends UiHttpApi.QueryService<ListGateways>()("staff/ListGateways", {
  ...queries,
  group: "setup",
  endpoint: "gateways",
}) {}
export class SaveWay extends UiHttpApi.CommandService<SaveWay>()("staff/SaveWay", {
  ...commands,
  group: "setup",
  endpoint: "saveWay",
}) {}
export class ArrangeWays extends UiHttpApi.CommandService<ArrangeWays>()("staff/ArrangeWays", {
  ...commands,
  group: "setup",
  endpoint: "arrangeWays",
}) {}
/** Every connection with another system, whatever kind it is of. */
export class ListConnections extends UiHttpApi.QueryService<ListConnections>()("staff/ListConnections", {
  ...queries,
  group: "connections",
  endpoint: "list",
}) {}
