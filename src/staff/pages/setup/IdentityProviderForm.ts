/** What a service has to be told with which customers sign in, or the staff. */
import { Array, Option, Schema } from "effect";
import type { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import type { Realm } from "#domain/Access";
import { type ProviderEdit, realmOf, StaffProviderKind, type StaffTerms, usualClaim } from "#domain/Identities";
import { covers, type Permission } from "#domain/Permission";
import { addressIn, type SiteView } from "#domain/Site";
import type { RoleView } from "#domain/Staff";
import { Slug } from "#domain/Text";
import { ProviderKind } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";

export type Values = typeof ProviderEdit.Encoded;
type Terms = typeof StaffTerms.Encoded;

const isForStaff = Schema.is(StaffProviderKind);

interface About {
  /** Where the way back leads. */
  readonly back: string;
  readonly isStored: boolean;
  readonly site: Pick<SiteView, "url">;
  /** Nothing if whoever looks may not say who is staff. */
  readonly roles: ReadonlyArray<RoleView> | null;
  /** What they may do themselves, as nobody gives away more than that. */
  readonly own: ReadonlyArray<Permission>;
}

export const IdentityProviderInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections, setup: { admins, identityProviders: own } }: StaffTexts,
  form: Fields.Parts<Values>,
  { back, isStored, own: theirs, roles, site }: About,
) => {
  const { common, vocabulary } = words.messages;
  const fields = Fields.of(h, words, form);
  const { kind, slug, staff } = form.whole.value;
  const realm = realmOf({ staff });
  // The service wants to know it before it gives a client ID and a secret.
  const returnPath = Option.map(Schema.decodeOption(Slug)(slug), (known) =>
    (realm === "staff" ? StaffRoute : CustomerRoute).SignInWith.href({ params: { slug: known } }),
  );
  const mine = Array.filter(roles ?? [], ({ permissions }) => covers(theirs, permissions));

  const termsOf = (terms: Form.Cell<Terms, Values>) => {
    const rules = Form.at(terms, "rules");
    return [
      fields.text(Form.at(terms, "claim"), {
        label: own.claim,
        hint: kind === "google" ? own.domainHint : own.claimHint,
      }),
      fields.entries(rules, {
        label: own.rules,
        hint: own.rulesHint,
        add: own.addRule,
        blank: { group: "", roleId: "" },
        isOrdered: true,
        entry: (rule) =>
          h.div.class("stack").children(
            fields.text(Form.at(rule, "group"), { label: own.group }),
            fields.select(Form.at(rule, "roleId"), {
              label: admins.role,
              options: [
                { value: "", label: common.choose },
                ...Array.map(mine, ({ id, name }) => ({ value: id, label: name })),
              ],
            }),
          ),
      }),
      fields.checkbox(Form.at(terms, "secondStep"), { label: own.secondStep }),
      fields.checkbox(Form.at(terms, "demanded"), { label: own.demanded, hint: own.demandedHint }),
    ];
  };

  const chooseRealm = (next: Realm): Values => ({
    ...form.whole.value,
    staff:
      next === "customer" ? null : (staff ?? { claim: usualClaim[kind], rules: [], demanded: false, secondStep: true }),
  });

  return fields.form(
    // Which one it is to be has just been chosen in the list of all services.
    isStored &&
      fields.select(fields.cell("kind"), {
        label: own.kind,
        options: Array.map(realm === "staff" ? StaffProviderKind.literals : ProviderKind.literals, (value) => ({
          value,
          label: vocabulary.providerKind[value],
        })),
      }),
    roles !== null &&
      isForStaff(kind) &&
      fields.segments(
        { path: "realm", value: realm, set: chooseRealm },
        {
          label: own.who,
          options: [
            { value: "customer", label: own.realms.customer },
            { value: "staff", label: own.realms.staff },
          ],
        },
      ),
    fields.text(fields.cell("name"), { label: own.name }),
    fields.text(fields.cell("slug"), { label: own.slug }),
    Option.match(returnPath, {
      onNone: () => null,
      onSome: (path) => Facts(h, [[own.returnUrl, Copyable(h, { key: path, props: { text: addressIn(site, path) } })]]),
    }),
    kind !== "google" &&
      kind !== "github" &&
      fields.optionalText(fields.cell("issuer"), {
        label: own.issuer,
        hint: kind === "oidc" ? own.issuerHint : realm === "staff" ? own.ownDirectoryHint : own.directoryHint,
        isDemanded: kind === "oidc" || realm === "staff",
        type: "url",
      }),
    fields.text(fields.cell("clientId"), { label: own.clientId }),
    fields.secret(fields.cell("secret"), { label: own.secret, isStored }),
    fields.optionalDay(fields.cell("secretEndsOn"), { label: connections.endsOn }),
    ...(staff === null ? [] : termsOf({ ...fields.cell("staff"), value: staff })),
    fields.checkbox(fields.cell("registers"), {
      label: own.registers,
      ...(realm === "staff" && { hint: own.registersHint }),
    }),
    fields.finish(common.save, back),
  );
};
