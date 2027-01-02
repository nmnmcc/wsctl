/** What the pages for customers and those for staff have in common. */
import type { SharedMessages } from "../../Messages.ts";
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
    title: "Serviços de terceiros",
    provider: "Fornecedor",
    data: "Dados",
    learnt: {
      visits: "Cookies e páginas visitadas",
      orders: "Pedidos pagos, sem nome",
      person: "Nome e endereço de e-mail",
    },
    allow: "Permitir",
    decline: "Recusar",
  },
  siteClosing: {
    title: "Manutenção",
    unopened: "Ainda não aberto",
    start: "Início",
    end: "Fim",
    planned: (when) => `Manutenção: ${when}`,
    from: (moment) => `Manutenção a partir de ${moment}`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "Licença",
    key: "Chave de licença",
    place: "Onde funciona",
    unused: "Ainda sem uso",
    anywhere: "Qualquer lugar",
    since: "Desde",
    checkedAt: "Última verificação",
    movesLeft: "Liberações restantes neste ano",
    release: "Liberar",
    released: "Licença liberada",
    releaseQuestion: "Liberar licença",
    releaseConsequence: "Ela passa a pertencer ao próximo lugar em que o software a verificar",
    mark: { domain: "Domínio", address: "Endereço IP", directory: "Pasta" },
  },
  machine: {
    title: "Máquina",
    on: "Ligado",
    off: "Desligado",
    processors: "Processadores",
    memory: "Memória",
    disk: "Disco",
    system: "Sistema",
    reinstallQuestion: (name) => `Reinstalar ${name}`,
    reinstallConsequence: "Apaga todos os dados dos discos; o endereço permanece",
    sshKey: "Chave SSH",
    network: "Rede",
    allowed: "Permitidas",
    blocked: "Bloqueadas",
    nothingToChoose: "Nenhuma opção disponível",
  },
  metering,
  network: {
    availability: "Disponibilidade em 90 dias",
    fine: "Sem interrupção",
    on: (state, days) => `${state}: ${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "Função",
    permissions: "Permissões",
    scope: "Alcance",
    whole: "Tudo",
    until: "Acesso até",
    untilDay: (day) => `até ${day}`,
    needsSecondStep: "Acesso em duas etapas obrigatório",
    twoStep: "Acesso em duas etapas",
    on: "Sim",
    off: "Não",
    owner: "Titular",
    inArea: (area, permissions) => `${area}: ${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "Termos de serviço",
    version: (day) => `Versão de ${day}`,
    elsewhere: "Em outro site",
    accepted: (moment) => `Aceitos em ${moment}`,
  },
  vocabulary,
};
