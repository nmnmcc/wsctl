/** What the plugin says, in every language of wsctl. */
import { Money, Plugin } from "@nmnmcc/wsctl/plugin";

/** The step that an affiliate has reached. */
interface Step {
  readonly from: number;
  readonly rate: Money.Rate.Rate;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = (
  label: string,
  about: string,
  [step, hint, renewals]: readonly [string, string, string],
  reached: (step: Step) => string,
) => ({
  about,
  deciders: {
    "affiliate-steps": {
      label,
      about,
      settings: { steps: { label: step, hint }, renewals: { label: renewals } },
    },
  },
  reached,
});

export const texts = Plugin.texts({
  en: words(
    "Rising commissions",
    "Commissions that rise with the number of referred services",
    ["Steps", "By referred services", "Also for renewals"],
    ({ from, rate }) => `${Money.percentage("en", rate)} from ${from} referred services on`,
  ),
  de: words(
    "Steigende Provisionen",
    "Provisionen, die mit der Zahl der vermittelten Dienste steigen",
    ["Staffel", "Nach Zahl der vermittelten Dienste", "Auch für Verlängerungen"],
    ({ from, rate }) => `${Money.percentage("de", rate)} ab ${from} vermittelten Diensten`,
  ),
  fr: words(
    "Commissions progressives",
    "Des commissions qui augmentent avec le nombre de services apportés",
    ["Paliers", "Selon le nombre de services apportés", "Aussi pour les renouvellements"],
    ({ from, rate }) => `${Money.percentage("fr", rate)} à partir de ${from} services apportés`,
  ),
  "pt-BR": words(
    "Comissões progressivas",
    "Comissões que aumentam com o número de serviços indicados",
    ["Faixas", "Pelo número de serviços indicados", "Também nas renovações"],
    ({ from, rate }) => `${Money.percentage("pt-BR", rate)} a partir de ${from} serviços indicados`,
  ),
  ja: words(
    "段階式の報酬",
    "紹介したサービスの数に応じて上がる報酬",
    ["段階", "紹介したサービスの数", "更新にも適用"],
    ({ from, rate }) => `紹介サービス ${from} 件以上で ${Money.percentage("ja", rate)}`,
  ),
  "zh-Hans": words(
    "阶梯佣金",
    "佣金随推荐服务数量递增",
    ["档位", "按推荐服务数量", "续费同样适用"],
    ({ from, rate }) => `推荐服务满 ${from} 项为 ${Money.percentage("zh-Hans", rate)}`,
  ),
  "zh-Hant": words(
    "階梯佣金",
    "佣金隨推薦服務數量遞增",
    ["級距", "依推薦服務數量", "續費同樣適用"],
    ({ from, rate }) => `推薦服務滿 ${from} 項為 ${Money.percentage("zh-Hant", rate)}`,
  ),
});

export const stepOf = (step: Step) => Plugin.translated(texts, ({ reached }) => reached?.(step));
