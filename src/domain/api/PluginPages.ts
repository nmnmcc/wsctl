/** The pages that plugins bring, and the sections that they add to pages of wsctl, for staff and for customers. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { Forbidden, NotFound, Refused, TooMany, Unconfirmed } from "../Errors.ts";
import { RecordId } from "../Matter.ts";
import { ModuleName } from "../Modules.ts";
import { PluginContent, PluginDeedDone, PluginDeedOrder, PluginPage, PluginPageName } from "../PluginPages.ts";
import {
  CustomerAccess,
  CustomerIdentity,
  NeedsOfCustomer,
  NeedsOfStaff,
  StaffAccess,
  StaffIdentity,
  WithinWebsite,
} from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { page: PluginPageName };
const query = {
  /** The ID of the record on whose page the section is. A page of its own is about none. */
  about: Schema.optionalKey(RecordId),
};
const deed = { ...params, deed: ModuleName };
/** Whoever does what is grave, or is told something secret, shows before that it is them. */
const guarded = [Forbidden, Unconfirmed];

export class PluginPagesApi extends HttpApiGroup.make("pluginPages")
  .add(
    /**
     * The pages of plugins that the administrator may see, and the sections that plugins add to the pages of records, as
     * long as their plugin is on. Each has the name of its plugin and its own, such as `our-bank:charges`.
     */
    HttpApiEndpoint.get("list", "/plugin-pages", { success: Schema.Array(PluginPage) }),
    /**
     * What a page of a plugin shows now, and what can be done there. A section needs `about`, the ID of the record on whose
     * page it is. The plugin is asked each time, and has ten seconds. A page that the administrator may not see is not found.
     */
    HttpApiEndpoint.get("get", "/plugin-pages/:page", { params, query, success: PluginContent, error }),
    /**
     * Has a plugin do something that its page offers now, with the whole or with a row of a table. The log of activities has
     * it. Programs need nothing else for what is grave, and a person confirms before that it is them.
     */
    HttpApiEndpoint.post("do", "/plugin-pages/:page/deeds/:deed", {
      params: deed,
      query,
      payload: PluginDeedOrder,
      success: PluginDeedDone,
      error: [...error, ...guarded],
    }),
  )
  .annotate(NeedsOfStaff, "any")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}

export class OwnPluginPagesApi extends HttpApiGroup.make("ownPluginPages")
  .add(
    /**
     * The pages and sections that plugins add to those of wsctl, as far as whoever asks may see them in the account. Each has
     * the name of its plugin and its own, such as `our-bank:charges`.
     */
    HttpApiEndpoint.get("list", "/plugin-pages", { success: Schema.Array(PluginPage) }),
    /**
     * What a page of a plugin shows now, and what can be done there. A section needs `about`, the ID of the record on whose
     * page it is, which has to be one of the account. The plugin is asked each time, and has ten seconds. A page that whoever
     * asks may not see in the account is not found.
     */
    HttpApiEndpoint.get("get", "/plugin-pages/:page", { params, query, success: PluginContent, error: limited }),
    /**
     * Has a plugin do something that its page offers now, with the whole or with a row of a table. Programs need nothing else
     * for what is grave, and a person confirms before that it is them.
     */
    HttpApiEndpoint.post("do", "/plugin-pages/:page/deeds/:deed", {
      params: deed,
      query,
      payload: PluginDeedOrder,
      success: PluginDeedDone,
      error: [...limited, ...guarded],
    }),
  )
  .annotate(NeedsOfCustomer, "any")
  .annotate(WithinWebsite, "itself")
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}
