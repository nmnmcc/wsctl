/** How records lead to each other when they are read together. */
import { defineRelations } from "drizzle-orm";

import * as schema from "./schema/index.ts";

export const relations = defineRelations(schema, (r) => ({
  admins: {
    role: r.one.roles({ from: r.admins.roleId, to: r.roles.id, optional: false }),
    maker: r.one.admins({ from: r.admins.madeById, to: r.admins.id }),
    portrait: r.one.portraits({ from: r.admins.id, to: r.portraits.adminId }),
    departments: r.many.departments({
      from: r.admins.id.through(r.adminDepartments.adminId),
      to: r.departments.id.through(r.adminDepartments.departmentId),
    }),
    passkeys: r.many.passkeys(),
    secondSteps: r.many.secondSteps(),
    identities: r.many.identities(),
    keys: r.many.apiKeys(),
    links: r.many.tokens({ from: r.admins.id, to: r.tokens.adminId }),
  },
  roles: { admins: r.many.admins() },
  identityProviders: { identities: r.many.identities(), rules: r.many.identityProviderRules() },
  identityProviderRules: {
    provider: r.one.identityProviders({
      from: r.identityProviderRules.providerId,
      to: r.identityProviders.id,
      optional: false,
    }),
    role: r.one.roles({ from: r.identityProviderRules.roleId, to: r.roles.id, optional: false }),
  },
  identities: {
    provider: r.one.identityProviders({ from: r.identities.providerId, to: r.identityProviders.id, optional: false }),
    user: r.one.users({ from: r.identities.userId, to: r.users.id }),
    admin: r.one.admins({ from: r.identities.adminId, to: r.admins.id }),
  },
  passkeys: {
    admin: r.one.admins({ from: r.passkeys.adminId, to: r.admins.id }),
    user: r.one.users({ from: r.passkeys.userId, to: r.users.id }),
  },
  secondSteps: {
    admin: r.one.admins({ from: r.secondSteps.adminId, to: r.admins.id }),
    user: r.one.users({ from: r.secondSteps.userId, to: r.users.id }),
  },
  priceChanges: {
    admin: r.one.admins({ from: r.priceChanges.adminId, to: r.admins.id }),
    items: r.many.repricedItems(),
    notices: r.many.priceNotices(),
  },
  repricedItems: {
    change: r.one.priceChanges({ from: r.repricedItems.changeId, to: r.priceChanges.id, optional: false }),
    customer: r.one.customers({ from: r.repricedItems.customerId, to: r.customers.id, optional: false }),
    service: r.one.services({ from: r.repricedItems.serviceId, to: r.services.id }),
    domain: r.one.domains({ from: r.repricedItems.domainId, to: r.domains.id }),
  },
  priceNotices: {
    change: r.one.priceChanges({ from: r.priceNotices.changeId, to: r.priceChanges.id, optional: false }),
  },
  imports: { admin: r.one.admins({ from: r.imports.adminId, to: r.admins.id }) },
  moduleLogs: { customer: r.one.customers({ from: r.moduleLogs.customerId, to: r.customers.id }) },
  emailLogs: {
    customer: r.one.customers({ from: r.emailLogs.customerId, to: r.customers.id }),
    template: r.one.mailTemplates({ from: r.emailLogs.templateId, to: r.mailTemplates.id }),
    account: r.one.mailAccounts({ from: r.emailLogs.accountId, to: r.mailAccounts.id }),
  },
  mistakes: { customer: r.one.customers({ from: r.mistakes.customerId, to: r.customers.id }) },
  dailyRuns: { admin: r.one.admins({ from: r.dailyRuns.adminId, to: r.admins.id }) },
  settingDrafts: {
    admin: r.one.admins({ from: r.settingDrafts.adminId, to: r.admins.id }),
    plan: r.one.settingPlans({ from: r.settingDrafts.planId, to: r.settingPlans.id }),
  },
  connectionSecrets: { admin: r.one.admins({ from: r.connectionSecrets.adminId, to: r.admins.id }) },
  productDrafts: { admin: r.one.admins({ from: r.productDrafts.adminId, to: r.admins.id }) },
  productTrials: {
    admin: r.one.admins({ from: r.productTrials.adminId, to: r.admins.id }),
    product: r.one.products({ from: r.productTrials.productId, to: r.products.id, optional: false }),
    server: r.one.servers({ from: r.productTrials.serverId, to: r.servers.id, optional: false }),
  },
  productVersions: { admin: r.one.admins({ from: r.productVersions.adminId, to: r.admins.id }) },
  settingVersions: { admin: r.one.admins({ from: r.settingVersions.adminId, to: r.admins.id }) },
  taxReturns: { filings: r.many.taxFilings({ from: r.taxReturns.id, to: r.taxFilings.returnId }) },
  exports: { downloader: r.one.admins({ from: r.exports.downloadedBy, to: r.admins.id }) },
  taxFilings: { admin: r.one.admins({ from: r.taxFilings.adminId, to: r.admins.id }) },
  booksHandovers: { admin: r.one.admins({ from: r.booksHandovers.adminId, to: r.admins.id }) },
  dailyEntries: {
    run: r.one.dailyRuns({ from: r.dailyEntries.runId, to: r.dailyRuns.id, optional: false }),
    customer: r.one.customers({ from: r.dailyEntries.customerId, to: r.customers.id }),
    invoice: r.one.invoices({ from: r.dailyEntries.invoiceId, to: r.invoices.id }),
    order: r.one.orders({ from: r.dailyEntries.orderId, to: r.orders.id }),
    service: r.one.services({ from: r.dailyEntries.serviceId, to: r.services.id }),
    domain: r.one.domains({ from: r.dailyEntries.domainId, to: r.domains.id }),
  },
  dailyResults: { run: r.one.dailyRuns({ from: r.dailyResults.runId, to: r.dailyRuns.id, optional: false }) },
  postponements: {
    invoice: r.one.invoices({ from: r.postponements.invoiceId, to: r.invoices.id }),
    order: r.one.orders({ from: r.postponements.orderId, to: r.orders.id }),
    service: r.one.services({ from: r.postponements.serviceId, to: r.services.id }),
  },
  todos: {
    assignee: r.one.admins({ from: r.todos.assigneeId, to: r.admins.id }),
    author: r.one.admins({ from: r.todos.authorId, to: r.admins.id }),
    steps: r.many.todoSteps(),
  },
  todoSteps: {
    todo: r.one.todos({ from: r.todoSteps.todoId, to: r.todos.id, optional: false }),
    assignee: r.one.admins({ from: r.todoSteps.assigneeId, to: r.admins.id }),
  },
  staffNoteVersions: {
    editor: r.one.admins({ from: r.staffNoteVersions.editorId, to: r.admins.id, optional: false }),
  },
  savedViews: { watches: r.many.viewWatches() },
  viewWatches: { view: r.one.savedViews({ from: r.viewWatches.viewId, to: r.savedViews.id, optional: false }) },
  mentions: {
    reply: r.one.ticketReplies({ from: r.mentions.replyId, to: r.ticketReplies.id }),
    message: r.one.projectMessages({ from: r.mentions.messageId, to: r.projectMessages.id }),
    note: r.one.customerNotes({ from: r.mentions.noteId, to: r.customerNotes.id }),
  },
  givings: {
    activity: r.one.activities({ from: r.givings.activityId, to: r.activities.id, optional: false }),
    note: r.one.ticketReplies({ from: r.givings.noteId, to: r.ticketReplies.id }),
  },
  campaigns: {
    admin: r.one.admins({ from: r.campaigns.adminId, to: r.admins.id }),
    promotion: r.one.promotions({ from: r.campaigns.promotionId, to: r.promotions.id }),
    files: r.many.campaignFiles(),
  },
  campaignFiles: {
    campaign: r.one.campaigns({ from: r.campaignFiles.campaignId, to: r.campaigns.id, optional: false }),
  },
  followUps: {
    admin: r.one.admins({ from: r.followUps.adminId, to: r.admins.id }),
  },
  campaignRecipients: {
    customer: r.one.customers({ from: r.campaignRecipients.customerId, to: r.customers.id, optional: false }),
  },
  dispatches: {
    author: r.one.admins({ from: r.dispatches.authorId, to: r.admins.id }),
    exports: r.many.exports({
      from: r.dispatches.id.through(r.dispatchExports.dispatchId),
      to: r.exports.id.through(r.dispatchExports.exportId),
    }),
    admins: r.many.admins({
      from: r.dispatches.id.through(r.dispatchAdmins.dispatchId),
      to: r.admins.id.through(r.dispatchAdmins.adminId),
    }),
  },
  hooks: { deliveries: r.many.hookDeliveries() },
  hookDeliveries: { hook: r.one.hooks({ from: r.hookDeliveries.hookId, to: r.hooks.id, optional: false }) },
  apiKeys: {
    admin: r.one.admins({ from: r.apiKeys.adminId, to: r.admins.id }),
    user: r.one.users({ from: r.apiKeys.userId, to: r.users.id }),
    days: r.many.keyDays({ from: r.apiKeys.id, to: r.keyDays.keyId }),
  },
  productGroups: {
    products: r.many.products(),
    traits: r.many.traits({ from: r.productGroups.id, to: r.traits.groupId }),
  },
  traits: { values: r.many.productTraits({ from: r.traits.id, to: r.productTraits.traitId }) },
  ipRanges: { servers: r.many.ipRangeServers({ from: r.ipRanges.id, to: r.ipRangeServers.rangeId }) },
  ipAssignments: {
    range: r.one.ipRanges({ from: r.ipAssignments.rangeId, to: r.ipRanges.id }),
    service: r.one.services({ from: r.ipAssignments.serviceId, to: r.services.id, optional: false }),
  },
  serverPackages: { server: r.one.servers({ from: r.serverPackages.serverId, to: r.servers.id, optional: false }) },
  servers: {
    answers: r.many.serverChecks({ from: r.servers.id, to: r.serverChecks.serverId }),
    vitals: r.one.serverVitals({ from: r.servers.id, to: r.serverVitals.serverId }),
    comparison: r.one.accountChecks({ from: r.servers.id, to: r.accountChecks.serverId }),
    services: r.many.services({ from: r.servers.id, to: r.services.serverId }),
    packages: r.many.serverPackages({ from: r.servers.id, to: r.serverPackages.serverId }),
    issues: r.many.networkIssues({ from: r.servers.id, to: r.networkIssues.serverId }),
  },
  networkIssues: {
    server: r.one.servers({ from: r.networkIssues.serverId, to: r.servers.id }),
    assignee: r.one.admins({ from: r.networkIssues.assigneeId, to: r.admins.id }),
    updates: r.many.issueUpdates({ from: r.networkIssues.id, to: r.issueUpdates.issueId }),
    summary: r.one.issueSummaries({ from: r.networkIssues.id, to: r.issueSummaries.issueId }),
  },
  issueUpdates: {
    issue: r.one.networkIssues({ from: r.issueUpdates.issueId, to: r.networkIssues.id, optional: false }),
    admin: r.one.admins({ from: r.issueUpdates.adminId, to: r.admins.id }),
  },
  issueSummaries: {
    issue: r.one.networkIssues({ from: r.issueSummaries.issueId, to: r.networkIssues.id, optional: false }),
    admin: r.one.admins({ from: r.issueSummaries.adminId, to: r.admins.id }),
  },
  products: {
    group: r.one.productGroups({ from: r.products.groupId, to: r.productGroups.id }),
    welcome: r.one.mailTemplates({
      from: r.products.welcomeTemplateId,
      to: r.mailTemplates.id,
      alias: "welcome",
    }),
    farewell: r.one.mailTemplates({
      from: r.products.farewellTemplateId,
      to: r.mailTemplates.id,
      alias: "farewell",
    }),
    picture: r.one.pictures({ from: r.products.pictureId, to: r.pictures.id }),
    prices: r.many.prices(),
    usageTerms: r.many.usageTerms(),
    exchanges: r.many.productUpgrades({ from: r.products.id, to: r.productUpgrades.productId }),
    recommended: r.many.productRecommendations({ from: r.products.id, to: r.productRecommendations.productId }),
    addons: r.many.products({
      from: r.products.id.through(r.productAddons.productId),
      to: r.products.id.through(r.productAddons.addonId),
    }),
    /** What is said of each add-on with this product, and of this one as an add-on with each product. */
    ownAddons: r.many.productAddons({ from: r.products.id, to: r.productAddons.productId }),
    ownParents: r.many.productAddons({ from: r.products.id, to: r.productAddons.addonId }),
    optionGroups: r.many.optionGroups({
      from: r.products.id.through(r.optionGroupProducts.productId),
      to: r.optionGroups.id.through(r.optionGroupProducts.groupId),
    }),
  },
  optionGroups: {
    options: r.many.options(),
    products: r.many.products(),
  },
  options: {
    group: r.one.optionGroups({ from: r.options.groupId, to: r.optionGroups.id, optional: false }),
    values: r.many.optionValues(),
  },
  optionValues: {
    option: r.one.options({ from: r.optionValues.optionId, to: r.options.id, optional: false }),
    prices: r.many.prices(),
  },
  usageTerms: {
    product: r.one.products({ from: r.usageTerms.productId, to: r.products.id, optional: false }),
    prices: r.many.usagePrices(),
  },
  usagePrices: {
    terms: r.one.usageTerms({
      from: [r.usagePrices.productId, r.usagePrices.metric],
      to: [r.usageTerms.productId, r.usageTerms.metric],
      optional: false,
    }),
  },
  prices: {
    product: r.one.products({ from: r.prices.productId, to: r.products.id }),
    value: r.one.optionValues({ from: r.prices.valueId, to: r.optionValues.id }),
  },
  tlds: {
    prices: r.many.tldPrices(),
    fees: r.many.tldFees(),
    /** What its registrar asks. */
    asked: r.one.registrarCosts({
      from: [r.tlds.registrar, r.tlds.tld],
      to: [r.registrarCosts.registrar, r.registrarCosts.tld],
    }),
    categories: r.many.extensionCategories({
      from: r.tlds.tld.through(r.tldCategories.tld),
      to: r.extensionCategories.id.through(r.tldCategories.categoryId),
    }),
  },
  extensionCategories: {
    extensions: r.many.tlds({
      from: r.extensionCategories.id.through(r.tldCategories.categoryId),
      to: r.tlds.tld.through(r.tldCategories.tld),
    }),
  },
  tldPrices: { extension: r.one.tlds({ from: r.tldPrices.tld, to: r.tlds.tld, optional: false }) },
  tldFees: { extension: r.one.tlds({ from: r.tldFees.tld, to: r.tlds.tld, optional: false }) },
  promotions: {
    products: r.many.products({
      from: r.promotions.id.through(r.promotionProducts.promotionId),
      to: r.products.id.through(r.promotionProducts.productId),
    }),
    needs: r.many.products({
      from: r.promotions.id.through(r.promotionNeeds.promotionId),
      to: r.products.id.through(r.promotionNeeds.productId),
    }),
    groups: r.many.customerGroups({
      from: r.promotions.id.through(r.promotionGroups.promotionId),
      to: r.customerGroups.id.through(r.promotionGroups.groupId),
    }),
  },
  bundles: { group: r.one.productGroups({ from: r.bundles.groupId, to: r.productGroups.id }) },
  ways: { currencies: r.many.wayCurrencies(), groups: r.many.wayGroups() },
  wayCurrencies: { way: r.one.ways({ from: r.wayCurrencies.gateway, to: r.ways.gateway }) },
  wayGroups: { way: r.one.ways({ from: r.wayGroups.gateway, to: r.ways.gateway }) },
  users: {
    owned: r.many.customers(),
    contacts: r.many.contacts(),
    passkeys: r.many.passkeys(),
    secondSteps: r.many.secondSteps(),
    identities: r.many.identities(),
  },
  downloads: {
    versions: r.many.downloadVersions(),
    products: r.many.products({
      from: r.downloads.id.through(r.downloadProducts.downloadId),
      to: r.products.id.through(r.downloadProducts.productId),
    }),
  },
  downloadVersions: {
    download: r.one.downloads({ from: r.downloadVersions.downloadId, to: r.downloads.id, optional: false }),
  },
  mailTemplates: {
    files: r.many.templateFiles(),
    welcomes: r.many.products({ from: r.mailTemplates.id, to: r.products.welcomeTemplateId, alias: "welcome" }),
    farewells: r.many.products({ from: r.mailTemplates.id, to: r.products.farewellTemplateId, alias: "farewell" }),
  },
  templateVersions: {
    admin: r.one.admins({ from: r.templateVersions.adminId, to: r.admins.id, optional: true }),
  },
  templateFiles: {
    template: r.one.mailTemplates({ from: r.templateFiles.templateId, to: r.mailTemplates.id, optional: false }),
  },
  customers: {
    owner: r.one.users({ from: r.customers.ownerId, to: r.users.id }),
    group: r.one.customerGroups({ from: r.customers.groupId, to: r.customerGroups.id }),
    money: r.one.currencies({ from: r.customers.currency, to: r.currencies.code, optional: false }),
    contacts: r.many.contacts({ from: r.customers.id, to: r.contacts.customerId }),
    payMethods: r.many.payMethods(),
    services: r.many.services(),
    domains: r.many.domains(),
    orders: r.many.orders(),
    invoices: r.many.invoices(),
    transactions: r.many.transactions(),
    disputes: r.many.disputes(),
    payoutRequests: r.many.payoutRequests(),
    affiliate: r.one.affiliates({ from: r.customers.id, to: r.affiliates.customerId }),
    dataRequests: r.many.dataRequests(),
    taxIdChecks: r.many.taxIdChecks(),
    notes: r.many.customerNotes(),
    files: r.many.customerFiles(),
  },
  portraits: {
    admin: r.one.admins({ from: r.portraits.adminId, to: r.admins.id, optional: false }),
  },
  customerFiles: {
    customer: r.one.customers({ from: r.customerFiles.customerId, to: r.customers.id, optional: false }),
    admin: r.one.admins({ from: r.customerFiles.adminId, to: r.admins.id }),
    contact: r.one.contacts({ from: r.customerFiles.contactId, to: r.contacts.id }),
    service: r.one.services({ from: r.customerFiles.serviceId, to: r.services.id }),
  },
  customerNotes: {
    customer: r.one.customers({ from: r.customerNotes.customerId, to: r.customers.id, optional: false }),
    admin: r.one.admins({ from: r.customerNotes.adminId, to: r.admins.id }),
  },
  taxIdChecks: {
    customer: r.one.customers({ from: r.taxIdChecks.customerId, to: r.customers.id, optional: false }),
  },
  payMethods: {
    customer: r.one.customers({ from: r.payMethods.customerId, to: r.customers.id, optional: false }),
  },
  contacts: {
    customer: r.one.customers({ from: r.contacts.customerId, to: r.customers.id, optional: false }),
    user: r.one.users({ from: r.contacts.userId, to: r.users.id }),
    invitation: r.one.invitations({ from: r.contacts.id, to: r.invitations.contactId }),
  },
  handovers: {
    contact: r.one.contacts({ from: r.handovers.contactId, to: r.contacts.id, optional: false }),
  },
  invitations: {
    contact: r.one.contacts({ from: r.invitations.contactId, to: r.contacts.id, optional: false }),
    inviter: r.one.users({ from: r.invitations.inviterId, to: r.users.id }),
  },
  invoices: {
    postponements: r.many.postponements(),
    customer: r.one.customers({ from: r.invoices.customerId, to: r.customers.id, optional: false }),
    items: r.many.invoiceItems(),
    allocations: r.many.allocations(),
    jointPayments: r.many.jointPayments({
      from: r.invoices.id.through(r.jointPaymentInvoices.invoiceId),
      to: r.jointPayments.id.through(r.jointPaymentInvoices.jointPaymentId),
    }),
    corrections: r.many.corrections(),
    /** Those of the invoice itself and of the notes that correct it. */
    clearances: r.many.clearances(),
    taxRecords: r.many.taxRecords(),
    orders: r.many.orders(),
    replacedBy: r.one.invoices({ from: r.invoices.replacedById, to: r.invoices.id }),
    replaces: r.many.invoices({ from: r.invoices.id, to: r.invoices.replacedById }),
    /** Where its customer says that it is wrong. */
    objection: r.one.tickets({
      from: r.invoices.id.through(r.objections.invoiceId),
      to: r.tickets.id.through(r.objections.ticketId),
    }),
    /** Where staff have agreed that it is left alone. */
    agreedIn: r.one.tickets({
      from: r.invoices.id.through(r.heldTickets.invoiceId),
      to: r.tickets.id.through(r.heldTickets.ticketId),
    }),
    /** Those that staff have opened or filed for it. */
    tickets: r.many.tickets({ from: r.invoices.id, to: r.tickets.invoiceId }),
  },
  jointPayments: {
    customer: r.one.customers({ from: r.jointPayments.customerId, to: r.customers.id, optional: false }),
    invoices: r.many.invoices(),
    /** With which somebody else makes it. */
    link: r.one.paymentLinks({ from: r.jointPayments.id, to: r.paymentLinks.jointPaymentId }),
  },
  paymentLinks: {
    jointPayment: r.one.jointPayments({
      from: r.paymentLinks.jointPaymentId,
      to: r.jointPayments.id,
      optional: false,
    }),
    sender: r.one.users({ from: r.paymentLinks.senderId, to: r.users.id }),
  },
  methodLinks: {
    customer: r.one.customers({ from: r.methodLinks.customerId, to: r.customers.id, optional: false }),
    jointPayment: r.one.jointPayments({ from: r.methodLinks.jointPaymentId, to: r.jointPayments.id }),
  },
  corrections: {
    invoice: r.one.invoices({ from: r.corrections.invoiceId, to: r.invoices.id, optional: false }),
    clearances: r.many.clearances(),
    admin: r.one.admins({ from: r.corrections.adminId, to: r.admins.id }),
    /** What a debit note added. */
    added: r.many.invoiceItems(),
    /** What a credit note took back. */
    credited: r.many.creditedItems(),
    /** What went back to the customer for it: money, or credit. */
    returned: r.many.allocations(),
    granted: r.many.creditEntries(),
  },
  clearances: {
    invoice: r.one.invoices({ from: r.clearances.invoiceId, to: r.invoices.id, optional: false }),
    correction: r.one.corrections({ from: r.clearances.correctionId, to: r.corrections.id }),
    mails: r.many.heldMails(),
  },
  arrivals: {
    invoice: r.one.supplierInvoices({ from: r.arrivals.id, to: r.supplierInvoices.arrivalId }),
  },
  supplierInvoices: {
    arrival: r.one.arrivals({ from: r.supplierInvoices.arrivalId, to: r.arrivals.id, optional: false }),
    files: r.many.supplierFiles(),
    expense: r.one.expenses({ from: r.supplierInvoices.id, to: r.expenses.supplierInvoiceId }),
  },
  expenses: {
    money: r.one.currencies({ from: r.expenses.currency, to: r.currencies.code, optional: false }),
    files: r.many.expenseFiles(),
    supplierInvoice: r.one.supplierInvoices({ from: r.expenses.supplierInvoiceId, to: r.supplierInvoices.id }),
  },
  expenseFiles: {
    expense: r.one.expenses({ from: r.expenseFiles.expenseId, to: r.expenses.id, optional: false }),
  },
  supplierFiles: {
    invoice: r.one.supplierInvoices({
      from: r.supplierFiles.invoiceId,
      to: r.supplierInvoices.id,
      optional: false,
    }),
  },
  heldMails: {
    clearance: r.one.clearances({ from: r.heldMails.clearanceId, to: r.clearances.id, optional: false }),
  },
  deliveries: {
    invoice: r.one.invoices({ from: r.deliveries.invoiceId, to: r.invoices.id, optional: false }),
    correction: r.one.corrections({ from: r.deliveries.correctionId, to: r.corrections.id }),
    steps: r.many.deliverySteps(),
  },
  submissions: {
    invoice: r.one.invoices({ from: r.submissions.invoiceId, to: r.invoices.id, optional: false }),
    correction: r.one.corrections({ from: r.submissions.correctionId, to: r.corrections.id }),
    transaction: r.one.transactions({ from: r.submissions.transactionId, to: r.transactions.id }),
  },
  taxRecords: {
    invoice: r.one.invoices({ from: r.taxRecords.invoiceId, to: r.invoices.id, optional: false }),
  },
  deliverySteps: {
    delivery: r.one.deliveries({ from: r.deliverySteps.deliveryId, to: r.deliveries.id, optional: false }),
  },
  creditedItems: {
    correction: r.one.corrections({ from: r.creditedItems.correctionId, to: r.corrections.id, optional: false }),
    item: r.one.invoiceItems({ from: r.creditedItems.itemId, to: r.invoiceItems.id, optional: false }),
  },
  invoiceItems: {
    invoice: r.one.invoices({ from: r.invoiceItems.invoiceId, to: r.invoices.id, optional: false }),
    upgrade: r.one.upgrades({ from: r.invoiceItems.upgradeId, to: r.upgrades.id }),
    meter: r.one.meters({ from: r.invoiceItems.meterId, to: r.meters.id }),
    service: r.one.services({ from: r.invoiceItems.serviceId, to: r.services.id }),
    domain: r.one.domains({ from: r.invoiceItems.domainId, to: r.domains.id }),
    domainExtra: r.one.domainExtras({ from: r.invoiceItems.domainExtraId, to: r.domainExtras.id }),
    billable: r.one.billables({ from: r.invoiceItems.billableId, to: r.billables.id }),
    renewalForOther: r.one.renewalsForOthers({
      from: r.invoiceItems.renewalForOtherId,
      to: r.renewalsForOthers.id,
    }),
    correction: r.one.corrections({ from: r.invoiceItems.correctionId, to: r.corrections.id }),
  },
  renewalsForOthers: {
    domain: r.one.domains({ from: r.renewalsForOthers.domainId, to: r.domains.id }),
    lines: r.many.invoiceItems(),
  },
  transactions: {
    customer: r.one.customers({ from: r.transactions.customerId, to: r.customers.id, optional: false }),
    admin: r.one.admins({ from: r.transactions.adminId, to: r.admins.id }),
    allocations: r.many.allocations(),
    credit: r.many.creditEntries(),
    /** What is to go back of it, from the credit that holds it. */
    awaited: r.many.creditRefunds(),
    refunds: r.many.transactions({ from: r.transactions.id, to: r.transactions.refundOf }),
    refunded: r.one.transactions({ from: r.transactions.refundOf, to: r.transactions.id }),
    disputes: r.many.disputes({ from: r.transactions.id, to: r.disputes.transactionId }),
    bankEntry: r.one.bankEntries({ from: r.transactions.id, to: r.bankEntries.transactionId }),
    settlement: r.one.settlements({
      from: r.transactions.id.through(r.settledPayments.transactionId),
      to: r.settlements.id.through(r.settledPayments.settlementId),
    }),
    strikes: r.many.transactions({ from: r.transactions.id, to: r.transactions.strikeOf }),
    struck: r.one.transactions({ from: r.transactions.strikeOf, to: r.transactions.id }),
    restore: r.one.transactions({ from: r.transactions.id, to: r.transactions.restoreOf }),
    restored: r.one.transactions({ from: r.transactions.restoreOf, to: r.transactions.id }),
    takenIn: r.one.currencies({ from: r.transactions.takenCurrency, to: r.currencies.code }),
  },
  mandates: {
    customer: r.one.customers({ from: r.mandates.customerId, to: r.customers.id }),
  },
  debits: {
    customer: r.one.customers({ from: r.debits.customerId, to: r.customers.id, optional: false }),
    mandate: r.one.mandates({ from: r.debits.mandateId, to: r.mandates.id }),
    file: r.one.debitFiles({ from: r.debits.fileId, to: r.debitFiles.id }),
  },
  debitFiles: {
    debits: r.many.debits({ from: r.debitFiles.id, to: r.debits.fileId }),
  },
  bankEntries: {
    account: r.one.bankAccounts({ from: r.bankEntries.accountId, to: r.bankAccounts.id, optional: false }),
    payment: r.one.transactions({ from: r.bankEntries.transactionId, to: r.transactions.id }),
    settlement: r.one.settlements({ from: r.bankEntries.settlementId, to: r.settlements.id }),
  },
  settlements: {
    bankEntry: r.one.bankEntries({ from: r.settlements.id, to: r.bankEntries.settlementId }),
    money: r.one.currencies({ from: r.settlements.currency, to: r.currencies.code, optional: false }),
    payments: r.many.settledPayments({ from: r.settlements.id, to: r.settledPayments.settlementId }),
  },
  bankAccounts: {
    money: r.one.currencies({ from: r.bankAccounts.currency, to: r.currencies.code, optional: false }),
  },
  disputes: {
    customer: r.one.customers({ from: r.disputes.customerId, to: r.customers.id, optional: false }),
    payment: r.one.transactions({ from: r.disputes.transactionId, to: r.transactions.id, optional: false }),
    strike: r.one.transactions({ from: r.disputes.strikeId, to: r.transactions.id }),
    files: r.many.disputeFiles({ from: r.disputes.id, to: r.disputeFiles.disputeId }),
  },
  allocations: {
    transaction: r.one.transactions({
      from: r.allocations.transactionId,
      to: r.transactions.id,
      optional: false,
    }),
    invoice: r.one.invoices({ from: r.allocations.invoiceId, to: r.invoices.id, optional: false }),
    correction: r.one.corrections({ from: r.allocations.correctionId, to: r.corrections.id }),
  },
  creditEntries: {
    customer: r.one.customers({
      from: r.creditEntries.customerId,
      to: r.customers.id,
      optional: false,
    }),
    invoice: r.one.invoices({ from: r.creditEntries.invoiceId, to: r.invoices.id }),
    admin: r.one.admins({ from: r.creditEntries.adminId, to: r.admins.id }),
    transaction: r.one.transactions({ from: r.creditEntries.transactionId, to: r.transactions.id }),
    correction: r.one.corrections({ from: r.creditEntries.correctionId, to: r.corrections.id }),
    /** The refund for which it holds credit. */
    refund: r.one.creditRefunds({ from: r.creditEntries.id, to: r.creditRefunds.entryId }),
  },
  creditRefunds: {
    entry: r.one.creditEntries({ from: r.creditRefunds.entryId, to: r.creditEntries.id, optional: false }),
    payment: r.one.transactions({ from: r.creditRefunds.paymentId, to: r.transactions.id, optional: false }),
  },
  errands: {
    admin: r.one.admins({ from: r.errands.adminId, to: r.admins.id, optional: false }),
    ticket: r.one.tickets({ from: r.errands.ticketId, to: r.tickets.id }),
    activities: r.many.activities({
      from: [r.errands.id, r.errands.customerId],
      to: [r.activities.errandId, r.activities.customerId],
    }),
  },
  activities: {
    /** Who acted is one of these two. */
    admin: r.one.admins({ from: r.activities.actorId, to: r.admins.id }),
    user: r.one.users({ from: r.activities.actorId, to: r.users.id }),
    /** Whom it concerns, and whose account. */
    person: r.one.users({ from: r.activities.userId, to: r.users.id }),
    customer: r.one.customers({ from: r.activities.customerId, to: r.customers.id }),
  },
  orders: {
    customer: r.one.customers({ from: r.orders.customerId, to: r.customers.id, optional: false }),
    invoice: r.one.invoices({ from: r.orders.invoiceId, to: r.invoices.id }),
    promotion: r.one.promotions({ from: r.orders.promotionId, to: r.promotions.id }),
    trackingLink: r.one.trackingLinks({ from: r.orders.trackingLinkId, to: r.trackingLinks.id }),
    bundles: r.many.bundles({
      from: r.orders.id.through(r.orderBundles.orderId),
      to: r.bundles.id.through(r.orderBundles.bundleId),
    }),
    label: r.one.orderLabels({ from: r.orders.labelId, to: r.orderLabels.id }),
    /** Who placed it is one of these two. */
    admin: r.one.admins({ from: r.orders.adminId, to: r.admins.id }),
    user: r.one.users({ from: r.orders.userId, to: r.users.id }),
    services: r.many.services(),
    domains: r.many.domains(),
    upgrade: r.one.upgrades({ from: r.orders.upgradeId, to: r.upgrades.id }),
    withdrawals: r.many.contractWithdrawals(),
    assessment: r.one.orderAssessments({ from: r.orders.id, to: r.orderAssessments.orderId }),
    postponements: r.many.postponements(),
    ticket: r.one.tickets({
      from: r.orders.id.through(r.ticketOrders.orderId),
      to: r.tickets.id.through(r.ticketOrders.ticketId),
    }),
  },
  services: {
    customer: r.one.customers({ from: r.services.customerId, to: r.customers.id, optional: false }),
    order: r.one.orders({ from: r.services.orderId, to: r.orders.id }),
    product: r.one.products({ from: r.services.productId, to: r.products.id }),
    parent: r.one.services({ from: r.services.parentId, to: r.services.id }),
    addons: r.many.services({ from: r.services.id, to: r.services.parentId }),
    server: r.one.servers({ from: r.services.serverId, to: r.servers.id }),
    payMethod: r.one.payMethods({ from: r.services.payMethodId, to: r.payMethods.id }),
    promotion: r.one.promotions({ from: r.services.promotionId, to: r.promotions.id }),
    // There is one at most, as the table of them sees to it.
    planned: r.one.repricedItems({
      from: r.services.id,
      to: r.repricedItems.serviceId,
      where: { state: "planned" },
      alias: "planned_service",
    }),
    cancelRequests: r.many.cancelRequests(),
    referral: r.one.referrals({ from: r.services.id, to: r.referrals.serviceId }),
    upgrades: r.many.upgrades(),
    meters: r.many.meters(),
    unread: r.one.unreadServices({ from: r.services.id, to: r.unreadServices.serviceId }),
    lines: r.many.invoiceItems(),
    usageDays: r.many.usageDays(),
    look: r.one.hostedLooks({ from: r.services.id, to: r.hostedLooks.serviceId }),
    license: r.one.licenses({ from: r.services.id, to: r.licenses.serviceId }),
    relocation: r.one.relocations({ from: r.services.id, to: r.relocations.serviceId }),
    projects: r.many.projects(),
    tickets: r.many.tickets(),
    postponements: r.many.postponements(),
  },
  usageDays: {
    service: r.one.services({ from: r.usageDays.serviceId, to: r.services.id, optional: false }),
  },
  meters: {
    product: r.one.products({ from: r.meters.productId, to: r.products.id, optional: false }),
    service: r.one.services({ from: r.meters.serviceId, to: r.services.id, optional: false }),
    lines: r.many.invoiceItems(),
  },
  unreadServices: {
    service: r.one.services({ from: r.unreadServices.serviceId, to: r.services.id, optional: false }),
  },
  upgrades: {
    service: r.one.services({ from: r.upgrades.serviceId, to: r.services.id, optional: false }),
    product: r.one.products({ from: r.upgrades.productId, to: r.products.id, optional: false }),
    previousProduct: r.one.products({ from: r.upgrades.previousProductId, to: r.products.id, optional: false }),
    lines: r.many.invoiceItems(),
  },
  contractWithdrawals: {
    customer: r.one.customers({ from: r.contractWithdrawals.customerId, to: r.customers.id, optional: false }),
    order: r.one.orders({ from: r.contractWithdrawals.orderId, to: r.orders.id }),
    refunds: r.many.contractRefunds(),
  },
  contractRefunds: {
    withdrawal: r.one.contractWithdrawals({
      from: r.contractRefunds.withdrawalId,
      to: r.contractWithdrawals.id,
      optional: false,
    }),
  },
  cancelRequests: {
    service: r.one.services({ from: r.cancelRequests.serviceId, to: r.services.id, optional: false }),
  },
  domains: {
    customer: r.one.customers({ from: r.domains.customerId, to: r.customers.id, optional: false }),
    order: r.one.orders({ from: r.domains.orderId, to: r.orders.id }),
    hosting: r.one.services({ from: r.domains.hostingId, to: r.services.id }),
    including: r.one.services({ from: r.domains.includedIn, to: r.services.id }),
    tld: r.one.tlds({ from: r.domains.extension, to: r.tlds.tld, optional: false }),
    lines: r.many.invoiceItems(),
    notices: r.many.domainNotices(),
    extras: r.many.domainExtras(),
    referral: r.one.referrals({ from: r.domains.id, to: r.referrals.domainId }),
    planned: r.one.repricedItems({
      from: r.domains.id,
      to: r.repricedItems.domainId,
      where: { state: "planned" },
      alias: "planned_domain",
    }),
  },
  forwardConsents: {
    customer: r.one.customers({ from: r.forwardConsents.customerId, to: r.customers.id, optional: false }),
    forwards: r.many.awaitedForwards(),
  },
  awaitedForwards: {
    consent: r.one.forwardConsents({
      from: r.awaitedForwards.consentId,
      to: r.forwardConsents.id,
      optional: false,
    }),
    domain: r.one.domains({ from: r.awaitedForwards.domainId, to: r.domains.id }),
    service: r.one.services({ from: r.awaitedForwards.serviceId, to: r.services.id }),
  },
  pushBrowsers: {
    customer: r.one.customers({ from: r.pushBrowsers.customerId, to: r.customers.id, optional: false }),
  },
  licenses: {
    service: r.one.services({ from: r.licenses.serviceId, to: r.services.id, optional: false }),
    place: r.one.licensePlaces({
      from: r.licenses.serviceId,
      to: r.licensePlaces.serviceId,
      where: { releasedAt: { isNull: true } },
    }),
    places: r.many.licensePlaces({ from: r.licenses.serviceId, to: r.licensePlaces.serviceId }),
    uses: r.many.licenseUses({ from: r.licenses.serviceId, to: r.licenseUses.serviceId }),
  },
  passes: {
    service: r.one.services({ from: r.passes.serviceId, to: r.services.id, optional: false }),
  },
  domainOffers: {
    domain: r.one.domains({ from: r.domainOffers.domainId, to: r.domains.id, optional: false }),
  },
  domainOrders: {
    domain: r.one.domains({ from: r.domainOrders.domainId, to: r.domains.id, optional: false }),
  },
  codeLinks: {
    domain: r.one.domains({ from: r.codeLinks.domainId, to: r.domains.id, optional: false }),
  },
  domainFindings: {
    domain: r.one.domains({ from: r.domainFindings.domainId, to: r.domains.id, optional: false }),
  },
  hostedLooks: {
    service: r.one.services({ from: r.hostedLooks.serviceId, to: r.services.id, optional: false }),
    look: r.one.looks({ from: r.hostedLooks.domain, to: r.looks.name, optional: false }),
  },
  domainExtras: {
    domain: r.one.domains({ from: r.domainExtras.domainId, to: r.domains.id, optional: false }),
    lines: r.many.invoiceItems(),
  },
  domainNotices: {
    domain: r.one.domains({ from: r.domainNotices.domainId, to: r.domains.id, optional: false }),
    mails: r.many.emailLogs({ from: r.domainNotices.mailId, to: r.emailLogs.mailId }),
  },
  billables: {
    customer: r.one.customers({ from: r.billables.customerId, to: r.customers.id, optional: false }),
    admin: r.one.admins({ from: r.billables.adminId, to: r.admins.id }),
    lines: r.many.invoiceItems(),
    ticket: r.one.tickets({
      from: r.billables.id.through(r.ticketBillables.billableId),
      to: r.tickets.id.through(r.ticketBillables.ticketId),
    }),
    project: r.one.projects({ from: r.billables.id, to: r.projects.billableId }),
    time: r.many.timeEntries(),
  },
  quotes: {
    customer: r.one.customers({ from: r.quotes.customerId, to: r.customers.id }),
    money: r.one.currencies({ from: r.quotes.currency, to: r.currencies.code }),
    invoice: r.one.invoices({ from: r.quotes.invoiceId, to: r.invoices.id }),
    depositInvoice: r.one.invoices({ from: r.quotes.depositInvoiceId, to: r.invoices.id, alias: "deposit" }),
    sender: r.one.admins({ from: r.quotes.senderId, to: r.admins.id }),
    items: r.many.quoteItems(),
    change: r.one.quoteChanges({ from: r.quotes.id, to: r.quoteChanges.quoteId }),
    order: r.one.quoteOrders({ from: r.quotes.id, to: r.quoteOrders.quoteId }),
    messages: r.many.quoteMessages(),
  },
  carts: {
    customer: r.one.customers({ from: r.carts.customerId, to: r.customers.id, optional: false }),
  },
  stockWaits: {
    product: r.one.products({ from: r.stockWaits.productId, to: r.products.id, optional: false }),
  },
  quoteMessages: {
    quote: r.one.quotes({ from: r.quoteMessages.quoteId, to: r.quotes.id, optional: false }),
    admin: r.one.admins({ from: r.quoteMessages.adminId, to: r.admins.id }),
    contact: r.one.contacts({ from: r.quoteMessages.contactId, to: r.contacts.id }),
    files: r.many.quoteFiles(),
  },
  quoteFiles: {
    message: r.one.quoteMessages({ from: r.quoteFiles.messageId, to: r.quoteMessages.id, optional: false }),
  },
  quoteChanges: {
    service: r.one.services({ from: r.quoteChanges.serviceId, to: r.services.id }),
    product: r.one.products({ from: r.quoteChanges.productId, to: r.products.id, optional: false }),
  },
  quoteItems: {
    quote: r.one.quotes({ from: r.quoteItems.quoteId, to: r.quotes.id, optional: false }),
    product: r.one.products({ from: r.quoteItems.productId, to: r.products.id }),
  },
  affiliates: {
    customer: r.one.customers({ from: r.affiliates.customerId, to: r.customers.id, optional: false }),
    referrals: r.many.referrals(),
    terms: r.many.affiliateTerms(),
  },
  affiliateTerms: {
    affiliate: r.one.affiliates({ from: r.affiliateTerms.affiliateId, to: r.affiliates.id, optional: false }),
  },
  referrals: {
    affiliate: r.one.affiliates({ from: r.referrals.affiliateId, to: r.affiliates.id, optional: false }),
    service: r.one.services({ from: r.referrals.serviceId, to: r.services.id }),
    domain: r.one.domains({ from: r.referrals.domainId, to: r.domains.id }),
    commissions: r.many.commissions(),
  },
  commissions: {
    affiliate: r.one.affiliates({ from: r.commissions.affiliateId, to: r.affiliates.id, optional: false }),
    referral: r.one.referrals({ from: r.commissions.referralId, to: r.referrals.id, optional: false }),
    invoice: r.one.invoices({ from: r.commissions.invoiceId, to: r.invoices.id, optional: false }),
  },
  decisions: {
    customer: r.one.customers({ from: r.decisions.customerId, to: r.customers.id, optional: false }),
    money: r.one.currencies({ from: r.decisions.currency, to: r.currencies.code, optional: false }),
    order: r.one.orders({ from: r.decisions.orderId, to: r.orders.id }),
    invoice: r.one.invoices({ from: r.decisions.invoiceId, to: r.invoices.id }),
    service: r.one.services({ from: r.decisions.serviceId, to: r.services.id }),
    domain: r.one.domains({ from: r.decisions.domainId, to: r.domains.id }),
  },
  dataRequests: {
    customer: r.one.customers({ from: r.dataRequests.customerId, to: r.customers.id, optional: false }),
    admin: r.one.admins({ from: r.dataRequests.adminId, to: r.admins.id }),
  },
  payoutRequests: {
    customer: r.one.customers({ from: r.payoutRequests.customerId, to: r.customers.id, optional: false }),
  },
  payouts: {
    affiliate: r.one.affiliates({ from: r.payouts.affiliateId, to: r.affiliates.id, optional: false }),
    bill: r.one.selfBillings({ from: r.payouts.id, to: r.selfBillings.payoutId }),
  },
  selfBillings: {
    payout: r.one.payouts({ from: r.selfBillings.payoutId, to: r.payouts.id, optional: false }),
  },
  departments: {
    admins: r.many.admins(),
    tickets: r.many.tickets(),
    addresses: r.many.departmentAddresses({ from: r.departments.id, to: r.departmentAddresses.departmentId }),
  },
  tickets: {
    orders: r.many.orders(),
    department: r.one.departments({ from: r.tickets.departmentId, to: r.departments.id, optional: false }),
    customer: r.one.customers({ from: r.tickets.customerId, to: r.customers.id }),
    contact: r.one.contacts({ from: r.tickets.contactId, to: r.contacts.id }),
    service: r.one.services({ from: r.tickets.serviceId, to: r.services.id }),
    /** The one that staff have named. */
    invoice: r.one.invoices({ from: r.tickets.invoiceId, to: r.invoices.id }),
    /** Those that the customer says are wrong. */
    objected: r.many.invoices({
      from: r.tickets.id.through(r.objections.ticketId),
      to: r.invoices.id.through(r.objections.invoiceId),
    }),
    /** Those that staff have left alone because of it. */
    held: r.many.invoices({
      from: r.tickets.id.through(r.heldTickets.ticketId),
      to: r.invoices.id.through(r.heldTickets.invoiceId),
    }),
    assignee: r.one.admins({ from: r.tickets.assigneeId, to: r.admins.id }),
    opinion: r.one.ticketOpinions({ from: r.tickets.id, to: r.ticketOpinions.ticketId }),
    watchers: r.many.admins({
      from: r.tickets.id.through(r.ticketWatchers.ticketId),
      to: r.admins.id.through(r.ticketWatchers.adminId),
    }),
    replies: r.many.ticketReplies(),
    aliases: r.many.ticketAliases(),
    state: r.one.ticketStatuses({ from: r.tickets.status, to: r.ticketStatuses.id, optional: false }),
    plans: r.many.ticketPlans(),
    fees: r.many.ticketFees(),
    runs: r.many.ticketRuleRuns(),
    waits: r.many.ticketWaits({
      from: r.tickets.id.through(r.ticketReplies.ticketId),
      to: r.ticketWaits.replyId.through(r.ticketReplies.id),
    }),
  },
  ticketSendings: {
    ticket: r.one.tickets({ from: r.ticketSendings.ticketId, to: r.tickets.id, optional: false }),
    files: r.many.sendingFiles({
      from: [r.ticketSendings.ticketId, r.ticketSendings.adminId],
      to: [r.sendingFiles.ticketId, r.sendingFiles.adminId],
    }),
  },
  ticketDrafts: {
    ticket: r.one.tickets({ from: r.ticketDrafts.ticketId, to: r.tickets.id, optional: false }),
    admin: r.one.admins({ from: r.ticketDrafts.adminId, to: r.admins.id, optional: false }),
  },
  ticketVisits: {
    ticket: r.one.tickets({ from: r.ticketVisits.ticketId, to: r.tickets.id, optional: false }),
    admin: r.one.admins({ from: r.ticketVisits.adminId, to: r.admins.id, optional: false }),
  },
  ticketRules: {
    readers: r.many.ticketRuleReaders(),
  },
  ticketRuleReaders: {
    rule: r.one.ticketRules({ from: r.ticketRuleReaders.ruleId, to: r.ticketRules.id, optional: false }),
  },
  ticketRuleRuns: {
    ticket: r.one.tickets({ from: r.ticketRuleRuns.ticketId, to: r.tickets.id, optional: false }),
  },
  ticketPlans: {
    ticket: r.one.tickets({ from: r.ticketPlans.ticketId, to: r.tickets.id, optional: false }),
    planner: r.one.admins({ from: r.ticketPlans.plannerId, to: r.admins.id }),
    readers: r.many.ticketPlanReaders(),
  },
  ticketPlanReaders: {
    plan: r.one.ticketPlans({ from: r.ticketPlanReaders.planId, to: r.ticketPlans.id, optional: false }),
  },
  ticketFees: {
    ticket: r.one.tickets({ from: r.ticketFees.ticketId, to: r.tickets.id, optional: false }),
    proposer: r.one.admins({ from: r.ticketFees.adminId, to: r.admins.id }),
  },
  ticketAliases: {
    ticket: r.one.tickets({ from: r.ticketAliases.ticketId, to: r.tickets.id, optional: false }),
    merger: r.one.ticketMergers({ from: r.ticketAliases.id, to: r.ticketMergers.id }),
  },
  ticketMergers: {
    alias: r.one.ticketAliases({ from: r.ticketMergers.id, to: r.ticketAliases.id, optional: false }),
  },
  ticketOpinions: {
    scores: r.many.ticketScores({ from: r.ticketOpinions.ticketId, to: r.ticketScores.ticketId }),
  },
  ticketReplies: {
    ticket: r.one.tickets({ from: r.ticketReplies.ticketId, to: r.tickets.id, optional: false }),
    admin: r.one.admins({ from: r.ticketReplies.adminId, to: r.admins.id }),
    contact: r.one.contacts({ from: r.ticketReplies.contactId, to: r.contacts.id }),
    attachments: r.many.attachments(),
    mail: r.one.incomingMails({ from: r.ticketReplies.id, to: r.incomingMails.replyId }),
  },
  mailFilters: { admin: r.one.admins({ from: r.mailFilters.adminId, to: r.admins.id }) },
  incomingMails: { ticket: r.one.tickets({ from: r.incomingMails.ticketId, to: r.tickets.id }) },
  attachments: {
    reply: r.one.ticketReplies({ from: r.attachments.replyId, to: r.ticketReplies.id, optional: false }),
  },
  projects: {
    customer: r.one.customers({ from: r.projects.customerId, to: r.customers.id }),
    assignee: r.one.admins({ from: r.projects.assigneeId, to: r.admins.id }),
    service: r.one.services({ from: r.projects.serviceId, to: r.services.id }),
    state: r.one.projectStatuses({ from: r.projects.status, to: r.projectStatuses.id, optional: false }),
    billable: r.one.billables({ from: r.projects.billableId, to: r.billables.id }),
    watchers: r.many.admins({
      from: r.projects.id.through(r.projectWatchers.projectId),
      to: r.admins.id.through(r.projectWatchers.adminId),
    }),
    tasks: r.many.projectTasks(),
    time: r.many.timeEntries(),
    messages: r.many.projectMessages(),
    files: r.many.projectFiles(),
    tickets: r.many.tickets({
      from: r.projects.id.through(r.projectTickets.projectId),
      to: r.tickets.id.through(r.projectTickets.ticketId),
    }),
    invoices: r.many.invoices({
      from: r.projects.id.through(r.projectInvoices.projectId),
      to: r.invoices.id.through(r.projectInvoices.invoiceId),
    }),
  },
  projectTickets: {
    ticket: r.one.tickets({ from: r.projectTickets.ticketId, to: r.tickets.id, optional: false }),
  },
  taskLists: { product: r.one.products({ from: r.taskLists.productId, to: r.products.id }) },
  projectTasks: {
    project: r.one.projects({ from: r.projectTasks.projectId, to: r.projects.id, optional: false }),
    assignee: r.one.admins({ from: r.projectTasks.assigneeId, to: r.admins.id }),
    time: r.many.timeEntries(),
  },
  timeEntries: {
    project: r.one.projects({ from: r.timeEntries.projectId, to: r.projects.id, optional: false }),
    task: r.one.projectTasks({ from: r.timeEntries.taskId, to: r.projectTasks.id }),
    admin: r.one.admins({ from: r.timeEntries.adminId, to: r.admins.id }),
    billable: r.one.billables({ from: r.timeEntries.billableId, to: r.billables.id }),
  },
  projectMessages: {
    project: r.one.projects({ from: r.projectMessages.projectId, to: r.projects.id, optional: false }),
    admin: r.one.admins({ from: r.projectMessages.adminId, to: r.admins.id }),
    contact: r.one.contacts({ from: r.projectMessages.contactId, to: r.contacts.id }),
    files: r.many.projectFiles(),
  },
  projectFiles: {
    project: r.one.projects({ from: r.projectFiles.projectId, to: r.projects.id, optional: false }),
    admin: r.one.admins({ from: r.projectFiles.adminId, to: r.admins.id }),
    contact: r.one.contacts({ from: r.projectFiles.contactId, to: r.contacts.id }),
    message: r.one.projectMessages({ from: r.projectFiles.messageId, to: r.projectMessages.id }),
  },
  categories: { articles: r.many.articles() },
  relocations: {
    from: r.one.servers({ from: r.relocations.fromId, to: r.servers.id, optional: false }),
    to: r.one.servers({ from: r.relocations.toId, to: r.servers.id, optional: false }),
  },
  cannedReplies: {
    changedBy: r.one.admins({ from: r.cannedReplies.changedById, to: r.admins.id }),
    files: r.many.cannedFiles(),
  },
  cannedFiles: {
    reply: r.one.cannedReplies({ from: r.cannedFiles.cannedReplyId, to: r.cannedReplies.id, optional: false }),
  },
  announcements: {
    admin: r.one.admins({ from: r.announcements.adminId, to: r.admins.id }),
    product: r.one.products({ from: r.announcements.productId, to: r.products.id }),
    priceChange: r.one.priceChanges({ from: r.announcements.priceChangeId, to: r.priceChanges.id }),
    networkIssue: r.one.networkIssues({ from: r.announcements.networkIssueId, to: r.networkIssues.id }),
  },
  ownPages: { versions: r.many.pageVersions() },
  pageVersions: {
    page: r.one.ownPages({ from: r.pageVersions.pageId, to: r.ownPages.id, optional: false }),
    admin: r.one.admins({ from: r.pageVersions.adminId, to: r.admins.id }),
    acceptances: r.many.acceptances(),
  },
  acceptances: {
    version: r.one.pageVersions({ from: r.acceptances.pageVersionId, to: r.pageVersions.id }),
    quote: r.one.quotes({ from: r.acceptances.quoteId, to: r.quotes.id }),
  },
  articles: {
    category: r.one.categories({ from: r.articles.categoryId, to: r.categories.id, optional: false }),
    texts: r.many.articleTexts(),
    drafts: r.many.articleDrafts(),
  },
  articleTexts: {
    article: r.one.articles({ from: r.articleTexts.articleId, to: r.articles.id, optional: false }),
    admin: r.one.admins({ from: r.articleTexts.adminId, to: r.admins.id }),
  },
  articleDrafts: {
    article: r.one.articles({ from: r.articleDrafts.articleId, to: r.articles.id, optional: false }),
    admin: r.one.admins({ from: r.articleDrafts.adminId, to: r.admins.id }),
  },
}));
