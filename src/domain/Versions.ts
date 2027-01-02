/** The numbers that the versions of something have, such as those of the settings or of a page. */
import { Schema } from "effect";

/** The first one is 1. */
export const VersionNumber = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 }));
/** The same in an address. */
export const VersionInAddress = Schema.FiniteFromString.pipe(Schema.decodeTo(VersionNumber));
