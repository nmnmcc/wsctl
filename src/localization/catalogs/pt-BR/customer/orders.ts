import { pluralOf } from "../../../Plural.ts";
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("pt-BR");

export const orders: CustomerTexts["orders"] = {
  order: "Número",
  all: "Todos",
  part: "Status",
  parts: { open: "Em andamento", done: "Concluídos", withdrawn: "Cancelados" },
  search: "Número, conteúdo",
  contents: "Conteúdo",
  product: "Produto",
  placed: "Pedido",
  /** Said on the day of the order. */
  received: "Pedido recebido",
  /** What the money of a transfer is waited for. */
  afterTransfer: (amount: string): string => `Execução após o recebimento de ${amount}`,
  cycle: "Período",
  invoice: "Fatura",
  empty: "Nenhum pedido",
  title: (number: string) => `Pedido ${number}`,
  onceArrived: "Ativação assim que o pagamento chegar",
  onceWaited: (days) =>
    plural(days, {
      one: `Ativação ${days.text} dia após o recebimento do pagamento`,
      many: `Ativação ${days.text} dias após o recebimento do pagamento`,
      other: `Ativação ${days.text} dias após o recebimento do pagamento`,
    }),
  setup: "Ativação",
  review: "Análise",
  checking: "Pendente",
  notes: "Observações",
  edit: "Editar",
  saved: "Observações salvas",
  cancel: "Cancelar pedido",
  withInvoice: "A fatura também é cancelada",
  cancelled: "Pedido cancelado",
  givenUp: "Cancelamento automático",
  made: "Aplicada",
  unmade: "Ainda não aplicada",
  otherWay: "Mudar a forma de pagamento",
  receipt: "Recibo",
  triedAt: "Tentativa",
  by: "Pedido por",
  keptUntil: "Reservado até",
  next: "Próximo pagamento",
  nextPayment: (day: string, amount: string) => `${day}, ${amount}`,
  setUp: "Configurar",
};
