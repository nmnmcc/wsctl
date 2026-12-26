import { assert, describe, it } from "@effect/vitest";

import { relatedIn } from "#domain/Matter";

const service = "01890a5d-ac96-774b-bcce-b302099a8057";
const invoice = "01890a5d-ac96-774b-bcce-b302099a8058";

describe("The records that an entry names", () => {
  it("are found by the names of their IDs", () => {
    assert.deepStrictEqual<ReadonlyArray<unknown>>(
      relatedIn({ _tag: "Billed", invoiceId: invoice, invoice: "INV-1", serviceId: service, service: "aoi.example" }),
      [
        { _tag: "Service", id: service },
        { _tag: "Invoice", id: invoice },
      ],
    );
  });

  it("are none where it names none", () => {
    assert.deepStrictEqual(relatedIn({ _tag: "SignedIn", method: "password" }), []);
  });
});
