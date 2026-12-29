import { Context, Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { changing, known } from "#components/Everything";
import { questionsOf } from "#components/Unattended";
import { StaffSide } from "#domain/api/StaffSide";
import type { PortraitId } from "#domain/Ids";
import { addressIn, type SiteView } from "#domain/Site";

export class StaffClient extends Context.Service<StaffClient, HttpApiClient.ForApi<typeof StaffSide>>()(
  "wsctl/staff/Client",
) {
  static readonly layer = Layer.effect(this, HttpApiClient.make(StaffSide));
}

/** The same client for what only asks. */
export class StaffQuestions extends Context.Service<StaffQuestions, StaffClient["Service"]>()("wsctl/staff/Questions") {
  static readonly layer = Layer.effect(this, Effect.map(StaffClient, questionsOf));
}

/** The key of a request, by which the server knows it again. */
const CallKey = Context.Reference<string | null>("wsctl/staff/CallKey", { defaultValue: () => null });

/** Has what is asked for sent with a key, so that it is done once, however often it is sent. */
export const keyed = (key: string) => Effect.provideService(CallKey, key);

/** Has a client send the keys along. */
export const sendingKeys = HttpClient.mapRequestEffect((request: HttpClientRequest.HttpClientRequest) =>
  Effect.map(CallKey, (key) => (key === null ? request : HttpClientRequest.setHeader(request, "idempotency-key", key))),
);

/** Both of them. */
export const clients = StaffQuestions.layer.pipe(Layer.provideMerge(StaffClient.layer));

/** What the queries of the pages for staff have in common. */
export const queries = { api: StaffSide, client: StaffQuestions, ...known } as const;

/**
 * The same for what a panel or a registrar has to be asked. It may take a
 * while or fail, and no page waits for it: the browser asks once the page is
 * there.
 */
export const outside = { ...queries, server: false } as const;

/** What the commands have in common. One that changes nothing, such as a preview, has `invalidates: () => []`. */
export const commands = { api: StaffSide, client: StaffClient, ...changing } as const;

/** What a page does by itself, such as to count a reader. Nobody has asked for it, so it may end with the page unheard. */
export const aside = { ...commands, client: StaffQuestions, invalidates: () => [] } as const;

/**
 * The addresses of what the API has for people to open and to keep, such as documents. Such a link is `rel="external"`, and
 * says `download` for what is only kept, as whoever has entered something on the page does not leave it then.
 */
export const addresses = HttpApiClient.urlBuilder(StaffSide);

/** Where the picture of an administrator is. */
export const portraitAt = (site: Pick<SiteView, "url">, id: PortraitId) =>
  addressIn(site, addresses.staffSelf.picture({ params: { id } }));
