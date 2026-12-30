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
    [
      "Steps",
      "In each line a number of services and the commission in percent from there on: 10 15",
      "Also for renewals",
    ],
    ({ from, rate }) => `${Money.percentage("en", rate)} from ${from} referred services on`,
  ),
  de: words(
    "Steigende Provisionen",
    "Provisionen, die mit der Zahl der vermittelten Dienste steigen",
    [
      "Staffel",
      "Je Zeile eine Zahl von Diensten und die Provision in Prozent ab dort: 10 15",
      "Auch für Verlängerungen",
    ],
    ({ from, rate }) => `${Money.percentage("de", rate)} ab ${from} vermittelten Diensten`,
  ),
  fr: words(
    "Commissions progressives",
    "Des commissions qui augmentent avec le nombre de services apportés",
    [
      "Paliers",
      "Par ligne, un nombre de services et la commission en pour cent à partir de là : 10 15",
      "Aussi pour les renouvellements",
    ],
    ({ from, rate }) => `${Money.percentage("fr", rate)} à partir de ${from} services apportés`,
  ),
  "pt-BR": words(
    "Comissões progressivas",
    "Comissões que aumentam com o número de serviços indicados",
    [
      "Faixas",
      "Em cada linha, uma quantidade de serviços e a comissão em % a partir dela: 10 15",
      "Também nas renovações",
    ],
    ({ from, rate }) => `${Money.percentage("pt-BR", rate)} a partir de ${from} serviços indicados`,
  ),
  ja: words(
    "段階式の報酬",
    "紹介したサービスの数に応じて上がる報酬",
    ["段階", "1行にサービス数とその数からの報酬率（%）: 10 15", "更新にも適用"],
    ({ from, rate }) => `紹介サービス ${from} 件以上で ${Money.percentage("ja", rate)}`,
  ),
  "zh-Hans": words(
    "阶梯佣金",
    "佣金随推荐服务数量递增",
    ["档位", "每行一个服务数量及从该数量起的佣金百分比：10 15", "续费同样适用"],
    ({ from, rate }) => `推荐服务满 ${from} 项为 ${Money.percentage("zh-Hans", rate)}`,
  ),
  "zh-Hant": words(
    "階梯佣金",
    "佣金隨推薦服務數量遞增",
    ["級距", "每行一個服務數量及從該數量起的佣金百分比：10 15", "續費同樣適用"],
    ({ from, rate }) => `推薦服務滿 ${from} 項為 ${Money.percentage("zh-Hant", rate)}`,
  ),
});

export const stepOf = (step: Step) => Plugin.translated(texts, ({ reached }) => reached?.(step));
