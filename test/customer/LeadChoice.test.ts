/** What an order has to have for its domains to point to a website, and what is left of that afterwards. */
import { assert, it } from "@effect/vitest";

import { empty } from "#customer/Basket";
import { usualDomain } from "#customer/pages/store/Domains";
import { leadOf, pointed } from "#customer/pages/store/LeadChoice";
import { ProductId, ServiceId } from "#domain/Ids";
import { HostName } from "#domain/Text";

const site = ServiceId.make("0198f000-0000-7000-8000-000000000001");
const plain = usualDomain(HostName.make("one.example"), "register", "en");
const served = { ...usualDomain(HostName.make("two.example"), "register", "en"), extras: ["records" as const] };

it("gives the domains the records that this takes, and takes back only those", () => {
  const to = pointed({ domains: [plain, served], leading: null }, site);
  assert.deepStrictEqual(to, {
    leading: { serviceId: site, equipped: [plain.name] },
    domains: [{ ...plain, extras: ["records"] }, served],
  });
  assert.deepStrictEqual(pointed(to, null), { leading: null, domains: [plain, served] });
});

it("orders nothing of it once a domain has no records any more, or belongs to a product of the same order", () => {
  const { domains, leading } = pointed({ domains: [plain], leading: null }, site);
  assert.deepStrictEqual(leadOf({ ...empty, domains }, leading), { serviceId: site, web: "permanent", mail: false });
  assert.isNull(leadOf({ ...empty, domains: [plain] }, leading));
  assert.isNull(leadOf({ ...empty, domains }, null));
  const plan = {
    productId: ProductId.make("0198f000-0000-7000-8000-000000000002"),
    parentId: null,
    quantity: 1,
    cycle: "monthly" as const,
    domain: plain.name,
    choices: [],
    addons: [],
  };
  const items = [{ id: "plan", product: plan, shelf: null, name: { text: "Starter", language: "en" as const } }];
  assert.isNull(leadOf({ ...empty, items, domains }, leading));
});
