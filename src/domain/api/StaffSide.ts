/** What staff can do. */
import { HttpApi } from "effect/http-api";

import { manualAddress } from "../Manual.ts";
import { ApplicationsApi } from "./Applications.ts";
import { BackupsApi } from "./Backups.ts";
import { BankApi } from "./Bank.ts";
import { StaffBundlesApi } from "./Bundles.ts";
import { CampaignsApi, FollowUpsApi } from "./Campaigns.ts";
import { CatalogApi } from "./Catalog.ts";
import { ComparisonApi } from "./Comparison.ts";
import { ConnectionsApi } from "./Connections.ts";
import { CustomerDataApi, DataRequestsApi } from "./CustomerData.ts";
import { CustomerFilesApi } from "./CustomerFiles.ts";
import { CustomerKeysApi } from "./CustomerKeys.ts";
import { CustomerNotesApi } from "./CustomerNotes.ts";
import { CustomersApi } from "./Customers.ts";
import { DebitsApi } from "./Debits.ts";
import { DecisionsApi } from "./Decisions.ts";
import { StaffDocumentsApi } from "./Documents.ts";
import { EntranceApi } from "./Entrance.ts";
import { ExpensesApi } from "./Expenses.ts";
import { FieldsApi } from "./Fields.ts";
import { HoldingsApi } from "./Holdings.ts";
import { HooksApi } from "./Hooks.ts";
import { StaffHostedApi } from "./Hosted.ts";
import { ElsewhereApi, IdentityProvidersApi } from "./Identities.ts";
import { ImportsApi } from "./Imports.ts";
import { LogsApi, OverviewApi } from "./Logs.ts";
import { LookApi } from "./Look.ts";
import { PackagesApi } from "./Packages.ts";
import { PlacesApi } from "./Places.ts";
import { CalendarProgramsApi, PlanningApi } from "./Planning.ts";
import { PluginPagesApi } from "./PluginPages.ts";
import { PriceChangesApi } from "./PriceChanges.ts";
import { ProjectSetupApi, ProjectsApi } from "./Projects.ts";
import { ReleasesApi } from "./Releases.ts";
import { ReportsApi } from "./Reports.ts";
import { SecondStepsApi } from "./SecondSteps.ts";
import { SellingApi } from "./Selling.ts";
import { ServerMovesApi } from "./ServerMoves.ts";
import { SetupApi } from "./Setup.ts";
import { type GroupsOf, inside, type Inside } from "./Side.ts";
import { AdminsApi, StaffSelfApi, StaffSignInApi } from "./Staff.ts";
import { StaffAffiliatesApi } from "./StaffAffiliates.ts";
import { StaffBillingApi } from "./StaffBilling.ts";
import { StaffContentApi } from "./StaffContent.ts";
import { StaffDomainsApi } from "./StaffDomains.ts";
import { MailingsApi, MailLogApi, MailTemplatesApi } from "./StaffMails.ts";
import { StaffOrdersApi } from "./StaffOrders.ts";
import { StaffQuotesApi } from "./StaffQuotes.ts";
import { StaffServicesApi } from "./StaffServices.ts";
import { DeskApi, StaffTicketsApi } from "./StaffTickets.ts";
import { StaffStatementsApi } from "./Statements.ts";
import { StoresApi } from "./Stores.ts";
import { SupplierInvoicesApi } from "./SupplierInvoices.ts";
import { StaffTrackingLinksApi } from "./TrackingLinks.ts";
import { TrialsApi } from "./Trials.ts";
import { UnenteredApi } from "./Unentered.ts";
import { UsersApi } from "./Users.ts";

/** Describes everything that programs can call, for those who write them. */
export const openapiPath = "/api/openapi.json";

/** The same for one side only, as a client for all calls is large and most programs need those for staff. */
export const openapiPaths = { staff: "/api/openapi/staff.json", customers: "/api/openapi/customers.json" } as const;

/** The same calls for people, with an example of each. */
export const referenceAddress = `${manualAddress}api/reference/`;

const staff = HttpApi.make("staff")
  .add(
    StaffDocumentsApi,
    StaffQuotesApi,
    ReportsApi,
    EntranceApi,
    ElsewhereApi,
    SecondStepsApi,
    PlacesApi,
    StaffSelfApi,
    StaffSignInApi,
    AdminsApi,
    CustomersApi,
    UsersApi,
    MailTemplatesApi,
    MailingsApi,
    CampaignsApi,
    FollowUpsApi,
    MailLogApi,
    StaffTicketsApi,
    DeskApi,
    StaffContentApi,
  )
  .add(
    StaffBillingApi,
    StaffAffiliatesApi,
    StaffTrackingLinksApi,
    StaffBundlesApi,
    LogsApi,
    DecisionsApi,
    OverviewApi,
    HooksApi,
    CalendarProgramsApi,
    PlanningApi,
  )
  .add(
    StaffOrdersApi,
    StaffServicesApi,
    StaffDomainsApi,
    StaffHostedApi,
    CatalogApi,
    SetupApi,
    LookApi,
    ComparisonApi,
    ServerMovesApi,
    UnenteredApi,
    PackagesApi,
    TrialsApi,
  )
  .add(PriceChangesApi, SellingApi, HoldingsApi, ConnectionsApi)
  .add(
    StaffStatementsApi,
    SupplierInvoicesApi,
    ExpensesApi,
    CustomerDataApi,
    DataRequestsApi,
    IdentityProvidersApi,
    ApplicationsApi,
    StoresApi,
    BackupsApi,
    ReleasesApi,
  )
  .add(ProjectsApi, ProjectSetupApi, PluginPagesApi)
  .add(CustomerNotesApi, CustomerFilesApi, CustomerKeysApi)
  .add(FieldsApi)
  .add(ImportsApi, BankApi, DebitsApi);

const side: Inside<"staff", GroupsOf<typeof staff>> = inside(staff);

export class StaffSide extends side {}
