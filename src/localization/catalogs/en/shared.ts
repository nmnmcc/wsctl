/** What the pages for customers and those for staff have in common. */
import type { SharedMessages } from "../../Messages.ts";
import { common } from "./common.ts";
import { document } from "./document.ts";
import { entrance } from "./entrance.ts";
import { metering } from "./metering.ts";
import { activity, credit, device, invoice, objection, records, suspension } from "./records.ts";
import { registry } from "./registry.ts";
import { denial, rule } from "./rules.ts";
import { statement } from "./statement.ts";
import { vocabulary } from "./vocabulary.ts";

export const shared: SharedMessages = {
  activity,
  others: {
    title: "Other services",
    provider: "Provider",
    data: "Data",
    learnt: {
      visits: "Cookies and pages visited",
      orders: "Paid orders, without a name",
      person: "Name and email address",
    },
    allow: "Allow",
    decline: "Decline",
  },
  siteClosing: {
    title: "Maintenance",
    unopened: "Not open yet",
    start: "Start",
    end: "End",
    planned: (when) => `Maintenance: ${when}`,
    from: (moment) => `Maintenance from ${moment}`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "License",
    key: "License key",
    place: "Runs at",
    unused: "Not in use yet",
    anywhere: "Any place",
    since: "Since",
    checkedAt: "Last check",
    movesLeft: "Releases left this year",
    release: "Release",
    released: "License released",
    releaseQuestion: "Release license",
    releaseConsequence: "The license then belongs to the next place where the software checks it",
    mark: { domain: "Domain", address: "IP address", directory: "Folder" },
  },
  machine: {
    title: "Machine",
    on: "On",
    off: "Off",
    processors: "Processors",
    memory: "Memory",
    disk: "Disk",
    system: "System",
    reinstallQuestion: (name) => `Reinstall ${name}`,
    reinstallConsequence: "All data on its disks is deleted; the address stays",
    sshKey: "SSH key",
    network: "Network",
    allowed: "Allowed",
    blocked: "Blocked",
    nothingToChoose: "Nothing to choose from",
  },
  metering,
  network: {
    availability: "Availability over 90 days",
    fine: "No outages",
    on: (state, days) => `${state}: ${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "Role",
    permissions: "Permissions",
    scope: "Scope",
    whole: "All",
    until: "Access until",
    untilDay: (day) => `until ${day}`,
    needsSecondStep: "Two-step sign-in required",
    twoStep: "Two-step sign-in",
    on: "On",
    off: "Off",
    owner: "Owner",
    inArea: (area, permissions) => `${area}: ${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "Terms of service",
    version: (day) => `Version of ${day}`,
    elsewhere: "On another website",
    accepted: (moment) => `Accepted on ${moment}`,
  },
  vocabulary,
};
