/**
 * Services that tell people from programs. Their widget runs in the browser
 * where somebody signs in, orders or writes, and gives a token there, which wsctl
 * has the service check. A service is made with `make`: its settings, its
 * widget, and how it is opened with them.
 *
 * @since 0.1.0
 */
import { Array, Effect, Redacted, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

import type { CaptchaService, Nature } from "#server/modules/Captcha";
import { exchange, Http, isSuccess, json } from "#server/modules/Http";
import { type ModuleError, refused, unreachable } from "#server/modules/ModuleError";

import { type CaptchaKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { CaptchaService, Nature, Shown } from "#server/modules/Captcha";

/**
 * Makes a service that tells people from programs. The widget says where its
 * script comes from, what that puts on the window, and what `render` is told
 * beside the site key. It has to call what the parameter `onload` of its address
 * names once it can draw, and to give its token to the `callback`, as those of
 * reCAPTCHA, hCaptcha and Turnstile do. `verify` says whether a token is good.
 * If it fails, wsctl asks whoever waits for a puzzle of its own instead.
 *
 * **Example** (A service that checks tokens as most do)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Captcha, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 *
 * const gate = Captcha.make({
 *   settings: Schema.Struct({ siteKey: Setting.Line, secret: Setting.Secret }),
 *   widget: {
 *     script: "https://gate.example.com/widget.js",
 *     name: "gate",
 *     hosts: ["https://gate.example.com"],
 *     options: { size: "invisible" },
 *     opens: "itself"
 *   },
 *   open: ({ secret, siteKey }) =>
 *     Captcha.siteverify({ address: "https://gate.example.com/siteverify", secret, siteKey })
 * })
 *
 * const isGood = await Effect.runPromise(
 *   open(gate, { siteKey: "site", secret: "one" }, () => json({ success: true })).pipe(
 *     Effect.flatMap(({ opened }) => opened.verify({ token: "T", ip: null })),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(isGood, true)
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
  widget,
}: {
  readonly settings: S;
  readonly widget: Nature;
  readonly open: (settings: S["Type"]) => Effect.Effect<CaptchaService, ModuleError, Services>;
}): CaptchaKind<S> => ({ ...widget, settings, open: opening(settings, open) });

const Verdict = Schema.Struct({
  success: Schema.Boolean,
  "error-codes": Schema.optional(Schema.Array(Schema.String)),
});

/** What says that the secret is wrong, and not the token. */
const wrongSecrets: ReadonlyArray<string> = [
  "invalid-input-secret",
  "missing-input-secret",
  "sitekey-secret-mismatch",
  "not-using-dummy-secret",
];

/** A token that no service has given. */
const madeUp = "wsctl";

/**
 * A service that is asked about a token with a form that has `secret`,
 * `response`, `remoteip` and `sitekey`, and answers with `success` and
 * `error-codes`. reCAPTCHA has begun with this, and others have taken it over.
 * Whether the secret is right is found out with a token that is made up.
 *
 * @since 0.1.0
 */
export const siteverify = ({
  address,
  secret,
  siteKey,
}: {
  readonly address: string;
  readonly secret: Redacted.Redacted;
  readonly siteKey: string;
}): Effect.Effect<CaptchaService, never, Http> =>
  Effect.map(Http, ({ verifying }) => {
    const verify: CaptchaService["verify"] = Effect.fnUntraced(function* ({ ip, token }) {
      const answer = yield* exchange(
        verifying,
        HttpClientRequest.post(address, { acceptJson: true }).pipe(
          HttpClientRequest.bodyUrlParams({
            secret: Redacted.value(secret),
            response: token,
            sitekey: siteKey,
            ...(ip === null ? {} : { remoteip: ip }),
          }),
        ),
      );
      // A token or a secret that is wrong may be answered with 400, and says so all the same.
      if (!isSuccess(answer) && answer.status !== 400) return yield* unreachable(`${answer.status}`);
      const { "error-codes": codes = [], success } = yield* json(Verdict)(answer);
      const wrong = Array.intersection(codes, wrongSecrets);
      return Array.isReadonlyArrayNonEmpty(wrong) ? yield* refused(Array.join(wrong, ", ")) : success;
    });
    return { siteKey, verify, trial: Effect.asVoid(verify({ token: madeUp, ip: null })) };
  });
