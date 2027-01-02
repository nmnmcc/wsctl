/**
 * Every driver of every kind, by the names that their plugins give them. Those
 * that come with wsctl are here as all others are, so whoever needs a panel, a
 * registrar or a payment provider asks here and nowhere else.
 *
 * The database holds the names of drivers too. `Enrolment.ts` sees to it that
 * it holds none that is not here, so a name from there always leads to one.
 */
import { Array, Context, Effect, Order } from "effect";

import { Refused } from "#domain/Errors";
import type { AccountKind, GatewayName, ModuleName } from "#domain/Modules";

import type { AccessPointModule } from "../modules/AccessPoint.ts";
import type { AssessorModule } from "../modules/Assessor.ts";
import type { AuthorityModule } from "../modules/Authority.ts";
import type { BookkeeperModule } from "../modules/Bookkeeper.ts";
import type { CaptchaModule } from "../modules/Captcha.ts";
import type { CertificateSupplierModule } from "../modules/CertificateSupplier.ts";
import type { ConnectorModule } from "../modules/Connector.ts";
import type { DeciderModule } from "../modules/Decider.ts";
import type { RateSourceModule } from "../modules/ExchangeRates.ts";
import type { ExporterModule } from "../modules/Exporter.ts";
import type { FileStoreModule } from "../modules/FileStore.ts";
import type { GatewayModule } from "../modules/Gateway.ts";
import type { InvoiceSystemModule } from "../modules/InvoiceSystem.ts";
import type { LanguageModule } from "../modules/Language.ts";
import type { MailingListModule } from "../modules/MailingList.ts";
import type { PanelModule } from "../modules/Panel.ts";
import type { RegistrarModule } from "../modules/Registrar.ts";
import type { RelayModule } from "../modules/Relay.ts";
import type { SecondStepModule } from "../modules/SecondStep.ts";
import type { TaxServiceModule } from "../modules/TaxService.ts";
import type { ThemeModule } from "../modules/Theme.ts";
import type { AccountModule } from "./Module.ts";

/** What a module of each kind is. */
export interface ModuleOf {
  readonly gateway: GatewayModule;
  readonly authority: AuthorityModule;
  readonly panel: PanelModule;
  readonly fileStore: FileStoreModule;
  readonly theme: ThemeModule;
  readonly language: LanguageModule;
  readonly registrar: RegistrarModule;
  readonly accessPoint: AccessPointModule;
  readonly rateSource: RateSourceModule;
  readonly relay: RelayModule;
  readonly assessor: AssessorModule;
  readonly captcha: CaptchaModule;
  readonly secondStep: SecondStepModule;
  readonly bookkeeper: BookkeeperModule;
  readonly connector: ConnectorModule;
  readonly decider: DeciderModule;
  readonly taxService: TaxServiceModule;
  readonly invoiceSystem: InvoiceSystemModule;
  readonly mailingList: MailingListModule;
  readonly exporter: ExporterModule;
  readonly certificateSupplier: CertificateSupplierModule;
}

/** What the account of the operator at a module of a kind is once it is opened. */
export type OpenedOf<Kind extends AccountKind> = Effect.Success<ReturnType<ModuleOf[Kind]["open"]>>;

/** The modules at which the operator has an account, such that what is done alike for every kind is written once. */
export type AccountModules = {
  readonly [Kind in AccountKind]: ReadonlyMap<ModuleName, AccountModule<ModuleOf[Kind]["nature"], OpenedOf<Kind>>>;
};

export type Modules = AccountModules & {
  readonly panel: ReadonlyMap<ModuleName, PanelModule>;
  readonly fileStore: ReadonlyMap<ModuleName, FileStoreModule>;
  readonly theme: ReadonlyMap<ModuleName, ThemeModule>;
  readonly language: ReadonlyMap<ModuleName, LanguageModule>;
};

export class Registry extends Context.Service<Registry, Modules>()("wsctl/server/plugins/Registry") {}

/** Refuses the name of a payment provider that there is not, as somebody may have mistyped it, and tells which there are. */
export const requireProvider = Effect.fnUntraced(function* (name: GatewayName) {
  const { gateway } = yield* Registry;
  if (gateway.has(name)) return undefined;
  const known = Array.sort(Array.fromIterable(gateway.keys()), Order.String);
  return yield* new Refused({ rule: "gateway_unknown", detail: Array.join(known, ", ") });
});

/** The panel that a record of the database names. */
export const panelOf = (name: ModuleName) =>
  Registry.use(({ panel }) => Effect.orDie(Effect.fromNullishOr(panel.get(name))));

/** The service of a store that a record of the database names. */
export const fileStoreOf = (name: ModuleName) =>
  Registry.use(({ fileStore }) => Effect.orDie(Effect.fromNullishOr(fileStore.get(name))));

/** The registrar that a record of the database names. */
export const registrarOf = (name: ModuleName) =>
  Registry.use(({ registrar }) => Effect.orDie(Effect.fromNullishOr(registrar.get(name))));

/** What the registrar of a domain or an extension can do. Without one, nothing. */
export const abilitiesOf = (name: ModuleName | null) =>
  name === null ? Effect.succeed(null) : Effect.map(registrarOf(name), ({ nature }) => nature.abilities);
