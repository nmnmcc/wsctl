/** The store: what is on sale and what it costs, for everyone. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { mostOthers } from "../Cart.ts";
import { WithdrawalTerms } from "../ContractWithdrawals.ts";
import { WantedDomain } from "../DomainIdeas.ts";
import { ListedNames } from "../DomainList.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { ProductId, StockWaitId } from "../Ids.ts";
import { Language } from "../Language.ts";
import { StoreRules } from "../Site.ts";
import { KeptStock, StrangerWait, WaitPlace } from "../StockWaits.ts";
import {
  CartQuote,
  DomainDirection,
  FoundDomains,
  FoundSoFar,
  ListLook,
  Look,
  Narrowing,
  QuoteRequest,
  Recommended,
  StoreBundle,
  StoreExtensions,
  Storefront,
  StoreProduct,
  StoreSection,
} from "../Store.ts";
import { HostName, Slug } from "../Text.ts";
import { DomainRecord } from "../Whois.ts";
import { HumanCheck, OnWebsites, ProvenHuman, VisitorAccess, WhileLooking } from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { slug: Slug };

export class StoreApi extends HttpApiGroup.make("store")
  .add(
    /** The front of the shop: the groups that have something for sale, with their products and prices. */
    HttpApiEndpoint.get("front", "/", { query: ListLook, success: Storefront, error }),
    /** What the operator has decided that a store has to know: currencies and languages, and what an account takes. */
    HttpApiEndpoint.get("rules", "/rules", {
      // The terms are read in it. Without it they come in the language of the operator.
      query: { language: Schema.optionalKey(Language) },
      success: StoreRules,
      error,
    }),
    /** One group, also if it is hidden from the front. */
    HttpApiEndpoint.get("section", "/groups/:slug", { params, query: ListLook, success: StoreSection, error }),
    /** A product with its prices and everything that can be chosen. */
    HttpApiEndpoint.get("product", "/products/:slug", { params, query: Look, success: StoreProduct, error }),
    /** A bundle of products and domains that are sold together, with what is left to choose of each. */
    HttpApiEndpoint.get("bundle", "/bundles/:slug", { params, query: Look, success: StoreBundle, error }),
    /**
     * What the operator recommends beside some products, three at most. What is among these, is sold out, or belongs to the
     * account already is left out.
     */
    HttpApiEndpoint.get("recommended", "/recommendations", {
      query: { ...ListLook.fields, products: Schema.ArrayEnsure(ProductId).check(Schema.isMaxLength(mostOthers)) },
      success: Recommended,
      error,
    }),
    /**
     * What the records of a domain say that somebody has elsewhere, and what they have to say for a product. A kind is
     * missing if that is known only once the product is set up, or if a name below a domain has no such records.
     */
    HttpApiEndpoint.get("directions", "/products/:id/directions", {
      params: { id: ProductId },
      query: { name: HostName },
      success: Schema.Array(DomainDirection),
      error: limited,
    }),
    /** The extensions of domains that can be ordered, with their prices. */
    HttpApiEndpoint.get("extensions", "/extensions", { query: ListLook, success: StoreExtensions, error }),
    /** Whether a domain can be had, and the same name with other extensions, with what each costs. */
    HttpApiEndpoint.get("findDomains", "/domains", {
      query: { ...ListLook.fields, ...Narrowing.fields, wanted: WantedDomain },
      success: FoundDomains,
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["domainSearch"]),
    /**
     * Whether a domain can be had, as it becomes known, in lines of JSON: at first all names with what they cost, and
     * then those of which a registrar or a registry has told more.
     */
    HttpApiEndpoint.get("followDomains", "/domains/answers", {
      query: { ...ListLook.fields, ...Narrowing.fields, wanted: WantedDomain },
      success: HttpApiSchema.StreamNdjson({ schema: FoundSoFar }),
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["domainSearch"]),
    /**
     * Says whether each name of a list can be had, and what it costs, for up to 200 of them. The answer comes in lines
     * of JSON like that for a single name. An hour has room for 20 lists.
     */
    HttpApiEndpoint.post("followNames", "/domains/answers", {
      query: ListLook.fields,
      payload: Schema.Struct({ names: ListedNames }),
      success: HttpApiSchema.StreamNdjson({ schema: FoundSoFar }),
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["domainSearch"])
      .annotate(WhileLooking, true),
    /** Other names that are free and come near to the wanted one. */
    HttpApiEndpoint.get("suggestDomains", "/suggestions", {
      query: { ...ListLook.fields, ...Narrowing.fields, wanted: WantedDomain },
      success: FoundDomains,
      error: limited,
    })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["domainSearch"]),
    /** What the registry says of a name with an extension that is on sale, such as who has it. */
    HttpApiEndpoint.get("whois", "/whois/:name", { params: { name: HostName }, success: DomainRecord, error: limited })
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["domainSearch"]),
    /**
     * Asks an address by mail whether somebody there wants to wait for a product that is sold out, without having an
     * account. The answer does not tell whether somebody does already.
     */
    HttpApiEndpoint.post("awaitStock", "/products/:id/waits", {
      params: { id: ProductId },
      payload: StrangerWait,
      error: limited,
    }),
    /** Has an address wait for the product, with the link that was sent there, and tells its place among all who wait. */
    HttpApiEndpoint.post("confirmWait", "/waits/confirmation", {
      payload: Schema.Struct({ token: Schema.Redacted(Schema.String.check(Schema.isMaxLength(4000))) }),
      success: WaitPlace,
      error,
    }),
    /**
     * What is kept of a product for whoever has waited for it, and nothing once that is over. The ID is in the link of the
     * mail about it.
     */
    HttpApiEndpoint.get("keptStock", "/waits/:id", {
      params: { id: StockWaitId },
      success: Schema.NullOr(KeptStock),
      error,
    }),
    /**
     * What private customers are told of their right to withdraw from a contract, by the countries in which the operator
     * grants it. It is an empty list if that is nowhere.
     */
    HttpApiEndpoint.get("withdrawalTerms", "/withdrawal-terms", {
      query: Schema.Struct({ language: Language }),
      success: Schema.Array(WithdrawalTerms),
      error,
    }),
    /** Works out what a cart costs, as far as it can be ordered. Whatever cannot says why. Nothing is ordered. */
    HttpApiEndpoint.post("quote", "/quotes", {
      query: Look,
      payload: QuoteRequest,
      success: CartQuote,
      error: limited,
    }).annotate(WhileLooking, true),
  )
  .annotate(OnWebsites, true)
  .middleware(VisitorAccess)
  .prefix("/store") {}
