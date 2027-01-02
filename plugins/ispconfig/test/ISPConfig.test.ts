import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Redacted } from "effect";

import { clientOf, fault, open, told, websiteOf } from "./played.ts";

const { account, givePassword, server } = Panels;
const password = Redacted.make("a long secret phrase");
const names = {
  ip: "203.0.113.10",
  nameservers: [Domain.HostName.make("ns1.example.net"), Domain.HostName.make("ns2.example.net")],
};

layer(database())("ISPConfig", (it) => {
  it.effect("makes a client with the template of the product, its website and its mail domain, in one session", () =>
    Effect.gen(function* () {
      const { changes, commands, panel, received } = yield* open();
      assert.deepStrictEqual(yield* panel.create({ ...account, options: { template: "Large" } }), {
        username: "joshop",
        data: {},
      });
      const [client, website, mail, ...more] = yield* changes;
      assert.deepStrictEqual(client, [
        "client_add",
        {
          reseller_id: 0,
          params: {
            company_name: "",
            contact_name: "Jo",
            username: "joshop",
            password: "s3cret&=x",
            language: "en",
            usertheme: "default",
            country: "",
            email: "jo@example.org",
            template_master: 2,
          },
        },
      ]);
      assert.strictEqual(website?.[0], "sites_web_domain_add");
      assert.containsSubset(website?.[1], {
        client_id: 5,
        params: { server_id: 2, domain: "example.com", hd_quota: 10_240, traffic_quota: -1, php: "php-fpm" },
      });
      assert.deepStrictEqual(mail, [
        "mail_domain_add",
        { client_id: 5, params: { server_id: 1, domain: "example.com", active: "y" } },
      ]);
      // The server of the test has no address and no name servers, so there is no zone to make.
      assert.deepStrictEqual(more, []);
      assert.strictEqual(Array.head(yield* commands).pipe(Option.getOrNull), "login");
      assert.strictEqual(Array.last(yield* commands).pipe(Option.getOrNull), "logout");
      const [first] = yield* received;
      assert.strictEqual(first?.url.href, "https://panel.example.net:8080/remote/json.php?login");
    }),
  );

  it.effect("makes nobody for a template that is not there, or that only adds to others", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      for (const template of ["Huge", "More space"]) {
        assert.deepStrictEqual(yield* failureOf(panel.create({ ...account, options: { template } })), {
          reason: "Refused",
          detail: `ISPConfig has no client template with the name "${template}".`,
        });
      }
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("goes on with a client whose making was not heard of, and takes nobody else's", () =>
    Effect.gen(function* () {
      const taken = fault("data_processing_error", "The username must be unique.");
      const again = yield* open({ client_add: taken, sites_web_domain_add: taken, mail_domain_add: taken });
      yield* again.panel.create(account);
      assert.isTrue(Option.isSome(yield* again.panel.earlier(account)));

      const other = yield* open({ client_add: taken, client_get: told(clientOf({ email: "someone@example.net" })) });
      assert.deepStrictEqual(yield* failureOf(other.panel.create(account)), {
        reason: "Refused",
        detail: "The username must be unique.",
      });
      assert.isTrue(Option.isNone(yield* other.panel.earlier(account)));

      const none = yield* open({ client_get_by_username: fault("no_client_found", "There is no client.") });
      assert.isTrue(Option.isNone(yield* none.panel.earlier(account)));
      // The administrator has a username too, and is no client.
      const admin = yield* open({ client_get_by_username: told({ userid: "1", username: "joshop", client_id: "0" }) });
      assert.isTrue(Option.isNone(yield* admin.panel.earlier(account)));

      // A website of the same name at another client is not that of this one.
      const elsewhere = yield* open({
        sites_web_domain_add: taken,
        sites_web_domain_get: told([websiteOf({ sys_groupid: "8" })]),
      });
      assert.deepStrictEqual(yield* failureOf(elsewhere.panel.create(account)), {
        reason: "Refused",
        detail: "The username must be unique.",
      });
    }),
  );

  it.effect("suspends, changes and deletes a client, and gives it a password", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      yield* panel.suspend(account, "Unpaid");
      yield* panel.unsuspend(account);
      yield* panel.change({ ...account, options: { template: "Large" } });
      yield* givePassword(panel, { ...account, password });
      yield* panel.terminate(account);
      assert.deepStrictEqual(yield* changes, [
        ["client_update", { client_id: 5, reseller_id: 0, params: { locked: "y" } }],
        ["client_update", { client_id: 5, reseller_id: 0, params: { locked: "n" } }],
        ["client_update", { client_id: 5, reseller_id: 0, params: { template_master: 2 } }],
        ["sites_web_domain_update", { client_id: 0, primary_id: 11, params: { hd_quota: 10_240, traffic_quota: -1 } }],
        ["client_change_password", { client_id: 5, new_password: "a long secret phrase" }],
        ["client_delete_everything", { client_id: 5 }],
      ]);
      const none = yield* open({ client_get_by_username: fault("no_client_found", "There is no client.") });
      yield* none.panel.terminate(account);
      assert.deepStrictEqual(yield* none.changes, []);
    }),
  );

  it.effect("tries again after the time in which ISPConfig lets nobody in, and not after a wrong password", () =>
    Effect.gen(function* () {
      const waiting = yield* open({ login: fault("login_failure_limit", "The login failure limit has been reached.") });
      assert.deepStrictEqual(yield* failureOf(waiting.panel.suspend(account, "")), {
        reason: "Unreachable",
        detail: "The login failure limit has been reached.",
      });
      const wrong = yield* open({ login: fault("login_failed", "The login failed.") });
      assert.deepStrictEqual(yield* failureOf(wrong.panel.suspend(account, "")), {
        reason: "Refused",
        detail: "The login failed.",
      });
      assert.deepStrictEqual(yield* wrong.commands, ["login"]);
    }),
  );

  it.effect("says what a client uses, also before its server has counted anything", () =>
    Effect.gen(function* () {
      const counted = yield* open({
        quota_get_by_user: told([{ used_raw: "1073741824" }]),
        trafficquota_get_by_user: told({ "example.com": { this_month: "536870912" } }),
        mail_user_get_all_by_client: told([{}, {}]),
        sites_database_get_all_by_user: told([{}]),
      });
      const usage = yield* Effect.orDie(Effect.fromNullishOr(counted.panel.usage));
      assert.deepStrictEqual(yield* usage(account), {
        disk: { used: 1024, limit: 10_240 },
        traffic: { used: 512, limit: null },
        websites: { used: 1, limit: 5 },
        mailboxes: { used: 2, limit: 10 },
        databases: { used: 1, limit: 2 },
      });
      const fresh = yield* open({
        quota_get_by_user: told([{ used_raw: "" }]),
        trafficquota_get_by_user: told([]),
        mail_user_get_all_by_client: told([]),
      });
      const first = yield* Effect.orDie(Effect.fromNullishOr(fresh.panel.usage));
      assert.deepStrictEqual(yield* first(account), {
        traffic: { used: 0, limit: null },
        websites: { used: 1, limit: 5 },
        mailboxes: { used: 0, limit: 10 },
        databases: { used: 0, limit: 2 },
      });
    }),
  );

  it.effect("lists its clients with their websites, but no resellers and none of theirs, and its templates", () =>
    Effect.gen(function* () {
      const { driver } = yield* open({
        client_get: told([
          clientOf(),
          clientOf({ client_id: "6", username: "other", locked: "y", template_master: "0" }),
          clientOf({ client_id: "8", username: "reseller", limit_client: "10" }),
          clientOf({ client_id: "9", username: "theirs", parent_client_id: "8" }),
        ]),
      });
      const accounts = yield* Effect.orDie(Effect.fromNullishOr(driver.accounts));
      assert.deepStrictEqual(
        Array.map(yield* accounts(server), ({ domain, plan, suspended, username }) => [
          username,
          domain,
          plan,
          suspended,
        ]),
        [
          ["joshop", "example.com", "Small", false],
          ["other", null, "", true],
        ],
      );
      const packages = yield* Effect.orDie(Effect.fromNullishOr(driver.packages));
      assert.deepStrictEqual(
        Array.map(yield* packages(server), ({ name }) => name),
        ["Small", "Large"],
      );
    }),
  );

  it.effect("makes a zone where the name servers are known, and puts records into none of somebody else", () =>
    Effect.gen(function* () {
      const { driver, changes, panel } = yield* open({
        dns_zone_get_id: told("31"),
        dns_zone_get: told({ sys_groupid: "7" }),
      });
      const named = yield* driver.open({ ...server, ...names }, { template: "Small" });
      yield* named.create(account);
      const zone = Array.last(yield* changes);
      assert.deepStrictEqual(Option.getOrNull(zone), [
        "dns_templatezone_add",
        {
          client_id: 5,
          template_id: 1,
          domain: "example.com",
          ip: "203.0.113.10",
          ns1: "ns1.example.net",
          ns2: "ns2.example.net",
          email: "hostmaster@example.com",
        },
      ]);

      const records: ReadonlyArray<Panel.ZoneRecord> = [
        { _tag: "MX", host: "@", ttl: 3600, priority: 10, target: Domain.HostName.make("mail.example.org") },
        { _tag: "TXT", host: "note", ttl: 3600, text: 'a "quoted" \\ text' },
        { _tag: "A", host: "short", ttl: 30, address: Domain.Ipv4.make("203.0.113.5") },
      ];
      const zoned = yield* Effect.orDie(Effect.fromNullishOr(panel.zone));
      assert.deepStrictEqual(Array.map(records, zoned.takes), [true, true, false]);
      yield* zoned.add(account, Array.take(records, 2));
      assert.deepStrictEqual(Array.takeRight(yield* changes, 2), [
        [
          "dns_mx_add",
          {
            client_id: 5,
            params: { zone: 31, name: "example.com.", data: "mail.example.org.", aux: 10, ttl: 3600, active: "Y" },
            update_serial: true,
          },
        ],
        [
          "dns_txt_add",
          {
            client_id: 5,
            params: { zone: 31, name: "note", data: 'a \\"quoted\\" \\\\ text', ttl: 3600, active: "Y" },
            update_serial: true,
          },
        ],
      ]);

      const other = yield* open({ dns_zone_get_id: told("31"), dns_zone_get: told({ sys_groupid: "8" }) });
      const theirs = yield* Effect.orDie(Effect.fromNullishOr(other.panel.zone));
      assert.deepStrictEqual(yield* failureOf(theirs.add(account, Array.take(records, 1))), {
        reason: "Refused",
        detail: "The zone of the domain is that of another client.",
      });
    }),
  );
});
