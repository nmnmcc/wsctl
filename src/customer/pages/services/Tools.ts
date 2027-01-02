/** What a website is made of beside its mail and its backups: its programs, its databases, and what the server does for it. */
import { Array, Schema } from "effect";
import { Html } from "effect/ui/html";

import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { OwnServiceView } from "#domain/Services";

import { ServicePartSearch } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Databases } from "./Databases.ts";
import { Tabs, titleOf } from "./Frame.ts";
import { FtpUsers } from "./FtpUsers.ts";
import { PhpVersion } from "./PhpVersion.ts";
import { rightsOf } from "./Rights.ts";
import { Tasks } from "./Tasks.ts";
import { WordPress } from "./WordPress.ts";

export const Tools = Html.component({
  name: "Tools",
  props: Schema.Struct({ service: OwnServiceView, search: ServicePartSearch }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const { parts } = texts.services;
    const { search, service } = h.props;
    const { address = null, form } = search;
    const rights = rightsOf(visit, service);
    const has = (tool: (typeof rights.tools)[number]) => Array.contains(rights.tools, tool);

    return Page(h, {
      props: {
        title: parts.tools,
        headTitle: words.messages.common.about(parts.tools, titleOf(words, service)),
        isPrivate: true,
      },
      view: (page) =>
        h.article
          .class("stack stack-l")
          .children(
            Head(h, { title: page.title(h.h1) }),
            service.isWebsite && Tabs(h, words, texts, rights, service, "tools"),
            has("wordpress") && WordPress(h, { props: { service, isAdding: form === "wordpress" } }),
            has("databases") && Databases(h, { props: { service, isOpen: form === "database", user: address } }),
            has("php") && PhpVersion(h, { props: { id: service.id } }),
            has("ftp") && FtpUsers(h, { props: { service, isOpen: form === "ftp", user: address } }),
            has("schedule") && Tasks(h, { props: { service, isAdding: form === "task" } }),
          ),
    });
  },
});
