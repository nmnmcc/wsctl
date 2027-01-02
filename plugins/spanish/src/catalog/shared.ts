/** What the pages for customers and those for staff have in common. */
import type { SharedMessages } from "@nmnmcc/wsctl/plugin/catalog";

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
    title: "Otros servicios",
    provider: "Proveedor",
    data: "Datos",
    learnt: {
      visits: "Cookies y páginas visitadas",
      orders: "Pedidos pagados, sin nombre",
      person: "Nombre y dirección de correo electrónico",
    },
    allow: "Permitir",
    decline: "Rechazar",
  },
  siteClosing: {
    title: "Mantenimiento",
    unopened: "Aún sin abrir",
    start: "Inicio",
    end: "Fin",
    planned: (when) => `Mantenimiento: ${when}`,
    from: (moment) => `Mantenimiento a partir del ${moment}`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "Licencia",
    key: "Clave de licencia",
    place: "Dónde funciona",
    unused: "Todavía sin usar",
    anywhere: "Cualquier sitio",
    since: "Desde",
    checkedAt: "Última comprobación",
    movesLeft: "Liberaciones restantes este año",
    release: "Liberar",
    released: "Licencia liberada",
    releaseQuestion: "Liberar licencia",
    releaseConsequence: "Pasa a ser del próximo sitio donde el software la compruebe",
    mark: { domain: "Dominio", address: "Dirección IP", directory: "Carpeta" },
  },
  machine: {
    title: "Máquina",
    on: "Encendida",
    off: "Apagada",
    processors: "Procesadores",
    memory: "Memoria",
    disk: "Disco",
    system: "Sistema",
    reinstallQuestion: (name) => `Reinstalar ${name}`,
    reinstallConsequence: "Se eliminan todos los datos de sus discos; la dirección se conserva",
    sshKey: "Clave SSH",
    network: "Red",
    allowed: "Permitidas",
    blocked: "Bloqueadas",
    nothingToChoose: "No hay ninguna opción disponible",
  },
  metering,
  network: {
    availability: "Disponibilidad en 90 días",
    fine: "Sin interrupciones",
    on: (state, days) => `${state}: ${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "Rol",
    permissions: "Permisos",
    scope: "Alcance",
    whole: "Todo",
    until: "Acceso hasta",
    untilDay: (day) => `hasta el ${day}`,
    needsSecondStep: "Inicio de sesión en dos pasos obligatorio",
    twoStep: "Inicio de sesión en dos pasos",
    on: "Activado",
    off: "Desactivado",
    owner: "Titular",
    inArea: (area, permissions) => `${area}: ${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "Condiciones del servicio",
    version: (day) => `Versión del ${day}`,
    elsewhere: "En otro sitio web",
    accepted: (moment) => `Aceptadas el ${moment}`,
  },
  vocabulary,
};
