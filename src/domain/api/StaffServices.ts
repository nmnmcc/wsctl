/** The services of customers, for staff: their records, and what is done at their panels. */
import { Schema, Struct } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { CalendarDate } from "../CalendarDate.ts";
import { KnownAccount } from "../Comparison.ts";
import { Consequences } from "../Consequences.ts";
import { Answers, FieldKey } from "../CustomFields.ts";
import { Forbidden, NotFound, Refused, TooMany } from "../Errors.ts";
import { IpAssignmentId, ServerId, ServiceId, TransitionId } from "../Ids.ts";
import { IpAssignmentFilter, IpAssignmentInput, IpAssignmentView } from "../IpRanges.ts";
import { NewLicenseKey, StaffLicense } from "../Licenses.ts";
import { MachineRead } from "../Machines.ts";
import { UsageLimit } from "../Metering.ts";
import { DeedChoice, DeedDone, DeedOrder, MachineAction, MachineConnection, ModuleName } from "../Modules.ts";
import { Page } from "../Page.ts";
import { ShownPassword } from "../Password.ts";
import { InvoiceName } from "../Reference.ts";
import { Arrival, RelocationInput, RelocationView } from "../Relocations.ts";
import { DueDayMove, DueDayQuote, Movable } from "../Renewals.ts";
import { ServiceCourse } from "../ServiceCourse.ts";
import {
  Leniency,
  ByHandInput,
  EndingQuotes,
  PanelStanding,
  PanelWork,
  PasswordChange,
  ServiceCounts,
  ServiceCountsFilter,
  ServiceEdit,
  ServiceEnding,
  ServiceKeeping,
  ServicePlaces,
  ServicesInFile,
  SetupInput,
  SignInTo,
  StaffServiceEntry,
  ServicesWanted,
  StaffServiceUse,
  StaffServiceView,
  Usage,
  UsageDay,
} from "../Services.ts";
import { StaffCertificates } from "../SiteCertificates.ts";
import {
  TransitionCounts,
  TransitionCountsFilter,
  TransitionEntry,
  TransitionFilter,
  TransitionOrder,
  TransitionView,
} from "../Transitions.ts";
import { DecidedChange, StaffChangeQuote, StaffPlans, StaffServiceChange } from "../Upgrades.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { id: ServiceId };
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });
const acting = { ...params, action: MachineAction };

export class StaffServicesApi extends HttpApiGroup.make("staffServices")
  .add(
    /** The services, the newest first. */
    HttpApiEndpoint.get("list", "/services", { query: ServicesWanted, success: Page(StaffServiceEntry), error }),
    /** How many services match in each part of the list. */
    HttpApiEndpoint.get("counts", "/service-counts", { query: ServiceCountsFilter, success: ServiceCounts, error }),
    /** Some services, or all that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/service-file", { query: ServicesInFile, success: csv, error }).annotate(
      TakesAway,
      "services",
    ),
    /** A service: what it is, what it costs, and how it is reached. */
    HttpApiEndpoint.get("get", "/services/:id", { params, success: StaffServiceView, error }),
    /**
     * Changes the record, and nothing at the panel. To have it stand for another account at a panel, or to enter a
     * password for that, needs `services.passwords` too.
     */
    HttpApiEndpoint.put("edit", "/services/:id", {
      params,
      payload: ServiceEdit,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "services.change"),
    /** What it costs with its taxes, how it is paid, what was done about its last invoice, and what comes next. */
    HttpApiEndpoint.get("course", "/services/:id/course", { params, success: ServiceCourse, error }),
    /**
     * Decides what is done if nobody pays for it and its add-ons: whether they are ever suspended for that, until which
     * day they are not, and whether the customer is reminded meanwhile.
     */
    HttpApiEndpoint.put("spare", "/services/:id/leniency", { params, payload: Leniency, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /** Fills in custom fields of its product. Those that are not named stay as they are. */
    HttpApiEndpoint.put("answer", "/services/:id/fields", { params, payload: Answers, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /** Answers with a password that was filled in for a custom field. The log keeps who has seen it. */
    HttpApiEndpoint.post("showAnswer", "/services/:id/fields/:key/password", {
      params: { ...params, key: FieldKey },
      success: ShownPassword,
      error,
    })
      .annotate(NeedsOfStaff, "services.passwords")
      .middleware(Confirmed),
    /**
     * The license of a service that is software: where its program runs, and what programs have asked with its key. The key
     * itself is there for whoever has `services.passwords`, as a program shows nothing else to run.
     */
    HttpApiEndpoint.get("license", "/services/:id/license", { params, success: Schema.NullOr(StaffLicense), error }),
    /** Frees the license from the place where its program runs, whatever its customer could still do by themselves. */
    HttpApiEndpoint.post("releaseLicense", "/services/:id/license/releases", { params, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /**
     * Puts another key in the place of this one. A program that asks with the former one hears that there is no such key.
     * To say which key it is needs `services.passwords` too, as whoever does knows it.
     */
    HttpApiEndpoint.put("replaceLicenseKey", "/services/:id/license/key", {
      params,
      payload: NewLicenseKey,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "services.change"),
    /** Deletes the record of one that has ended, if no invoice was paid for it or is to be. */
    HttpApiEndpoint.delete("remove", "/services/:id", { params, error }).annotate(NeedsOfStaff, "services.change"),
    /** The products and the servers to choose from, such as when staff edit a service. */
    HttpApiEndpoint.get("places", "/service-places", { success: ServicePlaces, error }).annotate(NeedsOfStaff, {
      oneOf: ["orders", "services"],
    }),

    /** Has the panel do something with the service, such as set it up or suspend it. */
    HttpApiEndpoint.post("work", "/services/:id/work", { params, payload: PanelWork, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Tries once more to set up a service that is not, with another server, user name or password if need be. It is
     * answered once the panel has made the account, or has refused.
     */
    HttpApiEndpoint.post("createAgain", "/services/:id/setup", { params, payload: SetupInput, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Takes a service that is not set up as set up, because somebody has made its account at the panel by hand. To say
     * that the account has another name than the service needs `services.passwords` too.
     */
    HttpApiEndpoint.put("createdByHand", "/services/:id/setup", {
      params,
      payload: ByHandInput,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "services.commands"),
    /** What can be done with the service at its panel. */
    HttpApiEndpoint.get("abilities", "/services/:id/abilities", { params, success: PanelStanding, error }),
    /**
     * What the machine does at the moment: whether it is on, how much of it is in use, and what its addresses are, also
     * while its service is suspended. Nothing if its panel does not tell.
     */
    HttpApiEndpoint.get("machine", "/services/:id/machine", {
      params,
      success: Schema.NullOr(MachineRead),
      error,
    }),
    /**
     * Has the machine do what its module offers, such as restarting it. While its service is suspended, it can only be
     * reinstalled, and is off again after that.
     */
    HttpApiEndpoint.post("act", "/services/:id/actions/:action", { params: acting, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /** What can be chosen now for a deed of its panel. */
    HttpApiEndpoint.get("deedChoices", "/services/:id/deeds/:deed", {
      params: { ...params, deed: ModuleName },
      success: Schema.Array(DeedChoice),
      error: limited,
    }).annotate(NeedsOfStaff, "services.commands"),
    /** Has its panel do what no other panel knows. `abilities` of the service tell what there is. */
    HttpApiEndpoint.post("doDeed", "/services/:id/deeds/:deed", {
      params: { ...params, deed: ModuleName },
      payload: DeedOrder,
      success: DeedDone,
      error: limited,
    })
      .annotate(NeedsOfStaff, "services.commands")
      .middleware(Confirmed),
    /**
     * Lets connections of the machine through or stops them, which its provider does outside of it, also while its service
     * is suspended. So its owner can repair a machine that somebody has broken into, while it does nobody any harm.
     */
    HttpApiEndpoint.put("letThrough", "/services/:id/machine/connections/:connection", {
      params: { ...params, connection: MachineConnection },
      payload: Schema.Struct({ isOpen: Schema.Boolean }),
      error,
    }).annotate(NeedsOfStaff, "services.commands"),
    /** Which services have IP addresses of the operator, and which ones had them before, the latest first. */
    HttpApiEndpoint.get("ipAssignments", "/ip-assignments", {
      query: IpAssignmentFilter,
      success: Page(IpAssignmentView),
      error,
    }),
    /**
     * Gives a service an IP address, such as the one that its machine has already, or that of a server which nothing sets
     * up. Its machine is not told of it. A machine that gets its addresses from wsctl gives back at its next change what it
     * has more than its product and its options say.
     */
    HttpApiEndpoint.post("giveIpAddress", "/services/:id/ip-addresses", {
      params,
      payload: IpAssignmentInput,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Takes an IP address back from a service, which another one can get from then on. Its machine is not told of it, so it
     * must not use it any more.
     */
    HttpApiEndpoint.delete("withdrawIpAddress", "/services/:id/ip-addresses/:assignment", {
      params: { ...params, assignment: IpAssignmentId },
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** The last move of the service to another server of its panel, and to which servers it could go. */
    HttpApiEndpoint.get("relocation", "/services/:id/relocation", { params, success: RelocationView, error }),
    /** Whether a server has all that it needs to get the account of the service. It asks both servers, and changes nothing. */
    HttpApiEndpoint.get("arrival", "/services/:id/relocation/arrival", {
      params,
      query: Schema.Struct({ serverId: ServerId }),
      success: Arrival,
      error,
    }).annotate(NeedsOfStaff, "services.commands"),
    /**
     * Has the account of the service go to another server of its panel, at once or later. The service stays at its present
     * server until all of it is at the other one. If that fails, it stays for good. The old account is deleted some days
     * after, if by then its domain leads to the new server and no service stands for it.
     */
    HttpApiEndpoint.post("relocate", "/services/:id/relocation", { params, payload: RelocationInput, error })
      .annotate(NeedsOfStaff, "services.commands")
      .middleware(Confirmed),
    /** Takes back a move that is planned or on its way. It is refused once the service is at the other server. */
    HttpApiEndpoint.delete("stay", "/services/:id/relocation", { params, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Deletes the account now that the service has left at its former server, wherever its domain leads. It is refused if a
     * service stands for that account, if it is not suspended, or if a service that runs has no account at the server where it
     * is now, or that server does not say so.
     */
    HttpApiEndpoint.delete("leave", "/services/:id/former-account", { params, error })
      .annotate(NeedsOfStaff, "services.commands")
      .middleware(Confirmed),
    /**
     * What the panel has as the account of the service, beside which staff put the record right. It changes nothing.
     */
    HttpApiEndpoint.get("account", "/services/:id/account", { params, success: KnownAccount, error }),
    /** How much of the service is used. */
    HttpApiEndpoint.get("usage", "/services/:id/usage", { params, success: Usage, error }),
    /**
     * The certificate that the service is for, and what its supplier calls it. Nothing if the service is for something
     * else.
     */
    HttpApiEndpoint.get("certificate", "/services/:id/certificate", {
      params,
      success: Schema.NullOr(StaffCertificates),
      error,
    }),
    /** What it used on each of the last 30 days on which its panel was asked. */
    HttpApiEndpoint.get("usageDays", "/services/:id/usage-days", { params, success: Schema.Array(UsageDay), error }),
    /**
     * What it uses in this month, and has used, of what is paid for by how much of it is used, what that costs, and
     * whether its panel does not tell.
     */
    HttpApiEndpoint.get("metering", "/services/:id/metering", { params, success: StaffServiceUse, error }),
    /** Asks its panel now what it uses, and keeps the answer as the daily work does. */
    HttpApiEndpoint.post("readUsage", "/services/:id/readings", { params, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /**
     * Keeps what somebody else has measured, for what a panel does not tell. Of traffic it is what a counter shows,
     * which may begin anew at any time: what it shows more than the last time was used since then, and all of it if it
     * shows less.
     */
    HttpApiEndpoint.put("reportUsage", "/services/:id/readings", { params, payload: Usage, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /** Sets what its use may cost in a month, as its customer can, or lifts that limit with `null`. */
    HttpApiEndpoint.put("limitUsage", "/services/:id/usage-limit", {
      params,
      payload: Schema.NullOr(UsageLimit),
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Answers with a link that signs in to the panel, or a part of it, once. */
    HttpApiEndpoint.post("signIn", "/services/:id/sign-ins", {
      params,
      query: SignInTo,
      success: Schema.URLFromString,
      error,
    }).annotate(NeedsOfStaff, "services.passwords"),
    /** Changes the password at the panel, to the one that is given or to a new one. It is kept, and shown like any other. */
    HttpApiEndpoint.put("setPassword", "/services/:id/password", { params, payload: PasswordChange, error })
      .annotate(NeedsOfStaff, "services.passwords")
      .middleware(Confirmed),
    /** Answers with the password. The log keeps who has seen it. */
    HttpApiEndpoint.post("showPassword", "/services/:id/password", {
      params,
      success: ShownPassword,
      error,
    })
      .annotate(NeedsOfStaff, "services.passwords")
      .middleware(Confirmed),

    /**
     * The changes and cancellations of services by the day on which they happen: of what is still to come that which is
     * next first, and of all others the latest.
     */
    HttpApiEndpoint.get("transitions", "/service-changes", {
      query: TransitionFilter,
      success: TransitionOrder.Part(TransitionEntry),
      error,
    }),
    /** How many changes and cancellations match in each part of the list. */
    HttpApiEndpoint.get("transitionCounts", "/service-change-counts", {
      query: TransitionCountsFilter,
      success: TransitionCounts,
      error,
    }),
    /** A change or cancellation of a service, with all that ends together with the service. */
    HttpApiEndpoint.get("transition", "/service-changes/:id", {
      params: { id: TransitionId },
      success: TransitionView,
      error,
    }),
    /** The services of the same customer whose due day can be moved, this one first. */
    HttpApiEndpoint.get("movable", "/services/:id/movable", {
      params,
      success: Schema.Array(Movable),
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Works out what the days until another due day cost. Nothing is changed. */
    HttpApiEndpoint.post("quoteDueDays", "/services/:id/due-day/quotes", {
      params,
      payload: Schema.Struct(Struct.pick(DueDayMove.fields, ["others", "day"])),
      success: DueDayQuote,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Has the service due on another day, which is at most one cycle later, and others of its customer with it. Answers
     * with the invoice for the days until then, after whose payment it holds, or with nothing if nobody pays for them and
     * it holds at once.
     */
    HttpApiEndpoint.post("moveDueDays", "/services/:id/due-day", {
      params,
      payload: DueDayMove,
      success: Schema.NullOr(InvoiceName),
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Says what the move would bring with it, such as the invoice of a change that waits and is withdrawn for it. It
     * changes nothing.
     */
    HttpApiEndpoint.post("foreseeDueDays", "/services/:id/due-day/consequences", {
      params,
      payload: DueDayMove,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Has the service end on a day, or on another one than was said before. Its panel deletes it then with all its data.
     * To end it today needs `services.commands` too.
     */
    HttpApiEndpoint.post("cancel", "/services/:id/cancellation", {
      params,
      payload: ServiceEnding,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "services.change"),
    /** What is paid for the time after some days on which the service could end. */
    HttpApiEndpoint.get("quoteEnding", "/services/:id/cancellation/quotes", {
      params,
      query: { on: Schema.optionalKey(CalendarDate) },
      success: EndingQuotes,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Says which invoices would be withdrawn or reduced if the service ended like this. It changes nothing. */
    HttpApiEndpoint.post("foreseeEnding", "/services/:id/cancellation/consequences", {
      params,
      payload: ServiceEnding,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Lets the service go on that was to end. It is billed again as before. */
    HttpApiEndpoint.post("dismissCancellation", "/services/:id/cancellation/withdrawal", {
      params,
      payload: ServiceKeeping,
      error,
    }).annotate(NeedsOfStaff, "services.change"),

    /** What the service can be changed to, with the options of each plan in each cycle, its own plan first. */
    HttpApiEndpoint.get("plans", "/services/:id/plans", { params, success: StaffPlans, error }),
    /** Works out what a change of the service and the add-ons that come with it cost. Nothing is changed. */
    HttpApiEndpoint.post("quoteChange", "/services/:id/quotes", {
      params,
      payload: StaffServiceChange,
      success: StaffChangeQuote,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Gives the service another plan, cycle, quantity or other options, or add-ons. Answers with the invoice after whose
     * payment it is made, or with nothing if it is made already or comes with the renewal. It takes the place of one that
     * waits. A change that costs nothing is made at once, even if the add-ons are to be paid.
     */
    HttpApiEndpoint.post("change", "/services/:id/changes", {
      params,
      payload: DecidedChange,
      success: Schema.NullOr(InvoiceName),
      error: limited,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Says what the change would bring with it, such as the invoice of one that waits and is withdrawn for it. It changes
     * nothing.
     */
    HttpApiEndpoint.post("foreseeChange", "/services/:id/changes/consequences", {
      params,
      payload: DecidedChange,
      success: Consequences,
      error: limited,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Has the service stay as it is, whether the change waits for its payment or for the renewal. One whose renewal is
     * billed already can not be taken back.
     */
    HttpApiEndpoint.delete("withdrawChange", "/services/:id/changes", { params, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
  )
  .annotate(AreaOfStaff, "services")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
