/** What staff do with several services and domains at once, from the bar below the list in which they have chosen them. */
import { Array, Match, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ChangeMany } from "#components/domain/Outcomes";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import * as More from "#components/More";
import { WayField } from "#components/PayMethods";
import { Chosen, Worked } from "#components/Several";
import { type Wording, Words } from "#components/Words";
import { Cycle, isRecurring } from "#domain/Cycle";
import { DomainsChange, ManyDomains } from "#domain/Domains";
import {
  HoldingsDeed,
  HoldingsOrder,
  HoldingsRefusals,
  type HoldingsWork,
  needOfWork,
  RegistrarDeed,
} from "#domain/Holdings";
import { CustomerId, DomainId, ServiceId } from "#domain/Ids";
import { DomainJob } from "#domain/Job";
import { Currency } from "#domain/Money";
import { fitting, noNumber } from "#domain/Problem";
import { Refusals } from "#domain/Several";
import { addressIn } from "#domain/Site";
import { DomainStatus, isLiveService, isRunningService, ServiceStatus } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ChangingCycles } from "./ChangingCycles.ts";
import { SuspensionFields, usualTerms } from "./Suspending.ts";

export class WorkOnHoldings extends UiHttpApi.CommandService<WorkOnHoldings>()("staff/WorkOnHoldings", {
  ...commands,
  group: "holdings",
  endpoint: "work",
}) {}

const Held = Schema.Struct(Struct.pick(HoldingsOrder.fields, ["services", "domains"]));
type Held = typeof Held.Type;

/** What needs no more words. Everything else has a form. */
const atPanel = (tag: "Change" | "Create" | "Unsuspend") =>
  More.doing({
    command: WorkOnHoldings,
    needs: "services.commands",
    args: (held: Held) => ({ payload: { ...held, work: { _tag: "Panel" as const, work: { _tag: tag } } } }),
  });

const Deeds = More.make("HoldingsDeeds", Held, {
  Unsuspend: atPanel("Unsuspend"),
  Create: atPanel("Create"),
  Change: atPanel("Change"),
});

/** What cannot be taken back, or costs something. */
const isGrave = (work: HoldingsWork): boolean =>
  work._tag === "Remove" ||
  (work._tag === "Panel" && work.work._tag === "Terminate") ||
  (work._tag === "Registrar" && work.work !== "sync");

const Wanted = Schema.Struct({ work: HoldingsOrder.fields.work, isCertain: Schema.Boolean }).check(
  fitting("isCertain", "confirmed", ({ isCertain, work }) => isCertain || !isGrave(work)),
);
type Values = typeof Wanted.Encoded;
type Work = Values["work"];

const HoldingsForm = Form.about("HoldingsForm", Held, {
  input: Wanted,
  command: WorkOnHoldings,
  args: ({ work }, held) => ({ payload: { work, ...held } }),
});

/** What the registrars do at once with each of the domains. The server asks whoever wants that who they are. */
const Told = Schema.Struct({ change: DomainsChange, isCertain: Schema.Boolean }).check(
  fitting("isCertain", "confirmed", ({ change, isCertain }) => isCertain || change._tag !== "Lock" || change.isLocked),
);
type Change = (typeof Told.Encoded)["change"];

const ToldForm = Form.about("ToldForm", ManyDomains, {
  input: Told,
  command: ChangeMany,
  args: ({ change }, ids) => ({ payload: { ids, change } }),
});

const untold: { readonly [Deed in RegistrarDeed]: Change } = {
  Lock: { _tag: "Lock", isLocked: true },
  Nameservers: { _tag: "Nameservers", nameservers: [] },
};
const isRegistrarDeed = Schema.is(RegistrarDeed);

const blank: { readonly [Deed in Exclude<HoldingsDeed, "Cycle" | RegistrarDeed>]: Work } = {
  Renew: { _tag: "Registrar", work: "renew" },
  Price: { _tag: "Price", amount: noNumber },
  GuaranteePrice: { _tag: "GuaranteePrice", until: null },
  NextDue: { _tag: "NextDue", on: "" },
  Spare: { _tag: "Spare", until: null },
  Suspend: { _tag: "Panel", work: { _tag: "Suspend", ...usualTerms } },
  Terminate: { _tag: "Panel", work: { _tag: "Terminate" } },
  Gateway: { _tag: "Gateway", gateway: null },
  ServiceStatus: { _tag: "ServiceStatus", status: "active" },
  DomainStatus: { _tag: "DomainStatus", status: "active" },
  AutoRenew: { _tag: "AutoRenew", isAutomatic: false },
  Registrar: { _tag: "Registrar", work: "sync" },
  Remove: { _tag: "Remove" },
};

const needOf = (deed: HoldingsDeed) =>
  isRegistrarDeed(deed) ? "services.commands" : deed === "Cycle" ? "services.change" : needOfWork(blank[deed]);

/** What is to be done with everything that is chosen. */
const Handling = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  currency: Currency | null,
  deed: HoldingsDeed,
) => {
  const { vocabulary } = words.messages;
  const { sales } = texts;
  const own = texts.customers.holdings;
  const fields = Fields.of(h, words, form);
  const cell = fields.cell("work");
  const certain = (consequence: string) =>
    fields.checkbox(fields.cell("isCertain"), { label: own.certain, hint: consequence });

  const details = Match.valueTags(cell.value, {
    NextDue: (work) => [
      fields.day(Form.at({ ...cell, value: work }, "on"), { label: sales.nextDue, hint: own.nextDueHint }),
    ],
    Price: (work) => [
      currency !== null &&
        fields.amount(Form.at({ ...cell, value: work }, "amount"), currency, {
          label: sales.price,
          hint: sales.agreedHint,
        }),
    ],
    GuaranteePrice: (work) => [
      fields.optionalDay(Form.at({ ...cell, value: work }, "until"), {
        label: words.messages.common.priceGuaranteedUntil,
      }),
    ],
    Gateway: (work) => [WayField(fields, words, Form.at({ ...cell, value: work }, "gateway"))],
    Spare: (work) => [
      fields.optionalDay(Form.at({ ...cell, value: work }, "until"), {
        label: sales.service.spareUntil,
      }),
    ],
    ServiceStatus: (work) => [
      fields.select(Form.at({ ...cell, value: work }, "status"), {
        label: sales.state,
        hint: sales.service.editHint,
        options: Array.map(ServiceStatus.literals, (each) => ({ value: each, label: vocabulary.serviceStatus[each] })),
      }),
    ],
    DomainStatus: (work) => [
      fields.select(Form.at({ ...cell, value: work }, "status"), {
        label: sales.state,
        hint: sales.domain.editHint,
        options: Array.map(DomainStatus.literals, (each) => ({ value: each, label: vocabulary.domainStatus[each] })),
      }),
    ],
    AutoRenew: (work) => [
      fields.segments(
        {
          path: `${cell.path}.isAutomatic`,
          value: work.isAutomatic ? "on" : "off",
          set: (next) => cell.set({ ...work, isAutomatic: next === "on" }),
        },
        {
          label: sales.domain.autoRenew,
          options: [
            { value: "off", label: sales.domain.isOff },
            { value: "on", label: sales.domain.isOn },
          ],
        },
      ),
    ],
    Panel: (work) => {
      const at = Form.at({ ...cell, value: work }, "work");
      return at.value._tag === "Suspend"
        ? SuspensionFields(
            h,
            texts,
            fields,
            { path: at.path, value: at.value, set: (terms) => at.set({ _tag: "Suspend", ...terms }) },
            true,
          )
        : [at.value._tag === "Terminate" && certain(sales.service.terminateManyConsequence)];
    },
    Registrar: (work) => [
      deed === "Registrar" &&
        fields.select(
          {
            path: `${cell.path}.work`,
            value: work.work,
            // Whoever is certain of one thing is not yet certain of another.
            set: (next): Values => ({ work: { ...work, work: next }, isCertain: false }),
          },
          {
            label: own.work,
            options: Array.map(DomainJob.literals, (each) => ({ value: each, label: vocabulary.task[each] })),
          },
        ),
      work.work !== "sync" && certain(sales.domain.charged),
    ],
    Remove: () => [certain(own.removeHint)],
  });

  return h.div.class("form").children(...details, fields.submit(own.go));
};

/** What the registrars are to do with all domains that are chosen. */
const Telling = <M>(h: Html.H<M>, words: Wording, texts: StaffTexts, form: Fields.Parts<typeof Told.Encoded>) => {
  const { together } = words.messages.registry;
  const { go } = texts.customers.holdings;
  const fields = Fields.of(h, words, form);
  const cell = fields.cell("change");
  const { value: change } = cell;
  return h.div.class("form").children(
    change._tag === "Lock" &&
      fields.segments(
        {
          path: `${cell.path}.isLocked`,
          value: change.isLocked ? "on" : "off",
          set: (next): typeof Told.Encoded => ({ change: { ...change, isLocked: next === "on" }, isCertain: false }),
        },
        {
          label: together.lock,
          options: [
            { value: "on", label: together.lock },
            { value: "off", label: together.unlock },
          ],
        },
      ),
    change._tag === "Lock" &&
      !change.isLocked &&
      fields.checkbox(fields.cell("isCertain"), {
        label: texts.customers.holdings.certain,
        hint: together.unlockConsequence,
      }),
    change._tag === "Nameservers" &&
      fields.lines(
        {
          path: `${cell.path}.nameservers`,
          value: change.nameservers ?? [],
          set: (nameservers) => cell.set({ ...change, nameservers }),
        },
        { label: together.nameservers, hint: together.nameserversHint, rows: 4 },
      ),
    fields.submit(go),
  );
};

const Refused = { refused: Refusals(Schema.String) };
const Message = UiSchema.TaggedEnum({ Done: Refused, Sent: { refused: HoldingsRefusals } });

const Route = StaffRoute.subset(["CustomerProducts", "Domains", "Services"]);

/** The page with a form in front of it, or without one. */
const pageWith = (route: typeof Route.Type, form?: HoldingsDeed) => {
  const asked = form === undefined ? {} : { form };
  return route._tag === "Services"
    ? StaffRoute.Services.href({ search: { ...Struct.omit(route.search, ["form"]), ...asked } })
    : route._tag === "Domains"
      ? StaffRoute.Domains.href({ search: { ...Struct.omit(route.search, ["form"]), ...asked } })
      : StaffRoute.CustomerProducts.href({
          params: route.params,
          search: { ...Struct.omit(route.search, ["form"]), ...asked },
        });
};

export const HoldingsActions = Html.component({
  name: "HoldingsActions",
  props: Schema.Struct({
    route: Route,
    services: Schema.Array(Schema.Struct({ id: ServiceId, status: ServiceStatus, cycle: Cycle })),
    domains: Schema.Array(DomainId),
    /** The one that all accounts have. Without it nothing can be said in amounts. */
    currency: Schema.NullOr(Currency),
    /** Whose they are, in a list of several customers. */
    customers: Schema.Array(CustomerId),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: {
      Done: ($, { refused }) => $.send(Chosen, Worked({ refused })),
      Sent: ($, { refused }) =>
        $.run(Close.make({ name: "form" }).pipe(Command.asNoop)).send(Chosen, Worked({ refused })),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { currency, customers, domains, route, services } = h.props;
      const { sales } = texts;
      const { deeds } = texts.customers.holdings;
      const { service: own } = sales;
      const held = { domains, services: Array.map(services, Struct.get("id")) };
      const has = (fits: (status: ServiceStatus) => boolean) => Array.some(services, ({ status }) => fits(status));
      const isOf = { services: services.length > 0, domains: domains.length > 0 };
      const runs = has(isRunningService);
      const recurring = Array.map(
        Array.filter(services, ({ cycle }) => isRecurring(cycle)),
        Struct.get("id"),
      );

      const labels: Readonly<Record<HoldingsDeed, string>> = {
        ...deeds,
        Lock: words.messages.registry.together.lock,
        Nameservers: words.messages.registry.together.nameservers,
        Price: sales.price,
        Cycle: own.cycle,
        AutoRenew: sales.domain.autoRenew,
        NextDue: sales.nextDue,
        Suspend: own.suspend,
        Terminate: own.terminate,
      };
      const icons = {
        Renew: "renew",
        Lock: "lock",
        Nameservers: "server",
        Price: "invoice",
        GuaranteePrice: "lock",
        Cycle: "renew",
        NextDue: "calendar",
        Spare: "schedule",
        Suspend: "suspend",
        Terminate: "delete",
        Gateway: "payment",
        ServiceStatus: "edit",
        DomainStatus: "edit",
        AutoRenew: "renew",
        Registrar: "domain",
        Remove: "delete",
      } as const satisfies Record<HoldingsDeed, unknown>;
      /** Whether it fits something of what is chosen. The server refuses the rest, each with its reason. */
      const isFor: Readonly<Record<HoldingsDeed, boolean>> = {
        Renew: isOf.domains,
        Lock: isOf.domains,
        Nameservers: isOf.domains,
        Price: currency !== null,
        GuaranteePrice: true,
        Cycle: Array.isReadonlyArrayNonEmpty(recurring),
        NextDue: true,
        Spare: isOf.services,
        Suspend: runs,
        Terminate: has(isLiveService),
        Gateway: true,
        ServiceStatus: isOf.services,
        DomainStatus: isOf.domains,
        AutoRenew: isOf.domains,
        Registrar: isOf.domains,
        // Records are not deleted across customers.
        Remove: route._tag === "CustomerProducts",
      };
      const mayDo = (deed: HoldingsDeed) => isFor[deed] && visit.may(needOf(deed));
      const deed = route.search.form;
      const isOpen = deed !== undefined && mayDo(deed);

      return h.div.class("as-is").children(
        Deeds(h, {
          props: {
            subject: held,
            shown: 6,
            entries: [
              ...Array.map(
                HoldingsDeed.literals,
                (each) =>
                  mayDo(each) && {
                    label: labels[each],
                    icon: icons[each],
                    isBad: each === "Terminate" || each === "Remove",
                    href: pageWith(route, each),
                  },
              ),
              has((status) => status === "suspended") && { name: "Unsuspend", label: own.unsuspend, icon: "play" },
              has((status) => status === "pending") && { name: "Create", label: own.create, icon: "server" },
              runs && { name: "Change", label: own.change, icon: "send" },
              visit.sees("NewMail") &&
                Array.isReadonlyArrayNonEmpty(customers) && {
                  label: texts.customers.customer.write,
                  icon: "mail",
                  href: StaffRoute.NewMail.href({ search: { customers } }),
                },
              route._tag === "Domains" &&
                Array.isReadonlyArrayNonEmpty(domains) && {
                  label: texts.reports.exports.export,
                  icon: "download",
                  isFile: true,
                  href: addressIn(visit.site, addresses.staffDomains.file({ query: { domains } })),
                },
              route._tag === "Services" &&
                Array.isReadonlyArrayNonEmpty(held.services) && {
                  label: texts.reports.exports.export,
                  icon: "download",
                  isFile: true,
                  href: addressIn(visit.site, addresses.staffServices.file({ query: { services: held.services } })),
                },
            ],
          },
          onEmit: { Done: ({ refused }) => Message.Done({ refused }) },
        }),
        Front(h, {
          props: { name: "form", title: isOpen ? labels[deed] : null },
          slots: {
            form: !isOpen
              ? null
              : deed === "Cycle"
                ? Array.isReadonlyArrayNonEmpty(recurring) &&
                  ChangingCycles(h, {
                    props: { services: recurring, once: services.length - recurring.length },
                    onEmit: { Did: () => Message.Sent({ refused: [] }) },
                  })
                : isRegistrarDeed(deed)
                  ? ToldForm(h, {
                      key: deed,
                      props: { subject: domains, initial: { change: untold[deed], isCertain: false }, success: null },
                      onEmit: {
                        Sent: ({ result }) =>
                          Message.Sent({
                            refused: Array.flatMap(result, ({ id, refused }) =>
                              refused === null ? [] : [{ id, ...refused }],
                            ),
                          }),
                      },
                      view: (form) => form.root(h.form).children(Telling(h, words, texts, form)),
                    })
                  : HoldingsForm(h, {
                      key: deed,
                      props: { subject: held, initial: { work: blank[deed], isCertain: false }, success: null },
                      onEmit: { Sent: ({ result }) => Message.Sent({ refused: result }) },
                      view: (form) => form.root(h.form).children(Handling(h, words, texts, form, currency, deed)),
                    }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([WorkOnHoldings.layer, ChangeMany.layer, Close.layer]));
