import { NodeCrypto } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import { KeyAgreement, KeyFormat } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import { encryptedWith } from "#server/modules/Pushing";

const bytes = (text: string) => Effect.fromResult(Base64Url.decode(text));

layer(NodeCrypto.layer)("A notice for a browser", (it) => {
  // https://www.rfc-editor.org/rfc/rfc8291#section-5
  it.effect("is encrypted as in the example of the standard", () =>
    Effect.gen(function* () {
      const publicKey = yield* bytes(
        "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
      );
      const keys = {
        publicKey: yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, publicKey),
        privateKey: yield* KeyFormat.decodePrivate(KeyFormat.jwk, KeyAgreement.ecdhP256, {
          kty: "EC",
          crv: "P-256",
          d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
          x: Base64Url.encode(publicKey.slice(1, 33)),
          y: Base64Url.encode(publicKey.slice(33)),
        }),
      };
      const browser = {
        publicKey: yield* bytes(
          "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        ),
        secret: yield* bytes("BTBZMqHH6r4Tts7J_aSIgg"),
      };
      const salt = yield* bytes("DGv6ra1nlYgDCS1FRnbzlw");
      const text = new TextEncoder().encode("When I grow up, I want to be a watermelon");
      assert.strictEqual(
        Base64Url.encode(yield* encryptedWith({ keys, salt }, browser, text)),
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3" +
          "jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
      );
    }),
  );
});
