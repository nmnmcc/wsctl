/** What private customers read of their right to withdraw from a contract, after the model in the law of the European Union. */
import type { Messages } from "@nmnmcc/wsctl/plugin/catalog";

import { plural } from "./plural.ts";

export const withdrawal: Messages["document"]["withdrawal"] = {
  instructions: (days, company, page) => {
    const period = plural(days, { one: `${days.text} día`, many: `${days.text} de días`, other: `${days.text} días` });
    return [
      "## Derecho de desistimiento",
      `Tiene usted derecho a desistir del presente contrato en un plazo de ${period} sin necesidad de justificación.`,
      `El plazo de desistimiento expirará a los ${period} del día de la celebración del contrato.`,
      `Para ejercer el derecho de desistimiento, deberá usted notificarnos su decisión de desistir del contrato a través de una declaración inequívoca (por ejemplo, una carta enviada por correo postal o correo electrónico). Podrá utilizar el modelo de formulario de desistimiento que figura a continuación, aunque su uso no es obligatorio.\n${company}`,
      `También puede ejercer su derecho de desistimiento en línea en <${page}>. Si utiliza esta función en línea, le enviaremos sin demora indebida un acuse de recibo del desistimiento en un soporte duradero (por ejemplo, por correo electrónico), que incluirá su contenido y la fecha y hora de presentación.`,
      "Para cumplir el plazo de desistimiento, basta con que la comunicación relativa al ejercicio por su parte del derecho de desistimiento sea enviada antes de que venza el plazo de desistimiento.",
      "## Consecuencias del desistimiento",
      "En caso de desistimiento por su parte, le devolveremos todos los pagos recibidos de usted, incluidos los gastos de entrega (con la excepción de los gastos adicionales resultantes de la elección por su parte de una modalidad de entrega diferente a la modalidad menos costosa de entrega ordinaria que ofrezcamos) sin ninguna demora indebida y, en todo caso, a más tardar 14 días a partir de la fecha en la que se nos informe de su decisión de desistir del presente contrato. Procederemos a efectuar dicho reembolso utilizando el mismo medio de pago empleado por usted para la transacción inicial, a no ser que haya usted dispuesto expresamente lo contrario; en todo caso, no incurrirá en ningún gasto como consecuencia del reembolso.",
      "Si usted ha solicitado que la prestación de servicios dé comienzo durante el plazo de desistimiento, nos abonará un importe proporcional a la parte ya prestada del servicio en el momento en que nos haya comunicado su desistimiento, en relación con el objeto total del contrato.",
      "Perderá su derecho de desistimiento una vez que hayamos ejecutado íntegramente un servicio, si ha solicitado que diera comienzo durante el plazo de desistimiento y ha reconocido esta consecuencia.",
      "## Modelo de formulario de desistimiento",
      "(solo debe cumplimentar y enviar el presente formulario si desea desistir del contrato)",
      `– A la atención de: ${company}\n– Por la presente le comunico/comunicamos (\\*) que desisto de mi/desistimos de nuestro (\\*) contrato de prestación del siguiente servicio:\n– Pedido el:\n– Nombre del consumidor o de los consumidores:\n– Dirección del consumidor o de los consumidores:\n– Firma del consumidor o de los consumidores (solo si el presente formulario se presenta en papel):\n– Fecha:`,
      "(\\*) Táchese lo que no proceda.",
    ].join("\n\n");
  },
  request:
    "Solicito que la prestación comience antes de que termine el plazo de desistimiento. Si desisto, pagaré lo prestado hasta ese momento. Reconozco que perderé mi derecho de desistimiento una vez que el contrato se haya ejecutado íntegramente.",
  confirmed: (request) => `Con este pedido declaró: “${request}”`,
  waits:
    "La prestación comienza después del plazo de desistimiento, porque no solicitó que empezara antes. Puede solicitarlo en la página del pedido.",
  unreserved: (names) => `Sin registrar ni reservar hasta entonces: ${names}`,
  setup:
    "La cuota de alta corresponde a la puesta en marcha, que se ejecuta por completo al inicio. No se reembolsa tras el desistimiento.",
  subject: "Desistimiento de",
  refund: "Reembolso",
  provider: "Al método de pago original",
  credit: "Como saldo",
  toBank: "Reembolso a una cuenta bancaria",
  toBankLater: "Una transferencia no indica la cuenta para el reembolso. Se pide tras el desistimiento.",
  ends: "Los servicios terminan de inmediato",
};
