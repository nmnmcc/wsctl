/** The domains of customers, for staff: their records, and what is done at their registrars. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { CodeLinkInput } from "../CodeLinks.ts";
import { Consequences } from "../Consequences.ts";
import { Answers } from "../CustomFields.ts";
import { DomainFinding, DomainFindingFilter, FindingCounts, FindingDecisions } from "../DomainFindings.ts";
import { DomainLookup, DomainLookupFilter } from "../DomainLookups.ts";
import {
  DomainCounts,
  DomainCountsFilter,
  DomainEdit,
  DomainOutcome,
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
import { Forbidden, NotFound, Refused, TooMany } from "../Errors.ts";
import { DomainId } from "../Ids.ts";
import { DomainJob } from "../Job.ts";
import { Page } from "../Page.ts";
import { DomainRenewal, RenewalChoices, Sold } from "../Selling.ts";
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
    /**
     * Whom wsctl told of the expiry of a domain, when, and whether it arrived, for a spreadsheet: the proof that registries
     * may ask for.
     */
    HttpApiEndpoint.get("noticeFile", "/domains/:id/notice-file", { params, success: csv, error }).annotate(
      TakesAway,
      "notices",
    ),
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
    /** For how many years the domain can be renewed today, and what that costs its customer. */
    HttpApiEndpoint.get("renewal", "/domains/:id/renewal", { params, success: RenewalChoices, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /**
     * Orders the renewal of a domain for its customer. It takes the place of any renewal that is billed and unpaid, and the
     * registrar is told once it is paid. A payment method that is kept for the customer can be charged at once, for which
     * `billing.change` is needed too.
     */
    HttpApiEndpoint.post("renew", "/domains/:id/renewals", {
      params,
      payload: DomainRenewal,
      success: Sold,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "services.change"),
    /** Says what the renewal would bring with it, such as the invoice that it takes the place of. It changes nothing. */
    HttpApiEndpoint.post("foreseeRenewal", "/domains/:id/renewals/consequences", {
      params,
      payload: DomainRenewal,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Records that staff have registered, transferred or renewed one by hand, where no registrar of wsctl does that. Its
     * customer is told as usual, and the to-do about it is done.
     */
    HttpApiEndpoint.post("recordWork", "/domains/:id/work-by-hand", { params, payload: WorkDone, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Sends the order of what is to be done for one by hand once more, to whoever gets the orders of its extension now. The link
     * of the mail from before does not work again.
     */
    HttpApiEndpoint.post("orderAgain", "/domains/:id/order", { params, error }).annotate(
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
    /** Where registrars knew something else than what was recorded, each fact by itself, the latest first. */
    HttpApiEndpoint.get("findings", "/domain-findings", {
      query: DomainFindingFilter,
      success: Page(DomainFinding),
      error,
    }),
    /** How many differences there are, and how the records stand to their registrars. */
    HttpApiEndpoint.get("findingCounts", "/domain-finding-counts", { success: FindingCounts, error }),
    /**
     * Settles some differences, and tells how it went with each. With `registrar` the record says what the registrar says.
     * With `record` it stays, and is not asked about again; name servers are written to the registrar.
     */
    HttpApiEndpoint.post("settleFindings", "/domain-findings", {
      payload: Schema.Struct({ decisions: FindingDecisions }),
      success: Schema.Array(DomainOutcome),
      error: limited,
    })
      .annotate(NeedsOfStaff, "services.commands")
      .middleware(Confirmed),
    /** Has the registrars of all domains asked again, which takes a while if there are many. */
    HttpApiEndpoint.post("syncAll", "/domain-syncs", { error }).annotate(NeedsOfStaff, "services.commands"),
    /** Which of some names are free, what they cost the operator, and what they cost customers. */
    HttpApiEndpoint.get("lookUp", "/domain-lookups", { query: DomainLookupFilter, success: DomainLookup, error }),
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
    /**
     * Sends somebody of its account a link with which they read the transfer code without signing in, as long as the link is
     * good. The mail does not have the code. A link from before is good no more.
     */
    HttpApiEndpoint.post("sendCodeLink", "/domains/:id/code-link", { params, payload: CodeLinkInput, error })
      .annotate(NeedsOfStaff, "services.passwords")
      .middleware(Confirmed),
    /** Takes the link back that is good. */
    HttpApiEndpoint.delete("withdrawCodeLink", "/domains/:id/code-link", { params, error }).annotate(
      NeedsOfStaff,
      "services.passwords",
    ),
  )
  .annotate(AreaOfStaff, "services")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
