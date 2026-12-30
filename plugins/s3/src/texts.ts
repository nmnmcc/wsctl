/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly endpoint: string;
  readonly endpointHint: string;
  readonly region: string;
  readonly regionHint: string;
  readonly bucket: string;
  readonly prefix: string;
  readonly prefixHint: string;
  readonly pathStyle: string;
  readonly accessKey: string;
  readonly secretKey: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  accessKey,
  bucket,
  endpoint,
  endpointHint,
  pathStyle,
  prefix,
  prefixHint,
  region,
  regionHint,
  secretKey,
}: Said) => ({
  about,
  fileStores: {
    s3: {
      label: "Amazon S3",
      about,
      settings: {
        endpoint: { label: endpoint, hint: endpointHint },
        region: { label: region, hint: regionHint },
        bucket: { label: bucket },
        prefix: { label: prefix, hint: prefixHint },
        pathStyle: { label: pathStyle },
        accessKey: { label: accessKey },
        secretKey: { label: secretKey },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Buckets of Amazon S3 and of services with the same API",
    endpoint: "Service address",
    endpointHint: "Such as https://s3.eu-central-1.amazonaws.com",
    region: "Region",
    regionHint: "Such as eu-central-1; without regions: us-east-1",
    bucket: "Bucket",
    prefix: "Name prefix",
    prefixHint: "Such as wsctl/",
    pathStyle: "Bucket in the path",
    accessKey: "Access key",
    secretKey: "Secret key",
  }),
  "zh-Hans": words({
    about: "Amazon S3 及 API 相同的服务的存储桶",
    endpoint: "服务地址",
    endpointHint: "例如 https://s3.eu-central-1.amazonaws.com",
    region: "区域",
    regionHint: "例如 eu-central-1；没有区域时：us-east-1",
    bucket: "存储桶",
    prefix: "名称前缀",
    prefixHint: "例如 wsctl/",
    pathStyle: "在路径中指定存储桶",
    accessKey: "访问密钥",
    secretKey: "私有密钥",
  }),
  "zh-Hant": words({
    about: "Amazon S3 及 API 相同的服務的儲存桶",
    endpoint: "服務位址",
    endpointHint: "例如 https://s3.eu-central-1.amazonaws.com",
    region: "區域",
    regionHint: "例如 eu-central-1；沒有區域時：us-east-1",
    bucket: "儲存桶",
    prefix: "名稱前綴",
    prefixHint: "例如 wsctl/",
    pathStyle: "在路徑中指定儲存桶",
    accessKey: "存取金鑰",
    secretKey: "私密金鑰",
  }),
  ja: words({
    about: "Amazon S3 および同じ API を持つサービスのバケット",
    endpoint: "サービスのアドレス",
    endpointHint: "例：https://s3.eu-central-1.amazonaws.com",
    region: "リージョン",
    regionHint: "例：eu-central-1、リージョンなし：us-east-1",
    bucket: "バケット",
    prefix: "名前の接頭辞",
    prefixHint: "例：wsctl/",
    pathStyle: "パス形式でバケットを指定",
    accessKey: "アクセスキー",
    secretKey: "シークレットキー",
  }),
  de: words({
    about: "Buckets von Amazon S3 und von Diensten mit derselben API",
    endpoint: "Adresse des Dienstes",
    endpointHint: "Zum Beispiel https://s3.eu-central-1.amazonaws.com",
    region: "Region",
    regionHint: "Zum Beispiel eu-central-1; ohne Regionen: us-east-1",
    bucket: "Bucket",
    prefix: "Namenspräfix",
    prefixHint: "Zum Beispiel wsctl/",
    pathStyle: "Bucket im Pfad",
    accessKey: "Zugriffsschlüssel",
    secretKey: "Geheimer Schlüssel",
  }),
  fr: words({
    about: "Compartiments d’Amazon S3 et des services dotés de la même API",
    endpoint: "Adresse du service",
    endpointHint: "Par exemple https://s3.eu-central-1.amazonaws.com",
    region: "Région",
    regionHint: "Par exemple eu-central-1 ; sans régions : us-east-1",
    bucket: "Compartiment",
    prefix: "Préfixe des noms",
    prefixHint: "Par exemple wsctl/",
    pathStyle: "Compartiment dans le chemin",
    accessKey: "Clé d’accès",
    secretKey: "Clé secrète",
  }),
  "pt-BR": words({
    about: "Buckets do Amazon S3 e de serviços com a mesma API",
    endpoint: "Endereço do serviço",
    endpointHint: "Por exemplo https://s3.eu-central-1.amazonaws.com",
    region: "Região",
    regionHint: "Por exemplo eu-central-1; sem regiões: us-east-1",
    bucket: "Bucket",
    prefix: "Prefixo dos nomes",
    prefixHint: "Por exemplo wsctl/",
    pathStyle: "Bucket no caminho",
    accessKey: "Chave de acesso",
    secretKey: "Chave secreta",
  }),
});
