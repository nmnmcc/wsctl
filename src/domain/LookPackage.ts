/**
 * The look as one file, with which it moves to another installation: the rules under Branding, Pages and menus, and
 * Page texts, and the files that they name.
 */
import { Array, Schema, Struct } from "effect";

import { LookFileKind } from "./Look.ts";
import { sectionOf, SettingsChange } from "./Settings.ts";
import { OptionalLine } from "./Text.ts";

const PortableSection = Schema.Literals(["look", "pages", "words"]);
const isPortable = Schema.is(PortableSection);
const isFile = Schema.is(LookFileKind);

type Sections = typeof sectionOf;
/** A rule that is all there is to it, while one about a file only names that. */
type PortableRule = Exclude<
  { [Rule in keyof Sections]: Sections[Rule] extends typeof PortableSection.Type ? Rule : never }[keyof Sections],
  LookFileKind
>;
const portable = Array.filter(
  Struct.keys(sectionOf),
  (rule): rule is PortableRule => isPortable(sectionOf[rule]) && !isFile(rule),
);

const Content = Schema.optionalKey(
  Schema.NullOr(Schema.Struct({ name: OptionalLine, content: Schema.Uint8ArrayFromBase64 })),
);

export const LookPackage = Schema.Struct({
  /** What this is a file of. */
  wsctl: Schema.Literal("look"),
  /** Those that are to change. Whatever is missing stays as it is. */
  rules: Schema.Struct(Struct.pick(SettingsChange.fields, portable)),
  /** What is in each file of the look, or `null` where there is to be none. */
  files: Schema.Struct({ logo: Content, darkLogo: Content, paperLogo: Content, icon: Content, typeface: Content }),
});
export type LookPackage = typeof LookPackage.Type;
