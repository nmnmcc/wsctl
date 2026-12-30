/**
 * The one-time codes that a YubiKey types when it is touched. YubiCloud of Yubico knows whether one is good and new. What it
 * says is signed, as what is asked is.
 *
 * @see https://developers.yubico.com/yubikey-val/Validation_Protocol_V2.0.html
 */
import { Failure, Http, Random, Sameness, SecondStep, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Order, Record, Redacted, Result, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

const address = "https://api.yubico.com/wsapi/2.0/verify";

/** A code of a key: 12 characters by which it is known, and 32 that are new each time. */
const shape = /^[cbdefghijklnrtuv]{44}$/u;
const numberOf = String.slice(0, 12);

/** No key has this code, so that YubiCloud says nothing but whether it knows who asks. */
const nobodys = String.repeat(44)("c");

const lettersAndDigits = "abcdefghijklmnopqrstuvwxyz0123456789";
const utf8 = (text: string) => new TextEncoder().encode(text);

const byName = Order.mapInput(Order.String, ([name]: readonly [string, string]) => name);

/** What is signed: everything but the signature, in the order of its names. */
const toSign = (values: Readonly<Record<string, string>>): Uint8Array =>
  utf8(
    Array.join(
      Array.map(
        Array.sort(Record.toEntries(Record.remove(values, "h")), byName),
        ([name, value]) => `${name}=${value}`,
      ),
      "&",
    ),
  );

/** Reads an answer, which has one value in each line, and empty ones at its end. */
const valuesOf = (text: string): Readonly<Record<string, string>> =>
  Record.fromEntries(
    Array.map(Array.fromIterable(String.matchAll(/^(\w+)=(.*?)\r?$/gmu)(text)), ([, name = "", value = ""]) => [
      name,
      value,
    ]),
  );

export const yubikey = SecondStep.byCode({
  settings: Schema.Struct({ audience: SecondStep.audience, clientId: Setting.Line, secret: Setting.Secret }),
  open: Effect.fnUntraced(function* ({ audience, clientId, secret }) {
    const { verifying } = yield* Http.Http;
    const mac = yield* Mac.Mac;
    const random = yield* SecureRandom.SecureRandom;
    const bytes = yield* Result.match(Base64.decode(Redacted.value(secret)), {
      onFailure: () => Failure.refused("The secret key is not in Base64."),
      onSuccess: Effect.succeed,
    });
    const key = yield* Effect.orDie(Mac.key(Mac.hmacSha1, bytes));

    const signatureOf = (values: Readonly<Record<string, string>>) => Effect.orDie(mac.sign(key, toSign(values)));

    /** Asks YubiCloud about a code. Answers whether it is good. */
    const isGood = Effect.fnUntraced(function* (otp: string) {
      const nonce = yield* Effect.provideService(Random.text(32, lettersAndDigits), SecureRandom.SecureRandom, random);
      const asked = { id: clientId, nonce, otp };
      const answer = yield* Http.exchange(
        verifying,
        HttpClientRequest.get(address).pipe(
          HttpClientRequest.setUrlParams({ ...asked, h: Base64.encode(yield* signatureOf(asked)) }),
        ),
      );
      const values = valuesOf(answer.text);
      const status = values["status"];
      // These two come before YubiCloud knows with which key it has to sign.
      if (status === "NO_SUCH_CLIENT") return yield* Failure.refused("YubiCloud does not know the client ID.");
      if (status === "BAD_SIGNATURE") return yield* Failure.refused("The secret key is not that of the client ID.");
      const right = yield* signatureOf(values);
      const isSigned = Option.exists(Result.getSuccess(Base64.decode(values["h"] ?? "")), (shown) =>
        Sameness.isSame(shown, right),
      );
      const isAnswer = Array.every(["nonce", "otp"] as const, (name) => values[name] === asked[name]);
      if (!isSigned || !isAnswer) return yield* Failure.unreachable("The answer does not come from YubiCloud.");
      if (status === "OK") return true;
      if (status === "BAD_OTP" || status === "REPLAYED_OTP" || status === "REPLAYED_REQUEST") return false;
      return yield* Failure.unreachable(`YubiCloud says ${status ?? "nothing"}.`);
    });

    return {
      audience,
      trial: Effect.asVoid(isGood(nobodys)),
      whose: ({ code }) => {
        // With Caps Lock on, a key types capitals.
        const otp = String.toLowerCase(String.trim(Redacted.value(code)));
        return shape.test(otp)
          ? Effect.map(isGood(otp), (good) => (good ? numberOf(otp) : null))
          : Effect.succeed(null);
      },
    };
  }),
});
