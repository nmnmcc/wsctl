import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as SiteTools from "../SiteTools.ts";
import { wished } from "./Elsewhere.ts";

export const SiteToolsLive = HttpApiBuilder.group(Api, "siteTools", (handlers) =>
  handlers.handleAll({
    wordPress: ({ params: { id } }) => wished((customerId) => SiteTools.wordPress({ customerId, id })),
    installWordPress: ({ params: { id }, payload }) =>
      wished((customerId) => SiteTools.installWordPress({ customerId, id }, payload)),
    enterWordPress: ({ params: { id, site } }) =>
      wished((customerId) => SiteTools.enterWordPress({ customerId, id }, site)),
    updateWordPress: ({ params: { id, site } }) =>
      wished((customerId) => SiteTools.updateWordPress({ customerId, id }, site)),
    databases: ({ params: { id } }) => wished((customerId) => SiteTools.databases({ customerId, id })),
    addDatabase: ({ params: { id }, payload }) =>
      wished((customerId) => SiteTools.addDatabase({ customerId, id }, payload)),
    removeDatabase: ({ params: { database, id } }) =>
      wished((customerId) => SiteTools.removeDatabase({ customerId, id }, database)),
    setDatabasePassword: ({ params: { id, user }, payload }) =>
      wished((customerId) => SiteTools.setDatabasePassword({ customerId, id }, user, payload)),
    ftp: ({ params: { id } }) => wished((customerId) => SiteTools.ftp({ customerId, id })),
    addFtp: ({ params: { id }, payload }) => wished((customerId) => SiteTools.addFtp({ customerId, id }, payload)),
    removeFtp: ({ params: { account, id } }) =>
      wished((customerId) => SiteTools.removeFtp({ customerId, id }, account)),
    setFtpPassword: ({ params: { account, id }, payload }) =>
      wished((customerId) => SiteTools.setFtpPassword({ customerId, id }, account, payload)),
    php: ({ params: { id } }) => wished((customerId) => SiteTools.php({ customerId, id })),
    choosePhp: ({ params: { id }, payload: { version } }) =>
      wished((customerId) => SiteTools.choosePhp({ customerId, id }, version)),
    tasks: ({ params: { id } }) => wished((customerId) => SiteTools.tasks({ customerId, id })),
    addTask: ({ params: { id }, payload }) => wished((customerId) => SiteTools.addTask({ customerId, id }, payload)),
    removeTask: ({ params: { id, task } }) => wished((customerId) => SiteTools.removeTask({ customerId, id }, task)),
  }),
);
