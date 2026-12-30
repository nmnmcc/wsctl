import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("pt-BR");

export const overview: StaffTexts["overview"] = {
  quiet: "Nada pendente",
  queue: {
    kind: "Tipo",
    subject: "Item",
    since: "Esperando desde",
    search: "Número, cliente ou domínio",
    today: "Até hoje",
    week: "Em 7 dias",
    everyone: "Todos",
    customers: (count) =>
      plural(count, {
        one: `${count.text} cliente`,
        many: `${count.text} de clientes`,
        other: `${count.text} clientes`,
      }),
    byCustomer: "Faturas vencidas por cliente",
    byOrder: "Verificar os pedidos um a um",
    permissions: "Pedidos de permissões",
    assign: "Atribuir",
    plan: "Alterar prazo",
    planHint: "Sem data: prazo próprio de cada item",
    changed: (count) =>
      plural(count, {
        one: `${count.text} item alterado`,
        many: `${count.text} de itens alterados`,
        other: `${count.text} itens alterados`,
      }),
    finish: "Marcar como feito",
    finished: "Feito",
    look: { label: "Exibição", list: "Lista", beside: "Lista com prévia" },
    open: "Abrir",
    back: "Tudo o que está pendente",
    gone: "Não está mais pendente",
    action: "Ação",
    time: "Hora",
  },
  /** The server cannot be reached, and what staff do meanwhile is kept until it can. */
  offline: {
    lost: (time: string) => `Conexão interrompida, dados de ${time}`,
    away: "Conexão interrompida",
    unsent: "Não enviado",
    count: (n: Count) =>
      plural(n, {
        one: `${n.text} item não enviado`,
        many: `${n.text} itens não enviados`,
        other: `${n.text} itens não enviados`,
      }),
    kept: "Guardado neste dispositivo, enviado quando a conexão voltar",
    text: "Texto",
    late: "Talvez já tenha chegado",
    insist: "Enviar mesmo assim",
    dropped: "Excluído deste dispositivo; não pode ser desfeito",
    todos: (n: Count) => plural(n, { one: `${n.text} tarefa`, many: `${n.text} tarefas`, other: `${n.text} tarefas` }),
    step: (what: string, name: string) => `${what}: ${name}`,
  },
  notices: {
    title: "Notificações",
    none: "Nenhuma notificação",
    given: "Atribuído",
    mentions: "Menções",
    watched: "Acompanhados",
    system: "Sistema",
    unread: "Não lida",
    numbered: (kind, number) => `${kind} ${number}`,
    latestNumber: "Último número",
    said: (who, what) => `${who}: ${what}`,
    dailyWork: (day) => `Tarefas diárias, ${day}`,
    /** Of a network issue that they look after. */
    updateDue: (at: string) => `A próxima atualização estava prometida para ${at}`,
    settings: "Configurações de notificações",
    watch: "Acompanhar",
    unwatch: "Deixar de acompanhar",
  },
  online: {
    staff: "Equipe online",
    customers: "Clientes online",
    nobody: "Nenhum cliente nos últimos 15 minutos",
    seen: "Último acesso",
  },
  newRelease: {
    title: (version: string) => `wsctl ${version} disponível`,
    about: (running: string, day: string) => `Lançado em ${day}; instalado: ${running}`,
    whatIsNew: "Novidades",
  },
};
