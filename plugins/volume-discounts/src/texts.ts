/** What the plugin says, in every language of wsctl. */
import { Money, Plugin } from "@nmnmcc/wsctl/plugin";

/** The step that somebody has reached. */
interface Step {
  readonly from: number;
  readonly rate: Money.Rate.Rate;
}

export const texts = Plugin.texts({
  en: {
    about: "Lower prices for larger numbers of products and domains, and for large orders",
    deciders: {
      "product-volume": {
        label: "Products by number",
        about: "The more of a product somebody orders at once, the less each costs",
        settings: {
          steps: { label: "Steps", hint: "In each line a number and the discount in percent from there on: 10 5" },
        },
      },
      "domain-volume": {
        label: "Domains by number",
        about: "The more domains somebody has, the less each new one costs",
        settings: {
          steps: { label: "Steps", hint: "In each line a number and the discount in percent from there on: 10 5" },
          renewals: { label: "Also for renewals" },
        },
      },
      "order-volume": {
        label: "Large orders",
        about: "The more an order comes to, the less it costs",
        settings: {
          steps: { label: "Steps", hint: "In each line a sum and the discount in percent from there on: 500 5" },
          currency: { label: "Currency", hint: "EUR" },
        },
      },
    },
    from: ({ from, rate }: Step) => `${Money.percentage("en", rate)} off from ${from} on`,
    overall: ({ rate }: Step) => `${Money.percentage("en", rate)} off a large order`,
  },
  de: {
    about: "Niedrigere Preise für mehrere Produkte und Domains und für große Bestellungen",
    deciders: {
      "product-volume": {
        label: "Produkte nach Anzahl",
        about: "Je mehr von einem Produkt auf einmal bestellt wird, desto weniger kostet jedes",
        settings: { steps: { label: "Staffel", hint: "Je Zeile eine Anzahl und der Rabatt in Prozent ab dort: 10 5" } },
      },
      "domain-volume": {
        label: "Domains nach Anzahl",
        about: "Je mehr Domains jemand hat, desto weniger kostet jede neue",
        settings: {
          steps: { label: "Staffel", hint: "Je Zeile eine Anzahl und der Rabatt in Prozent ab dort: 10 5" },
          renewals: { label: "Auch für Verlängerungen" },
        },
      },
      "order-volume": {
        label: "Große Bestellungen",
        about: "Je höher die Summe einer Bestellung, desto weniger kostet sie",
        settings: {
          steps: { label: "Staffel", hint: "Je Zeile eine Summe und der Rabatt in Prozent ab dort: 500 5" },
          currency: { label: "Währung", hint: "EUR" },
        },
      },
    },
    from: ({ from, rate }) => `${Money.percentage("de", rate)} Rabatt ab ${from} Stück`,
    overall: ({ rate }) => `${Money.percentage("de", rate)} Rabatt auf eine große Bestellung`,
  },
  fr: {
    about: "Des prix plus bas pour plusieurs produits ou noms de domaine et pour les grosses commandes",
    deciders: {
      "product-volume": {
        label: "Produits par quantité",
        about: "Plus un produit est commandé en nombre, moins chacun coûte",
        settings: {
          steps: { label: "Paliers", hint: "Par ligne, un nombre et la remise en pour cent à partir de là : 10 5" },
        },
      },
      "domain-volume": {
        label: "Noms de domaine par quantité",
        about: "Plus un client a de noms de domaine, moins chaque nouveau coûte",
        settings: {
          steps: { label: "Paliers", hint: "Par ligne, un nombre et la remise en pour cent à partir de là : 10 5" },
          renewals: { label: "Aussi pour les renouvellements" },
        },
      },
      "order-volume": {
        label: "Grosses commandes",
        about: "Plus le total d’une commande est élevé, moins elle coûte",
        settings: {
          steps: { label: "Paliers", hint: "Par ligne, un total et la remise en pour cent à partir de là : 500 5" },
          currency: { label: "Devise", hint: "EUR" },
        },
      },
    },
    from: ({ from, rate }) => `${Money.percentage("fr", rate)} de remise à partir de ${from}`,
    overall: ({ rate }) => `${Money.percentage("fr", rate)} de remise sur une grosse commande`,
  },
  "pt-BR": {
    about: "Preços menores para vários produtos e domínios e para pedidos grandes",
    deciders: {
      "product-volume": {
        label: "Produtos por quantidade",
        about: "Quanto mais unidades de um produto em um pedido, menos cada uma custa",
        settings: {
          steps: { label: "Faixas", hint: "Em cada linha, uma quantidade e o desconto em % a partir dela: 10 5" },
        },
      },
      "domain-volume": {
        label: "Domínios por quantidade",
        about: "Quanto mais domínios um cliente tem, menos cada novo custa",
        settings: {
          steps: { label: "Faixas", hint: "Em cada linha, uma quantidade e o desconto em % a partir dela: 10 5" },
          renewals: { label: "Também nas renovações" },
        },
      },
      "order-volume": {
        label: "Pedidos grandes",
        about: "Quanto maior o total de um pedido, menos ele custa",
        settings: {
          steps: { label: "Faixas", hint: "Em cada linha, um total e o desconto em % a partir dele: 500 5" },
          currency: { label: "Moeda", hint: "BRL" },
        },
      },
    },
    from: ({ from, rate }) => `${Money.percentage("pt-BR", rate)} de desconto a partir de ${from}`,
    overall: ({ rate }) => `${Money.percentage("pt-BR", rate)} de desconto em um pedido grande`,
  },
  ja: {
    about: "商品やドメインのまとめ買いと高額注文の割引",
    deciders: {
      "product-volume": {
        label: "商品の数量割引",
        about: "同じ商品の注文数が多いほど単価を割引",
        settings: { steps: { label: "段階", hint: "1行に数量とその数量からの割引率（%）: 10 5" } },
      },
      "domain-volume": {
        label: "ドメインの数量割引",
        about: "保有ドメインが多いほど新しいドメインを割引",
        settings: {
          steps: { label: "段階", hint: "1行に数量とその数量からの割引率（%）: 10 5" },
          renewals: { label: "更新にも適用" },
        },
      },
      "order-volume": {
        label: "高額注文の割引",
        about: "注文の合計が大きいほど全体を割引",
        settings: {
          steps: { label: "段階", hint: "1行に合計金額とその金額からの割引率（%）: 50000 5" },
          currency: { label: "通貨", hint: "JPY" },
        },
      },
    },
    from: ({ from, rate }) => `${from} 個以上で ${Money.percentage("ja", rate)} 割引`,
    overall: ({ rate }) => `高額注文の割引 ${Money.percentage("ja", rate)}`,
  },
  "zh-Hans": {
    about: "批量购买产品和域名以及大额订单的折扣",
    deciders: {
      "product-volume": {
        label: "产品数量折扣",
        about: "一次订购同一产品的数量越多，单价越低",
        settings: { steps: { label: "档位", hint: "每行一个数量及从该数量起的折扣百分比：10 5" } },
      },
      "domain-volume": {
        label: "域名数量折扣",
        about: "客户拥有的域名越多，新域名的价格越低",
        settings: {
          steps: { label: "档位", hint: "每行一个数量及从该数量起的折扣百分比：10 5" },
          renewals: { label: "续费同样适用" },
        },
      },
      "order-volume": {
        label: "大额订单折扣",
        about: "订单总额越高，折扣越多",
        settings: {
          steps: { label: "档位", hint: "每行一个总额及从该总额起的折扣百分比：500 5" },
          currency: { label: "货币", hint: "CNY" },
        },
      },
    },
    from: ({ from, rate }) => `满 ${from} 个减 ${Money.percentage("zh-Hans", rate)}`,
    overall: ({ rate }) => `大额订单减 ${Money.percentage("zh-Hans", rate)}`,
  },
  "zh-Hant": {
    about: "大量購買產品和網域以及大額訂單的折扣",
    deciders: {
      "product-volume": {
        label: "產品數量折扣",
        about: "一次訂購同一產品的數量越多，單價越低",
        settings: { steps: { label: "級距", hint: "每行一個數量及從該數量起的折扣百分比：10 5" } },
      },
      "domain-volume": {
        label: "網域數量折扣",
        about: "客戶擁有的網域越多，新網域的價格越低",
        settings: {
          steps: { label: "級距", hint: "每行一個數量及從該數量起的折扣百分比：10 5" },
          renewals: { label: "續費同樣適用" },
        },
      },
      "order-volume": {
        label: "大額訂單折扣",
        about: "訂單總額越高，折扣越多",
        settings: {
          steps: { label: "級距", hint: "每行一個總額及從該總額起的折扣百分比：500 5" },
          currency: { label: "貨幣", hint: "TWD" },
        },
      },
    },
    from: ({ from, rate }) => `滿 ${from} 個減 ${Money.percentage("zh-Hant", rate)}`,
    overall: ({ rate }) => `大額訂單減 ${Money.percentage("zh-Hant", rate)}`,
  },
});

export const lessFrom = (step: Step) => Plugin.translated(texts, ({ from }) => from?.(step));
export const lessOverall = (step: Step) => Plugin.translated(texts, ({ overall }) => overall?.(step));
