/** What there is to choose for the parts of a bundle, and what all of them come to. */
import { Array, Option, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { foreign } from "#components/Prose";
import { Outcome, Wrong } from "#components/Submission";
import type { Wording } from "#components/Words";
import type { KeptDomain } from "#domain/Cart";
import { extensionOf } from "#domain/Text";

import {
  type BundleSubject,
  type BundleWritten,
  domainsIn,
  pricedOf,
  productsIn,
  sourcesOf,
} from "./BundleConfiguration.ts";
import { ChoiceParts, DomainPart } from "./ConfigurationFields.ts";
import { Extensions, extraFields } from "./Domains.ts";
import { linesOf, type Removal } from "./Lines.ts";
import { OrderPart } from "./OrderPart.ts";
import { OrderSum } from "./OrderSum.ts";
import { Price } from "./Price.ts";
import { refusalOf, wholePrice } from "./Quoted.ts";
import type { StoreTexts } from "./Shelf.ts";
import { TaxPlace } from "./TaxPlace.ts";
import { Told } from "./Told.ts";
import { isStuck, RegistryRecord } from "./TransferChecks.ts";

interface Context<M> {
  readonly words: Wording;
  readonly texts: StoreTexts;
  readonly subject: BundleSubject;
  /** The domains that are in the cart already. */
  readonly domains: ReadonlyArray<KeptDomain>;
  readonly referral: Parameters<typeof OrderSum<M, Removal, []>>[3]["referral"];
}

/** The products of the bundle, each with what it has already and what is left to choose. */
const Products = <M>(
  h: Html.H<M>,
  { domains, subject: { bundle, look }, texts, words }: Context<M>,
  form: Fields.Parts<BundleWritten>,
) =>
  Array.zipWith(
    productsIn(bundle),
    Form.entriesOf(Form.at(form.whole, "products")),
    ({ given, includes, index, product }, written) => {
      const has = [...(given.cycle === null ? [] : [words.messages.vocabulary.cycle[given.cycle]]), ...includes];
      return h.div
        .key(`product ${index}`)
        .class("stack stack-l")
        .children(
          OrderPart(
            h,
            {
              title: product.name.text,
              lang: foreign(words, product.name),
              about: Array.isReadonlyArrayEmpty(has) ? null : Array.join(has, " · "),
            },
            Told(h, words, texts, product),
          ),
          ...ChoiceParts(h, { words, texts, look, product, domains }, form, written),
        );
    },
  );

/** Its domains, each of which gets a name. */
const Domains = <M>(
  h: Html.H<M>,
  { subject: { bundle, look }, texts, words }: Context<M>,
  form: Fields.Parts<BundleWritten>,
) => {
  const { format, messages } = words;
  const fields = Fields.of(h, words, form);
  return Array.zipWith(domainsIn(bundle), Form.entriesOf(Form.at(form.whole, "domains")), (part, cell) => {
    const { extensions, extras, index, years } = part;
    const { name, source } = cell.value;
    const about = [
      ...(years === null ? [] : [texts.cart.years(format.count(years))]),
      ...(Array.isReadonlyArrayEmpty(extensions) ? [] : [format.list(Array.map(extensions, format.host))]),
      ...Array.map(extras, (extra) => messages.vocabulary.domainExtra[extra]),
    ];
    return h.div
      .key(`domain ${index}`)
      .class("stack stack-l")
      .children(
        DomainPart(
          h,
          { words, texts, look, domains: [] },
          {
            sources: sourcesOf(part),
            temporaryUnder: null,
            productId: null,
            about: Array.isReadonlyArrayEmpty(about) ? null : Array.join(about, " · "),
            takes: (found) =>
              Array.isReadonlyArrayEmpty(extensions) ||
              Option.exists(extensionOf(found), (extension) => Array.contains(extensions, extension)),
            comes: () => false,
            hasYears: years === null,
          },
          fields,
          form,
          cell,
        ),
        Extensions(h, {
          key: "extras",
          props: { look },
          view: (list) => {
            const ticks = extraFields(h, words, fields, list, { name, given: extras, extras: Form.at(cell, "extras") });
            return (source === "register" || source === "transfer") && Array.isReadonlyArrayNonEmpty(ticks)
              ? OrderPart(h, { title: texts.addons }, h.div.class("order-ticks").children(...ticks))
              : h.div();
          },
        }),
      );
  });
};

/** What the bundle comes to with what is chosen, and what leads on with it. */
const Coming = <M>(
  h: Html.H<M>,
  { referral, subject, texts, words }: Context<M>,
  form: Fields.Parts<BundleWritten>,
) => {
  const { value: written } = form.whole;
  const transferred = Array.findFirst(written.domains, ({ source }) => source === "transfer");
  return Price(h, {
    props: { cart: pricedOf(written, subject), look: subject.look },
    view: (quoted) => {
      const quote = wholePrice(quoted);
      const refusal = Option.getOrNull(refusalOf(words, quoted));
      const isPending = form.submission._tag === "Pending";
      return OrderSum(
        h,
        words,
        texts,
        {
          quote,
          awaits: Array.some(written.domains, ({ name }) => name === "") ? texts.bill.byDomain : null,
          lines: quote === null ? [] : linesOf(words, quote),
          isWaiting: quoted.waiting,
          place: TaxPlace(h, { props: {} }),
          referral,
        },
        form.submission._tag === "Failed" ? Outcome(h, words, form.submission) : refusal !== null && Wrong(h, refusal),
        RegistryRecord(h, {
          key: "ways",
          props: { name: Option.getOrNull(Option.map(transferred, Struct.get("name"))) },
          view: (found) => {
            const isOff = isStuck(found, words.today);
            return h.div
              .class("order-ways")
              .children(
                Button(h, { label: texts.cart.checkOut, look: "main", type: "submit", isBusy: isPending, isOff }),
                form.sends(
                  Button(h, { label: subject.set === null ? texts.put : texts.cart.update, isBusy: isPending, isOff }),
                  { ...written, leadsTo: "cart" },
                ),
              );
          },
        }),
      );
    },
  });
};

export const BundleFields = <M>(h: Html.H<M>, context: Context<M>, form: Fields.Parts<BundleWritten>) =>
  Fields.of(h, context.words, form).beside(
    h.div.class("stack stack-l").children(...Domains(h, context, form), ...Products(h, context, form)),
    Coming(h, context, form),
  );
