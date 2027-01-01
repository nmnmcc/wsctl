/** What GoGetSSL is told of a certificate that somebody wants. */
import { type CertificateSupplier, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, pipe, String } from "effect";
import type { UrlParams } from "effect/http";

type Wanted = CertificateSupplier.WantedCertificate;
type Fields = Readonly<Record<string, UrlParams.Coercible>>;

/** What GoGetSSL does not take in names and addresses becomes a space, and an apostrophe the one that it takes. */
const plain = (text: string): string =>
  pipe(text, String.replaceAll("'", "’"), String.replaceAll(/[<>()[\]{}%*&@:;="/|\s]+/g, " "), String.trim);

/** What is asked for and nobody has told. */
const untold = "n/a";

/** Whoever asks for a certificate, in the fields of a role. */
const personIn = (role: "admin" | "tech", applicant: Wanted["applicant"], title: string): Fields => {
  const { city, country, email, familyName, givenName, organization, phone, postcode, state, street, streetMore } =
    Registrar.contactOf(applicant);
  return {
    [`${role}_firstname`]: plain(givenName),
    [`${role}_lastname`]: plain(familyName),
    [`${role}_title`]: title,
    [`${role}_email`]: email,
    [`${role}_phone`]: phone,
    [`${role}_organization`]: organization,
    [`${role}_addressline1`]: plain(`${street} ${streetMore}`),
    [`${role}_city`]: plain(city),
    [`${role}_region`]: plain(state),
    [`${role}_postalcode`]: plain(postcode),
    [`${role}_country`]: country,
  };
};

/** The company that an authority looks into. */
const companyOf = (applicant: Wanted["applicant"]): Fields => {
  const { city, country, organization, phone, postcode, state, street, streetMore } = Registrar.contactOf(applicant);
  if (organization === "") return {};
  return {
    org_name: organization,
    // It wants to know one, and nobody asks a customer for it.
    org_division: untold,
    org_addressline1: plain(`${street} ${streetMore}`),
    org_city: plain(city),
    org_region: plain(state),
    org_postalcode: plain(postcode),
    org_country: country,
    org_phone: phone,
  };
};

const methods = { dns: "dns", file: "http", mail: "email" } as const satisfies Readonly<
  Record<CertificateSupplier.ProofKind, string>
>;

/** What every certificate is made of. */
export const matterOf = ({ approver, names, proof, request }: Wanted): Fields => {
  const others = Array.drop(names, 1);
  return {
    csr: request,
    dcv_method: methods[proof],
    ...(Array.isReadonlyArrayNonEmpty(others) && { dns_names: Array.join(others, ",") }),
    ...(approver !== null && {
      approver_email: approver,
      // One for each of the other names, which may be the same.
      ...(Array.isReadonlyArrayNonEmpty(others) && {
        approver_emails: Array.join(
          Array.map(others, () => approver),
          ",",
        ),
      }),
    }),
  };
};

/** By what wsctl knows its own orders: what the technical contact is called. */
const ours = "wsctl ";
export const titleOf = (key: string): string => `${ours}${key}`;
export const isOurs = String.startsWith(ours);

/** An order for a certificate, which says by what wsctl knows it. */
export const orderOf = (wanted: Wanted): Fields => {
  const { applicant, code, key, months } = wanted;
  return {
    product_id: code,
    period: months,
    server_count: 1,
    ...matterOf(wanted),
    ...personIn("admin", applicant, untold),
    ...personIn("tech", applicant, titleOf(key)),
    ...companyOf(applicant),
  };
};
