/** The keys with which programs act in the accounts of customers. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { ApiKeyId, CustomerId } from "../Ids.ts";
import { ApiKeySecret, CustomerKeyInput, CustomerKeyView } from "../Keys.ts";
import { Replacement } from "../Secrets.ts";
import {
  AreaOfStaff,
  Confirmed,
  CustomerAccess,
  CustomerIdentity,
  CustomerInPerson,
  NeedsOfCustomer,
  NeedsOfStaff,
  StaffAccess,
  StaffIdentity,
  WithinWebsite,
} from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: CustomerId };
const key = { id: ApiKeyId };

export class CustomerKeysApi extends HttpApiGroup.make("customerKeys")
  .add(
    /** The keys that a customer has for programs, without the secret part. */
    HttpApiEndpoint.get("list", "/customers/:id/keys", { params, success: Schema.Array(CustomerKeyView), error }),
    // It lets somebody get no further, as to remove a contact does.
    /** Removes a key of a customer. The program that has it gets no further. */
    HttpApiEndpoint.delete("remove", "/customers/:id/keys/:keyId", {
      params: { ...params, keyId: ApiKeyId },
      error,
    }).annotate(NeedsOfStaff, "customers.access"),
  )
  .annotate(AreaOfStaff, "customers")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}

/** The keys of an account. Those who decide who gets in there see all of them, and everyone else their own. */
export class OwnKeysApi extends HttpApiGroup.make("ownKeys")
  .add(
    /** The keys for the account, without the secret part: all, or those of whoever asks if they do not decide who gets in. */
    HttpApiEndpoint.get("list", "/account/keys", { success: Schema.Array(CustomerKeyView), error }).middleware(
      CustomerInPerson,
    ),
    /**
     * Makes a key with which a program acts in the account for whoever makes it, and never may more than they may there at
     * the time. This answer is the only one that has the key.
     */
    HttpApiEndpoint.post("add", "/account/keys", { payload: CustomerKeyInput, success: ApiKeySecret, error })
      .middleware(CustomerInPerson)
      .middleware(Confirmed),
    /**
     * Makes a key that takes the place of another of whoever asks. It has the same rights and lasts as long. The one before
     * works on for some days. This answer is the only one that has the new key.
     */
    HttpApiEndpoint.post("replace", "/account/keys/:id/replacement", {
      params: key,
      payload: Replacement,
      success: ApiKeySecret,
      error,
    })
      .middleware(CustomerInPerson)
      .middleware(Confirmed),
    /** Removes a key. The program that has it gets no further. */
    HttpApiEndpoint.delete("remove", "/account/keys/:id", { params: key, error }).middleware(CustomerInPerson),
  )
  .annotate(NeedsOfCustomer, "any")
  .annotate(WithinWebsite, "itself")
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}
