/** How a customer has a certificate issued, proves that its names are theirs, and gets what was made for it. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Function, MutableRef, Record, Schema, String, Struct } from "effect";

import { lena } from "#demo/Sample";
import { ServiceId, SiteCertificateId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { OwnServiceView } from "#domain/Services";
import {
  CertificateName,
  type CertificateOffer,
  type CertificateRun,
  SiteCertificates,
  StaffCertificates,
  SupplierOffers,
} from "#domain/SiteCertificates";
import { HostName } from "#domain/Text";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, visitor, wide } from "./person.ts";
import { answerTo, at, firstOf, looks, Office, services } from "./walk.ts";

const website = "toechter.example";
const names = [website, `www.${website}`];

const Entries = Schema.Struct({
  entries: Schema.Array(Schema.Struct({ id: ServiceId, isWebsite: Schema.Boolean })),
});
const readView = Schema.decodeEffect(Schema.fromJsonString(Schema.toCodecJson(OwnServiceView)));
const written = Schema.encodeEffect(Schema.toCodecJson(SiteCertificates));
const writtenOffers = Schema.encodeEffect(Schema.toCodecJson(Schema.Array(SupplierOffers)));
const writtenForStaff = Schema.encodeEffect(Schema.toCodecJson(Schema.NullOr(StaffCertificates)));
const writtenView = Schema.encodeEffect(Schema.toCodecJson(OwnServiceView));

const offer: CertificateOffer = {
  code: "42",
  name: "Example DV Multi-Domain",
  validation: "domain",
  months: [12],
  names: { included: 2, most: 5 },
  wildcards: "none",
  proofs: ["dns", "file", "mail"],
};
const single: CertificateOffer = { ...offer, code: "1", name: "Example DV", names: { included: 1, most: 1 } };

/** What there is before anything was asked for. */
const nothing = (id: ServiceId): SiteCertificates => ({
  offer,
  names: 2,
  domain: HostName.make(website),
  current: null,
  run: null,
  way: "order",
  places: [{ id, domain: HostName.make(website) }],
  applicant: {
    givenName: "Lena",
    familyName: "Schmidt",
    organization: "",
    email: lena,
    phone: "+49 30 5550123",
    address: {
      country: "DE",
      area: "",
      locality: "Berlin",
      district: "",
      postcode: "10115",
      sortingCode: "",
      lines: ["Invalidenstraße 1"],
    },
  },
  renewsAt: null,
});

/** One that waits for a proof of each kind. */
const runAt = (now: DateTime.Utc): CertificateRun => ({
  id: SiteCertificateId.make("019b3a5e-0000-7000-8000-00000000002a"),
  names: Array.map(names, (name) => CertificateName.make(name)),
  step: "proving",
  isEntered: false,
  startedAt: now,
  proofs: [
    {
      _tag: "Record",
      name: CertificateName.make(website),
      host: `_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${website}`,
      type: "CNAME",
      value: "00112233445566778899aabbccddeeff.ffeeddccbbaa99887766554433221100.dcv.example.net",
    },
    {
      _tag: "File",
      name: CertificateName.make(website),
      address: `http://${website}/.well-known/pki-validation/0F1E2D3C4B5A69788796A5B4C3D2E1F0.txt`,
      content: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff\nauthority.example\nwsctl",
    },
    { _tag: "Mail", name: CertificateName.make(website), address: `admin@${website}` },
  ],
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A certificate for a website", (it) => {
  it.effect("is asked for, proven and installed, and its page says what is next", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const list = yield* answerTo(context, at("/api/services"));
      const { entries } = yield* Schema.decodeEffect(Schema.fromJsonString(Entries))(yield* asked(() => list.text()));
      const { id } = yield* Effect.fromOption(Array.findFirst(entries, ({ isWebsite }) => !isWebsite));
      const before = yield* readView(
        yield* Effect.flatMap(answerTo(context, at(`/api/services/${id}`)), (answer) => asked(() => answer.text())),
      );

      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      const press = (name: string) => asked(() => main.getByRole("button", { name, exact: true }).click());
      const seen = (text: string) => asked(() => page.getByText(text, { exact: true }).first().waitFor());

      // Nobody sells certificates here, so what the server says of one is put in.
      const now = yield* DateTime.now;
      const none = nothing(id);
      const found = MutableRef.make(yield* written(none));
      const sent = Array.empty<unknown>();
      const service = yield* writtenView({
        ...before,
        product: { de: "Zertifikat für Domains" },
        domain: HostName.make(website),
        status: "active",
        owed: null,
        isCertificate: true,
        isWebsite: false,
        isMetered: false,
        hasPassword: false,
        server: null,
        space: null,
        look: null,
        later: null,
        addons: [],
        abilities: {
          ...Record.map(
            Struct.pick(before.abilities, [
              "login",
              "passes",
              "mail",
              "redirects",
              "backups",
              "usage",
              "keys",
              "space",
              "machine",
              "naming",
              "console",
              "course",
            ]),
            Function.constFalse,
          ),
          shortcuts: [],
          password: null,
          actions: [],
          deeds: [],
          tools: [],
        },
      });
      yield* asked(() => page.route(`**/api/services/${id}`, (route) => route.fulfill({ json: service })));
      yield* asked(() =>
        page.route(`**/api/services/${id}/certificate`, (route) => route.fulfill({ json: MutableRef.get(found) })),
      );
      yield* asked(() =>
        page.route(`**/api/services/${id}/certificate/*`, (route) => {
          const request = route.request();
          const about = Array.lastNonEmpty(String.split(new URL(request.url()).pathname, "/"));
          sent.push([request.method(), about, request.postDataJSON()]);
          return about === "shown-key"
            ? route.fulfill({
                json: {
                  key: `-----BEGIN PRIVATE KEY-----\n${String.repeat(`${String.repeat("wsctl", 13)}\n`, 26)}-----END PRIVATE KEY-----\n`,
                },
              })
            : route.fulfill({ status: 204 });
        }),
      );

      yield* asked(() => page.goto(at("/services"), { waitUntil: "networkidle" }));
      yield* asked(() => main.locator(`a[href$="/services/${id}"]`).first().click());
      yield* asked(() => main.getByRole("link", { name: "Zertifikat", exact: true }).first().click());
      const wanted = main.getByLabel("Namen", { exact: true });
      assert.strictEqual(yield* asked(() => wanted.inputValue()), Array.join(names, "\n"));
      yield* looks(page, problems);

      yield* asked(() => main.getByRole("radio", { name: "E-Mail", exact: true }).check());
      assert.strictEqual(
        yield* asked(() => main.getByLabel("E-Mail-Adresse für den Nachweis").inputValue()),
        `admin@${website}`,
      );
      const run = runAt(now);
      MutableRef.set(found, yield* written({ ...none, way: null, run }));
      yield* press("Zertifikat beantragen");
      yield* seen("Wartet auf Nachweis");
      yield* looks(page, problems);
      yield* press("Jetzt prüfen");
      yield* seen("Prüfung angefordert");

      const current = {
        id: run.id,
        names: run.names,
        issuer: "Example Authority",
        validFrom: now,
        validUntil: DateTime.add(now, { days: 200 }),
        hasKey: true,
        installedAt: HostName.make(website),
      };
      const issued = { ...none, way: "reissue", current, renewsAt: DateTime.add(now, { days: 170 }) } as const;
      MutableRef.set(found, yield* written(issued));
      yield* seen("Gültig");
      yield* looks(page, problems);
      yield* press("Anzeigen: Privater Schlüssel");
      yield* looks(page, problems);
      yield* asked(() => main.getByRole("link", { name: "Neu ausstellen", exact: true }).click());
      yield* looks(page, problems);
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => page.locator("dialog[open]").waitFor({ state: "detached" }));
      yield* asked(() => main.getByRole("link", { name: "Installieren", exact: true }).click());
      yield* looks(page, problems);
      MutableRef.set(found, yield* written({ ...none, run: { ...run, step: "refused", proofs: [] } }));
      yield* asked(() =>
        page.locator("dialog[open]").getByRole("button", { name: "Installieren", exact: true }).click(),
      );
      yield* seen("Nicht ausgestellt");
      const placing = { placeId: id };
      assert.deepStrictEqual(sent, [
        [
          "POST",
          "orders",
          {
            matter: { _tag: "Names", names },
            proof: "mail",
            approver: `admin@${website}`,
            applicant: null,
            ...placing,
          },
        ],
        ["POST", "checks", null],
        ["POST", "shown-key", null],
        ["PUT", "place", placing],
      ]);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is sold as a product, and staff see how far it is at the supplier", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const inFront = page.getByRole("dialog");
      const choose = (name: string, label: string) =>
        asked(() => inFront.getByLabel(name, { exact: true }).selectOption({ label }));
      const seen = (text: string) => asked(() => page.getByText(text, { exact: true }).first().waitFor());

      // No supplier answers here, so what one sells is put in.
      const offers = yield* writtenOffers([{ supplier: ModuleName.make("gogetssl"), offers: [single, offer] }]);
      yield* asked(() => page.route("**/api/staff/certificate-offers", (route) => route.fulfill({ json: offers })));
      yield* asked(() => page.goto(at("/admin/products"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "New product" }).first().click());
      yield* asked(() => inFront.locator("[name='name.en']").fill("Certificate"));
      // It was never set up here, so that it has no name but its own.
      yield* choose("Panel", "Certificate, ordered from gogetssl");
      yield* choose("Certificate", offer.name);
      assert.strictEqual(yield* asked(() => inFront.getByLabel("Type", { exact: true }).inputValue()), "other");
      yield* asked(() => inFront.getByText("Names included: 2. More of them by quantity, up to 5").waitFor());
      yield* asked(() => inFront.getByLabel("Product group").selectOption({ label: "Web hosting" }));
      yield* asked(() => inFront.locator("[name='prices.0.price']").fill("30"));
      yield* looks(page, problems);
      yield* asked(() => inFront.getByRole("button", { name: "Create draft" }).click());
      yield* asked(() => page.getByRole("heading", { name: "Certificate", exact: true }).waitFor());
      yield* seen(offer.name);

      const { id } = yield* firstOf(office, "services");
      const now = yield* DateTime.now;
      const json = yield* writtenForStaff({
        supplier: ModuleName.make("gogetssl"),
        current: null,
        run: runAt(now),
        reference: "1146748",
        trouble: "The supplier has no balance left.",
        orderUntil: null,
      });
      yield* asked(() => page.route(`**/api/staff/services/${id}/certificate`, (route) => route.fulfill({ json })));
      yield* asked(() => page.goto(at("/admin/services"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator(`main a[href$="/services/${id}"]`).first().click());
      yield* seen("Order at the supplier");
      yield* seen("1146748");
      yield* seen("The supplier has no balance left.");
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );
});
