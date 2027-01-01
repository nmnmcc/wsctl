import type { Messages } from "@nmnmcc/wsctl/plugin/catalog";

export const feed: Messages["feed"] = {
  news: (company) => `Novedades de ${company}`,
  network: (company) => `Estado de la red de ${company}`,
  maintenance: (company) => `Mantenimiento en ${company}`,
  calendar: (company) => `Calendario de ${company}`,
  due: (what, name) => `${what}: ${name}`,
  issue: (title, status) => `${title} (${status})`,
  versions: (file) => `Nuevas versiones: ${file}`,
  version: (file, number) => `${file} ${number}`,
  outage: (parts) => `No disponible: ${parts}`,
  begins: (moment) => `Inicio: ${moment}`,
};
