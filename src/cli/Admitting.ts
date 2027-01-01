/** The commands that let somebody in again who cannot get in otherwise: `recover` and `unlock`. */
import { Array, Console, Effect, Redacted } from "effect";

import type { Email } from "#domain/Text";
import * as Credentials from "#server/Credentials";
import * as Identities from "#server/Identities";
import { operation } from "#server/Operation";
import * as Settings from "#server/Settings";

import { codes, Ended } from "./Ending.ts";

export const recover = ({ email }: { readonly email: Email }) =>
  operation(Credentials.recover(email)).pipe(
    Effect.flatMap(({ hadSecondSteps, link }) =>
      Console.log(
        Array.join(
          [
            `Choose a new password within an hour: ${Redacted.value(link)}`,
            ...(hadSecondSteps ? ["Two-step sign-in and all passkeys are removed. Set them up again after that."] : []),
          ],
          "\n",
        ),
      ),
    ),
    Effect.catchTags({
      NotFound: () => Effect.fail(new Ended({ code: codes.refused, says: "No administrator has this address." })),
      Refused: (refused) =>
        Effect.fail(
          refused.rule === "admins_emergency_account"
            ? new Ended({
                code: codes.refused,
                says: "This is the last emergency account, and staff need a sign-in service. Lift that first with: wsctl unlock",
              })
            : refused,
        ),
    }),
  );

export const unlock = operation(Effect.andThen(Settings.save({ staffNetworks: [] }), Identities.demandNone())).pipe(
  Effect.andThen(Console.log("Staff get in from every network again, and without a sign-in service.")),
);
