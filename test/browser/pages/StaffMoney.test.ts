/** Every page for staff about invoices, payments and balances. */
import { layer } from "@effect/vitest";

import { services, walking } from "../walk.ts";
import { everything, nothingToChange } from "./staff.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The pages about invoices and payments", (it) => {
  it.effect("are right for an administrator", () => everything("money"), { timeout: walking });

  it.effect("offer nothing to change to who may only look", () => nothingToChange("money"), { timeout: walking });
});
