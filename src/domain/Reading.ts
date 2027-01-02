/** Reading another system at the command line, and how somebody gives what a reader asks for there. */
import { Array, Schema, String } from "effect";

import { Field, ModuleName, Words } from "./Modules.ts";
import { WebAddress } from "./Text.ts";

/** A system of which a plugin reads everything, and what it has to be told for that. */
export const SystemView = Schema.Struct({
  name: ModuleName,
  label: Words,
  /** One line for whoever does not know how it is read. */
  about: Words,
  /** Where one reads what it takes over. */
  manual: Schema.NullOr(WebAddress),
  fields: Schema.Array(Field),
});
export type SystemView = typeof SystemView.Type;

/** With this begin the variables of the environment that have what a reader asks for. Only its plugin knows how they go on. */
export const readingVariables = "WSCTL_IMPORT_";

/** The variable that has one of them. That for `accessKey` ends with `ACCESS_KEY`. */
export const variableOf = (name: string): string =>
  `${readingVariables}${String.toUpperCase(String.camelToSnake(name))}`;

/** Whether something may only be given in the environment, as everyone on a machine sees what a program is called with. */
export const isSecret = ({ input }: Field): boolean => input._tag === "Secret";

/** What the plan is called that lies beside the files. */
export const planName = "import.json";

/** Where a command that somebody copies puts the files. The guide calls it the same. */
const folder = "moving";

/** What is there afterwards. */
export const readingOutput = [`${folder}/*.csv`, `${folder}/${planName}`];

/** The line that writes files to go on from, for who has to fill them in. */
export const sampleCommand = `wsctl import sample ${folder}`;

/** A text as one word of a shell, whatever stands in it. */
const quoted = (text: string): string => `'${String.replaceAll("'", "'\\''")(text)}'`;

/** The lines that read a system, in which the names of what only its owner knows stand for it. */
export const readingCommand = (
  { fields, name }: Pick<SystemView, "fields" | "name">,
  translate: (words: Words) => string,
): string => {
  const needed = Array.filter(fields, ({ isRequired }) => isRequired);
  const standIn = ({ hint, input, label }: Field): string =>
    input._tag === "Address" && hint !== null ? translate(hint) : quoted(translate(label));
  return Array.join(
    [
      ...Array.map(
        Array.filter(needed, isSecret),
        (field) => `export ${variableOf(field.name)}=${quoted(translate(field.label))}`,
      ),
      Array.join(
        [
          `wsctl import from ${name} ${folder}`,
          ...Array.map(
            Array.filter(needed, (field) => !isSecret(field)),
            (field) => `--with ${field.name}=${standIn(field)}`,
          ),
        ],
        " ",
      ),
    ],
    "\n",
  );
};

/** What a reader takes as well, if there is such a thing, and how it is given. */
export const readingExtras = ({
  fields,
}: Pick<SystemView, "fields">): ReadonlyArray<{ readonly field: Field; readonly way: string }> =>
  Array.map(
    Array.filter(fields, ({ isRequired }) => !isRequired),
    (field) => ({ field, way: isSecret(field) ? variableOf(field.name) : `--with ${field.name}=…` }),
  );
