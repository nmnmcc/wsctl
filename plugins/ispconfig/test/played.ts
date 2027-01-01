/** An ISPConfig that answers by the call, and what was ordered from it. */
import { json, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Schema, String } from "effect";

import { ispconfig } from "../src/ISPConfig.ts";

const { play, server } = Panels;

const Body = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

/** What ISPConfig wraps every answer in. */
export const told = (response: Schema.Json): Reply => json({ code: "ok", message: "", response });

export const fault = (code: string, message: string): Reply => json({ code, message, response: false });

/** A client as the database has it: every number is a text. */
export const clientOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  client_id: "5",
  username: "joshop",
  email: "jo@example.org",
  company_name: "",
  contact_name: "Jo",
  contact_firstname: "",
  locked: "n",
  parent_client_id: "0",
  template_master: "1",
  default_mailserver: "1",
  default_webserver: "2",
  default_dbserver: "3",
  web_php_options: "no,fast-cgi,php-fpm",
  limit_client: "0",
  limit_web_domain: "5",
  limit_web_quota: "10240",
  limit_traffic_quota: "-1",
  limit_maildomain: "1",
  limit_mailbox: "10",
  limit_mailquota: "1000",
  limit_mailforward: "-1",
  limit_mailcatchall: "1",
  limit_dns_zone: "-1",
  limit_database: "2",
  limit_database_user: "-1",
  limit_database_quota: "-1",
  limit_ftp_user: "-1",
  limit_cron: "3",
  limit_cron_type: "url",
  limit_cron_frequency: "5",
  ...values,
});

export const websiteOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  domain_id: "11",
  sys_groupid: "7",
  server_id: "2",
  domain: "example.com",
  document_root: "/var/www/clients/client5/web11",
  system_user: "web11",
  system_group: "client5",
  php: "php-fpm",
  server_php_id: "0",
  ...values,
});

export const templateOf = (id: number, name: string, type = "m"): Schema.Json => ({
  template_id: `${id}`,
  template_name: name,
  template_type: type,
  limit_web_domain: "5",
  limit_web_quota: "10240",
  limit_traffic_quota: "-1",
  limit_mailbox: "10",
  limit_database: "2",
});

export type Answers = Readonly<Record<string, Reply>>;

const usual: Answers = {
  login: told("0123456789abcdef"),
  logout: told(true),
  client_templates_get_all: told([templateOf(1, "Small"), templateOf(2, "Large"), templateOf(3, "More space", "a")]),
  client_get_by_username: told({ userid: "9", username: "joshop", client_id: "5" }),
  client_get: told(clientOf()),
  client_get_groupid: told("7"),
  sites_web_domain_get: told([websiteOf()]),
  mail_domain_get_by_domain: told([{ sys_groupid: "7", server_id: "1" }]),
  mailquota_get_by_user: told([]),
  mail_forward_get: told([]),
  sites_database_get_all_by_user: told([]),
};

const isChange = (command: string) => /_(?:add|update|delete|everything|password)$/.test(command);

const commandOf = ({ search }: URL) => String.slice(1)(search);

export const open = Effect.fnUntraced(function* (answers: Answers = {}) {
  const all = { ...usual, ...answers };
  const { driver, received } = yield* play(ispconfig, ({ url }) => all[commandOf(url)] ?? told("21"));
  return {
    driver,
    received,
    panel: yield* driver.open(server, { template: "Small" }),
    commands: Effect.map(
      received,
      Array.map(({ url }) => commandOf(url)),
    ),
    /** What was ordered, without the session that all of it has. */
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ url }) => isChange(commandOf(url))),
        Effect.fnUntraced(function* ({ body, url }) {
          const { session_id: _, ...parameters } = yield* Effect.orDie(Schema.decodeEffect(Body)(body));
          return [commandOf(url), parameters] as const;
        }),
      ),
    ),
  };
});
