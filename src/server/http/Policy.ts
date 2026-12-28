/** What a page may load and do. */
import { Array, pipe, Record } from "effect";

/** What the operator lets in besides the site itself: hosts of other makers, and styles that their scripts write. */
export interface Admitted {
  readonly hosts: ReadonlyArray<string>;
  readonly isStyled: boolean;
  /** Hosts that a page may only connect to, and from which nothing is loaded into it. */
  readonly sockets?: ReadonlyArray<string>;
}

export const nobody: Admitted = { hosts: [], isStyled: false };

/** What both admit. */
export const alongside = (one: Admitted, other: Admitted): Admitted => ({
  hosts: [...one.hosts, ...other.hosts],
  isStyled: one.isStyled || other.isStyled,
  sockets: [...(one.sockets ?? []), ...(other.sockets ?? [])],
});

const written = (directives: Readonly<Record<string, string>>): string =>
  pipe(
    Record.toEntries(directives),
    Array.map(([name, sources]) => `${name} ${sources}`),
    Array.join("; "),
  );

/**
 * Only what comes from the site itself and from the hosts that are admitted, and nothing that is written into the page.
 */
export const policy = (vite: URL | null, { hosts, isStyled, sockets = [] }: Admitted): string => {
  const own = vite === null ? "'self'" : `'self' ${vite.origin}`;
  const and = (sources: string) => Array.join([sources, ...hosts], " ");
  return written({
    "default-src": "'none'",
    "script-src": and(own),
    // Vite puts styles into the page when one of them is edited.
    "style-src": and(vite === null && !isStyled ? own : `${own} 'unsafe-inline'`),
    "style-src-attr": "'unsafe-inline'",
    "img-src": and(own),
    "font-src": and(own),
    "manifest-src": "'self'",
    "connect-src": Array.join(
      [and(vite === null ? own : `${own} ws://${vite.host}`), ...Array.map(sockets, (host) => `wss://${host}`)],
      " ",
    ),
    "form-action": "'self'",
    // A page may only show a document that is written into it, and what the hosts show.
    "frame-src": and("'self'"),
    "media-src": Array.isReadonlyArrayNonEmpty(hosts) ? Array.join(hosts, " ") : "'none'",
    "frame-ancestors": "'none'",
    "base-uri": "'none'",
  });
};

/**
 * For a page that stands in for an own website within one of staff. Only the script for such websites runs on it, which
 * asks the store as from a page of the same place. A sandbox that lets it do both would hold nothing back.
 */
export const widget: string = written({
  "default-src": "'none'",
  "script-src": "'self'",
  "connect-src": "'self'",
  "style-src": "'unsafe-inline'",
  "form-action": "'none'",
  "frame-ancestors": "'self'",
  "base-uri": "'none'",
});

/** What a page may do on which nothing runs, and that brings its own styles. */
const quiet = (vite: URL | null) => {
  const own = vite === null ? "'self'" : `'self' ${vite.origin}`;
  return {
    "default-src": "'none'",
    "style-src": `${own} 'unsafe-inline'`,
    "img-src": own,
    "font-src": own,
    "form-action": "'none'",
    "base-uri": "'none'",
  };
};

/** For a page of which nothing is left but words. */
export const bare = (vite: URL | null): string => written({ ...quiet(vite), "frame-ancestors": "'none'" });

/** For a page that staff look at within one of theirs. Nothing on it leads anywhere. */
export const still = (vite: URL | null): string =>
  written({
    ...quiet(vite),
    "frame-ancestors": "'self'",
    // It is of the same place as the page around it, without which it could not load a typeface.
    sandbox: "allow-same-origin",
  });
