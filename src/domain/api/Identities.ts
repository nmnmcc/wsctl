/** Signing in with an account at another service, connecting one, and the services that staff set up for it. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { Realm } from "../Access.ts";
import { RegistrationElsewhere } from "../Accounts.ts";
import { SignInConnection } from "../Connections.ts";
import { NotFound, Refused, TooMany, Unauthorized } from "../Errors.ts";
import {
  Departure,
  Destination,
  JoiningElsewhere,
  Newcomer,
  ProviderColleague,
  ProviderEdit,
  ProviderEnding,
  ProviderInput,
  ProviderPeopleFilter,
  ProviderPerson,
  ProviderView,
  Return,
  ReturnAnswer,
} from "../Identities.ts";
import { IdentityProviderId } from "../Ids.ts";
import { FirstOrder, Placed } from "../Orders.ts";
import { Page } from "../Page.ts";
import { Slug } from "../Text.ts";
import {
  AreaOfStaff,
  Confirmed,
  HumanCheck,
  NeedsOfStaff,
  ProvenHuman,
  StaffAccess,
  StaffIdentity,
  VisitorAccess,
  WhileLooking,
} from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const service = { realm: Realm, slug: Slug };
const customers = { realm: Schema.Literal("customer") };

/**
 * Signing in with an account at another service: the way there and back. The browser keeps a sealed note meanwhile,
 * and nobody else can come back with it.
 */
export class ElsewhereApi extends HttpApiGroup.make("elsewhere")
  .add(
    /** Answers where the browser goes to sign in there, or to make an account with it. */
    HttpApiEndpoint.post("setOut", "/elsewhere/:realm/services/:slug", {
      params: service,
      payload: Departure,
      success: Destination,
      error: limited,
    }),
    /**
     * Answers where the browser goes for somebody new among the staff, who accepts their account with the one that they
     * have there. It takes the link from the mail with which they were invited.
     */
    HttpApiEndpoint.post("setOutToJoin", "/elsewhere/:realm/services/:slug/joining", {
      params: { realm: Schema.Literal("staff"), slug: Slug },
      payload: JoiningElsewhere,
      success: Destination,
      error: limited,
    }),
    /** Answers where the browser goes for whoever is signed in and shows there again that it is them. */
    HttpApiEndpoint.post("setOutToConfirm", "/elsewhere/:realm/services/:slug/confirmation", {
      params: service,
      success: Destination,
      error: [...limited, Unauthorized],
    }),
    /** Takes what the browser came back with. It connects the account there, if that is what it went for. */
    HttpApiEndpoint.post("arrive", "/elsewhere/:realm/services/:slug/return", {
      params: service,
      payload: Return,
      success: ReturnAnswer,
      error: limited,
    }),
    /** What the service has told of someone who is new here. */
    HttpApiEndpoint.get("newcomer", "/elsewhere/:realm/newcomer", {
      params: { realm: Realm },
      success: Newcomer,
      error,
    }),
    /**
     * Makes an account for somebody new who has signed in at another service. The address has to be known to be theirs:
     * the service has made sure of it, or they have entered a code that `entrance.requestAccountCode` has sent.
     */
    HttpApiEndpoint.post("register", "/elsewhere/:realm/newcomer", {
      params: customers,
      payload: RegistrationElsewhere,
      success: Schema.Struct({ next: Schema.String }),
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["registration"]),
    /** Places the first order of somebody new who has signed in at another service, and makes the account for it. */
    HttpApiEndpoint.post("order", "/elsewhere/:realm/newcomer/order", {
      params: customers,
      payload: FirstOrder,
      success: Placed,
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["registration", "checkout"]),
  )
  .annotate(WhileLooking, true)
  .middleware(VisitorAccess) {}

const params = { id: IdentityProviderId };

/** The services with whose accounts people can sign in here, as staff set them up. */
export class IdentityProvidersApi extends HttpApiGroup.make("identityProviders")
  .add(
    /** The services with which people can sign in. */
    HttpApiEndpoint.get("list", "/identity-providers", { success: Schema.Array(ProviderView), error }),
    /** One of them, with the address that it has to be told, how it does, and how many depend on it. */
    HttpApiEndpoint.get("get", "/identity-providers/:id", { params, success: SignInConnection, error }),
    /** The people who have connected an account there, and with what else they get in. The newest come first. */
    HttpApiEndpoint.get("people", "/identity-providers/:id/people", {
      params,
      query: ProviderPeopleFilter,
      success: Page(ProviderPerson),
      error,
    }).annotate(NeedsOfStaff, "customers"),
    /** The staff, with what each of them gets in, for a service that is for them. */
    HttpApiEndpoint.get("colleagues", "/identity-providers/:id/colleagues", {
      params,
      success: Schema.Array(ProviderColleague),
      error,
    }).annotate(NeedsOfStaff, "admins"),
    /** Makes sure first that the service is where it is said to be. */
    HttpApiEndpoint.post("add", "/identity-providers", {
      payload: ProviderInput,
      success: IdentityProviderId,
      error,
    })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /** Changes a service with which people can sign in. */
    HttpApiEndpoint.put("edit", "/identity-providers/:id", { params, payload: ProviderEdit, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /** Offers it to people again, with the accounts that they had connected. */
    HttpApiEndpoint.post("offer", "/identity-providers/:id/offer", { params, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /**
     * Stops offering a service for signing in. What people have connected stays, for the case that it is offered
     * again.
     */
    HttpApiEndpoint.post("withdraw", "/identity-providers/:id/withdraw", {
      params,
      payload: ProviderEnding,
      error: limited,
    }).annotate(NeedsOfStaff, "settings.change"),
    /** Deletes a service for signing in. Whoever signed in with it signs in otherwise from then on. */
    HttpApiEndpoint.delete("remove", "/identity-providers/:id", { params, error }).annotate(
      NeedsOfStaff,
      "settings.delete",
    ),
  )
  .annotate(AreaOfStaff, "settings")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
