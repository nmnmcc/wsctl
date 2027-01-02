/** Certificates that are bought of a supplier and sold as services: what one is for, how its names are proven, and what came of it. */
import { Array, DateTime, Number, pipe, Schema, SchemaTransformation, String } from "effect";

import { ServiceId, SiteCertificateId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { expects, fitting } from "./Problem.ts";
import { Registrant } from "./Registrant.ts";
import { Email, HostName, Line, toAscii } from "./Text.ts";

/** What an authority looks into before it issues a certificate: who has the names, or also who the company is. */
export const Validation = Schema.Literals(["domain", "organization", "extended"]);
export type Validation = typeof Validation.Type;

/** How somebody shows an authority that a name is theirs: with a record, with a file on the website, or with a link in a mail. */
export const ProofKind = Schema.Literals(["dns", "file", "mail"]);
export type ProofKind = typeof ProofKind.Type;

const isHostName = Schema.is(HostName);
const wildcard = "*.";

/** The name that a name in a certificate stands for, or below which it stands for all. */
export const baseOf = (name: string): string => String.replace(/^\*\./, "")(name);
export const isWildcard = String.startsWith(wildcard);

/** A name in a certificate. One that begins with `*.` stands for every name directly below another one. */
export const CertificateName = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) => {
        const name = String.trim(text);
        return isWildcard(name) ? `${wildcard}${toAscii(baseOf(name))}` : toAscii(name);
      },
      encode: (text) => text,
    }),
  ),
)
  .check(Schema.makeFilter((name) => isHostName(baseOf(name)), expects("host")))
  .pipe(Schema.brand("CertificateName"));
export type CertificateName = typeof CertificateName.Type;

/** Whether a certificate with some names is one for a host. Authorities put a name also in if all names below it are. */
export const isFor = (names: ReadonlyArray<string>, host: string): boolean =>
  Array.some(
    names,
    (name) =>
      baseOf(name) === host ||
      (isWildcard(name) &&
        pipe(host, String.endsWith(`.${baseOf(name)}`)) &&
        !pipe(host, String.slice(0, -baseOf(name).length - 1), String.includes("."))),
  );

const Count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 250 }));

/** Whether names in a certificate can begin with `*.`, or whether each of them has to. */
export const Wildcards = Schema.Literals(["none", "any", "only"]);

/** A certificate that a supplier sells. */
export const CertificateOffer = Schema.Struct({
  /** What the supplier calls it among its own. */
  code: Line,
  name: Line,
  validation: Validation,
  /** For how many months it can be bought at once. In that time it is issued as often as is needed. */
  months: Schema.NonEmptyArray(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120 }))),
  /** How many names come with it, and how many it can have at most. */
  names: Schema.Struct({ included: Count, most: Count }),
  wildcards: Wildcards,
  proofs: Schema.NonEmptyArray(ProofKind),
});
export type CertificateOffer = typeof CertificateOffer.Type;

/** What a supplier sells, for whoever makes a product of it. */
export const SupplierOffers = Schema.Struct({ supplier: ModuleName, offers: Schema.Array(CertificateOffer) });
export type SupplierOffers = typeof SupplierOffers.Type;

/** How many names a service can have in its certificate: those that come with it, or as many as were bought. */
export const namesOf = ({ names: { included, most } }: CertificateOffer, quantity: number): number =>
  Number.clamp(quantity, { minimum: included, maximum: most });

/** How a name is proven. Whether it has to have `*.` decides, as no file can show that all names below another are somebody's. */
export const proofsFor = ({ proofs }: CertificateOffer, names: ReadonlyArray<string>): ReadonlyArray<ProofKind> =>
  Array.some(names, isWildcard) ? Array.filter(proofs, (proof) => proof !== "file") : proofs;

/** A request for a certificate as programs write it, which has no secret in it. */
export const RequestText = Schema.String.pipe(Schema.decode(SchemaTransformation.trim())).check(
  Schema.isMaxLength(16_384),
  Schema.isPattern(
    /^-----BEGIN (NEW )?CERTIFICATE REQUEST-----[\sA-Za-z0-9+/=]+-----END (NEW )?CERTIFICATE REQUEST-----$/,
    expects("certificate_request"),
  ),
);

/** The mailboxes of a domain that an authority takes to belong to whoever has it. */
export const approvers = ["admin", "administrator", "hostmaster", "postmaster", "webmaster"] as const;

/** Whether an authority may send its link for some names to an address: one of these mailboxes at each of them, or above it. */
export const isApprover = (address: string, names: ReadonlyArray<string>): boolean => {
  const [mailbox, domain = ""] = String.split(address, "@");
  return (
    Array.some(approvers, (one) => one === mailbox) &&
    Array.every(names, (name) => pipe(`.${baseOf(name)}`, String.endsWith(`.${domain}`)))
  );
};

/** What a certificate is made of. */
export const CertificateMatter = Schema.TaggedUnion({
  /** wsctl makes the key and the request, and can put the certificate where the website is. */
  Names: {
    names: Schema.Array(CertificateName).check(Schema.isMinLength(1), Schema.isMaxLength(250), Schema.isUnique()),
  },
  /** The request was made where the key is, and says for which names. */
  Request: { request: RequestText },
});
export type CertificateMatter = typeof CertificateMatter.Type;

/** What a customer says of the certificate that they have bought. */
export const CertificateOrder = Schema.Struct({
  matter: CertificateMatter,
  proof: ProofKind,
  /** Where the link goes if the names are proven by mail. */
  approver: Schema.NullOr(Email),
  /** Who asks for it, if not the customer as their account says. An authority that looks into a company looks into this one. */
  applicant: Schema.NullOr(Registrant),
  /** The service at whose panel it is installed. Nothing if the customer sees to that. */
  placeId: Schema.NullOr(ServiceId),
}).check(
  fitting("approver", "approver", ({ approver, matter, proof }) =>
    proof === "mail"
      ? approver !== null && isApprover(approver, matter._tag === "Names" ? matter.names : [])
      : approver === null,
  ),
);
export type CertificateOrder = typeof CertificateOrder.Type;

/** What has to be somewhere for an authority to believe that a name is somebody's. */
export const Proof = Schema.TaggedUnion({
  Record: { name: CertificateName, host: Schema.String, type: Schema.Literals(["CNAME", "TXT"]), value: Schema.String },
  File: { name: CertificateName, address: Schema.String, content: Schema.String },
  Mail: { name: CertificateName, address: Schema.String },
});
export type Proof = typeof Proof.Type;

/** How a certificate is asked for: bought, issued anew within an order that is paid, or bought again after that. */
export const CertificateWay = Schema.Literals(["order", "reissue", "renewal"]);
export type CertificateWay = typeof CertificateWay.Type;

/** Where a certificate is on its way, or what came of it. */
export const CertificateStep = Schema.Literals(["ordering", "proving", "done", "refused"]);
export type CertificateStep = typeof CertificateStep.Type;
export const isOver = Schema.is(CertificateStep.pick(["done", "refused"]));

/** A certificate that is there. */
export const IssuedCertificate = Schema.Struct({
  id: SiteCertificateId,
  names: Schema.Array(CertificateName),
  issuer: Schema.String,
  validFrom: Schema.DateTimeUtc,
  validUntil: Schema.DateTimeUtc,
  /** Whether its key is kept here. Without this, it is where the request was made. */
  hasKey: Schema.Boolean,
  /** The domain of the service at whose panel it is installed. */
  installedAt: Schema.NullOr(HostName),
});
export type IssuedCertificate = typeof IssuedCertificate.Type;

/** A certificate that is being issued, or that could not be. */
export const CertificateRun = Schema.Struct({
  id: SiteCertificateId,
  names: Schema.Array(CertificateName),
  step: CertificateStep,
  proofs: Schema.Array(Proof),
  /** Whether wsctl has entered the records itself. */
  isEntered: Schema.Boolean,
  startedAt: Schema.DateTimeUtc,
});
export type CertificateRun = typeof CertificateRun.Type;

/** A hosting service at whose panel a certificate can be installed. */
export const CertificatePlace = Schema.Struct({ id: ServiceId, domain: HostName });
export type CertificatePlace = typeof CertificatePlace.Type;

/** What there is about the certificate of a service. */
export const SiteCertificates = Schema.Struct({
  offer: CertificateOffer,
  /** How many names it can have. */
  names: Schema.Int,
  /** The domain that the service was ordered for. */
  domain: Schema.NullOr(HostName),
  current: Schema.NullOr(IssuedCertificate),
  /** The one that is under way, or that was refused last. */
  run: Schema.NullOr(CertificateRun),
  /** How another one can be had now. One that is issued anew has the same names. Nothing if none can be had. */
  way: Schema.NullOr(CertificateWay),
  places: Schema.Array(CertificatePlace),
  /** Whoever asks for it unless somebody else is named. Nothing if the account lacks something that an authority wants to know. */
  applicant: Schema.NullOr(Schema.toEncoded(Registrant)),
  /** When wsctl has another one issued by itself. Nothing if it does not. */
  renewsAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type SiteCertificates = typeof SiteCertificates.Type;

/** The website at whose panel a certificate is installed. Without one, the customer sees to that. */
export const CertificatePlacing = Schema.Struct({ placeId: Schema.NullOr(ServiceId) });

/** The key of a certificate that was made here, for somebody who installs it elsewhere. */
export const ShownKey = Schema.Struct({ key: Schema.Redacted(Schema.String) });

/** The same for staff, with what they need to speak with the supplier. */
export const StaffCertificates = Schema.Struct({
  supplier: ModuleName,
  current: Schema.NullOr(IssuedCertificate),
  run: Schema.NullOr(CertificateRun),
  /** What the supplier calls the order. */
  reference: Schema.NullOr(Schema.String),
  /** What the supplier or the panel has said last, if it refused something. */
  trouble: Schema.NullOr(Schema.String),
  /** Until when it can be issued again at no cost. */
  orderUntil: Schema.NullOr(Schema.DateTimeUtc),
});
export type StaffCertificates = typeof StaffCertificates.Type;

/** So long before its end a certificate is followed by another one: a third of its time, and 30 days at most. */
const longest = 30;
export const renewalOf = (validFrom: DateTime.Utc, validUntil: DateTime.Utc): DateTime.Utc => {
  const third = (validUntil.epochMilliseconds - validFrom.epochMilliseconds) / 3;
  return DateTime.subtract(validUntil, { milliseconds: Math.min(third, longest * 24 * 60 * 60 * 1000) });
};
