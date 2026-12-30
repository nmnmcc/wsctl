/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly endpoint: string;
  readonly endpointHint: string;
  readonly account: string;
  readonly key: string;
  readonly keyHint: string;
  readonly container: string;
  readonly prefix: string;
  readonly prefixHint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, account, container, endpoint, endpointHint, key, keyHint, prefix, prefixHint }: Said) => ({
  about,
  fileStores: {
    "azure-blob": {
      label: "Azure Blob Storage",
      about,
      settings: {
        endpoint: { label: endpoint, hint: endpointHint },
        account: { label: account },
        key: { label: key, hint: keyHint },
        container: { label: container },
        prefix: { label: prefix, hint: prefixHint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Containers of a storage account at Microsoft Azure",
    endpoint: "Address of the Blob service",
    endpointHint: "Such as https://example.blob.core.windows.net",
    account: "Storage account",
    key: "Account key",
    keyHint: "In the Azure portal under “Access keys”",
    container: "Container",
    prefix: "Name prefix",
    prefixHint: "Such as wsctl/",
  }),
  "zh-Hans": words({
    about: "Microsoft Azure 存储帐户中的容器",
    endpoint: "Blob 服务地址",
    endpointHint: "例如 https://example.blob.core.windows.net",
    account: "存储帐户",
    key: "帐户密钥",
    keyHint: "位于 Azure 门户的“访问密钥”中",
    container: "容器",
    prefix: "名称前缀",
    prefixHint: "例如 wsctl/",
  }),
  "zh-Hant": words({
    about: "Microsoft Azure 儲存體帳戶中的容器",
    endpoint: "Blob 服務位址",
    endpointHint: "例如 https://example.blob.core.windows.net",
    account: "儲存體帳戶",
    key: "帳戶金鑰",
    keyHint: "位於 Azure 入口網站的「存取金鑰」中",
    container: "容器",
    prefix: "名稱前綴",
    prefixHint: "例如 wsctl/",
  }),
  ja: words({
    about: "Microsoft Azure のストレージ アカウントにあるコンテナー",
    endpoint: "Blob service のアドレス",
    endpointHint: "例：https://example.blob.core.windows.net",
    account: "ストレージ アカウント",
    key: "アカウント キー",
    keyHint: "Azure portal の「アクセス キー」に表示",
    container: "コンテナー",
    prefix: "名前の接頭辞",
    prefixHint: "例：wsctl/",
  }),
  de: words({
    about: "Container eines Speicherkontos bei Microsoft Azure",
    endpoint: "Adresse des Blob-Diensts",
    endpointHint: "Zum Beispiel https://example.blob.core.windows.net",
    account: "Speicherkonto",
    key: "Kontoschlüssel",
    keyHint: "Im Azure-Portal unter „Zugriffsschlüssel“",
    container: "Container",
    prefix: "Namenspräfix",
    prefixHint: "Zum Beispiel wsctl/",
  }),
  fr: words({
    about: "Conteneurs d’un compte de stockage chez Microsoft Azure",
    endpoint: "Adresse du service Blob",
    endpointHint: "Par exemple https://example.blob.core.windows.net",
    account: "Compte de stockage",
    key: "Clé du compte",
    keyHint: "Dans le portail Azure, sous « Clés d’accès »",
    container: "Conteneur",
    prefix: "Préfixe des noms",
    prefixHint: "Par exemple wsctl/",
  }),
  "pt-BR": words({
    about: "Contêineres de uma conta de armazenamento no Microsoft Azure",
    endpoint: "Endereço do serviço Blob",
    endpointHint: "Por exemplo https://example.blob.core.windows.net",
    account: "Conta de armazenamento",
    key: "Chave da conta",
    keyHint: "No portal do Azure, em “Chaves de acesso”",
    container: "Contêiner",
    prefix: "Prefixo dos nomes",
    prefixHint: "Por exemplo wsctl/",
  }),
});
