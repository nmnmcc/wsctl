import type { Messages } from "../../Messages.ts";

export const feed: Messages["feed"] = {
  news: (company) => `News from ${company}`,
  network: (company) => `Network status of ${company}`,
  maintenance: (company) => `Maintenance at ${company}`,
  calendar: (company) => `Calendar of ${company}`,
  due: (what, name) => `${what}: ${name}`,
  issue: (title, status) => `${title} (${status})`,
  versions: (file) => `New versions: ${file}`,
  version: (file, number) => `${file} ${number}`,
  outage: (parts) => `${parts} not available`,
  begins: (moment) => `Start: ${moment}`,
};
