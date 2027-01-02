import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("pt-BR");

export const search: StaffTexts["search"] = {
  label: "Pesquisar em tudo",
  found: (count: Count) =>
    plural(count, {
      one: `${count.text} resultado`,
      many: `${count.text} de resultados`,
      other: `${count.text} resultados`,
    }),
  pages: "Páginas",
  cards: "Cartões salvos",
  contacts: "Contatos",
  tooShort: "Pelo menos três letras",
  nothing: "Nenhum resultado",
  all: "Mostrar todos os resultados",
  allOf: (count: Count) =>
    plural(count, {
      one: `Mostrar ${count.text} resultado`,
      many: `Mostrar os ${count.text} de resultados`,
      other: `Mostrar os ${count.text} resultados`,
    }),
  nouns: { contact: "Contato", payment: "Pagamento", card: "Cartão salvo", mistake: "Erro do wsctl" },
  changed: "Última atividade",
  atLeast: (count) => `${count}+`,
};
