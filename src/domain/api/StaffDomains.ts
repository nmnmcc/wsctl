/** The domains of customers, for staff: their records, and what is done at their registrars. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Answers } from "../CustomFields.ts";
import {
  DomainCounts,
  DomainCountsFilter,
  DomainEdit,
  DomainFinding,
  DomainFindingFilter,
  DomainSequence,
  DomainsInFile,
  ListedName,
  StaffDomainEntry,
  StaffDomainFilter,
  DomainsWanted,
  StaffDomainView,
  TransferStop,
  WorkDone,
} from "../Domains.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { DomainId } from "../Ids.ts";
import { DomainJob } from "../Job.ts";
import { Page } from "../Page.ts";
import { HostName } from "../Text.ts";
import { DomainRecord } from "../Whois.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";
import { lookOfDomain } from "./Hosted.ts";
import {
  registrarViews,
  registrarWork,
  changeMany,
  release,
  remove,
  setAutoRenew,
  setContacts,
  showAuthCode,
} from "./Registrar.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { id: DomainId };
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });

export class StaffDomainsApi extends HttpApiGroup.make("staffDomains")
  .add(changeMany, ...registrarWork, setContacts, release, remove)
  .annotateEndpoints(NeedsOfStaff, "services.commands")
  .add(
    /** The domains, the newest first unless another order is asked for. */
    HttpApiEndpoint.get("list", "/domains", {
      query: DomainsWanted,
      success: DomainSequence.Part(StaffDomainEntry),
      error,
    }),
    /** The domains, and with them the names of hosting services that are registered elsewhere. */
    HttpApiEndpoint.get("names", "/domain-names", {
      query: StaffDomainFilter,
      success: DomainSequence.Part(ListedName),
      error,
    }),
    /** How many names match in each part of the list, from here and from elsewhere. */
    HttpApiEndpoint.get("counts", "/domain-counts", { query: DomainCountsFilter, success: DomainCounts, error }),
    /** Some domains, or all that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/domain-file", { query: DomainsInFile, success: csv, error }).annotate(
      TakesAway,
      "domains",
    ),
    /** A domain, and what can be done with it. */
    HttpApiEndpoint.get("get", "/domains/:id", { params, success: StaffDomainView, error }),
    /** Changes the record, and nothing at the registrar. */
    HttpApiEndpoint.put("edit", "/domains/:id", { params, payload: DomainEdit, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /** Answers what its registry asks beside the registrant. The registrar is told of it where the registry takes it. */
    HttpApiEndpoint.put("answerRegistry", "/domains/:id/registry", {
      params,
      payload: Schema.Struct({ answers: Answers }),
      error: limited,
    }).annotate(NeedsOfStaff, "services.commands"),
    /** Deletes the record of one that is not here any more, if no invoice was paid for it or is to be. */
    HttpApiEndpoint.delete("removeRecord", "/domains/:id", { params, error }).annotate(NeedsOfStaff, "services.change"),
    /** Has work done for a domain in the background. `sync` brings the record up to date with the registrar. */
    HttpApiEndpoint.post("work", "/domains/:id/work", {
      params,
      payload: Schema.Struct({ work: DomainJob }),
      error: limited,
    }).annotate(NeedsOfStaff, "services.commands"),
    /**
     * Records that staff have registered, transferred or renewed one by hand, where no registrar of wsctl does that. Its
     * customer is told as usual, and the to-do about it is done.
     */
    HttpApiEndpoint.post("recordWork", "/domains/:id/work-by-hand", { params, payload: WorkDone, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Stops the transfer of a domain that is still under way, where the registrar can do that, and tells the customer why.
     * The domain stays where it is. The transfer can begin again.
     */
    HttpApiEndpoint.post("recall", "/domains/:id/recall", { params, payload: TransferStop, error: limited })
      .middleware(Confirmed)
      .annotate(NeedsOfStaff, "services.commands"),
    /** Where registrars knew something else than what was recorded. A record follows its registrar with `sync`. */
    HttpApiEndpoint.get("findings", "/domain-findings", {
      query: DomainFindingFilter,
      success: Page(DomainFinding),
      error,
    }),
    /** What the registry of its extension says of any name, whoever has it. */
    HttpApiEndpoint.get("whois", "/whois/:name", { params: { name: HostName }, success: DomainRecord, error }),
    lookOfDomain,
    /** Has a domain looked at again now, as after a change of its records. */
    HttpApiEndpoint.post("lookAgain", "/domains/:id/look", { params, error: limited }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    ...registrarViews,
    setAutoRenew.annotate(NeedsOfStaff, "services.change"),
    showAuthCode.annotate(NeedsOfStaff, "services.passwords").middleware(Confirmed),
  )
  .annotate(AreaOfStaff, "services")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
