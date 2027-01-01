/**
 * The UID register of Switzerland, which says whether a company is registered for VAT. Everybody may ask it without an
 * account, though only so many times in a minute.
 *
 * @see https://www.bfs.admin.ch/bfs/en/home/registers/enterprise-register/enterprise-identification/uid-register.html
 */
import { Authority, Failure, Http, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Record, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

const address = "https://www.uid-wse.admin.ch/V5.0/PublicServices.svc";
const names = "http://www.uid.admin.ch/xmlns/uid-wse";

type Element = ReturnType<typeof Xml.element>;

/** The name of an element without that of its dictionary, for which everyone has another short form. */
const named =
  (name: string) =>
  (element: Element): boolean =>
    element.name === name || String.endsWith(`:${name}`)(element.name);

/** What an element says, by the names of its parts. */
const Parts = Schema.Record(Schema.String, Schema.Json);
const partsOf = (element: Element): Readonly<Record<string, string>> =>
  Option.match(Schema.decodeUnknownOption(Parts)(Xml.contentOf(element)), {
    onNone: () => ({}),
    onSome: (parts) =>
      Record.fromEntries(
        Array.map(Record.toEntries(parts), ([name, value]) => [
          String.replace(/^.*:/u, "")(name),
          typeof value === "string" ? value : "",
        ]),
      ),
  });

const addressOf = ({
  countryIdISO2 = "",
  houseNumber = "",
  street = "",
  swissZipCode = "",
  town = "",
}: Readonly<Record<string, string>>): string =>
  pipe(
    [`${street} ${houseNumber}`, `${swissZipCode} ${town}`, countryIdISO2],
    Array.map(String.trim),
    Array.filter(String.isNonEmpty),
    Array.join("\n"),
  );

const unclear = () => Failure.unreachable("The register answered with something else than it documents.");

export const uid = Authority.make({
  settings: Schema.Struct({}),
  prefixes: ["CH"],
  open: () =>
    Effect.map(Http.Http, ({ verifying: client }) => {
      /** Asks for an operation, and answers its result, or the elements at a path below it. */
      const ask = Effect.fnUntraced(function* (operation: string, question: Element, below: ReadonlyArray<string>) {
        const asked = yield* Effect.orDie(
          Xml.write({
            ...Xml.element(
              "s:Envelope",
              Xml.element("s:Body", { ...Xml.element(operation, question), attributes: { xmlns: names } }),
            ),
            attributes: { "xmlns:s": "http://schemas.xmlsoap.org/soap/envelope/" },
          }),
        );
        const answer = yield* Http.exchange(
          client,
          HttpClientRequest.post(address).pipe(
            HttpClientRequest.setHeader("SOAPAction", `"${names}/IPublicServices/${operation}"`),
            HttpClientRequest.bodyText(asked, "text/xml; charset=utf-8"),
          ),
        );
        // It says in the same way that it was asked too often, and that it cannot answer.
        if (!Http.isSuccess(answer)) {
          return yield* Failure.unreachable(`The register answered with status ${answer.status}.`);
        }
        return yield* Effect.catch(Xml.elementsAt(["*", "*", "*", "*", ...below], answer.text), unclear);
      });

      /** Whose number it is. What the register does not tell of is left out, and decides nothing. */
      const holderOf = (digits: string) =>
        ask(
          "GetByUID",
          Xml.element(
            "uid",
            ...Array.map(
              [Xml.element("uidOrganisationIdCategorie", "CHE"), Xml.element("uidOrganisationId", digits)],
              (part) => ({ ...part, attributes: { xmlns: "http://www.ech.ch/xmlns/eCH-0097/5" } }),
            ),
          ),
          ["*", "*", "*"],
        ).pipe(
          Effect.map((parts) => {
            const of = (name: string) =>
              Option.match(Array.findFirst(parts, named(name)), { onNone: () => ({}), onSome: partsOf });
            const { organisationName = "" }: Readonly<Record<string, string>> = of("organisationIdentification");
            return { name: organisationName, address: addressOf(of("address")) };
          }),
          Effect.orElseSucceed(() => ({ name: "", address: "" })),
        );

      return {
        check: Effect.fnUntraced(function* ({ digits, text }: Authority.VatNumber) {
          const found = yield* ask("ValidateVatNumber", Xml.element("vatNumber", text), []);
          const isValid = Option.getOrNull(Option.map(Array.head(found), Xml.contentOf));
          if (isValid === "false") return Authority.notFound;
          if (isValid !== "true") return yield* unclear();
          return { isValid: true, ...(yield* holderOf(digits)), reference: "" };
        }),
      };
    }),
});
