import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "Andamento",
  task: "Tarefa",
  by: "Por",
  steps: { payment: "Pagamento", review: "Análise", done: "Concluído" },
  payment: (amount) => `Pagamento de ${amount}`,
  review: (order) => `Análise do pedido ${order}`,
  domain: (target) => `Apontamento do domínio para ${target}`,
  unlock: (domain) => `Remoção do bloqueio de transferência de ${domain} no registrador atual`,
  waiting: "Não iniciado",
  missing: "Ausente",
  underWay: "Em andamento",
  /** Who does it has failed at it, and knows that. */
  delayed: "Atrasado",
  delayedBy: (company: string) => `Atrasado; ${company} já foi avisada e está cuidando disso`,
  done: "Concluído",
};
