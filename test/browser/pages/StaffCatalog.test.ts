/** Every page for staff about what is sold, and the reports. */
import { layer } from "@effect/vitest";

import { services, walking } from "../walk.ts";
import { everything, nothingToChange } from "./staff.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })(
  "The pages about the catalog and reports",
  (it) => {
    it.effect("are right for an administrator", () => everything("catalog"), { timeout: walking });

    it.effect("offer nothing to change to who may only look", () => nothingToChange("catalog"), { timeout: walking });
  },
);
