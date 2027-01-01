/** The connections with other systems, whatever kind they are of. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { AccountConnection, Connection, ConnectionTrial, ConnectionView, SettingsTrial } from "../Connections.ts";
import { NotFound, Refused } from "../Errors.ts";
import {
  AccountInput,
  AccountKind,
  AccountOffer,
  GatewayName,
  ModuleName,
  ModuleSettings,
  SecretInput,
} from "../Modules.ts";
import { GatewayReplacement } from "../Payments.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];

/** An account of the operator, by the kind and the name of the module of a plugin that speaks to it. */
const account = { kind: AccountKind, name: ModuleName };

export class ConnectionsApi extends HttpApiGroup.make("connections")
  .add(
    /**
     * Every connection that is set up, with how it went in the last days. Those that do not work come first. A card
     * that is declined or a name that is taken is an answer, so it does not count against a connection.
     */
    HttpApiEndpoint.get("list", "/connections", { success: Schema.Array(ConnectionView), error }),
    /**
     * Everything at which plugins let you have an account, of one kind or of all: what each has to be told, and which are
     * set up. Their secrets are only named.
     */
    HttpApiEndpoint.get("offers", "/connection-offers", {
      query: { kind: Schema.optionalKey(AccountKind) },
      success: Schema.Array(AccountOffer),
      error,
    }),
    /**
     * An account at a payment provider, a registrar, an access point or whatever else a plugin brings: what it has to
     * be told, what is stored, and how it went in the last days. Its secrets are only named, with who has entered them and when. Of a
     * registrar it also tells what is left there, as it was at the last test, and what is to be paid from it soon, and of
     * a program for accounting which documents it has got, and of one with a mailing list whom it knows.
     */
    HttpApiEndpoint.get("account", "/connections/:kind/:name", {
      params: account,
      success: AccountConnection,
      error,
    }),
    /**
     * Sets up an account, or changes it. Its secrets are sealed, and no answer has them. One that is left out stays,
     * but has to be given again if an address to which it goes changes. An account that is to be used is only saved if
     * it works. The links with which people choose a new password go through a service that delivers emails, so for one
     * of the kind `relay` this needs the permission for everything, as do the next two calls.
     */
    HttpApiEndpoint.put("saveAccount", "/connections/:kind/:name", { params: account, payload: AccountInput, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /**
     * Tests settings as they would be saved, and saves nothing. A secret that is left out is the one that is stored, unless
     * an address to which it goes is another one.
     */
    HttpApiEndpoint.post("trySettings", "/connections/:kind/:name/trial", {
      params: account,
      payload: Schema.Struct({ settings: ModuleSettings }),
      success: SettingsTrial,
      error,
    })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /**
     * Replaces one secret, such as a key that ends. If the account is in use, the new one is only taken if it works.
     * Notices of payment that were signed with the former one can still be taken for a while.
     */
    HttpApiEndpoint.put("replaceSecret", "/connections/:kind/:name/secrets/:setting", {
      params: { ...account, setting: Schema.String },
      payload: SecretInput,
      error,
    })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /**
     * Switches a payment provider off and puts another one in its place: at the services, the domains, the drafts and the invoices that
     * are not paid, and at the customers who have chosen it. Payments under way still arrive, and those made can be paid
     * back. Customers whose only payment method is kept there can be asked for a new one.
     */
    HttpApiEndpoint.post("replaceGateway", "/gateways/:gateway/replacement", {
      params: { gateway: GatewayName },
      payload: GatewayReplacement,
      error,
    })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /**
     * Has a program with a mailing list be compared with the customers within a minute, and be told once more of those whom it
     * did not take. By itself that happens every quarter of an hour.
     */
    HttpApiEndpoint.post("compareList", "/mailing-lists/:name/comparison", {
      params: { name: ModuleName },
      error,
    }).annotate(NeedsOfStaff, "settings.change"),
    /**
     * Tests a connection as it is stored, whether it is on or off. A mail account that sends writes a mail to whoever
     * asks, a hook is told of an event that is only a test, and the others are asked for something that changes nothing.
     */
    HttpApiEndpoint.post("test", "/connection-tests", {
      payload: Connection,
      success: ConnectionTrial,
      error,
    }).annotate(NeedsOfStaff, "settings.change"),
    /**
     * Tests all connections that are on, as the daily work does too. Nobody gets a mail or a message by it, so hooks
     * are left out: whether they work is seen by what they send. Answers how many were tested.
     */
    HttpApiEndpoint.post("testAll", "/connection-tests/all", { success: Schema.Int, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
  )
  .annotate(AreaOfStaff, "settings")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
