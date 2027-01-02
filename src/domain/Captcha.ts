/**
 * Showing that a person is there, before wsctl does what programs would do by
 * the thousand: make accounts, try passwords, order with stolen cards, look up
 * domains. The first way needs nobody else: the browser searches for a number
 * that makes a digest begin with enough zeros, which costs it about a second
 * and wsctl one digest to check. The widget of a service can take its place,
 * which a plugin brings.
 */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { ModuleName } from "./Modules.ts";

/** Where people are asked. */
export const CaptchaPlace = Schema.Literals([
  "checkout",
  "domainSearch",
  "registration",
  "contact",
  "ticket",
  "signIn",
]);
export type CaptchaPlace = typeof CaptchaPlace.Type;

/**
 * The places where whoever comes is nobody yet: they sign in, make an account, or write without one. What they are
 * elsewhere says nothing there.
 */
export const beforeAccount: ReadonlyArray<CaptchaPlace> = ["registration", "contact", "signIn"];

/** Only whoever is not signed in, or everybody. */
export const CaptchaWho = Schema.Literals(["visitors", "everybody"]);
export type CaptchaWho = typeof CaptchaWho.Type;

/** Where people are asked, and which of them. In no place at all, nobody is. */
export const CaptchaInput = Schema.Struct({ places: Schema.Array(CaptchaPlace), who: CaptchaWho });
export type CaptchaInput = typeof CaptchaInput.Type;

export const CaptchaView = Schema.Struct({
  ...CaptchaInput.fields,
  /** The service whose widget people see. If none is on, they get the puzzle of wsctl. */
  service: Schema.NullOr(ModuleName),
});
export type CaptchaView = typeof CaptchaView.Type;

/** How the widget of a service comes to be seen. */
const Opening = Schema.Literals([
  /** It stays out of sight, and shows what it asks above the page by itself. */
  "itself",
  /** It stays out of sight, and says with `before-interactive-callback` that it has something to ask. */
  "asked",
  /** People have to click on it. */
  "always",
]);

/** The widget of a service, as a browser draws it. */
export const Widget = Schema.Struct({
  /** The address of the script of the service. */
  script: Schema.String,
  /** What the script puts on the window, such as `turnstile`. It has `render`, which draws a widget. */
  name: Schema.String,
  /** What `render` is told beside the site key and what is done with a token. */
  options: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])),
  opens: Opening,
  /** What the service gives for the pages. */
  siteKey: Schema.String,
});
export type Widget = typeof Widget.Type;

const checks = {
  /** How often somebody was asked. */
  asked: Schema.Int,
  /** How often they showed it. Whoever did not was turned away, or went. */
  passed: Schema.Int,
};

/** For how many days it is told how often people were asked. */
export const figuredDays = 7;

export const CaptchaFigures = Schema.Struct({
  /** One for each day, the oldest first. */
  days: Schema.Array(Schema.Struct({ day: CalendarDate, ...checks })),
  /** Those where nobody was asked are not there. */
  places: Schema.Array(Schema.Struct({ place: CaptchaPlace, ...checks })),
});
export type CaptchaFigures = typeof CaptchaFigures.Type;

/** What the browser has to solve. Its answer goes back together with the `challenge`, which is good once and for ten minutes. */
export const Puzzle = Schema.TaggedUnion({
  /** A number that makes the digest of `challenge.number` begin with `bits` zero bits. */
  Work: { challenge: Schema.String, bits: Schema.Int },
  /** The token that the widget of a service gives. */
  Widget: { challenge: Schema.String, widget: Widget },
});
export type Puzzle = typeof Puzzle.Type;

/** The header in which a request carries what was solved. */
export const proofHeader = "wsctl-captcha";

/** What is sent for a puzzle: its challenge, a dot, and the number or the token. */
export const proofOf = (challenge: string, answer: number | string): string => `${challenge}.${answer}`;

/** Whether a digest begins with at least that many zero bits. */
export const isSolved = (digest: Uint8Array, bits: number): boolean => {
  const whole = Math.floor(bits / 8);
  const rest = bits % 8;
  const zeros = digest.subarray(0, whole).every((byte) => byte === 0);
  const next = digest[whole] ?? 0;
  return zeros && (rest === 0 || next >> (8 - rest) === 0);
};
