/**
 * The plugins that come with wsctl, in the order in which they load. They are
 * part of its source, and the server and the demo have the same.
 */
import adyenPlugin from "@nmnmcc/wsctl-adyen";
import affiliateStepsPlugin from "@nmnmcc/wsctl-affiliate-steps";
import alipayPlugin from "@nmnmcc/wsctl-alipay";
import alipayGlobalPlugin from "@nmnmcc/wsctl-alipay-global";
import authorizeNetPlugin from "@nmnmcc/wsctl-authorize-net";
import avalaraPlugin from "@nmnmcc/wsctl-avalara";
import azureBlobPlugin from "@nmnmcc/wsctl-azure-blob";
import bankTransferPlugin from "@nmnmcc/wsctl-bank-transfer";
import blestaPlugin from "@nmnmcc/wsctl-blesta";
import brevoPlugin from "@nmnmcc/wsctl-brevo";
import brregPlugin from "@nmnmcc/wsctl-brreg";
import btcpayPlugin from "@nmnmcc/wsctl-btcpay";
import centralnicPlugin from "@nmnmcc/wsctl-centralnic";
import clientexecPlugin from "@nmnmcc/wsctl-clientexec";
import cpanelPlugin from "@nmnmcc/wsctl-cpanel";
import cyberpanelPlugin from "@nmnmcc/wsctl-cyberpanel";
import directadminPlugin from "@nmnmcc/wsctl-directadmin";
import duoPlugin from "@nmnmcc/wsctl-duo";
import efacturaPlugin from "@nmnmcc/wsctl-efactura";
import einvoicebePlugin from "@nmnmcc/wsctl-einvoicebe";
import enhancePlugin from "@nmnmcc/wsctl-enhance";
import enomPlugin from "@nmnmcc/wsctl-enom";
import eppPlugin from "@nmnmcc/wsctl-epp";
import facturePlugin from "@nmnmcc/wsctl-facture";
import fossbillingPlugin from "@nmnmcc/wsctl-fossbilling";
import fraudlabsproPlugin from "@nmnmcc/wsctl-fraudlabspro";
import gocardlessPlugin from "@nmnmcc/wsctl-gocardless";
import gogetsslPlugin from "@nmnmcc/wsctl-gogetssl";
import hcaptchaPlugin from "@nmnmcc/wsctl-hcaptcha";
import hestiacpPlugin from "@nmnmcc/wsctl-hestiacp";
import hetznerPlugin from "@nmnmcc/wsctl-hetzner";
import hmrcPlugin from "@nmnmcc/wsctl-hmrc";
import hostbillPlugin from "@nmnmcc/wsctl-hostbill";
import interworxPlugin from "@nmnmcc/wsctl-interworx";
import irpPlugin from "@nmnmcc/wsctl-irp";
import ispconfigPlugin from "@nmnmcc/wsctl-ispconfig";
import keyhelpPlugin from "@nmnmcc/wsctl-keyhelp";
import ksefPlugin from "@nmnmcc/wsctl-ksef";
import lexwarePlugin from "@nmnmcc/wsctl-lexware";
import listmonkPlugin from "@nmnmcc/wsctl-listmonk";
import logicboxesPlugin from "@nmnmcc/wsctl-logicboxes";
import mauticPlugin from "@nmnmcc/wsctl-mautic";
import minfraudPlugin from "@nmnmcc/wsctl-minfraud";
import molliePlugin from "@nmnmcc/wsctl-mollie";
import moneybirdPlugin from "@nmnmcc/wsctl-moneybird";
import namecheapPlugin from "@nmnmcc/wsctl-namecheap";
import namesiloPlugin from "@nmnmcc/wsctl-namesilo";
import openExchangeRatesPlugin from "@nmnmcc/wsctl-open-exchange-rates";
import openproviderPlugin from "@nmnmcc/wsctl-openprovider";
import opensrsPlugin from "@nmnmcc/wsctl-opensrs";
import openstackPlugin from "@nmnmcc/wsctl-openstack";
import ownSystemPlugin from "@nmnmcc/wsctl-own-system";
import patiencePlugin from "@nmnmcc/wsctl-patience";
import paypalPlugin from "@nmnmcc/wsctl-paypal";
import pleskPlugin from "@nmnmcc/wsctl-plesk";
import postmarkPlugin from "@nmnmcc/wsctl-postmark";
import proxmoxPlugin from "@nmnmcc/wsctl-proxmox";
import pterodactylPlugin from "@nmnmcc/wsctl-pterodactyl";
import quickbooksPlugin from "@nmnmcc/wsctl-quickbooks";
import razorpayPlugin from "@nmnmcc/wsctl-razorpay";
import recaptchaPlugin from "@nmnmcc/wsctl-recaptcha";
import s3Plugin from "@nmnmcc/wsctl-s3";
import sdiPlugin from "@nmnmcc/wsctl-sdi";
import sepaDebitPlugin from "@nmnmcc/wsctl-sepa-debit";
import sevdeskPlugin from "@nmnmcc/wsctl-sevdesk";
import solusvm1Plugin from "@nmnmcc/wsctl-solusvm1";
import solusvm2Plugin from "@nmnmcc/wsctl-solusvm2";
import spanishPlugin from "@nmnmcc/wsctl-spanish";
import squarePlugin from "@nmnmcc/wsctl-square";
import stripePlugin from "@nmnmcc/wsctl-stripe";
import taxjarPlugin from "@nmnmcc/wsctl-taxjar";
import tcadminPlugin from "@nmnmcc/wsctl-tcadmin";
import themesPlugin from "@nmnmcc/wsctl-themes";
import turnstilePlugin from "@nmnmcc/wsctl-turnstile";
import uidPlugin from "@nmnmcc/wsctl-uid";
import unionpayPlugin from "@nmnmcc/wsctl-unionpay";
import viesPlugin from "@nmnmcc/wsctl-vies";
import virtualizorPlugin from "@nmnmcc/wsctl-virtualizor";
import virtualminPlugin from "@nmnmcc/wsctl-virtualmin";
import volumeDiscountsPlugin from "@nmnmcc/wsctl-volume-discounts";
import wechatPayPlugin from "@nmnmcc/wsctl-wechat-pay";
import whmcsPlugin from "@nmnmcc/wsctl-whmcs";
import wisecpPlugin from "@nmnmcc/wsctl-wisecp";
import xeroPlugin from "@nmnmcc/wsctl-xero";
import yubikeyPlugin from "@nmnmcc/wsctl-yubikey";
import { Array, Result } from "effect";

import packageJson from "../../../package.json" with { type: "json" };
import type { Candidate } from "./Loader.ts";

const plugins = [
  ["@nmnmcc/wsctl-bank-transfer", bankTransferPlugin],
  ["@nmnmcc/wsctl-sepa-debit", sepaDebitPlugin],
  ["@nmnmcc/wsctl-stripe", stripePlugin],
  ["@nmnmcc/wsctl-paypal", paypalPlugin],
  ["@nmnmcc/wsctl-gocardless", gocardlessPlugin],
  ["@nmnmcc/wsctl-gogetssl", gogetsslPlugin],
  ["@nmnmcc/wsctl-mollie", molliePlugin],
  ["@nmnmcc/wsctl-authorize-net", authorizeNetPlugin],
  ["@nmnmcc/wsctl-adyen", adyenPlugin],
  ["@nmnmcc/wsctl-square", squarePlugin],
  ["@nmnmcc/wsctl-razorpay", razorpayPlugin],
  ["@nmnmcc/wsctl-btcpay", btcpayPlugin],
  ["@nmnmcc/wsctl-alipay", alipayPlugin],
  ["@nmnmcc/wsctl-alipay-global", alipayGlobalPlugin],
  ["@nmnmcc/wsctl-wechat-pay", wechatPayPlugin],
  ["@nmnmcc/wsctl-unionpay", unionpayPlugin],
  ["@nmnmcc/wsctl-vies", viesPlugin],
  ["@nmnmcc/wsctl-hmrc", hmrcPlugin],
  ["@nmnmcc/wsctl-brreg", brregPlugin],
  ["@nmnmcc/wsctl-uid", uidPlugin],
  ["@nmnmcc/wsctl-taxjar", taxjarPlugin],
  ["@nmnmcc/wsctl-ksef", ksefPlugin],
  ["@nmnmcc/wsctl-avalara", avalaraPlugin],
  ["@nmnmcc/wsctl-sdi", sdiPlugin],
  ["@nmnmcc/wsctl-facture", facturePlugin],
  ["@nmnmcc/wsctl-irp", irpPlugin],
  ["@nmnmcc/wsctl-efactura", efacturaPlugin],
  ["@nmnmcc/wsctl-open-exchange-rates", openExchangeRatesPlugin],
  ["@nmnmcc/wsctl-postmark", postmarkPlugin],
  ["@nmnmcc/wsctl-lexware", lexwarePlugin],
  ["@nmnmcc/wsctl-sevdesk", sevdeskPlugin],
  ["@nmnmcc/wsctl-moneybird", moneybirdPlugin],
  ["@nmnmcc/wsctl-xero", xeroPlugin],
  ["@nmnmcc/wsctl-quickbooks", quickbooksPlugin],
  ["@nmnmcc/wsctl-brevo", brevoPlugin],
  ["@nmnmcc/wsctl-listmonk", listmonkPlugin],
  ["@nmnmcc/wsctl-mautic", mauticPlugin],
  ["@nmnmcc/wsctl-minfraud", minfraudPlugin],
  ["@nmnmcc/wsctl-fraudlabspro", fraudlabsproPlugin],
  ["@nmnmcc/wsctl-hcaptcha", hcaptchaPlugin],
  ["@nmnmcc/wsctl-turnstile", turnstilePlugin],
  ["@nmnmcc/wsctl-recaptcha", recaptchaPlugin],
  ["@nmnmcc/wsctl-yubikey", yubikeyPlugin],
  ["@nmnmcc/wsctl-duo", duoPlugin],
  ["@nmnmcc/wsctl-s3", s3Plugin],
  ["@nmnmcc/wsctl-azure-blob", azureBlobPlugin],
  ["@nmnmcc/wsctl-whmcs", whmcsPlugin],
  ["@nmnmcc/wsctl-hostbill", hostbillPlugin],
  ["@nmnmcc/wsctl-fossbilling", fossbillingPlugin],
  ["@nmnmcc/wsctl-blesta", blestaPlugin],
  ["@nmnmcc/wsctl-clientexec", clientexecPlugin],
  ["@nmnmcc/wsctl-wisecp", wisecpPlugin],
  ["@nmnmcc/wsctl-cpanel", cpanelPlugin],
  ["@nmnmcc/wsctl-cyberpanel", cyberpanelPlugin],
  ["@nmnmcc/wsctl-plesk", pleskPlugin],
  ["@nmnmcc/wsctl-directadmin", directadminPlugin],
  ["@nmnmcc/wsctl-enhance", enhancePlugin],
  ["@nmnmcc/wsctl-hestiacp", hestiacpPlugin],
  ["@nmnmcc/wsctl-keyhelp", keyhelpPlugin],
  ["@nmnmcc/wsctl-ispconfig", ispconfigPlugin],
  ["@nmnmcc/wsctl-interworx", interworxPlugin],
  ["@nmnmcc/wsctl-virtualmin", virtualminPlugin],
  ["@nmnmcc/wsctl-own-system", ownSystemPlugin],
  ["@nmnmcc/wsctl-proxmox", proxmoxPlugin],
  ["@nmnmcc/wsctl-virtualizor", virtualizorPlugin],
  ["@nmnmcc/wsctl-solusvm1", solusvm1Plugin],
  ["@nmnmcc/wsctl-solusvm2", solusvm2Plugin],
  ["@nmnmcc/wsctl-hetzner", hetznerPlugin],
  ["@nmnmcc/wsctl-openstack", openstackPlugin],
  ["@nmnmcc/wsctl-pterodactyl", pterodactylPlugin],
  ["@nmnmcc/wsctl-tcadmin", tcadminPlugin],
  ["@nmnmcc/wsctl-namecheap", namecheapPlugin],
  ["@nmnmcc/wsctl-namesilo", namesiloPlugin],
  ["@nmnmcc/wsctl-logicboxes", logicboxesPlugin],
  ["@nmnmcc/wsctl-opensrs", opensrsPlugin],
  ["@nmnmcc/wsctl-enom", enomPlugin],
  ["@nmnmcc/wsctl-centralnic", centralnicPlugin],
  ["@nmnmcc/wsctl-openprovider", openproviderPlugin],
  ["@nmnmcc/wsctl-epp", eppPlugin],
  ["@nmnmcc/wsctl-einvoicebe", einvoicebePlugin],
  ["@nmnmcc/wsctl-affiliate-steps", affiliateStepsPlugin],
  ["@nmnmcc/wsctl-patience", patiencePlugin],
  ["@nmnmcc/wsctl-volume-discounts", volumeDiscountsPlugin],
  ["@nmnmcc/wsctl-spanish", spanishPlugin],
  ["@nmnmcc/wsctl-themes", themesPlugin],
] as const;

/** They have the version of wsctl, as they come with it. Where they lie is known where there are files. */
export const bundled: ReadonlyArray<Candidate> = Array.map(plugins, ([origin, plugin]) => ({
  source: "bundled",
  origin,
  version: packageJson.version,
  directory: null,
  exported: Result.succeed(plugin),
}));
