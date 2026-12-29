/** Has the search of the manual find a call by whatever else it could be called as surely as by its title. */

declare global {
  interface Window {
    /** Is there once the program of the search is, which runs before this. */
    readonly PagefindComponents?: {
      readonly configureInstance: (
        name: string,
        options: { readonly ranking: { readonly metaWeights: Readonly<Record<string, number>> } },
      ) => void;
    };
  }
}

window.PagefindComponents?.configureInstance("default", { ranking: { metaWeights: { title: 5, names: 5 } } });
