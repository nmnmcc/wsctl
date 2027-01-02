/** What the pages about a service ask for. */
import { Effect } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Query, UiHttpApi } from "effect/ui";

import { known } from "#components/Everything";
import { OwnServiceView } from "#domain/Services";
import { isOver } from "#domain/SiteCertificates";

import { outside, queries } from "../../Client.ts";

/** The websites and services of the account. */
export class ListServices extends UiHttpApi.QueryService<ListServices>()("customer/ListServices", {
  ...queries,
  group: "services",
  endpoint: "list",
}) {}
export class GetService extends UiHttpApi.QueryService<GetService>()("customer/GetService", {
  ...queries,
  group: "services",
  endpoint: "get",
}) {}
export class GetSite extends UiHttpApi.QueryService<GetSite>()("customer/GetSite", {
  ...queries,
  group: "services",
  endpoint: "site",
}) {}
/**
 * Puts a website that was found by its ID where the page at the address of its domain looks for it. Otherwise whoever has
 * it before them would wait for it once more there.
 */
export class KeepSite extends Command.Service<KeepSite>()("KeepSite", {
  args: { service: OwnServiceView },
  success: OwnServiceView,
  writes: (service) => (service.site === null ? [] : [GetSite.set({ params: { domain: service.site } }, service)]),
}) {
  static readonly layer = this.toLayer(({ service }) => Effect.succeed(service));
}
export class GetUsage extends UiHttpApi.QueryService<GetUsage>()("customer/GetUsage", {
  ...queries,
  group: "services",
  endpoint: "usage",
}) {}
/** What takes the space of a website, which its panel adds up each time. */
export class GetSpace extends UiHttpApi.QueryService<GetSpace>()("customer/GetSpace", {
  ...outside,
  group: "services",
  endpoint: "space",
  staleTime: "5 minutes",
}) {}
/** A machine does something else every minute. */
export class GetMachine extends UiHttpApi.QueryService<GetMachine>()("customer/GetMachine", {
  ...outside,
  group: "services",
  endpoint: "machine",
  staleTime: "50 seconds",
  refetchInterval: "1 minute",
}) {}
/** What it did before changes only at its end. */
export class GetMachineCourse extends UiHttpApi.QueryService<GetMachineCourse>()("customer/GetMachineCourse", {
  ...outside,
  group: "services",
  endpoint: "machineCourse",
  staleTime: "1 minute",
}) {}
export class GetReinstallation extends UiHttpApi.QueryService<GetReinstallation>()("customer/GetReinstallation", {
  ...queries,
  group: "services",
  endpoint: "reinstallation",
}) {}
export class GetMetering extends UiHttpApi.QueryService<GetMetering>()("customer/GetMetering", {
  ...queries,
  group: "services",
  endpoint: "metering",
}) {}

/** What is ordered at the backups makes them old. As long as something goes on there, they are asked for again and again. */
export const SiteBackupsTag = Query.Tag("siteBackups");
export class GetBackups extends UiHttpApi.QueryService<GetBackups>()("customer/GetBackups", {
  ...outside,
  group: "services",
  endpoint: "backups",
  staleTime: "5 minutes",
  tags: [...known.tags, SiteBackupsTag],
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && result.value.run !== null && result.value.run.endedAt === null
      ? "15 seconds"
      : undefined,
}) {}

/** A certificate that is on its way is asked for again and again, as it can be there within minutes. */
export class GetCertificate extends UiHttpApi.QueryService<GetCertificate>()("customer/GetCertificate", {
  ...queries,
  group: "services",
  endpoint: "certificate",
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && result.value.run !== null && !isOver(result.value.run.step)
      ? "15 seconds"
      : undefined,
}) {}

/** What a change of the mail makes old. The rest of the panel stays as it is, as each part of it asks the panel again. */
export const SiteMailTag = Query.Tag("siteMail");
export class GetMail extends UiHttpApi.QueryService<GetMail>()("customer/GetMail", {
  ...outside,
  group: "services",
  endpoint: "mail",
  staleTime: "5 minutes",
  tags: [...known.tags, SiteMailTag],
}) {}
