/** Services that say how likely an order is a fraud. */
import type { DateTime, Effect } from "effect";

import type { Whereabouts } from "#domain/Address";
import type { Finding } from "#domain/Assessments";
import type { Money } from "#domain/Money";
import type { Phone } from "#domain/Phone";
import type { Email } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** An order that a customer has placed, and what wsctl knows of who that is. A service is told no more of it than it needs. */
export interface Placed {
  /** The number of the order. */
  readonly number: string;
  readonly total: Money;
  readonly placedAt: DateTime.Utc;
  /** From where it was placed, if that is known. */
  readonly ip: string | null;
  readonly customer: {
    /** By what the customer can be told from others. It says nothing of who that is. */
    readonly id: string;
    readonly name: string;
    /** Empty if there is none. */
    readonly company: string;
    readonly phone: Phone | null;
    readonly where: Whereabouts | null;
  };
  /** The address of whoever ordered, and whether they have shown that they read the mails there. */
  readonly email: { readonly address: Email; readonly isConfirmed: boolean } | null;
}

/** What a service says of an order. */
export interface Assessment extends Finding {
  /** Whether staff have to look at the order before anything of it is set up. */
  readonly isSuspicious: boolean;
}

/** A service that assesses orders, opened with the settings of the operator. */
export interface Assessor {
  /** Finds out whether the service lets wsctl in, without telling it of anybody. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  /** Says what it takes an order for. If it cannot be asked at the moment, it fails, and the order waits until it can. */
  readonly assess: (order: Placed) => Effect.Effect<Assessment, ModuleError>;
}

export type AssessorModule = AccountModule<null, Assessor>;
