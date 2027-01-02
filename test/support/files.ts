/** Files that records name, on the machine and in a bucket. */
import { Effect, Record, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";

import { Homes } from "#domain/Stores";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, operation } from "#server/Operation";
import * as Stores from "#server/stores/Stores";

import * as S3 from "./s3.ts";

/** A picture that goes where pictures go now, and answers where that is and by which name. */
export const addPicture = Effect.fnUntraced(function* (content: string) {
  const storedAs = yield* (yield* SecureRandom.SecureRandom).uuidV4();
  const kept = yield* Stores.keep("pictures", storedAs, Stream.make(new TextEncoder().encode(content)));
  yield* operation(
    Writer.use((writer) =>
      writer
        .insert(tables.pictures)
        .values({ ...kept, storedAs, name: "a.png", type: "image/png", width: 1, height: 1 }),
    ),
  );
  return { ...kept, storedAs };
});

/** A bucket into which pictures go from now on. */
export const addBucketForPictures = Effect.gen(function* () {
  const storeId = yield* Stores.add({
    name: "Pictures",
    service: "s3",
    settings: {
      ...S3.keys,
      endpoint: "https://s3.eu-west-1.example",
      region: "eu-west-1",
      pathStyle: false,
      bucket: "wsctl-pictures",
      prefix: "",
    },
  });
  const { kinds } = yield* inquiry(Stores.view);
  const homes = yield* Schema.decodeUnknownEffect(Homes)(
    Record.fromIterableWith(kinds, ({ home, kind }) => [kind, kind === "pictures" ? storeId : home]),
  );
  yield* operation(Stores.saveHomes(homes));
  return storeId;
});
