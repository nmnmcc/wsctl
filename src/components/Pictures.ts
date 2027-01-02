/** Where the pictures of the operator are, and how one is shown beside what it is of. */
import { Schema } from "effect";
import { Route } from "effect/ui";
import type { Html } from "effect/ui/html";

import { PictureId } from "#domain/Ids";
import type { PictureView } from "#domain/Pictures";

export const PictureRoute = Route.union({
  Picture: Route.make("/api/pictures/:id", {
    params: { id: PictureId },
    /** Since when this picture is there, for a browser that would show another one which it knows by the same address. */
    search: { since: Schema.optionalKey(Schema.DateTimeUtcFromString) },
  }),
});

/** A picture that stands beside the name of what it is of, so that whoever does not see it misses nothing. */
export const PictureBeside = <M>(
  h: Html.H<M>,
  { height, id, since, width }: Pick<PictureView, "height" | "id" | "since" | "width">,
) =>
  h.img.class("picture-beside").attrs({
    src: PictureRoute.Picture.href({ params: { id }, search: { since } }),
    alt: "",
    width: `${width}`,
    height: `${height}`,
    loading: "lazy",
  });
