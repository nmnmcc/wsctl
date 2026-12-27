/** Where the pictures are that the texts of the operator show. */
import { Schema } from "effect";
import { Route } from "effect/ui";

import { PictureId } from "#domain/Ids";

export const PictureRoute = Route.union({
  Picture: Route.make("/api/pictures/:id", {
    params: { id: PictureId },
    /** Since when this picture is there, for a browser that would show another one which it knows by the same address. */
    search: { since: Schema.optionalKey(Schema.DateTimeUtcFromString) },
  }),
});
