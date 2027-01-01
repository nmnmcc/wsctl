/** Languages: what wsctl says to customers, and where a plugin has that too, what it says to staff. */
import type { BroughtLanguage } from "#domain/Language";

import type { Module } from "../plugins/Module.ts";
import type { BroughtCatalog } from "../Wording.ts";

/** What is known of a language that a plugin brings. */
export interface Nature {
  readonly language: BroughtLanguage;
  /** What it says. English texts stand where it lacks some. */
  readonly catalog: BroughtCatalog;
  /** The places of the texts that it lacks, as it was made for an earlier wsctl. */
  readonly lacks: ReadonlyArray<string>;
}

export interface LanguageModule extends Module<Nature> {
  /** The folder with its texts, of which browsers load those of the pages. The demo, which has no files, has none. */
  readonly folder: string | null;
}
