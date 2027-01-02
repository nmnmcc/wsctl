/**
 * The register of companies of Norway in Brønnøysund. Everybody may ask it, and it says of each company whether it is
 * registered for VAT.
 *
 * @see https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html
 */
import { Authority, Failure, Http } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

const address = "https://data.brreg.no/enhetsregisteret/api/enheter";

/** A company. Of one that is deleted there is little more than its name. */
const Company = Schema.Struct({
  navn: Schema.String,
  registrertIMvaregisteret: Schema.optionalKey(Schema.Boolean),
  slettedato: Schema.optionalKey(Schema.String),
  forretningsadresse: Schema.optionalKey(
    Schema.Struct({
      adresse: Schema.optionalKey(Schema.Array(Schema.NullOr(Schema.String))),
      postnummer: Schema.optionalKey(Schema.String),
      poststed: Schema.optionalKey(Schema.String),
      landkode: Schema.optionalKey(Schema.String),
    }),
  ),
});

const addressOf = ({ forretningsadresse: place }: typeof Company.Type): string => {
  if (place === undefined) return "";
  const { adresse = [], landkode = "", postnummer = "", poststed = "" } = place;
  const town = String.trim(`${postnummer} ${poststed}`);
  return Array.join(
    Array.filter([...Array.map(adresse, (line) => line ?? ""), town, landkode], String.isNonEmpty),
    "\n",
  );
};

export const brreg = Authority.make({
  settings: Schema.Struct({}),
  prefixes: ["NO"],
  open: () =>
    Effect.map(Http.Http, ({ verifying: client }) => ({
      check: Effect.fnUntraced(function* ({ digits }: Authority.VatNumber) {
        const answer = yield* Http.exchange(
          client,
          HttpClientRequest.get(`${address}/${digits}`, { acceptJson: true }),
        );
        // What is gone may not be told of any more.
        if (answer.status === 404 || answer.status === 410) return Authority.notFound;
        if (!Http.isSuccess(answer)) {
          return yield* Failure.unreachable(`The register answered with status ${answer.status}.`);
        }
        const company = yield* Http.json(Company)(answer);
        return {
          isValid: company.registrertIMvaregisteret === true && company.slettedato === undefined,
          name: company.navn,
          address: addressOf(company),
          reference: "",
        };
      }),
    })),
});
