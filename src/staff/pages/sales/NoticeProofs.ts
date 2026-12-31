/** The notices about the expiry of a domain, one by one for whoever got them, on its page and in the file that proves them. */
import { Array } from "effect";

import type { DomainNotice } from "#domain/Domains";

type Mail = DomainNotice["mails"][number];
/** Stands for the mails of a notice that is not sent yet. */
const unsent: Mail = { recipient: "", sentAt: null, error: null, returned: null };

/** Each reader of a notice is a proof of its own. */
export const proofsOf = ({ mails, ...notice }: DomainNotice) => {
  const proofs: ReadonlyArray<Mail> = Array.isReadonlyArrayEmpty(mails) ? [unsent] : mails;
  return Array.map(proofs, (mail) => ({ ...notice, mail }));
};
