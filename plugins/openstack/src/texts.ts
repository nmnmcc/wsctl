/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { openstack: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "OpenStack",
    about: "Machines in an OpenStack cloud, such as Virtuozzo Hybrid Infrastructure",
    access: { user: { name: { label: "ID of the application credential" }, secret: { label: "Its secret" } } },
    settings: {
      flavor: { label: "Flavor", hint: "Such as m1.small" },
      image: { label: "Image", hint: "Its name or its ID" },
      network: { label: "Network", hint: "Its name or its ID" },
      floatingNetwork: {
        label: "Network for floating IPs",
        hint: "From here every machine gets a public address, if its own network has none",
      },
      disk: { label: "Disk in GB", hint: "As a volume of its own; otherwise a machine has the disk of its flavor" },
      region: { label: "Region", hint: "Only for a cloud with several" },
      snapshots: { label: "Snapshots", hint: "How many a customer may have" },
    },
    kept: { id: { label: "Machine in the cloud", hint: "Its ID" }, region: { label: "Region" } },
  }),
  "zh-Hans": words({
    label: "OpenStack",
    about: "OpenStack 云中的机器，例如 Virtuozzo Hybrid Infrastructure",
    access: { user: { name: { label: "应用凭证的 ID" }, secret: { label: "应用凭证的密钥" } } },
    settings: {
      flavor: { label: "规格", hint: "例如 m1.small" },
      image: { label: "镜像", hint: "名称或 ID" },
      network: { label: "网络", hint: "名称或 ID" },
      floatingNetwork: { label: "浮动 IP 网络", hint: "若机器自身的网络没有公网地址，则从此网络获取" },
      disk: { label: "磁盘（GB）", hint: "作为独立的卷；留空则使用规格自带的磁盘" },
      region: { label: "区域", hint: "仅当云有多个区域时填写" },
      snapshots: { label: "快照数", hint: "客户最多可保留的数量" },
    },
    kept: { id: { label: "云中的机器", hint: "其 ID" }, region: { label: "区域" } },
  }),
  "zh-Hant": words({
    label: "OpenStack",
    about: "OpenStack 雲端中的機器，例如 Virtuozzo Hybrid Infrastructure",
    access: { user: { name: { label: "應用程式憑證的 ID" }, secret: { label: "應用程式憑證的密鑰" } } },
    settings: {
      flavor: { label: "規格", hint: "例如 m1.small" },
      image: { label: "映像檔", hint: "名稱或 ID" },
      network: { label: "網路", hint: "名稱或 ID" },
      floatingNetwork: { label: "浮動 IP 網路", hint: "若機器本身的網路沒有公開位址，則從此網路取得" },
      disk: { label: "磁碟（GB）", hint: "作為獨立的磁碟區；留空則使用規格內含的磁碟" },
      region: { label: "區域", hint: "僅當雲端有多個區域時填寫" },
      snapshots: { label: "快照數", hint: "客戶最多可保留的數量" },
    },
    kept: { id: { label: "雲端中的機器", hint: "其 ID" }, region: { label: "區域" } },
  }),
  ja: words({
    label: "OpenStack",
    about: "OpenStack クラウドのマシン（Virtuozzo Hybrid Infrastructure など）",
    access: {
      user: {
        name: { label: "アプリケーション認証情報の ID" },
        secret: { label: "アプリケーション認証情報のシークレット" },
      },
    },
    settings: {
      flavor: { label: "フレーバー", hint: "例：m1.small" },
      image: { label: "イメージ", hint: "名前または ID" },
      network: { label: "ネットワーク", hint: "名前または ID" },
      floatingNetwork: {
        label: "Floating IP のネットワーク",
        hint: "マシンのネットワークにグローバルアドレスがない場合、ここから割り当てます",
      },
      disk: {
        label: "ディスク（GB）",
        hint: "専用のボリュームとして作成します。空欄の場合はフレーバーのディスクを使います",
      },
      region: { label: "リージョン", hint: "複数あるクラウドでのみ指定します" },
      snapshots: { label: "スナップショット数", hint: "顧客が保持できる数" },
    },
    kept: { id: { label: "クラウド内のマシン", hint: "その ID" }, region: { label: "リージョン" } },
  }),
  de: words({
    label: "OpenStack",
    about: "Maschinen in einer Cloud mit OpenStack, etwa Virtuozzo Hybrid Infrastructure",
    access: {
      user: {
        name: { label: "ID der Anwendungszugangsdaten" },
        secret: { label: "Geheimnis der Anwendungszugangsdaten" },
      },
    },
    settings: {
      flavor: { label: "Flavor", hint: "Zum Beispiel m1.small" },
      image: { label: "Image", hint: "Name oder ID" },
      network: { label: "Netzwerk", hint: "Name oder ID" },
      floatingNetwork: {
        label: "Netzwerk für Floating IPs",
        hint: "Daraus erhält jede Maschine eine öffentliche Adresse, falls ihr eigenes Netzwerk keine hat",
      },
      disk: {
        label: "Festplatte in GB",
        hint: "Als eigenes Volume; sonst hat eine Maschine die Festplatte ihres Flavors",
      },
      region: { label: "Region", hint: "Nur bei einer Cloud mit mehreren" },
      snapshots: { label: "Snapshots", hint: "Höchstzahl je Kundenkonto" },
    },
    kept: { id: { label: "Maschine in der Cloud", hint: "Ihre ID" }, region: { label: "Region" } },
  }),
  fr: words({
    label: "OpenStack",
    about: "Machines dans un cloud OpenStack, comme Virtuozzo Hybrid Infrastructure",
    access: {
      user: {
        name: { label: "ID de l’identifiant d’application" },
        secret: { label: "Secret de l’identifiant d’application" },
      },
    },
    settings: {
      flavor: { label: "Gabarit", hint: "Par exemple m1.small" },
      image: { label: "Image", hint: "Son nom ou son ID" },
      network: { label: "Réseau", hint: "Son nom ou son ID" },
      floatingNetwork: {
        label: "Réseau des IP flottantes",
        hint: "Chaque machine en reçoit une adresse publique si son propre réseau n’en a pas",
      },
      disk: { label: "Disque en Go", hint: "Comme volume à part ; sinon, une machine a le disque de son gabarit" },
      region: { label: "Région", hint: "Seulement si le cloud en a plusieurs" },
      snapshots: { label: "Instantanés", hint: "Nombre maximal par compte client" },
    },
    kept: { id: { label: "Machine dans le cloud", hint: "Son ID" }, region: { label: "Région" } },
  }),
  "pt-BR": words({
    label: "OpenStack",
    about: "Máquinas em uma nuvem OpenStack, como a Virtuozzo Hybrid Infrastructure",
    access: {
      user: {
        name: { label: "ID da credencial de aplicação" },
        secret: { label: "Segredo da credencial de aplicação" },
      },
    },
    settings: {
      flavor: { label: "Flavor", hint: "Por exemplo m1.small" },
      image: { label: "Imagem", hint: "Nome ou ID" },
      network: { label: "Rede", hint: "Nome ou ID" },
      floatingNetwork: {
        label: "Rede dos IPs flutuantes",
        hint: "Dela cada máquina recebe um endereço público, se a própria rede não tiver um",
      },
      disk: { label: "Disco em GB", hint: "Como volume próprio; caso contrário, a máquina tem o disco do flavor" },
      region: { label: "Região", hint: "Somente para uma nuvem com várias" },
      snapshots: { label: "Snapshots", hint: "Quantos um cliente pode ter" },
    },
    kept: { id: { label: "Máquina na nuvem", hint: "O ID dela" }, region: { label: "Região" } },
  }),
});
