// oxlint-disable-next-line effecttsgo/node-builtin-import -- What checks a request must not share its mistakes.
import { webcrypto } from "node:crypto";

import { NodeCrypto } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { Attributes, CertificationRequest, CertificationRequestInfo } from "@peculiar/asn1-csr";
import { AsnConvert, OctetString } from "@peculiar/asn1-schema";
import {
  Attribute,
  AttributeTypeAndValue,
  AttributeValue,
  Extension,
  Extensions,
  GeneralName,
  id_ce_subjectAltName,
  Name,
  RelativeDistinguishedName,
  SubjectAlternativeName,
  SubjectPublicKeyInfo,
} from "@peculiar/asn1-x509";
import { Array, DateTime, Effect, Option, Redacted, Schema, String } from "effect";
import { Base64 } from "effect/encoding";

import { Refused } from "#domain/Errors";
import { CertificateName } from "#domain/SiteCertificates";
import * as CertificateRequests from "#server/CertificateRequests";

import { chainFor, derOf, isKeyOf } from "../support/certificates.ts";

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here are names.
const names = Schema.decodeSync(Schema.Array(CertificateName));
const from = DateTime.makeUnsafe("2025-01-15T00:00:00Z");
const until = DateTime.makeUnsafe("2025-08-03T00:00:00Z");
const refused = new Refused({ rule: "certificate_request" });
const signing = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

const called = (text: string) =>
  new Name([
    new RelativeDistinguishedName([
      new AttributeTypeAndValue({ type: "2.5.4.3", value: new AttributeValue({ utf8String: text }) }),
    ]),
  ]);

/** What a request asks beside its subject: a certificate for these. */
const wanting = (...all: ReadonlyArray<ConstructorParameters<typeof GeneralName>[0]>) => {
  const wanted = new SubjectAlternativeName(Array.map(all, (one) => new GeneralName(one)));
  const extnValue = new OctetString(AsnConvert.serialize(wanted));
  const extensions = new Extensions([new Extension({ extnID: id_ce_subjectAltName, extnValue })]);
  const values = [AsnConvert.serialize(extensions)];
  return new Attributes([new Attribute({ type: "1.2.840.113549.1.9.14", values })]);
};

/** A request for example.com as another program makes it, with a key of some length, in which something else may stand. */
const elsewhere = Effect.fnUntraced(function* (
  bits: number,
  values: Partial<Pick<CertificationRequestInfo, "attributes" | "subject">> = {},
) {
  const usual = { ...signing, publicExponent: new Uint8Array([1, 0, 1]), modulusLength: bits };
  const { publicKey } = yield* Effect.promise(() => webcrypto.subtle.generateKey(usual, true, ["sign", "verify"]));
  const spki = yield* Effect.promise(() => webcrypto.subtle.exportKey("spki", publicKey));
  const { request } = yield* CertificateRequests.make(names(["example.com"]));
  const { certificationRequestInfo: info, ...whole } = AsnConvert.parse(derOf(request), CertificationRequest);
  const changed = new CertificationRequestInfo({
    subject: info.subject,
    attributes: info.attributes,
    ...values,
    subjectPKInfo: AsnConvert.parse(spki, SubjectPublicKeyInfo),
  });
  const der = AsnConvert.serialize(new CertificationRequest({ ...whole, certificationRequestInfo: changed }));
  return `-----BEGIN CERTIFICATE REQUEST-----\n${Base64.encode(new Uint8Array(der))}\n-----END CERTIFICATE REQUEST-----`;
});

/** Whether the key that a request is for has signed it. */
const isSigned = Effect.fnUntraced(function* (request: string) {
  const { certificationRequestInfo, signature } = AsnConvert.parse(derOf(request), CertificationRequest);
  const spki = AsnConvert.serialize(certificationRequestInfo.subjectPKInfo);
  const key = yield* Effect.promise(() => webcrypto.subtle.importKey("spki", spki, signing, false, ["verify"]));
  const signed = AsnConvert.serialize(certificationRequestInfo);
  return yield* Effect.promise(() => webcrypto.subtle.verify(signing, key, signature, signed));
});

it.layer(NodeCrypto.layer)("A request for a certificate", (test) => {
  test.effect("has all names and is signed with the key that comes with it", () =>
    Effect.gen(function* () {
      const wanted = names(["example.com", "www.example.com", "*.shop.example.com"]);
      const { key, request } = yield* CertificateRequests.make(wanted);
      assert.isTrue(yield* isSigned(request));
      assert.deepStrictEqual((yield* CertificateRequests.read(request)).names, wanted);
      const [leaf = ""] = CertificateRequests.parts(chainFor(request, wanted, from, until));
      assert.isTrue(isKeyOf(leaf, key));
      const other = yield* CertificateRequests.make(wanted);
      assert.notStrictEqual(Redacted.value(other.key), Redacted.value(key), "every request has a key of its own");
    }),
  );

  test.effect("is also made for a name that is too long for its subject", () =>
    Effect.gen(function* () {
      const wanted = names([`${String.repeat(60)("a")}.example.com`]);
      const { request } = yield* CertificateRequests.make(wanted);
      assert.isTrue(yield* isSigned(request));
      assert.deepStrictEqual((yield* CertificateRequests.read(request)).names, wanted);
    }),
  );

  test.effect("that was made elsewhere is refused without a name, with a short key, or if it is none", () =>
    Effect.gen(function* () {
      const good = yield* CertificateRequests.read(yield* elsewhere(2048));
      assert.deepStrictEqual(good.names, names(["example.com"]));
      const nameless = { subject: new Name([]), attributes: new Attributes() };
      for (const request of [yield* elsewhere(1024), yield* elsewhere(2048, nameless)]) {
        assert.deepStrictEqual(yield* Effect.flip(CertificateRequests.read(request)), refused);
      }
      const text = "-----BEGIN CERTIFICATE REQUEST-----\nAAAA\n-----END CERTIFICATE REQUEST-----";
      assert.deepStrictEqual(yield* Effect.flip(CertificateRequests.read(text)), refused);
    }),
  );

  test.effect(
    "that was made elsewhere is refused if it names anything that is no host, as the authority reads all of it",
    () =>
      Effect.gen(function* () {
        const both = yield* elsewhere(2048, {
          subject: called("WWW.example.com"),
          attributes: wanting({ dNSName: "example.com" }, { dNSName: "www.example.com" }),
        });
        assert.deepStrictEqual(
          (yield* CertificateRequests.read(both)).names,
          names(["www.example.com", "example.com"]),
        );
        const host = { dNSName: "example.com" };
        for (const values of [
          { subject: called("Analytical Engines Ltd") },
          { attributes: wanting(host, { dNSName: "example.com/shop" }) },
          { attributes: wanting(host, { dNSName: "intranet" }) },
          { attributes: wanting(host, { iPAddress: "203.0.113.7" }) },
          { attributes: wanting(host, { rfc822Name: "ada@example.com" }) },
        ]) {
          const request = yield* elsewhere(2048, values);
          assert.deepStrictEqual(yield* Effect.flip(CertificateRequests.read(request)), refused);
        }
      }),
  );

  test.effect("has become a certificate that says itself for which key it is, by whom, and how long", () =>
    Effect.gen(function* () {
      const wanted = names(["example.com", "www.example.com"]);
      const { request } = yield* CertificateRequests.make(wanted);
      const read = yield* Effect.fromOption(CertificateRequests.issuedIn(chainFor(request, wanted, from, until)));
      assert.deepStrictEqual(read, {
        key: (yield* CertificateRequests.read(request)).key,
        issuer: "Played Authority",
        validFrom: from,
        validUntil: until,
      });
      assert.isTrue(Option.isNone(CertificateRequests.issuedIn("no certificate")));
      assert.deepStrictEqual(Array.length(CertificateRequests.parts(chainFor(request, wanted, from, until))), 2);
    }),
  );
});
