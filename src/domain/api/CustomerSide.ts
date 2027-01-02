/** What customers and visitors can do. Their browsers load only this part of the API. */
import { HttpApi } from "effect/http-api";

import { AccountApi, OwnDataApi, OwnershipApi } from "./Account.ts";
import { AffiliateApi, AffiliateLinksApi } from "./Affiliates.ts";
import { ArrivalsApi, ConsentsApi, PartingsApi } from "./Applications.ts";
import { BillingApi } from "./Billing.ts";
import { CodeLinksApi } from "./CodeLinks.ts";
import { ContentApi } from "./Content.ts";
import { OwnFilesApi } from "./CustomerFiles.ts";
import { OwnKeysApi } from "./CustomerKeys.ts";
import { DocumentsApi, SharedInvoicesApi } from "./Documents.ts";
import { DomainOrdersApi } from "./DomainOrders.ts";
import { DomainsApi } from "./Domains.ts";
import { EntranceApi } from "./Entrance.ts";
import { ForwardConsentsApi } from "./ForwardConsents.ts";
import { ElsewhereApi } from "./Identities.ts";
import { FollowingApi, NewsApi, OwnMailsApi } from "./Mails.ts";
import { MandatesApi } from "./Mandates.ts";
import { MethodLinksApi } from "./MethodLinks.ts";
import { OrdersApi } from "./Orders.ts";
import { PaymentLinksApi } from "./PaymentLinks.ts";
import { PlacesApi } from "./Places.ts";
import { OwnPluginPagesApi } from "./PluginPages.ts";
import { OwnProjectsApi } from "./Projects.ts";
import { QuoteLinksApi } from "./QuoteLinks.ts";
import { QuotesApi } from "./Quotes.ts";
import { SecondStepsApi } from "./SecondSteps.ts";
import { LicensesApi, PassesApi, PasswordLinksApi, ServicesApi } from "./Services.ts";
import { type GroupsOf, inside, type Inside } from "./Side.ts";
import { SiteToolsApi } from "./SiteTools.ts";
import { StatementsApi } from "./Statements.ts";
import { StoreApi } from "./Store.ts";
import { GuestTicketsApi, TicketsApi } from "./Tickets.ts";
import { TrackingLinksApi } from "./TrackingLinks.ts";
import { InvitationsApi, SelfApi } from "./Users.ts";

const customer = HttpApi.make("customer")
  .add(
    DocumentsApi,
    QuotesApi,
    EntranceApi,
    PlacesApi,
    AccountApi,
    OwnershipApi,
    OwnDataApi,
    SelfApi,
    InvitationsApi,
    OwnMailsApi,
    FollowingApi,
    NewsApi,
    TicketsApi,
    GuestTicketsApi,
    ContentApi,
    BillingApi,
    PaymentLinksApi,
    QuoteLinksApi,
    MethodLinksApi,
    SharedInvoicesApi,
    MandatesApi,
    AffiliateApi,
    AffiliateLinksApi,
    TrackingLinksApi,
  )
  .add(
    StoreApi,
    OrdersApi,
    ServicesApi,
    SiteToolsApi,
    PassesApi,
    LicensesApi,
    ForwardConsentsApi,
    PasswordLinksApi,
    DomainsApi,
    CodeLinksApi,
    DomainOrdersApi,
    ElsewhereApi,
    SecondStepsApi,
    ConsentsApi,
    ArrivalsApi,
    PartingsApi,
    OwnPluginPagesApi,
  )
  .add(StatementsApi, OwnProjectsApi, OwnFilesApi, OwnKeysApi);

const side: Inside<"customer", GroupsOf<typeof customer>> = inside(customer);

export class CustomerSide extends side {}
