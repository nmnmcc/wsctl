import { Context, Effect, Layer } from "effect";
import { HttpApiClient } from "effect/http-api";

import { changing, known } from "#components/Everything";
import { questionsOf } from "#components/Unattended";
import { CustomerSide } from "#domain/api/CustomerSide";

export class CustomerClient extends Context.Service<CustomerClient, HttpApiClient.ForApi<typeof CustomerSide>>()(
  "wsctl/customer/Client",
) {
  static readonly layer = Layer.effect(this, HttpApiClient.make(CustomerSide));
}

/** The same client for what only asks. */
export class CustomerQuestions extends Context.Service<CustomerQuestions, CustomerClient["Service"]>()(
  "wsctl/customer/Questions",
) {
  static readonly layer = Layer.effect(this, Effect.map(CustomerClient, questionsOf));
}

/** Both of them. */
export const clients = CustomerQuestions.layer.pipe(Layer.provideMerge(CustomerClient.layer));

/** What the queries of the pages for customers have in common. */
export const queries = { api: CustomerSide, client: CustomerQuestions, ...known } as const;

/**
 * The same for what a panel or a registrar has to be asked. It may take a
 * while or fail, and no page waits for it: the browser asks once the page is
 * there.
 */
export const outside = { ...queries, server: false } as const;

/** What the commands have in common. One that changes nothing, such as a preview, has `invalidates: () => []`. */
export const commands = { api: CustomerSide, client: CustomerClient, ...changing } as const;

/** What a page does by itself, such as to count a reader. Nobody has asked for it, so it may end with the page unheard. */
export const aside = { ...commands, client: CustomerQuestions, invalidates: () => [] } as const;

/**
 * The addresses of what the API has for people to open and to keep, such as documents. Such a link is `rel="external"`, and
 * says `download` for what is only kept, as whoever has entered something on the page does not leave it then.
 */
export const addresses = HttpApiClient.urlBuilder(CustomerSide);
