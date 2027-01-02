import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("pt-BR");

export const health: StaffTexts["health"] = {
  health: {
    well: "Tudo em ordem",
    fine: "Em ordem",
    problems: (count) =>
      plural(count, {
        one: `${count.text} problema`,
        many: `${count.text} de problemas`,
        other: `${count.text} problemas`,
      }),
    check: {
      WorkPaused: "Trabalho em segundo plano",
      RestoreFailed: "Testes de restauração (banco de dados e arquivos)",
      BackupDirectoryClosed: "Diretório de backups",
      SecretsLost: "Chave dos segredos guardados",
      KeyReplaced: "Chave antiga dos segredos guardados",
      ServerSilent: "Servidores",
      DailyWorkLate: "Tarefas diárias",
      JobsWaiting: "Tempo de espera dos trabalhos",
      MailsOnlyLogged: "Servidor de e-mail",
      MailsNotSent: "Envio dos e-mails",
      MailsReturned: "Entrega dos e-mails",
      WorkFailed: "Conclusão dos trabalhos",
      SystemSilent: "Sistemas conectados",
      UseUnknown: "Uso dos serviços",
      FilesUnavailable: "Arquivos para baixar",
      HookFailing: "Notificações",
      KeyEnding: "Chaves de API",
      SecretEnding: "Credenciais das conexões",
      TestMode: "Provedores de pagamento e registradores",
      BackupLate: "Backups",
      StorageClosed: "Armazenamento de arquivos",
      ScannerSilent: "Antivírus",
      VariableUnknown: "Variáveis de ambiente",
      DiskFull: "Espaço em disco",
      MailServerClosed: "Acesso ao servidor de e-mail",
      SenderUnproven: "SPF, DKIM e DMARC",
      SenderDoubted: "Resultados dos e-mails de teste",
      TrialLost: "Chegada dos e-mails de teste",
      FundsShort: "Saldo nos registradores",
      ProxyUnknown: "Servidor web à frente do wsctl",
      ClocksApart: "Relógios",
      OneStepOnly: "Acesso em duas etapas com acesso total",
      TaskHeldBack: "Limites das tarefas diárias",
    },
    KeyReplaced: (what: string) =>
      `Ainda criptografados com a chave antiga em WSCTL_SECRET_KEY: ${what}. Passar para a nova com wsctl reseal`,
    SecretsLost: {
      text: (what: string) =>
        `Ilegíveis, pois falta a chave em WSCTL_SECRET_KEY: ${what}. Recolocar a chave ou informá-los de novo`,
      connections: (count: Count) =>
        plural(count, {
          one: `${count.text} conexão`,
          many: `${count.text} de conexões`,
          other: `${count.text} conexões`,
        }),
      services: (count: Count) =>
        plural(count, {
          one: `${count.text} senha de serviço`,
          many: `${count.text} de senhas de serviços`,
          other: `${count.text} senhas de serviços`,
        }),
      people: (count: Count) =>
        plural(count, {
          one: `${count.text} autenticador ou PIN`,
          many: `${count.text} de autenticadores e PINs`,
          other: `${count.text} autenticadores e PINs`,
        }),
      others: (count: Count) =>
        plural(count, {
          one: `${count.text} outro segredo`,
          many: `${count.text} de outros segredos`,
          other: `${count.text} outros segredos`,
        }),
    },
    ServerSilent: (name: string, checks: string, moment: string) =>
      `Servidor “${name}” indisponível desde ${moment}: ${checks}`,
    DailyWorkLate: {
      never: "Tarefas diárias nunca executadas; sem faturas, lembretes ou suspensões até lá",
      since: (moment: string) =>
        `Tarefas diárias executadas pela última vez em ${moment}; sem faturas, lembretes ou suspensões desde então`,
    },
    JobsWaiting: (jobs: Count, moment: string) =>
      plural(jobs, {
        one: `${jobs.text} trabalho em espera desde ${moment}`,
        many: `${jobs.text} trabalhos em espera, o mais antigo desde ${moment}`,
        other: `${jobs.text} trabalhos em espera, o mais antigo desde ${moment}`,
      }),
    MailsOnlyLogged: "Nenhum servidor de e-mail; e-mails só no registro do programa",
    MailsNotSent: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} e-mail dos últimos 7 dias não enviado`,
        many: `${mails.text} e-mails dos últimos 7 dias não enviados`,
        other: `${mails.text} e-mails dos últimos 7 dias não enviados`,
      }),
    MailsReturned: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} e-mail dos últimos 7 dias devolvido`,
        many: `${mails.text} e-mails dos últimos 7 dias devolvidos`,
        other: `${mails.text} e-mails dos últimos 7 dias devolvidos`,
      }),
    WorkFailed: (jobs: Count) =>
      plural(jobs, {
        one: `${jobs.text} trabalho com falha`,
        many: `${jobs.text} trabalhos com falha`,
        other: `${jobs.text} trabalhos com falha`,
      }),
    SystemSilent: (name: string, calls: Count) =>
      plural(calls, {
        one: `${name} não responde; ${calls.text} chamada com falha em um dia`,
        many: `${name} não responde; ${calls.text} chamadas com falha em um dia`,
        other: `${name} não responde; ${calls.text} chamadas com falha em um dia`,
      }),
    UseUnknown: (services: Count) =>
      plural(services, {
        one: `Uso de ${services.text} serviço desconhecido há dois dias, não faturado até o servidor informar`,
        many: `Uso de ${services.text} serviços desconhecido há dois dias, não faturado até os servidores informarem`,
        other: `Uso de ${services.text} serviços desconhecido há dois dias, não faturado até os servidores informarem`,
      }),
    FilesUnavailable: (files: Count) =>
      plural(files, {
        one: `${files.text} arquivo não pode ser baixado`,
        many: `${files.text} de arquivos não podem ser baixados`,
        other: `${files.text} arquivos não podem ser baixados`,
      }),
    HookFailing: (name: string, moment: string) => `Notificação “${name}” não entregue desde ${moment}`,
    KeyEnding: {
      soon: (name: string, owner: string, moment: string) => `Chave de API “${name}” de ${owner} expira em ${moment}`,
      over: (name: string, owner: string, moment: string) => `Chave de API “${name}” de ${owner} expirou em ${moment}`,
    },
    SecretEnding: {
      soon: (name: string, day: string) => `Credenciais de ${name} expiram em ${day}`,
      over: (name: string, day: string) => `Credenciais de ${name} expiraram em ${day}`,
    },
    TestMode: (name: string) => `${name} em modo de teste`,
    BackupLate: {
      none: "Nenhum backup configurado; todas as faturas e clientes estão em um só disco",
      never: "Nenhum backup ainda, embora um esteja previsto",
      since: (moment: string) => `Último backup em ${moment}; o próximo está atrasado`,
    },
    TaskHeldBack: (task: string, count: string, limit: string) =>
      `${task}: ${count} itens, limite ${limit}; aguardando aprovação`,
    OneStepOnly: (admins: Count) =>
      plural(admins, {
        one: `${admins.text} conta de administrador com acesso total protegida só por senha`,
        many: `${admins.text} contas de administrador com acesso total protegidas só por senha`,
        other: `${admins.text} contas de administrador com acesso total protegidas só por senha`,
      }),
    StorageClosed: {
      here: (detail: string) => `Não é possível armazenar arquivos neste servidor (${detail})`,
      at: (store: string, detail: string) => `Não é possível armazenar arquivos em “${store}” (${detail})`,
    },
    ScannerSilent: (detail: string) => `Antivírus sem resposta; arquivos enviados aguardam a verificação (${detail})`,
    VariableUnknown: (names: string) => `Desconhecidas pelo wsctl e sem efeito: ${names}`,
    DiskFull: (free: string, size: string) => `Só ${free} livres de ${size} no disco com os arquivos do wsctl`,
    BackupDirectoryClosed: (detail: string) => `Nada pode ser gravado no diretório de backups (${detail})`,
    MailServerClosed: (server: string, detail: string) => `Sem acesso ao servidor de e-mail ${server} (${detail})`,
    SenderUnproven: (domain: string, records: string) => `Nenhum registro de ${records} no DNS de ${domain}`,
    SenderDoubted: (domain: string, proofs: string) => `Falha de ${proofs} no último e-mail de teste de ${domain}`,
    TrialLost: (domain: string, recipient: string, sent: string) =>
      `E-mail de teste de ${domain} ausente da caixa de entrada de ${recipient}, enviado em ${sent}`,
    FundsShort: (registrar: string) => `Saldo em ${registrar} insuficiente para as renovações dos próximos 30 dias`,
    ProxyUnknown:
      "Servidor web à frente do wsctl ausente em WSCTL_TRUSTED_PROXIES; todas as visitas têm o mesmo endereço",
    ClocksApart: (seconds: Count) =>
      plural(seconds, {
        one: `Relógios do wsctl e do seu banco de dados com ${seconds.text} segundo de diferença`,
        many: `Relógios do wsctl e do seu banco de dados com ${seconds.text} segundos de diferença`,
        other: `Relógios do wsctl e do seu banco de dados com ${seconds.text} segundos de diferença`,
      }),
    WorkPaused: (moment: string) =>
      `Pausado desde a restauração do backup de ${moment}; sem e-mails, cobranças ou mudanças nos servidores até a retomada`,
    resume: "Retomar o trabalho",
    resumeConsequence:
      "As tarefas em espera começam imediatamente; e-mails anteriores ao backup podem sair uma segunda vez",
    resumed: "Trabalho retomado",
    RestoreFailed: {
      trouble: (moment: string, why: string) => `Backup de ${moment} não restaurado em seu teste (${why})`,
      lost: (files: Count, moment: string) =>
        plural(files, {
          one: `${files.text} arquivo ausente no backup de ${moment}`,
          many: `${files.text} de arquivos ausentes no backup de ${moment}`,
          other: `${files.text} arquivos ausentes no backup de ${moment}`,
        }),
    },
    copy: "Copiar como JSON",
    download: "Baixar (JSON)",
    checkAgain: "Verificar de novo",
    checked: "Todos os sistemas verificados",
    systems: "Sistemas conectados",
    part: "Componente",
    unasked: "Ainda não verificado",
    day: "Últimas 24 horas",
    steady: "Todas as verificações respondidas nas últimas 24 horas",
    silent: (slots: Count) =>
      plural(slots, {
        one: `Sem resposta em ${slots.text} meia hora das últimas 24 horas`,
        many: `Sem resposta em ${slots.text} de meias horas das últimas 24 horas`,
        other: `Sem resposta em ${slots.text} meias horas das últimas 24 horas`,
      }),
    response: "Tempo de resposta",
    checkedAt: "Última verificação",
    at: (server: string, part: string) => `${server}: ${part}`,
    wrong: "Problema",
    value: "Valor",
    lastTime: "Última vez",
    waiting: (jobs: Count) =>
      plural(jobs, {
        one: `${jobs.text} em espera`,
        many: `${jobs.text} em espera`,
        other: `${jobs.text} em espera`,
      }),
    sized: (value: string, detail: string) => `${value}, ${detail}`,
    vitals: "Esta instalação",
    engine: "Ambiente de execução",
    commit: "Commit",
    disk: "Espaço livre em disco",
    ofDisk: (free: string, size: string) => `${free} de ${size}`,
    dailyWork: "Últimas tarefas diárias",
    noDailyWork: "Nunca",
    database: "Tamanho do banco de dados",
    allFiles: "Arquivos",
    files: (files: Count, size: string) =>
      plural(files, {
        one: `${files.text} arquivo, ${size}`,
        many: `${files.text} arquivos, ${size}`,
        other: `${files.text} arquivos, ${size}`,
      }),
    jobs: "Trabalhos em espera",
    lastBackup: "Último backup",
    noBackup: "Nenhum concluído ainda",
    backupKey: "Chave privada dos backups confirmada",
    planBackups: "Configurar backups",
    lastUpdate: "Última atualização",
    fromTo: (from: string | null, to: string) => (from === null ? `os plugins do ${to}` : `de ${from} para ${to}`),
    backupBefore: "Backup antes da última atualização",
  },
  first: {
    all: "Todas as etapas",
    required: "Obrigatório",
    done: "Configurado",
    later: "Opcional",
    open: "Não configurado",
    item: "Item",
    now: "Valor atual",
    changed: "Alterado",
    ofAll: (done, all) => `${done} / ${all}`,
    on: "Ligado",
    off: "Desligado",
    store: "Loja",
    stores: { open: "Aberta", closed: "Fechada", unopened: "Não aberta" },
    openStore: "Abrir a loja",
    opened: "Loja aberta",
    importing: "Importar contas dos servidores",
    moving: "Migrar de outro sistema",
    version: "Versão",
    company: {
      details: "Dados",
      taxes: "Impostos",
      rate: "Alíquota padrão",
      vat: "Cobrar imposto sobre valor agregado",
      ours: "Alíquota da empresa",
      logo: "Logotipo",
      file: "Arquivo",
    },
    mail: { sending: "Envio", connection: "Conexão", dns: "DNS" },
    payment: { kind: "Tipo", automatic: "Pagamento automático", charges: "Possível", never: "Não", on: "Usar" },
    product: { about: "Produto", cycle: "Ciclo de cobrança", addCycle: "Adicionar ciclo", setup: "Configuração" },
    test: "Modo de teste",
    /** What of a step is not there yet. */
    lacks: (what) => `Falta: ${what}`,
    missing: { unionTaxes: "outros países da UE", serverAnswer: "conexão", extensionPrice: "preço" },
    left: (steps: Count) =>
      plural(steps, {
        one: `${steps.text} etapa obrigatória pendente`,
        many: `${steps.text} etapas obrigatórias pendentes`,
        other: `${steps.text} etapas obrigatórias pendentes`,
      }),
    go: "Mostrar primeiros passos",
    step: {
      company: "Empresa",
      security: "Acesso em duas etapas",
      mail: "E-mails",
      currencies: "Moedas",
      payment: "Formas de pagamento",
      server: "Servidores",
      product: "Produtos",
      registrar: "Registradores",
      extensions: "Extensões de domínio",
      backups: "Backups",
      colleagues: "Equipe",
    },
  },
};
