/** Why another system did not do what it was asked to. */
import { Effect, Schema } from "effect";

import { Refused, Rule } from "#domain/Errors";
import { FailureCause } from "#domain/Payments";
import { Fingerprint } from "#domain/Servers";

/** What staff have to choose anew for a system that was reached, but not in the way that it wants. */
export const Remedy = Rule.pick(["mail_server_without_tls", "mail_server_without_starttls", "mail_server_silent"]);
export type Remedy = typeof Remedy.Type;

export class ModuleError extends Schema.TaggedError<ModuleError, { readonly brand: unique symbol }>()("ModuleError", {
  /**
   * - `Unreachable`: there was no answer, or one that makes no sense. It may work later.
   * - `Refused`: the system said no, and will say so again.
   * - `Unsupported`: the system has no such function.
   */
  reason: Schema.Literals(["Unreachable", "Refused", "Unsupported"]),
  /** In the words of the other system, without any secret. */
  detail: Schema.String,
  /** Why a payment was declined, for whoever pays, if a payment provider told it. */
  cause: Schema.optionalKey(FailureCause),
  /** What says better than the words of the other system what is to be done. */
  remedy: Schema.optionalKey(Remedy),
  /** The certificate that a server showed in place of the one that staff trust. */
  certificate: Schema.optionalKey(Fingerprint),
  /** What staff call the system, once it is known which one was asked. */
  system: Schema.optionalKey(Schema.String),
}) {
  /** What the log says of it, which knows an error by nothing else. */
  override get message() {
    return `${this.reason}: ${this.detail}`;
  }
}

export const isModuleError = Schema.is(ModuleError);

/** The same, which says as well what staff call the system. */
export const ofSystem = ({ cause, certificate, detail, reason, remedy }: ModuleError, system: string) =>
  new ModuleError({
    reason,
    detail,
    system,
    ...(cause !== undefined && { cause }),
    ...(remedy !== undefined && { remedy }),
    ...(certificate !== undefined && { certificate }),
  });

const rules = {
  Unsupported: "module_unavailable",
  Refused: "module_refused",
  Unreachable: "module_unreachable",
} as const;

/** The rule by which something is refused here that another system did not do. */
export const ruleOf = ({ reason }: ModuleError) => rules[reason];

/** The same for staff, who learn what the other system said, so that they can do something about it. */
export const refusalOf = (error: ModuleError) => {
  const { detail, remedy, system } = error;
  if (remedy !== undefined) return new Refused({ rule: remedy });
  return new Refused({ rule: ruleOf(error), detail, ...(system === undefined ? {} : { system }) });
};

export const isRefusal = ({ reason }: ModuleError): boolean => reason === "Refused";

export const refused = (detail: string, cause?: FailureCause) =>
  Effect.fail(new ModuleError({ reason: "Refused", detail, ...(cause === undefined ? {} : { cause }) }));
export const unreachable = (detail: string) => Effect.fail(new ModuleError({ reason: "Unreachable", detail }));
/**
 * What answered is the right system, but it says something else than its documentation does. So it is its version that
 * staff have to look at, and not its address.
 */
export const undocumented = unreachable(
  "The API did not answer as it is documented to. Check whether the version of the system is one that wsctl supports.",
);
export const unsupported = (detail: string) => Effect.fail(new ModuleError({ reason: "Unsupported", detail }));
