/** The services of the account, and what their customer does with them. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { LinkToken } from "../Credentials.ts";
import { DownloadEntry } from "../Downloads.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { PassId, ServiceId } from "../Ids.ts";
import { Language } from "../Language.ts";
import { License, LicenseQuestion, SignedAnswer } from "../Licenses.ts";
import {
  ConsoleAccess,
  CourseSpan,
  MachineMoment,
  MachineRead,
  Reinstallation,
  ReinstallOffer,
  ReverseName,
} from "../Machines.ts";
import { ServiceUse, UsageLimit } from "../Metering.ts";
import { DeedChoice, DeedDone, DeedOrder, MachineAction, ModuleName } from "../Modules.ts";
import { NetworkIssueView } from "../NetworkIssues.ts";
import { Page } from "../Page.ts";
import { Pass, PassInput, PassView } from "../Passes.ts";
import { NewPassword, ShownPassword } from "../Password.ts";
import { RenewalFilter, RenewalOffer } from "../Renewals.ts";
import {
  Cancellation,
  OwnServiceEntry,
  OwnServiceView,
  PasswordLink,
  ServiceFilter,
  SignInTo,
  UsageHistory,
} from "../Services.ts";
import { PackContent, Restoring, SiteBackups } from "../SiteBackups.ts";
import { CertificateOrder, CertificatePlacing, ShownKey, SiteCertificates } from "../SiteCertificates.ts";
import { NewSiteKey, SiteKeys } from "../SiteKeys.ts";
import { MailboxEdit, NewMailbox, OwnMailbox, SiteForwardsChange, SiteMailView, Unmatched } from "../SiteMail.ts";
import { SiteRedirectChange, SiteRedirects } from "../SiteRedirects.ts";
import { SpaceRead } from "../Space.ts";
import { HostName } from "../Text.ts";
import { AddonOffer, ChangeInvoice, ChangeQuote, OwnPlans, OwnServiceChange, WantedChange } from "../Upgrades.ts";
import {
  AreaOfCustomer,
  Confirmed,
  CustomerAccess,
  CustomerIdentity,
  CustomerInPerson,
  NeedsOfCustomer,
  VisitorAccess,
  WhileLooking,
  WithinWebsite,
} from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { id: ServiceId };
const oneMailbox = { ...params, mailbox: Schema.String.check(Schema.isMaxLength(320)) };
const oneBackup = { ...params, backup: Schema.String.check(Schema.isMaxLength(500)) };
const pem = HttpApiSchema.StreamUint8Array({ contentType: "application/x-pem-file" });
const archive = HttpApiSchema.StreamUint8Array({ contentType: "application/gzip" });
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });

export class ServicesApi extends HttpApiGroup.make("services")
  .add(
    /** The services of the account, the newest first. An add-on is with the service that it is for. */
    HttpApiEndpoint.get("list", "/services", { query: ServiceFilter, success: Page(OwnServiceEntry), error }).annotate(
      WithinWebsite,
      "itself",
    ),
    /** A service: what it is, what it costs, how it is reached, and what can be done with it. */
    HttpApiEndpoint.get("get", "/services/:id", { params, success: OwnServiceView, error }),
    /** The hosting service that is the website of a domain. If several had it, the one that goes on. */
    HttpApiEndpoint.get("site", "/sites/:domain", {
      params: { domain: HostName },
      success: OwnServiceView,
      error,
    }).annotate(WithinWebsite, "website"),
    /** Looks at once where its domain leads, and which certificate its website shows. */
    HttpApiEndpoint.post("look", "/services/:id/looks", { params, error: limited })
      .annotate(NeedsOfCustomer, "services.change")
      .annotate(WhileLooking, true),
    /** What is wrong with the servers of services, or soon will be. */
    HttpApiEndpoint.get("issues", "/service-issues", {
      query: { language: Language },
      success: Schema.Array(NetworkIssueView),
      error,
    }).annotate(WithinWebsite, "itself"),
    /** The files that come with it as long as it is active. */
    HttpApiEndpoint.get("downloads", "/services/:id/downloads", {
      params,
      query: { language: Language },
      success: Schema.Array(DownloadEntry),
      error,
    }),
    /**
     * Cancels a service, at once or at the end of what is paid for. Only who may change domains can stop the renewal
     * of one with it.
     */
    HttpApiEndpoint.post("cancel", "/services/:id/cancellation", { params, payload: Cancellation, error })
      .annotate(NeedsOfCustomer, "services.change")
      .middleware(Confirmed),
    /** Takes back a cancellation whose time has not come. The service goes on, and is billed as before. */
    HttpApiEndpoint.delete("withdrawCancellation", "/services/:id/cancellation", { params, error }).annotate(
      NeedsOfCustomer,
      "services.change",
    ),
    /** The services that can be renewed before they are invoiced, by themselves or in a cart that names them. */
    HttpApiEndpoint.get("renewals", "/renewals", {
      query: RenewalFilter,
      success: Schema.Array(RenewalOffer),
      error,
    }).annotate(NeedsOfCustomer, "orders"),

    /**
     * What the machine does at the moment: whether it is on, how much of it is in use, and what its addresses are. An
     * answer holds for almost a minute. Nothing while the panel does not tell.
     */
    HttpApiEndpoint.get("machine", "/services/:id/machine", {
      params,
      success: Schema.NullOr(MachineRead),
      error,
    }),
    /**
     * What the machine did in the last hour, day, week or month, as the average of up to thirty parts of that, the latest
     * last. A part of which nothing is known is left out. Nothing while the panel does not tell.
     */
    HttpApiEndpoint.get("machineCourse", "/services/:id/machine/course", {
      params,
      query: { span: CourseSpan },
      success: Schema.NullOr(Schema.Array(MachineMoment)),
      error,
    }),
    /** Starts, restarts or shuts down the machine, as far as the operator lets customers do that. */
    HttpApiEndpoint.post("act", "/services/:id/actions/:action", {
      params: { ...params, action: MachineAction.pick(["start", "shutdown", "reboot"]) },
      error: limited,
    }).annotate(NeedsOfCustomer, "services.change"),
    /** What can be chosen now for a deed of its panel, such as the images of discs that are there. */
    HttpApiEndpoint.get("deedChoices", "/services/:id/deeds/:deed", {
      params: { ...params, deed: ModuleName },
      success: Schema.Array(DeedChoice),
      error: limited,
    }).annotate(NeedsOfCustomer, "services.change"),
    /**
     * Has its panel do what no other panel knows, such as starting a system for repairs, as far as the operator lets
     * customers do that. `abilities` of the service tell what there is.
     */
    HttpApiEndpoint.post("doDeed", "/services/:id/deeds/:deed", {
      params: { ...params, deed: ModuleName },
      payload: DeedOrder,
      success: DeedDone,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.change")
      .middleware(Confirmed),
    /** Which operating systems and which keys can be chosen when the machine is made anew. */
    HttpApiEndpoint.get("reinstallation", "/services/:id/reinstallation", {
      params,
      success: ReinstallOffer,
      error,
    }).annotate(NeedsOfCustomer, "services.change"),
    /** Makes the machine anew, if the operator lets customers do that. All that is on its disks is lost. */
    HttpApiEndpoint.post("reinstall", "/services/:id/reinstallation", {
      params,
      payload: Reinstallation,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.change")
      .middleware(Confirmed),
    /**
     * Lets one browser to the screen and the keyboard of the machine, once and within a minute, where its provider gives
     * that. The browser connects to the provider itself. Each time is in the log, and staff who act for a customer cannot
     * do it.
     */
    HttpApiEndpoint.post("console", "/services/:id/console", { params, success: ConsoleAccess, error: limited })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(CustomerInPerson)
      .middleware(Confirmed),
    /** Has an address of the machine lead back to a name, where its panel can do that. */
    HttpApiEndpoint.put("nameAddress", "/services/:id/reverse-names", {
      params,
      payload: ReverseName,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.change"),
    /** How much of the service is used, as its panel told last, and how much it was in the last twelve months. */
    HttpApiEndpoint.get("usage", "/services/:id/usage", { params, success: UsageHistory, error }),
    /** What the service has used day by day as a CSV file, in the language of whoever asks. */
    HttpApiEndpoint.get("usageFile", "/services/:id/usage/file", { params, success: csv, error }),
    /** Asks the panel at once how much is used. */
    HttpApiEndpoint.post("readUsage", "/services/:id/usage", { params, error: limited })
      .annotate(NeedsOfCustomer, "services.change")
      .annotate(WhileLooking, true),
    /** What it uses in this month, and has used, of what is paid for by how much of it is used, and what that costs. */
    HttpApiEndpoint.get("metering", "/services/:id/metering", { params, success: ServiceUse, error }),
    /**
     * Sets what its use may cost in a month, or lifts that limit with `null`. A service that was suspended for it runs
     * again, unless its use has come to the new one already.
     */
    HttpApiEndpoint.put("limitUsage", "/services/:id/usage-limit", {
      params,
      payload: Schema.NullOr(UsageLimit),
      error,
    }).annotate(NeedsOfCustomer, "services.change"),
    /**
     * Answers with a link that signs the customer in to the panel, or a part of it, once. Staff who are there for the
     * customer get in from their own side, if they may.
     */
    HttpApiEndpoint.post("signIn", "/services/:id/sign-ins", {
      params,
      query: SignInTo,
      success: Schema.URLFromString,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(CustomerInPerson),
    /** The mailboxes of the service, what is forwarded, and what becomes of the rest. It is as much as being in the panel. */
    HttpApiEndpoint.get("mail", "/services/:id/mail", { params, success: SiteMailView, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** The mailboxes of all services of the account, as far as their panels tell, for what is the same with each of them. */
    HttpApiEndpoint.get("allMailboxes", "/mailboxes", { success: Schema.Array(OwnMailbox), error: limited })
      .annotate(WithinWebsite, "itself")
      .annotate(NeedsOfCustomer, "services.access"),
    /** Makes a mailbox for the domain of the service. */
    HttpApiEndpoint.post("addMailbox", "/services/:id/mailboxes", {
      params,
      payload: NewMailbox,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Gives a mailbox another password, or more or less space. */
    HttpApiEndpoint.put("editMailbox", "/services/:id/mailboxes/:mailbox", {
      params: oneMailbox,
      payload: MailboxEdit,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Deletes a mailbox with all that is in it. */
    HttpApiEndpoint.delete("removeMailbox", "/services/:id/mailboxes/:mailbox", {
      params: oneMailbox,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** A file from which the mail program of an Apple device sets itself up for a mailbox. The password is not in it. */
    HttpApiEndpoint.get("mailProfile", "/services/:id/mailboxes/:mailbox/profile", {
      params: oneMailbox,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/x-apple-aspen-config" }),
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** Puts forwards of the domain in the place of others, and leaves all that it does not name. */
    HttpApiEndpoint.post("changeForwards", "/services/:id/forwards/changes", {
      params,
      payload: SiteForwardsChange,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Says what becomes of mail to an address of the domain that nobody has. */
    HttpApiEndpoint.put("setUnmatched", "/services/:id/unmatched-mail", {
      params,
      payload: Unmatched,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /**
     * The addresses of the website that lead on to others, as its panel tells. Nothing if the panel keeps none that could be
     * changed here.
     */
    HttpApiEndpoint.get("redirects", "/services/:id/redirects", {
      params,
      success: Schema.NullOr(SiteRedirects),
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** Has an address of the website lead on to another one, in the place of what is there or beside it. */
    HttpApiEndpoint.post("changeRedirects", "/services/:id/redirects/changes", {
      params,
      payload: SiteRedirectChange,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** The public SSH keys that get into the account of the service, as its panel tells. */
    HttpApiEndpoint.get("sshKeys", "/services/:id/ssh-keys", { params, success: SiteKeys, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** Lets a public SSH key into the account of the service, under a name of its own. */
    HttpApiEndpoint.post("addSshKey", "/services/:id/ssh-keys", { params, payload: NewSiteKey, error: limited })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Takes an SSH key away. Whoever is in with it may stay until they leave. */
    HttpApiEndpoint.delete("removeSshKey", "/services/:id/ssh-keys/:key", {
      params: { ...params, key: Schema.String.check(Schema.isMaxLength(500)) },
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** What takes the space of the website: its files, its mail and each database, and its largest folders, as far as its panel tells. */
    HttpApiEndpoint.get("space", "/services/:id/space", { params, success: SpaceRead, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** The backups of the service, as its panel tells, and what was last ordered there. It is as much as being in the panel. */
    HttpApiEndpoint.get("backups", "/services/:id/backups", { params, success: SiteBackups, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** Has the panel make a backup now. It is among the others once it is there. */
    HttpApiEndpoint.post("makeBackup", "/services/:id/backups", { params, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /**
     * Has the panel bring parts of the service back as they are in a backup, and may have it make a new one before.
     * What has changed in them since is lost. What becomes of it stands beside the backups.
     */
    HttpApiEndpoint.post("restoreBackup", "/services/:id/backups/:backup/restorations", {
      params: oneBackup,
      payload: Restoring,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Deletes a backup that somebody has had made here, where its customer may have only so many at once. */
    HttpApiEndpoint.delete("removeBackup", "/services/:id/backups/:backup", {
      params: oneBackup,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** A backup of the service as a file, if its panel hands them out. The log says that somebody has got it. */
    HttpApiEndpoint.get("downloadBackup", "/services/:id/backups/:backup/file", {
      params: oneBackup,
      success: archive,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** What the website has now, with its databases, or its mail, as a file that its panel packs for that. */
    HttpApiEndpoint.get("packBackup", "/services/:id/packs/:content", {
      params: { ...params, content: PackContent },
      success: archive,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** The passes with which others get into the panel of the website for a while, the latest first. */
    HttpApiEndpoint.get("passes", "/services/:id/passes", { params, success: Schema.Array(Pass), error }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /**
     * Lets somebody else into the panel of the website for a while. They get a link in a mail, with which they sign in as
     * often as they want until then, and learn no password.
     */
    HttpApiEndpoint.post("givePass", "/services/:id/passes", { params, payload: PassInput, error: limited })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Takes a pass back, so that its link lets nobody in any more. */
    HttpApiEndpoint.delete("withdrawPass", "/services/:id/passes/:pass", {
      params: { ...params, pass: PassId },
      error,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** The key of a service that is software, where its program runs, and how often it can go to another place. */
    HttpApiEndpoint.get("license", "/services/:id/license", {
      params,
      success: Schema.NullOr(License),
      error,
    }).annotate(NeedsOfCustomer, "services.access"),
    /**
     * Frees the license from the place where its program runs, so that it belongs to the one where a program asks next. It
     * is refused once that was done as often as the product allows within a year.
     */
    HttpApiEndpoint.post("releaseLicense", "/services/:id/license/releases", { params, error }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** Shows the password that the service has at its panel, as wsctl keeps it. The log says that it was looked at. */
    HttpApiEndpoint.post("showPassword", "/services/:id/shown-password", {
      params,
      success: ShownPassword,
      error,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Chooses the password of the service at its panel. */
    HttpApiEndpoint.put("setPassword", "/services/:id/password", {
      params,
      payload: Schema.Struct({ password: NewPassword }),
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Gives it a new password, which the panel chooses where it does that itself, and answers with it. */
    HttpApiEndpoint.post("newPassword", "/services/:id/new-password", {
      params,
      success: ShownPassword,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),

    /**
     * The certificate that the service is for: what was bought, the one that is there, and the one that is on its way, with
     * what its authority looks for before it issues it.
     */
    HttpApiEndpoint.get("certificate", "/services/:id/certificate", {
      params,
      success: SiteCertificates,
      error,
    }).annotate(NeedsOfCustomer, "services.access"),
    /**
     * Has a certificate issued for some names, or once more for the same ones. It can be there within minutes, or take
     * days if its authority looks into a company.
     */
    HttpApiEndpoint.post("orderCertificate", "/services/:id/certificate/orders", {
      params,
      payload: CertificateOrder,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),
    /** Has the authority look at once whether the names are proven. Without this it looks by itself, and later. */
    HttpApiEndpoint.post("checkCertificate", "/services/:id/certificate/checks", { params, error: limited }).annotate(
      NeedsOfCustomer,
      "services.access",
    ),
    /** Gives up the certificate that is on its way, so that another one can be had. What is there stays. */
    HttpApiEndpoint.delete("giveUpCertificate", "/services/:id/certificate/orders", {
      params,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** Says at which website the certificate is installed, and every one that follows it. */
    HttpApiEndpoint.put("placeCertificate", "/services/:id/certificate/place", {
      params,
      payload: CertificatePlacing,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** The certificate with those of its authority behind it, as web servers read it. */
    HttpApiEndpoint.get("certificateFile", "/services/:id/certificate/file", {
      params,
      success: pem,
      error: limited,
    }).annotate(NeedsOfCustomer, "services.access"),
    /** Answers with the key, if wsctl has made it. The log keeps who has seen it. */
    HttpApiEndpoint.post("showCertificateKey", "/services/:id/certificate/shown-key", {
      params,
      success: ShownKey,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.access")
      .middleware(Confirmed),

    /**
     * The plans that the service has and can have instead, in each of their cycles, with the options of each and what the
     * store compares them by.
     */
    HttpApiEndpoint.get("plans", "/services/:id/plans", {
      params,
      success: OwnPlans,
      error,
    }).annotate(NeedsOfCustomer, "services.change"),
    /** Works out what a change of the service costs. Nothing is ordered. */
    HttpApiEndpoint.post("quoteChange", "/services/:id/quotes", {
      params,
      payload: WantedChange,
      success: ChangeQuote,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "services.change")
      .annotate(WhileLooking, true),
    /** Answers with the invoice after whose payment it is made, and its order, or with nothing if it is made already. */
    HttpApiEndpoint.post("change", "/services/:id/changes", {
      params,
      payload: OwnServiceChange,
      success: Schema.NullOr(ChangeInvoice),
      error: limited,
    }).annotate(NeedsOfCustomer, "services.change"),
    /** The add-ons that it can still get. They are ordered in a cart that names it. */
    HttpApiEndpoint.get("addons", "/services/:id/addons", {
      params,
      success: Schema.Array(AddonOffer),
      error,
    }).annotate(NeedsOfCustomer, "orders"),
  )
  .annotate(AreaOfCustomer, "services")
  .annotate(WithinWebsite, "service")
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}

/** Links from mails with which somebody without an account gets into the panel of a website for a while. */
export class PassesApi extends HttpApiGroup.make("passes")
  .add(
    /** What a link lets into, and until when. Answers with nothing if it does not work any more. */
    HttpApiEndpoint.get("view", "/passes/:token", {
      params: { token: LinkToken },
      success: Schema.NullOr(PassView),
      error,
    }),
    /** Answers with a link that signs in to the panel, or a part of it, once. */
    HttpApiEndpoint.post("signIn", "/passes/:token/sign-ins", {
      params: { token: LinkToken },
      query: SignInTo,
      success: Schema.URLFromString,
      error: limited,
    }),
  )
  .middleware(VisitorAccess) {}

/** What the programs of customers ask about their licenses. They sign in with nothing but the key. */
export class LicensesApi extends HttpApiGroup.make("licenses")
  .add(
    /**
     * Tells a program whether it may run. The first place that asks is the one where the license belongs. The answer is a JSON
     * Web Token that is signed with `EdDSA`, and says itself until when the program can trust it. What is in it describes
     * `LicenseAnswer`, and how to check it the guide about licenses.
     */
    HttpApiEndpoint.post("check", "/license-checks", {
      payload: LicenseQuestion,
      success: SignedAnswer,
      error: limited,
    }),
  )
  .middleware(VisitorAccess) {}

/** Links from mails that show the password of a service once. */
export class PasswordLinksApi extends HttpApiGroup.make("passwordLinks")
  .add(
    /** What a link shows the password of. Answers with nothing if it does not work any more. */
    HttpApiEndpoint.get("view", "/password-links", {
      query: { token: LinkToken },
      success: Schema.NullOr(PasswordLink),
      error,
    }),
    /** Answers with the password. The link does not work again. */
    HttpApiEndpoint.post("follow", "/password-links", {
      payload: Schema.Struct({ token: LinkToken }),
      success: ShownPassword,
      error: limited,
    }),
  )
  .middleware(VisitorAccess) {}
