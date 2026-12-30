/** The pages for signing in say to which application they lead, if one has sent somebody there. */
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { SignInAsked } from "#domain/Applications";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { queries } from "../../Client.ts";
import { type CustomerRoute, nextOf } from "../../routes.ts";

export class GetArrival extends UiHttpApi.QueryService<GetArrival>()("customer/GetArrival", {
  ...queries,
  group: "arrivals",
  endpoint: "view",
}) {}

/** What the application has asked, as the page after the sign-in has it. wsctl has sealed it, so nobody else names one. */
export const arrival = {
  query: GetArrival,
  args: ({ props: { route } }: { readonly props: { readonly route: CustomerRoute } }) =>
    Option.getOrUndefined(
      Option.flatMap(nextOf(route), (next) =>
        next._tag === "Consent" ? Option.some({ query: next.search }) : Option.none(),
      ),
    ),
};

export const Destination = <M>(
  h: Html.H<M>,
  { entrance }: CustomerTexts,
  asked: AsyncResult.AsyncResult<SignInAsked, unknown>,
) =>
  Option.match(AsyncResult.value(asked), {
    onNone: () => null,
    onSome: ({ address, name }) => h.p(entrance.onward(name, address.host)),
  });
