/** What customers do with the programs of their websites: WordPress, databases, accounts for FTP, PHP and what is done again and again. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused, TooMany } from "../Errors.ts";
import { ServiceId } from "../Ids.ts";
import {
  FtpAccounts,
  NewDatabase,
  NewFtpAccount,
  NewSiteTask,
  NewWordPress,
  PasswordChange,
  PhpChoice,
  SiteDatabases,
  SitePhp,
  SiteTasks,
  SiteThing,
  WordPressSites,
} from "../SiteTools.ts";
import {
  AreaOfCustomer,
  Confirmed,
  CustomerAccess,
  CustomerIdentity,
  CustomerInPerson,
  NeedsOfCustomer,
  WithinWebsite,
} from "./Access.ts";

const error = [Refused, NotFound, TooMany];
const params = { id: ServiceId };

export class SiteToolsApi extends HttpApiGroup.make("siteTools")
  .add(
    /** Each WordPress of the website, as its panel tells. */
    HttpApiEndpoint.get("wordPress", "/services/:id/wordpress", { params, success: WordPressSites, error }),
    /** Has the panel install a WordPress in a folder of the website, or as the website itself. That can take a minute. */
    HttpApiEndpoint.post("installWordPress", "/services/:id/wordpress", {
      params,
      payload: NewWordPress,
      error,
    }).middleware(Confirmed),
    /** Answers with a link that signs the customer in to a WordPress once, as the one who looks after it. */
    HttpApiEndpoint.post("enterWordPress", "/services/:id/wordpress/:site/sign-ins", {
      params: { ...params, site: SiteThing },
      success: Schema.URLFromString,
      error,
    }).middleware(CustomerInPerson),
    /** Brings the newest version of a WordPress. Its themes and plugins stay as they are. */
    HttpApiEndpoint.post("updateWordPress", "/services/:id/wordpress/:site/updates", {
      params: { ...params, site: SiteThing },
      error,
    }).middleware(Confirmed),
    /** The databases of the website, and who gets into each. */
    HttpApiEndpoint.get("databases", "/services/:id/databases", { params, success: SiteDatabases, error }),
    /** Makes a database with a user of the same name, who may do everything in it. The panel puts its own before the name. */
    HttpApiEndpoint.post("addDatabase", "/services/:id/databases", { params, payload: NewDatabase, error }).middleware(
      Confirmed,
    ),
    /** Deletes a database with all that is in it, and with the users that get into no other one. */
    HttpApiEndpoint.delete("removeDatabase", "/services/:id/databases/:database", {
      params: { ...params, database: SiteThing },
      error,
    }).middleware(Confirmed),
    /** Gives a user of databases another password. Programs that use the old one have to be told. */
    HttpApiEndpoint.put("setDatabasePassword", "/services/:id/database-users/:user/password", {
      params: { ...params, user: SiteThing },
      payload: PasswordChange,
      error,
    }).middleware(Confirmed),
    /** The accounts that get to files of the website by FTP, beside that of the service itself. */
    HttpApiEndpoint.get("ftp", "/services/:id/ftp-accounts", { params, success: FtpAccounts, error }),
    /** Lets somebody get to a folder of the website by FTP. The panel puts its own before or after the name. */
    HttpApiEndpoint.post("addFtp", "/services/:id/ftp-accounts", { params, payload: NewFtpAccount, error }).middleware(
      Confirmed,
    ),
    /** Takes an account for FTP away. The files stay. */
    HttpApiEndpoint.delete("removeFtp", "/services/:id/ftp-accounts/:account", {
      params: { ...params, account: SiteThing },
      error,
    }).middleware(Confirmed),
    /** Gives an account for FTP another password. */
    HttpApiEndpoint.put("setFtpPassword", "/services/:id/ftp-accounts/:account/password", {
      params: { ...params, account: SiteThing },
      payload: PasswordChange,
      error,
    }).middleware(Confirmed),
    /** With which version of PHP the website runs, and with which others it could. */
    HttpApiEndpoint.get("php", "/services/:id/php", { params, success: SitePhp, error }),
    /** Has the website run with another version of PHP. */
    HttpApiEndpoint.put("choosePhp", "/services/:id/php", { params, payload: PhpChoice, error }).middleware(Confirmed),
    /** What the server does for the website again and again. */
    HttpApiEndpoint.get("tasks", "/services/:id/tasks", { params, success: SiteTasks, error }),
    /** Has the server run a command for the website again and again. */
    HttpApiEndpoint.post("addTask", "/services/:id/tasks", { params, payload: NewSiteTask, error }).middleware(
      Confirmed,
    ),
    /** Has the server stop that. */
    HttpApiEndpoint.delete("removeTask", "/services/:id/tasks/:task", {
      params: { ...params, task: SiteThing },
      error,
    }).middleware(Confirmed),
  )
  .annotateEndpoints(NeedsOfCustomer, "services.access")
  .annotate(AreaOfCustomer, "services")
  .annotate(WithinWebsite, "service")
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}
