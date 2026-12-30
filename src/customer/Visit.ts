/** Who looks at the page, and what the installation is like. */
import { Schema } from "effect";
import { Component } from "effect/ui";

import { CustomerVisit } from "#domain/Site";

export const Visit = Component.define({
  name: "Visit",
  props: CustomerVisit,
  model: Schema.Null,
  message: Schema.Never,
  shares: ({ props }) => props,
}).make({ init: () => null, update: ($) => $.model });

/** The name of a form of a page among what is unsent. One person can be in several accounts. */
export const unsentAt = ({ session }: CustomerVisit, address: string): string =>
  session === null ? address : `${session.id} ${address}`;
