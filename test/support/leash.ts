/**
 * Servers that end with whoever has started them for a test. A scope ends them if there is time for that, which there is
 * not for a run that is killed.
 */

/** What stands before the program for that. The server has to have its input from whoever starts it. */
export const leash = ["--import", new URL("leashed.ts", import.meta.url).href] as const;
