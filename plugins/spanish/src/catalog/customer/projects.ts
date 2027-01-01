import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

/** The texts of the pages about the projects of the customer. */
export const projects: CustomerTexts["projects"] = {
  title: "Proyecto",
  state: "Estado",
  progress: "Progreso",
  empty: "Ningún proyecto",
  noFiles: "Ningún archivo",
  all: "Todos",
  open: "En curso",
  done: "Terminados",
  fee: "Importe",
  upload: "Subir",
  source: "Origen",
  confirm: "Confirmar",
  giveBack: "Devolver",
  note: "Nota",
  reply: "Mensaje",
  forTime: (hours, price) => `${hours}, ${price}`,
  ofLimit: (sofar, limit) => (limit === null ? sofar : `${sofar} / ${limit}`),
  ticket: (number) => `Solicitud ${number}`,
  settled: "Tarea terminada",
  handedBack: "Devuelta al equipo de soporte",
  mail: "Correo electrónico",
};
