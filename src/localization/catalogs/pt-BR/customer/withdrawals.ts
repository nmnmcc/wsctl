import { pluralOf } from "../../../Plural.ts";
/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("pt-BR");

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "Desistir do contrato",
  confirm: "Confirmar a desistência",
  right: "Direito de arrependimento",
  until: "Possível até",
  empty: "Nenhum contrato do qual desistir",
  made: "Desistências",
  madeAt: "Enviada em",
  signIn: "Entrar para desistir de um contrato",
  used: "Usado",
  setup: "Taxa de instalação, retida",
  paid: "Pago",
  receipt: "Confirmação para",
  by: "Nome",
  received: "Desistência recebida",
  instructions: "Instruções de desistência",
  waiting: "Começa após o prazo de arrependimento",
  starts: (day) => `Começa em ${day}`,
  beginNow: "Começar agora",
  begun: "Início solicitado",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `Caso contrário, o pedido começa em ${day} ou depois`
      : `Caso contrário, o pedido começa em ${day} ou depois. Sem registro nem reserva até lá: ${unreserved}`,
  must: "Necessário para este pedido",
  order: (order) => `Pedido ${order}`,
  exempt: (names) => `Sem direito de arrependimento: ${names}`,
  countries: (names) => `Válido em: ${names}`,
  days: (n) =>
    plural(n, {
      one: `Direito de arrependimento: ${n.text} dia`,
      many: `Direito de arrependimento: ${n.text} de dias`,
      other: `Direito de arrependimento: ${n.text} dias`,
    }),
  kind: {
    service: "Pedido",
    change: "Mudança de plano",
    renewal: "Renovação",
    domain: "Domínio",
    domain_renewal: "Renovação de domínio",
  },
  standing: {
    open: "Possível",
    done: "Totalmente prestado",
    exempt: "Sem direito de arrependimento",
    ended: "Encerrado",
  },
};
