import type { Messages } from "../../Messages.ts";

export const feed: Messages["feed"] = {
  news: (company) => `${company} : actualités`,
  network: (company) => `${company} : état du réseau`,
  maintenance: (company) => `${company} : maintenance`,
  calendar: (company) => `${company} : calendrier`,
  due: (what, name) => `${what} : ${name}`,
  issue: (title, status) => `${title} (${status})`,
  versions: (file) => `Nouvelles versions : ${file}`,
  version: (file, number) => `${file} ${number}`,
  outage: (parts) => `Indisponible : ${parts}`,
  begins: (moment) => `Début : ${moment}`,
};
