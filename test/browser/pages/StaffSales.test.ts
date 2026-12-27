/** Every page for staff about services, domains and orders. */
import { layer } from "@effect/vitest";

import { services, walking } from "../walk.ts";
import { everything, nothingToChange } from "./staff.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })(
  "The pages about services, domains and orders",
  (it) => {
    it.effect("are right for an administrator", () => everything("sales"), { timeout: walking });

    it.effect("offer nothing to change to who may only look", () => nothingToChange("sales"), { timeout: walking });
  },
);
