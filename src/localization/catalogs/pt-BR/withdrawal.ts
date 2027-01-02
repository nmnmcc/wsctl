/** What private customers read of their right to withdraw from a contract, after the model in the law of the European Union. */
import { Array } from "effect";

import type { Messages } from "../../Messages.ts";
import { pluralOf } from "../../Plural.ts";

const plural = pluralOf("pt-BR");

export const withdrawal: Messages["document"]["withdrawal"] = {
  instructions: (days, company, page) => {
    const period = plural(days, { one: `${days.text} dia`, many: `${days.text} de dias`, other: `${days.text} dias` });
    return Array.join(
      [
        "## Direito de arrependimento",
        `Você tem o direito de desistir deste contrato no prazo de ${period}, sem indicar o motivo.`,
        `O prazo termina ${period} após o dia da celebração do contrato.`,
        `Para exercer esse direito, você deve nos comunicar a decisão de desistir deste contrato por meio de uma declaração inequívoca (por exemplo, carta enviada pelo correio ou e-mail). Você pode usar o modelo de formulário abaixo, mas ele não é obrigatório.\n${company}`,
        `Você também pode desistir online em <${page}>. Se usar esse recurso, enviaremos sem demora uma confirmação de recebimento em suporte durável (por exemplo, por e-mail), com o conteúdo da declaração e a data e a hora do envio.`,
        "Para cumprir o prazo, basta que a comunicação seja enviada antes do seu término.",
        "## Efeitos da desistência",
        "Se você desistir deste contrato, devolveremos todos os pagamentos recebidos de você, incluindo os custos de entrega (exceto os custos adicionais resultantes da escolha de um tipo de entrega diferente da entrega padrão mais barata que oferecemos), sem demora injustificada e, em qualquer caso, em até 14 dias a partir do dia em que formos informados da sua decisão. Usaremos o mesmo meio de pagamento que você usou na transação original, salvo se você tiver concordado expressamente com outro; em nenhum caso haverá custos para você por essa devolução.",
        "Se você pediu que a prestação dos serviços começasse durante esse prazo, pagará um valor proporcional ao que foi fornecido até nos comunicar a desistência, em relação ao total previsto no contrato.",
        "Você perde esse direito assim que um serviço for totalmente prestado, se pediu que ele começasse durante o prazo e declarou estar ciente disso.",
        "## Modelo de formulário de desistência",
        "(preencha e devolva este formulário apenas se quiser desistir do contrato)",
        `– Para: ${company}\n– Comunico/Comunicamos (\\*) que desisto/desistimos (\\*) do meu/nosso (\\*) contrato de prestação do seguinte serviço:\n– Pedido em:\n– Nome do(s) consumidor(es):\n– Endereço do(s) consumidor(es):\n– Assinatura do(s) consumidor(es) (somente se este formulário for enviado em papel):\n– Data:`,
        "(\\*) Risque o que não se aplica.",
      ],
      "\n\n",
    );
  },
  request:
    "Peço que a prestação comece antes do fim do prazo de arrependimento. Se eu desistir, pagarei pelo que foi fornecido até então. Estou ciente de que perco o direito de arrependimento quando o contrato estiver totalmente cumprido.",
  confirmed: (request) => `Com este pedido, você declarou: “${request}”`,
  waits:
    "A prestação começa após o prazo de arrependimento, porque você não pediu um início antecipado. É possível pedi-lo na página do pedido.",
  unreserved: (names) => `Sem registro nem reserva até lá: ${names}`,
  setup:
    "A taxa de instalação refere-se à instalação, executada integralmente no início. Ela não é reembolsada após a desistência.",
  subject: "Desistência de",
  refund: "Reembolso",
  provider: "No meio de pagamento original",
  credit: "Como crédito",
  toBank: "Reembolso em conta bancária",
  toBankLater: "Uma transferência não informa a conta para o reembolso. Ela é pedida após a desistência.",
  ends: "Os serviços terminam imediatamente",
};
