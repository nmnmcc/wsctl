/** The form for an account at a mail server, whether it is new or there already. */
import { Array, Match, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import { gathered } from "#domain/Completed";
import { MailAccountId } from "#domain/Ids";
import {
  consentPath,
  Encryption,
  MailAccountEdit,
  MailAccountInput,
  type MailAccountView,
  type MailKeeper,
  type MailServer,
  type MailService,
  type MailServiceName,
  wantsConsent,
} from "#domain/MailAccounts";
import { addressIn, type SiteView } from "#domain/Site";
import type { DepartmentView } from "#domain/Support";
import { mailDomainOf } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";

export class AddMailAccount extends UiHttpApi.CommandService<AddMailAccount>()("staff/AddMailAccount", {
  ...commands,
  group: "setup",
  endpoint: "addMailAccount",
}) {}
export class EditMailAccount extends UiHttpApi.CommandService<EditMailAccount>()("staff/EditMailAccount", {
  ...commands,
  group: "setup",
  endpoint: "editMailAccount",
}) {}

type Values = typeof MailAccountEdit.Encoded;
type Service = Values["service"];
type Server = typeof MailServer.Encoded;

/** Both forms hold the same. They differ in whether there has to be a secret. */
export const AddForm = Form.make("AddForm", {
  input: gathered(MailAccountEdit, MailAccountInput),
  command: AddMailAccount,
  args: (payload) => ({ payload }),
  needs: "all",
});
export const EditForm = Form.about("EditForm", MailAccountId, {
  input: MailAccountEdit,
  command: EditMailAccount,
  args: (payload, id) => ({ params: { id }, payload }),
  forget: (values) => Struct.omit(values, ["secret"]),
});

/** The same with another secret, and nothing else asked. */
export const SecretForm = Form.about("SecretForm", MailAccountId, {
  input: gathered(MailAccountEdit, MailAccountInput),
  command: EditMailAccount,
  args: (payload, id) => ({ params: { id }, payload }),
});

const encoded = Form.filled(MailAccountEdit);
export const filled = (account: MailAccountView): Values =>
  encoded(
    Struct.pick(account, ["address", "service", "departmentId", "sends", "secretEndsOn", "readEvery", "dkimSelector"]),
  );

const noServers = { username: "", imap: null, smtp: null };
const noServer: Server = { hostname: "", port: null, encryption: "implicit" };

/** What is asked at first about an account at each service. */
const blanks: { readonly [Name in MailServiceName]: Extract<Service, { readonly _tag: Name }> } = {
  Google: { _tag: "Google", clientId: "" },
  Microsoft: { _tag: "Microsoft", tenant: "", clientId: "" },
  MicrosoftApp: { _tag: "MicrosoftApp", tenant: "", clientId: "" },
  Password: { _tag: "Password", ...noServers },
  Consent: { _tag: "Consent", ...noServers, authorizeUrl: "", tokenUrl: "", scope: "", clientId: "" },
  Mailgun: { _tag: "Mailgun", username: "", region: "us" },
  SendGrid: { _tag: "SendGrid" },
  SparkPost: { _tag: "SparkPost", region: "us" },
};

const blank: Values = {
  address: "",
  service: blanks.Password,
  departmentId: null,
  sends: false,
  secretEndsOn: null,
  readEvery: 2,
  dkimSelector: null,
};

/** What can be known of an account from its address, and from who keeps its mailbox. */
export const blankFor = (address: string, { imap, service, smtp }: MailKeeper): Values => ({
  ...blank,
  address,
  service: {
    Google: blanks.Google,
    Microsoft: { ...blanks.Microsoft, tenant: mailDomainOf(address) },
    Password: { ...blanks.Password, imap, smtp },
  }[service],
});

/** The same for an account that is there to send. */
const sending = (name: MailServiceName): Service => {
  const service = blanks[name];
  return "smtp" in service ? { ...service, smtp: noServer } : service;
};
export const blankSender: Values = { ...blank, service: sending("Password"), sends: true };

/** What wsctl has to be allowed at Microsoft, as the permissions are called there. */
const permissions: Partial<Readonly<Record<MailServiceName, string>>> = {
  Microsoft: "IMAP.AccessAsUser.All, Mail.Send, offline_access",
  MicrosoftApp: "IMAP.AccessAsApp, Mail.Send",
};

/** What a service is called. Names are the same in every language. */
export const serviceLabel = ({ setup }: Pick<StaffTexts, "setup">, name: MailServiceName): string =>
  ({
    Password: setup.mailAccounts.byPassword,
    Google: "Google",
    Microsoft: "Microsoft 365",
    MicrosoftApp: setup.mailAccounts.byProgram,
    Consent: setup.mailAccounts.byConsent,
    Mailgun: "Mailgun",
    SendGrid: "SendGrid",
    SparkPost: "SparkPost",
  })[name];

/** What the provider calls the secret. */
export const secretLabel = (
  { setup: { mailAccounts: own } }: Pick<StaffTexts, "setup">,
  service: Service | MailService,
): string =>
  "clientId" in service
    ? own.clientSecret
    : service._tag === "SendGrid" || service._tag === "SparkPost"
      ? own.key
      : own.password;

/** What is asked about an account at a service, whatever it is there for. */
export const accountFields = <M>(
  h: Html.H<M>,
  { connections, setup }: StaffTexts,
  form: Fields.Parts<Values>,
  fields: Fields.Fields<M, Values>,
  {
    isStored = false,
    onlySends,
    site,
  }: {
    /** Whether it can only be there to send, so that nothing is asked about reading. */
    readonly onlySends: boolean;
    readonly site: Pick<SiteView, "url">;
    /** Whether the account is there already. */
    readonly isStored?: boolean;
  },
) => {
  const own = setup.mailAccounts;
  const { service } = form.whole.value;

  /** A part of what is asked about a service, by the form that this service has. */
  const about = <S extends Service, K extends keyof S & string>(known: S, key: K) =>
    Form.at({ path: "service", value: known, set: (next: S): Values => ({ ...form.whole.value, service: next }) }, key);

  const server = (cell: Form.Cell<Server, Values>, which: "imap" | "smtp") =>
    h.div.class("stack").children(
      fields.text(Form.at(cell, "hostname"), { label: own.hostname[which] }),
      fields.select(Form.at(cell, "encryption"), {
        label: own.encrypted,
        options: Array.map(Encryption.literals, (each) => ({ value: each, label: own.encryption[each] })),
      }),
      fields.optionalInteger(Form.at(cell, "port"), { label: setup.servers.port, none: setup.servers.usualPort }),
    );
  const servers = (known: Extract<Service, { readonly imap: Server | null }>) => [
    fields.text(about(known, "username"), { label: setup.servers.username, hint: own.usernameHint }),
    ...(onlySends && known.smtp !== null
      ? [server({ ...about(known, "smtp"), value: known.smtp }, "smtp")]
      : Array.map(["imap", "smtp"] as const, (which) =>
          fields.switched(about(known, which), { label: own.uses[which], start: noServer }, (cell) =>
            server(cell, which),
          ),
        )),
  ];
  const region = (known: Extract<Service, { readonly region: "us" | "eu" }>) =>
    fields.select(about(known, "region"), {
      label: own.region,
      options: [
        { value: "us", label: own.regions.us },
        { value: "eu", label: own.regions.eu },
      ],
    });

  const atMicrosoft = (known: Extract<Service, { readonly tenant: string }>) => [
    fields.text(about(known, "tenant"), { label: own.tenant, hint: own.tenantHint }),
    fields.text(about(known, "clientId"), { label: own.clientId }),
  ];

  const asked = Match.valueTags(service, {
    Password: servers,
    Google: (known) => [fields.text(about(known, "clientId"), { label: own.clientId })],
    Microsoft: atMicrosoft,
    MicrosoftApp: atMicrosoft,
    Consent: (known) => [
      ...servers(known),
      fields.text(about(known, "authorizeUrl"), { label: own.authorizeUrl, type: "url" }),
      fields.text(about(known, "tokenUrl"), { label: own.tokenUrl, type: "url" }),
      fields.text(about(known, "scope"), { label: own.scope, hint: own.scopeHint }),
      fields.text(about(known, "clientId"), { label: own.clientId }),
    ],
    Mailgun: (known) => [region(known), fields.text(about(known, "username"), { label: setup.servers.username })],
    SendGrid: () => [],
    SparkPost: (known) => [region(known)],
  });

  const allowed = permissions[service._tag];

  return [
    fields.text(fields.cell("address"), { label: own.address, type: "email" }),
    !isStored &&
      fields.select(
        {
          path: "service",
          value: service._tag,
          set: (name) => ({
            ...form.whole.value,
            service: onlySends ? sending(name) : blanks[name],
            departmentId: null,
          }),
        },
        {
          label: own.service,
          hint: setup.servers.panelHint,
          options: Array.map(Struct.keys(blanks), (value) => ({ value, label: serviceLabel({ setup }, value) })),
        },
      ),
    "clientId" in service &&
      Facts(h, [
        [
          own.register,
          wantsConsent(service._tag) ? Copyable(h, { props: { text: addressIn(site, consentPath) } }) : null,
        ],
        [own.permissions, allowed ?? null],
      ]),
    ...asked,
    fields.secret(fields.cell("secret"), {
      label: secretLabel({ setup }, service),
      isStored,
    }),
    fields.optionalDay(fields.cell("secretEndsOn"), { label: connections.endsOn }),
  ] as const;
};

export const MailAccountInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  {
    back,
    departments,
    ...about
  }: {
    /** Who may get its mails as tickets. */
    readonly departments: ReadonlyArray<DepartmentView>;
    readonly site: Pick<SiteView, "url">;
    readonly isStored?: boolean;
    /** Where the page is without the form. */
    readonly back: string;
  },
) => {
  const fields = Fields.of(h, words, form);
  const own = texts.setup.mailAccounts;
  const { departmentId, sends, service } = form.whole.value;
  const onlySends = service._tag === "SendGrid" || service._tag === "SparkPost" || service._tag === "Mailgun";
  return fields.sheet(
    fields.group(
      "account",
      { label: own.account },
      ...accountFields(h, texts, form, fields, { ...about, onlySends: false }),
    ),
    fields.group(
      "purpose",
      { label: own.purpose },
      fields.checkbox(fields.cell("sends"), { label: own.sends, hint: own.sendsHint }),
      sends && fields.optionalText(fields.cell("dkimSelector"), { label: own.selector, hint: own.selectorHint }),
      !onlySends &&
        fields.optionalSelect(fields.cell("departmentId"), {
          label: own.department,
          hint: own.departmentHint,
          none: own.unread,
          options: Array.map(departments, ({ id, name }) => ({ value: id, label: words.translate(name) })),
        }),
      !onlySends && departmentId !== null && fields.integer(fields.cell("readEvery"), { label: own.readEvery }),
    ),
    fields.finish(words.messages.common.save, back),
  );
};
