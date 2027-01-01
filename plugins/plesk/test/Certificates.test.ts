import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, String } from "effect";

import { plesk } from "../src/Plesk.ts";

const { account: shop, play, server } = Panels;
const account = { ...shop, data: { webspaceId: "12" } };

const key = "-----BEGIN PRIVATE KEY-----\nbWFkZSB1cA==\n-----END PRIVATE KEY-----\n";
const bought = {
  certificate: "-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----\n",
  above: "-----BEGIN CERTIFICATE-----\ndHdv\n-----END CERTIFICATE-----\n",
  key: Redacted.make(key),
  request: "-----BEGIN CERTIFICATE REQUEST-----\nYXNr\n-----END CERTIFICATE REQUEST-----\n",
};

const start = '<?xml version="1.0" encoding="UTF-8"?><packet>';
const contentOf = ({ body }: { readonly body: string }) => String.slice(start.length, -"</packet>".length)(body);
const done = (inner = "") => `<result><status>ok</status>${inner}</result>`;
const failed = (text: string) =>
  `<result><status>error</status><errcode>1019</errcode><errtext>${text}</errtext></result>`;
const answer = (operator: string, operation: string, results: string): Reply => ({
  body: `<packet><${operator}><${operation}>${results}</${operation}></${operator}></packet>`,
});

/** A Plesk whose subscription has certificates with these names, and the packets that it is sent. */
const open = Effect.fnUntraced(function* (
  kept: ReadonlyArray<string>,
  { putting = done(), webspace = "12" }: { readonly putting?: string; readonly webspace?: string } = {},
) {
  const { driver, received } = yield* play(plesk, (request) => {
    const packet = contentOf(request);
    if (String.startsWith("<site><get>")(packet)) {
      const info = `<gen_info><name>example.com</name><webspace-id>${webspace}</webspace-id></gen_info>`;
      return answer("site", "get", done(`<id>31</id><data>${info}</data>`));
    }
    if (String.startsWith("<site><set>")(packet)) return answer("site", "set", done("<id>31</id>"));
    if (String.startsWith("<certificate><get-pool>")(packet)) {
      const names = Array.map(kept, (name) => `<certificate><name>${name}</name></certificate>`);
      return answer("certificate", "get-pool", done(`<certificates>${Array.join(names, "")}</certificates>`));
    }
    return answer("certificate", String.startsWith("<certificate><update>")(packet) ? "update" : "install", putting);
  });
  const { certificates } = yield* driver.open(server, { plan: "Default Domain", ip: "", reseller: false });
  assert(certificates !== undefined);
  return {
    install: (certificate = bought) => certificates.install(account, certificate),
    packets: Effect.map(received, (all) => Array.drop(Array.map(all, contentOf), 1)),
  };
});

const listing =
  "<certificate><get-pool><filter><domain-name>example.com</domain-name></filter></get-pool></certificate>";
const putting = (operation: string, above = bought.above) =>
  `<certificate><${operation}><name>wsctl example.com</name><site>example.com</site><content><csr>${bought.request}</csr>` +
  `<pvt>${key}</pvt><cert>${bought.certificate}</cert><ca>${above}</ca></content></${operation}></certificate>`;
const showing =
  "<site><set><filter><id>31</id></filter><values><hosting><vrt_hst>" +
  "<property><name>ssl</name><value>true</value></property>" +
  "<property><name>certificate_name</name><value>wsctl example.com</value></property>" +
  "</vrt_hst></hosting></values></set></site>";

layer(database())("A certificate that was bought, at Plesk", (it) => {
  it.effect("is put among those of the subscription, and its website shows it", () =>
    Effect.gen(function* () {
      const first = yield* open(["default certificate", "Lets Encrypt example.com", "wsctl example.com.au"]);
      yield* first.install();
      assert.deepStrictEqual(yield* first.packets, [listing, putting("install"), showing]);
      const none = yield* open([]);
      yield* none.install({ ...bought, above: "" });
      assert.deepStrictEqual(yield* none.packets, [listing, putting("install", ""), showing]);
    }),
  );

  it.effect("takes the place of the one before, also if it is the same", () =>
    Effect.gen(function* () {
      const { install, packets } = yield* open(["Lets Encrypt example.com", "wsctl example.com"]);
      yield* install();
      assert.deepStrictEqual(yield* packets, [listing, putting("update"), showing]);
    }),
  );

  it.effect("is not shown if Plesk refuses it, whose words do not repeat the key", () =>
    Effect.gen(function* () {
      const { install, packets } = yield* open([], { putting: failed(`The private key is invalid: ${key}`) });
      assert.deepStrictEqual(yield* failureOf(install()), {
        reason: "Refused",
        detail: "The private key is invalid: •••••••• (error 1019)",
      });
      assert.deepStrictEqual(yield* packets, [listing, putting("install")]);
    }),
  );

  it.effect("is sent to no website of another subscription", () =>
    Effect.gen(function* () {
      const { install, packets } = yield* open([], { webspace: "13" });
      assert.strictEqual((yield* failureOf(install())).reason, "Refused");
      assert.lengthOf(yield* packets, 0);
    }),
  );
});
