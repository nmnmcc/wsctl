/** Services whose widget finds out in the browser whether somebody is a person. */
import type { Effect } from "effect";

import type { Widget } from "#domain/Captcha";
import type { Words } from "#domain/Modules";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** What wsctl knows of the widget before the operator has an account at its service. */
export interface Nature extends Omit<Widget, "siteKey"> {
  /**
   * From where its script and its frames come, and whom these ask, such as `https://example.com` or
   * `https://*.example.com`. Pages let in nothing from anywhere else.
   */
  readonly hosts: ReadonlyArray<string>;
}

/** A token that the widget has given to a browser, and the address of whoever sends it, if that is known. */
export interface Shown {
  readonly token: string;
  readonly ip: string | null;
}

/** A service that tells people from programs, opened with the settings of the operator. */
export interface CaptchaService {
  /** What the service gives for the pages. Anybody may see it. */
  readonly siteKey: string;
  /** Finds out whether the service lets wsctl in. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  /** Whether a token is good. If the service cannot be asked at the moment, it fails, and wsctl asks a puzzle of its own. */
  readonly verify: (shown: Shown) => Effect.Effect<boolean, ModuleError>;
}

/** What wsctl knows of the service itself. */
interface Known extends Nature {
  /** What the service wants to be said on every page where its widget runs, in every language. Its links are as in Markdown. */
  readonly notice: Words | null;
}

export type CaptchaModule = AccountModule<Known, CaptchaService>;
