/** "De" before a name that is only known later. */
import { folded } from "#domain/Unicode";

/** Before a vowel, or a y that is one: "Yves", but not "Yann". */
const elided = /^DE (?:[AEIOUÆŒ]|Y(?![AEIOU]))/u;

/** "De Lena", but "d’Ada", "d’Émile" and "d’Yves". */
export const de = (name: string): string => {
  const whole = `de ${name}`;
  return elided.test(folded(whole)) ? `d’${name}` : whole;
};
