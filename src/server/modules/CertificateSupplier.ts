/** Companies that sell certificates of an authority, where the operator buys those of customers. */
import type { DateTime, Effect } from "effect";

import type { CertificateName, CertificateOffer, Proof, ProofKind } from "#domain/SiteCertificates";
import type { Email } from "#domain/Text";

import type { PlacedRegistrant } from "../Places.ts";
import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

export { CertificateName } from "#domain/SiteCertificates";
export type { CertificateOffer, Proof, ProofKind } from "#domain/SiteCertificates";

/** A certificate that somebody wants. */
export interface WantedCertificate {
  /** By what the supplier knows the offer. */
  readonly code: string;
  /** For how many months it is bought, which is one of the numbers that the offer names. */
  readonly months: number;
  /** The first one stands in the subject of the certificate. */
  readonly names: ReadonlyArray<CertificateName>;
  /** The request in PEM. It is another one each time, unless it was made elsewhere. */
  readonly request: string;
  readonly proof: ProofKind;
  /** Where the link goes if the names are proven by mail. */
  readonly approver: Email | null;
  readonly applicant: PlacedRegistrant;
  /** By what wsctl knows this purchase. It is the same if the order is made once more. */
  readonly key: string;
  /**
   * When it was ordered the last time, if nobody knows whether that has arrived. What was bought then must be found, or the
   * operator pays twice. Nothing if it is ordered for the first time.
   */
  readonly askedAt: DateTime.Utc | null;
}

/** What becomes of a certificate at the supplier. */
export type CertificateState =
  | {
      /** Not all names are proven yet, or the authority looks into something. */
      readonly _tag: "Proving";
      /** What has to be where, for all names that are not proven. It can be empty for as long as the supplier does not say. */
      readonly proofs: ReadonlyArray<Proof>;
    }
  | {
      readonly _tag: "Issued";
      /** The certificate and those above it up to the authority's own, in PEM, the certificate first. */
      readonly chain: string;
      /** Until when it can be issued again without being bought again. */
      readonly orderUntil: DateTime.Utc;
    }
  /** The authority or the supplier has ended it without a certificate. */
  | { readonly _tag: "Refused"; readonly reason: string };

/** A supplier, opened with the settings of the operator. */
export interface CertificateSupplier {
  /** What it sells that wsctl can order: certificates for names of websites. */
  readonly offers: Effect.Effect<ReadonlyArray<CertificateOffer>, ModuleError>;
  /** Buys a certificate. Answers with what the supplier calls the order. */
  readonly order: (wanted: WantedCertificate) => Effect.Effect<string, ModuleError>;
  /**
   * Has a certificate issued anew within an order that is paid, for the same names, which costs nothing. Answers with what the
   * supplier calls the order from then on.
   */
  readonly reissue: (reference: string, wanted: WantedCertificate) => Effect.Effect<string, ModuleError>;
  /** Buys the next certificate after an order that ends. Without it, that is an order like the first. */
  readonly renew?: (reference: string, wanted: WantedCertificate) => Effect.Effect<string, ModuleError>;
  readonly find: (reference: string) => Effect.Effect<CertificateState, ModuleError>;
  /** Has the authority look again at once whether the names are proven, or send its mail again. Without it, it looks by itself. */
  readonly check?: (reference: string, proof: ProofKind) => Effect.Effect<void, ModuleError>;
  /** Gives up an order of which no certificate has come. One that is only issued anew is never given up, as it has one. */
  readonly cancel: (reference: string) => Effect.Effect<void, ModuleError>;
}

/** A supplier of a plugin. */
export type CertificateSupplierModule = AccountModule<null, CertificateSupplier>;
