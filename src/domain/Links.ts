/** The addresses of pages in a text, which are links wherever it is read. */
import { Array, String } from "effect";

/** An address does not reach to the full stop of its sentence, or to the bracket around it. */
const address = /(https?:\/\/[\w\-.~:/?#@!$&()*+,;=%]*[\w/=&#-])/;

/** A text in parts, of which every second one is an address. */
export const aroundAddresses = (text: string): ReadonlyArray<string> => String.split(text, address);

export const addressesIn = (text: string): ReadonlyArray<string> =>
  Array.filter(aroundAddresses(text), (_, index) => index % 2 === 1);
