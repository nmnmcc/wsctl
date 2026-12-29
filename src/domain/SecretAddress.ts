/**
 * Addresses that let in whoever knows them, such as those in a mail. Each path calls the part that does so by the same
 * name, so that nobody has to say of a new one that it is secret.
 */
import { Hash, Predicate, Schema } from "effect";

export const secretParam = "token";

/** The secret of a link that was sent by mail, as its address has it. A longer one is that of no page. */
export const LinkSecret = Schema.String.check(Schema.isMaxLength(100));

/** Whether an address is one of them, by the parameters of its path. */
export const letsIn = (params: unknown): boolean => Predicate.hasProperty(params, secretParam);

/**
 * What tells a page from the same one at another path. The log names a part that fails by it, and whoever reads the log
 * must not get in with that. Where there is no page, somebody may have added to the address of one.
 */
export const pageKey = ({ _tag, params }: { readonly _tag: string; readonly params: unknown }, path: string): string =>
  letsIn(params) || _tag === "NotFound" ? `${_tag} ${Hash.string(path)}` : path;
