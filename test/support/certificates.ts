/** An authority that is played: what proves a name to it, and the certificates that it issues for requests. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- What checks a certificate must not share its mistakes.
import { createPrivateKey, X509Certificate } from "node:crypto";

import { CertificationRequest } from "@peculiar/asn1-csr";
import { AsnConvert, OctetString } from "@peculiar/asn1-schema";
import {
  AlgorithmIdentifier,
  AttributeTypeAndValue,
  AttributeValue,
  Certificate,
  Extension,
  Extensions,
  GeneralName,
  id_ce_subjectAltName,
  Name,
  RelativeDistinguishedName,
  SubjectAlternativeName,
  TBSCertificate,
  Validity,
  Version,
} from "@peculiar/asn1-x509";
import { Array, DateTime, Redacted, Result, String } from "effect";
import { Base64 } from "effect/encoding";

import { baseOf, type CertificateName, type CertificateOffer, type Proof } from "#domain/SiteCertificates";
import type { CertificateState, WantedCertificate } from "#server/modules/CertificateSupplier";

/** What the supplier was asked for, and what has become of it. */
export interface Bought {
  readonly wanted: WantedCertificate;
  readonly state: CertificateState;
}

/** A certificate for up to three names, which is bought for a year or two. */
export const offer: CertificateOffer = {
  code: "simple",
  name: "Simple SSL",
  validation: "domain",
  months: [12, 24],
  names: { included: 2, most: 3 },
  wildcards: "any",
  proofs: ["dns", "file", "mail"],
};

/** What has to be where for some names, which are proven all at once below the same one. */
export const proofsOf = ({ approver, names, proof }: WantedCertificate): ReadonlyArray<Proof> =>
  Array.map(
    Array.dedupeWith(names, (one, other) => baseOf(one) === baseOf(other)),
    (name): Proof => {
      const host = baseOf(name);
      return proof === "dns"
        ? { _tag: "Record", name, host: `_proof.${host}`, type: "CNAME", value: "one.authority.example" }
        : proof === "file"
          ? { _tag: "File", name, address: `http://${host}/.well-known/pki-validation/one.txt`, content: "one" }
          : { _tag: "Mail", name, address: approver ?? "" };
    },
  );

/** Whether a key is the one that a certificate is for. */
export const isKeyOf = (certificate: string, key: Redacted.Redacted): boolean =>
  new X509Certificate(certificate).checkPrivateKey(createPrivateKey(Redacted.value(key)));

export const derOf = (pem: string): Uint8Array =>
  Result.getOrThrow(Base64.decode(String.replace(/-----[A-Z ]+-----|\s/g, "")(pem)));

const nameOf = (type: string, utf8String: string) =>
  new Name([
    new RelativeDistinguishedName([new AttributeTypeAndValue({ type, value: new AttributeValue({ utf8String }) })]),
  ]);
const commonName = "2.5.4.3";
const organization = "2.5.4.10";

/** Nobody looks here who has signed a certificate. */
const unsigned = new Uint8Array(256).fill(7);

/** The certificate for a request, and the one of the authority above it. */
export const chainFor = (
  request: string,
  names: ReadonlyArray<CertificateName | string>,
  validFrom: DateTime.Utc,
  validUntil: DateTime.Utc,
): string => {
  const { subjectPKInfo } = AsnConvert.parse(derOf(request), CertificationRequest).certificationRequestInfo;
  const signature = new AlgorithmIdentifier({
    algorithm: "1.2.840.113549.1.1.11",
    parameters: new Uint8Array([5, 0]).buffer,
  });
  const pemOf = (subject: Name, extensions?: Extensions) => {
    const tbsCertificate = new TBSCertificate({
      version: Version.v3,
      serialNumber: new Uint8Array([1, 2, 3]).buffer,
      signature,
      issuer: nameOf(organization, "Played Authority"),
      validity: new Validity({
        notBefore: DateTime.toDateUtc(validFrom),
        notAfter: DateTime.toDateUtc(validUntil),
      }),
      subject,
      subjectPublicKeyInfo: subjectPKInfo,
      ...(extensions !== undefined && { extensions }),
    });
    const whole = new Certificate({
      tbsCertificate,
      signatureAlgorithm: signature,
      signatureValue: unsigned.buffer,
    });
    const text = Base64.encode(new Uint8Array(AsnConvert.serialize(whole)));
    return `-----BEGIN CERTIFICATE-----\n${text}\n-----END CERTIFICATE-----\n`;
  };
  const all = new SubjectAlternativeName(Array.map(names, (dNSName) => new GeneralName({ dNSName })));
  const extension = new Extension({
    extnID: id_ce_subjectAltName,
    extnValue: new OctetString(AsnConvert.serialize(all)),
  });
  return `${pemOf(nameOf(commonName, names[0] ?? ""), new Extensions([extension]))}${pemOf(nameOf(organization, "Played Authority"))}`;
};
