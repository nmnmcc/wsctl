/** How the code of a promotion is given and how it stands once it is, in a cart and for a change of a service. */
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { TextField } from "#components/Control";
import { explain } from "#components/Failure";
import { Settled } from "#components/Settled";
import { type Submission, Wrong } from "#components/Submission";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { Reason } from "#domain/Errors";
import type { Money } from "#domain/Money";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { refusalText } from "#localization/Refusals";

/** The code that is taken, with what it takes off as soon as that is known, or why it takes off nothing. */
export const TakenCode = <M>(
  h: Html.H<M>,
  words: Wording,
  { store: { cart: own } }: CustomerTexts,
  {
    code,
    counts,
    onRemove,
  }: {
    readonly code: string;
    readonly counts: { readonly off: Money; readonly refusal: Reason | null } | null;
    readonly onRemove: M;
  },
) =>
  h.div.class("stack stack-s").children(
    h.div.class("row row-code").children(
      Settled(h, words, {
        name: "promotion",
        label: own.code,
        value: code,
        unit:
          counts === null || counts.refusal !== null
            ? ""
            : words.format.money({ ...counts.off, amount: Amount.negate(counts.off.amount) }),
      }),
      Button(h, { label: words.messages.common.takeOut, onPress: onRemove }).attr(
        "aria-label",
        own.remove(own.codeUsed(code)),
      ),
    ),
    counts !== null && counts.refusal !== null && Wrong(h, refusalText(counts.refusal, words.messages)),
  );

/** What the field for a code says. */
export type CodeTexts = Pick<CustomerTexts["store"]["cart"], "apply" | "code">;

/** The field for a code, which is tried with its own button and not with that of the form around it. */
export const CodeField = <M>(
  h: Html.H<M>,
  words: Wording,
  { apply, code: label }: CodeTexts,
  {
    onTry,
    onType,
    submission,
    typed,
  }: {
    readonly typed: string;
    readonly submission: Submission;
    readonly onType: (code: string) => M;
    readonly onTry: M;
  },
) =>
  h.div
    .class("row row-code")
    .on("keydown", ({ composing, key }) => (key === "Enter" && !composing ? onTry : undefined), {
      preventDefault: true,
    })
    .children(
      TextField(h, words, {
        id: h.id("code"),
        name: "promotion",
        label,
        isRequired: false,
        value: typed,
        problem: submission._tag === "Failed" ? explain(submission.failure, words) : undefined,
        onUpdate: onType,
      }),
      Button(h, { label: apply, isBusy: submission._tag === "Pending", onPress: onTry }),
    );
