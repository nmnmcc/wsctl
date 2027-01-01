/**
 * Requests for certificates, in the form that authorities take, and the certificates that come of them. A request has the
 * key that it is for and the names, and is signed with the other half of that key, which nobody needs to see.
 */
import { Attributes, CertificationRequest, CertificationRequestInfo } from "@peculiar/asn1-csr";
import { AsnConvert, OctetString } from "@peculiar/asn1-schema";
import {
  AlgorithmIdentifier,
  Attribute,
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
  SubjectPublicKeyInfo,
} from "@peculiar/asn1-x509";
import { Array, DateTime, Effect, Option, pipe, Redacted, Schema, String } from "effect";
import { Digest, KeyFormat, Signature } from "effect/crypto";
import { Base64, Hex } from "effect/encoding";

import { Refused } from "#domain/Errors";
import { CertificateName } from "#domain/SiteCertificates";

/** Every panel and every program takes such a key. */
const usual = Signature.rsaPkcs1v15({ hash: Digest.sha256, modulusLength: 2048 });

const commonName = "2.5.4.3";
const extensionRequest = "1.2.840.113549.1.9.14";
const sha256WithRsa = "1.2.840.113549.1.1.11";
/** What a key of RSA is called, and how long the shortest is that an authority takes: 2048 bits. */
const rsa = "1.2.840.113549.1.1.1";
const shortestKey = 256;
/** The NULL that stands where RSA has no parameters. */
const nothing = new Uint8Array([5, 0]).buffer;
/** No name in the subject may be longer. */
const longestCommonName = 64;

const pemOf = (label: string, der: Uint8Array): string => {
  const lines = String.replace(/.{64}(?=.)/g, "$&\n")(Base64.encode(der));
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
};

/** What stands in each block of a text in PEM. */
const blocksOf = (pem: string): ReadonlyArray<Uint8Array> =>
  pipe(
    pem,
    String.matchAll(/-----BEGIN [A-Z ]+-----([\sA-Za-z0-9+/=]+)-----END [A-Z ]+-----/g),
    Array.fromIterable,
    Array.filterMap(([, text = ""]) => Base64.decode(String.replace(/\s/g, "")(text))),
  );

const namesAmong = (extensions: ReadonlyArray<Extension>): ReadonlyArray<string> =>
  pipe(
    extensions,
    Array.filter(({ extnID }) => extnID === id_ce_subjectAltName),
    Array.flatMap(({ extnValue }) => [...AsnConvert.parse(extnValue.buffer, SubjectAlternativeName)]),
    Array.flatMap(({ dNSName }) => Array.fromNullishOr(dNSName)),
  );

const commonNamesOf = (subject: Name): ReadonlyArray<string> =>
  pipe(
    [...subject],
    Array.flatMap((parts) => [...parts]),
    Array.filter(({ type }) => type === commonName),
    Array.map(({ value }) => value.toString()),
  );

const isName = Schema.is(CertificateName);
/** The names as they are written here, each once. What stands there beside them, such as a sentence, is no name. */
const namesIn = (subject: Name, extensions: Iterable<Extension> = []): ReadonlyArray<CertificateName> =>
  pipe(
    [...commonNamesOf(subject), ...namesAmong([...extensions])],
    Array.map(String.toLowerCase),
    Array.filter(isName),
    Array.dedupe,
  );

const extensionsOf = ({ attributes = new Attributes() }: Partial<CertificationRequestInfo>) =>
  pipe(
    [...attributes],
    Array.filter(({ type }) => type === extensionRequest),
    Array.flatMap(({ values }) => values),
    Array.flatMap((value) => [...AsnConvert.parse(value, Extensions)]),
  );

const keyIn = (key: SubjectPublicKeyInfo): string => Hex.encode(new Uint8Array(AsnConvert.serialize(key)));

/** A request with a new key for some names. */
export const make = Effect.fn("CertificateRequests.make")(function* (names: ReadonlyArray<CertificateName>) {
  const signature = yield* Signature.Signature;
  const { privateKey, publicKey } = yield* signature.generateKeyPair(usual);
  const spki = yield* KeyFormat.encode(KeyFormat.spki, publicKey);
  const all = new SubjectAlternativeName(Array.map(names, (dNSName) => new GeneralName({ dNSName })));
  const wanted = new Extensions([
    new Extension({
      extnID: id_ce_subjectAltName,
      extnValue: new OctetString(AsnConvert.serialize(all)),
    }),
  ]);
  const subject = new Name(
    Array.map(
      Array.filter(Array.take(names, 1), (name) => name.length <= longestCommonName),
      (utf8String) =>
        new RelativeDistinguishedName([
          new AttributeTypeAndValue({ type: commonName, value: new AttributeValue({ utf8String }) }),
        ]),
    ),
  );
  const certificationRequestInfo = new CertificationRequestInfo({
    subject,
    subjectPKInfo: AsnConvert.parse(spki, SubjectPublicKeyInfo),
    attributes: new Attributes([new Attribute({ type: extensionRequest, values: [AsnConvert.serialize(wanted)] })]),
  });
  const signed = yield* signature.sign(privateKey, new Uint8Array(AsnConvert.serialize(certificationRequestInfo)));
  const request = new CertificationRequest({
    certificationRequestInfo,
    signatureAlgorithm: new AlgorithmIdentifier({ algorithm: sha256WithRsa, parameters: nothing }),
    signature: new Uint8Array(signed).buffer,
  });
  return {
    request: pemOf("CERTIFICATE REQUEST", new Uint8Array(AsnConvert.serialize(request))),
    key: Redacted.make(yield* KeyFormat.encode(KeyFormat.pem(KeyFormat.pkcs8), privateKey)),
  };
}, Effect.orDie);

/** What a request or a certificate says of whom it is for. */
export interface Held {
  readonly names: ReadonlyArray<CertificateName>;
  /** The public key, by which both are known to belong together. */
  readonly key: string;
}

const unreadable = new Refused({ rule: "certificate_request" });

/** Reads a request that somebody has made elsewhere. One without names, or with a key that no authority takes, is refused. */
export const read = Effect.fn("CertificateRequests.read")(function* (text: string) {
  const der = yield* Effect.fromOption(Array.head(blocksOf(text)), () => unreadable);
  const held = yield* Effect.try({
    try: () => {
      const { certificationRequestInfo: info } = AsnConvert.parse(der, CertificationRequest);
      const { algorithm, subjectPublicKey } = info.subjectPKInfo;
      const isShort = algorithm.algorithm === rsa && subjectPublicKey.byteLength < shortestKey;
      const found: Held = { names: namesIn(info.subject, extensionsOf(info)), key: keyIn(info.subjectPKInfo) };
      return { ...found, isShort };
    },
    catch: () => unreadable,
  });
  const { isShort, key, names } = held;
  return isShort || !Array.isReadonlyArrayNonEmpty(names) ? yield* unreadable : { names, key };
});

/** A certificate that was issued, as it says itself. */
export interface Issued extends Held {
  /** The organization that issued it, or its common name. */
  readonly issuer: string;
  readonly validFrom: DateTime.Utc;
  readonly validUntil: DateTime.Utc;
}

const organization = "2.5.4.10";

const issuerIn = (name: Name): string => {
  const parts = Array.flatMap([...name], (some) => [...some]);
  const said = (wanted: string) => Array.findFirst(parts, ({ type }) => type === wanted);
  return pipe(
    said(organization),
    Option.orElse(() => said(commonName)),
    Option.match({ onNone: () => "", onSome: ({ value }) => value.toString() }),
  );
};

/** Reads the first certificate of a chain, which is the one that somebody has asked for. Nothing if it cannot be read. */
export const issuedIn = (chain: string): Option.Option<Issued> =>
  Option.flatMap(
    Array.head(blocksOf(chain)),
    Option.liftThrowable((der) => {
      const { extensions, issuer, subject, subjectPublicKeyInfo, validity } = AsnConvert.parse(
        der,
        Certificate,
      ).tbsCertificate;
      return {
        names: namesIn(subject, extensions),
        key: keyIn(subjectPublicKeyInfo),
        issuer: issuerIn(issuer),
        validFrom: DateTime.makeUnsafe(validity.notBefore.getTime()),
        validUntil: DateTime.makeUnsafe(validity.notAfter.getTime()),
      };
    }),
  );

/** Each certificate of a chain in a text of its own, in their order. */
export const parts = (chain: string): ReadonlyArray<string> =>
  Array.map(blocksOf(chain), (der) => pemOf("CERTIFICATE", der));
