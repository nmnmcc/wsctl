import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "Quem decide",
  what: "Decisão",
  plugins: "Plugins",
  nobody: "Nenhum plugin",
  off: "Desativado",
  lately: "Últimos 30 dias",
  made: "Últimas decisões",
  by: "Decidido por plugins",
  plugin: "Plugin",
  about: "Registro",
  decided: "Decidido",
  empty: "Nenhum plugin decidiu nada ainda",
  instead: (usual) => `em vez de ${usual}`,
  withSetup: (price, setup) => `${price} e ${setup} de instalação`,
  withRenewal: (first, renewal) => `${first}, depois ${renewal} por renovação`,
  until: (day) => `Espera até ${day}`,
  points: {
    Product: "Preço de um produto",
    Domain: "Preço de um domínio",
    Change: "Preço de uma mudança de plano",
    Cart: "Total de um pedido",
    Commission: "Comissão de um afiliado",
    LateFee: "Multa por atraso",
    Suspension: "Suspensão de um serviço",
  },
};
