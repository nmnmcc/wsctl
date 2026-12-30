/** With what somebody new signs in from then on: a passkey that their device makes, or a password that they choose. */
import { Effect, Redacted, Schema } from "effect";

import type { Fields } from "#components/Fields";
import type * as Form from "#components/Form";
import type { SharedClient } from "#components/SharedClient";
import type { Wording } from "#components/Words";
import type { FirstKey } from "#domain/Credentials";
import { NewPassword } from "#domain/Password";

import { makePasskey } from "./Passkeys.ts";

/** The password, or nothing for whoever signs in with a passkey. */
export const KeyInput = Schema.NullOr(NewPassword);

/** What the server gets. A device makes a passkey only once the browser has shown whose address it is. */
export const keyFor = Effect.fnUntraced(function* (
  { entrance }: SharedClient["Service"],
  password: typeof KeyInput.Type,
) {
  if (password !== null) return { password } satisfies FirstKey;
  return { passkey: yield* makePasskey(yield* entrance.proposeFirstPasskey()) } satisfies FirstKey;
});

/** The one that is proposed: a passkey wherever browsers make one. */
export const usualKey = ({ knowsPasskeys }: Pick<Wording, "knowsPasskeys">): typeof KeyInput.Encoded =>
  knowsPasskeys ? null : Redacted.make("");

type Cell<Whole> = Form.Cell<Redacted.Redacted | null, Whole>;

/** The choice where there is one, with the field for the password if it is that. */
export const KeyFields = <M, Whole extends object>(
  { knowsPasskeys, messages }: Pick<Wording, "knowsPasskeys" | "messages">,
  fields: Fields<M, Whole>,
  password: Cell<Whole>,
) => {
  const { security, signIn } = messages.entrance;
  return [
    knowsPasskeys &&
      fields.segments(
        {
          path: "way",
          value: password.value === null ? "passkey" : "password",
          set: (way) => password.set(way === "passkey" ? null : Redacted.make("")),
        },
        {
          label: security.ways.title,
          options: [
            { value: "passkey", label: signIn.passkey },
            { value: "password", label: signIn.password },
          ],
        },
      ),
    password.value !== null && fields.newPassword({ ...password, value: password.value }, signIn.password),
  ] as const;
};
