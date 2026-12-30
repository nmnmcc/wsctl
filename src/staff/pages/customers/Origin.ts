/** How the account of a customer came to be: who of the staff has made it, or from where and with what somebody signed up. */
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import { AccountOrigin } from "#domain/Accounts";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { firstWay } from "#localization/FirstWays";

import { queries } from "../../Client.ts";

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

export class GetOrigin extends UiHttpApi.QueryService<GetOrigin>()("staff/GetCustomerOrigin", {
  ...queries,
  group: "customers",
  endpoint: "origin",
}) {}

export const Origin = <M>(h: Html.H<M>, { texts, words: { format, messages } }: Reads, origin: AccountOrigin) => {
  const { origin: own } = texts.customers;
  return Part(
    h,
    { title: own.title },
    AccountOrigin.match(origin, {
      SignedUp: ({ country, ip, signUp }) =>
        Facts(h, [
          [texts.sales.ip, ip === "" ? null : h.code(ip)],
          [own.country, country === null ? null : format.country(country)],
          [own.way, signUp === null ? null : firstWay(signUp.way, messages.vocabulary.signInWay)],
          [own.from, signUp === null || signUp.from === null ? null : format.host(signUp.from)],
        ]),
      Added: ({ by }) => Facts(h, [[own.by, by]]),
    }),
  );
};
