/** The pages for staff, with what stands around each of them. */
import { Array, Layer, Number, Option, Predicate, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlHead, HtmlSubscription } from "effect/ui/html";
import { ToasterRelay } from "effect/ui/kit";

import { AccountMenu } from "#components/AccountMenu";
import * as Action from "#components/Action";
import * as Address from "#components/Address";
import { Aftermath } from "#components/Aftermath";
import { stepping } from "#components/Behind";
import { IconButton, LinkIconButton } from "#components/Button";
import { CaptchaNotice } from "#components/CaptchaNotice";
import { StaffEntrance } from "#components/Entrance";
import { framing, Telling } from "#components/Frame";
import { Icon } from "#components/Icon";
import { Languages } from "#components/Languages";
import { AskAgain, Leave } from "#components/Leave";
import { Menu, MenuButton, MenuLink, MenuPart } from "#components/Menu";
import { Ways } from "#components/Missing";
import type { Making } from "#components/Neighbour";
import { titledBy } from "#components/Page";
import { Around, Path } from "#components/Place";
import { Choose } from "#components/Rereading";
import { Rights } from "#components/Rights";
import { SessionOver } from "#components/SessionOver";
import { Sign } from "#components/Sign";
import { SignOut } from "#components/SignOut";
import { Undo } from "#components/Undo";
import { catalog, Words } from "#components/Words";
import type { SignInView } from "#domain/Credentials";
import { problemsIn } from "#domain/Health";
import { directionOf, endonymOf, Language } from "#domain/Language";
import { manualAddress } from "#domain/Manual";
import { Mode, StaffVisit } from "#domain/Site";
import { Confirm } from "#entrance/Confirm";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import type { SharedMessages } from "#localization/Messages";

import * as Answering from "./Answering.ts";
import { commands, outside, portraitAt } from "./Client.ts";
import { Side } from "./CustomerBar.ts";
import { DraftNotice } from "./DraftNotice.ts";
import { Forbidden } from "./Forbidden.ts";
import { going } from "./Going.ts";
import * as Navigation from "./Navigation.ts";
import { Notices } from "./Notices.ts";
import * as Offline from "./Offline.ts";
import { GetSignIn } from "./OwnSignIn.ts";
import { show } from "./Pages.ts";
import { GetHealth } from "./pages/overview/Findings.ts";
import { ListOwnKeys } from "./pages/profile/Keys.ts";
import { ListPlugins } from "./pages/setup/Parts.ts";
import { Quiet } from "./Quiet.ts";
import { needsOf, StaffRoute, usualOn } from "./routes.ts";
import { FindEverything, SearchField } from "./Search.ts";
import { SetupColumn } from "./SetupColumn.ts";
import * as Sheets from "./Sheets.ts";
import { caps, KeyList, leadingFor, withCommand } from "./Shortcuts.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";
import { CountProblems, CountQueue, GetCounts, waitingOf } from "./Waiting.ts";

const Area = Schema.Literals(Navigation.areas);

const Message = UiSchema.TaggedEnum({
  ChangedRoute: { route: StaffRoute },
  ToggledMenu: { isOpen: Schema.Boolean },
  /** The pages of an area are shown in the menu of a small window, or are not any more. */
  Unfolded: { area: Area },
  ToggledKeys: { isOpen: Schema.Boolean },
  ChoseLanguage: { language: Language },
  /** Keys were pressed that lead somewhere from the page that is open then. */
  Pressed: { tag: Schema.String },
  ChoseMode: { mode: Mode },
  /** They are about to sign out, perhaps. What they have written is saved before. */
  OpenedAccount: {},
  SignedOut: {},
  /** Nothing of theirs is left on this device. */
  Forgot: {},
  /** They see everything as themselves again. */
  LookedNormally: {},
  /** Somebody takes back what they were just told of. */
  TookBack: { id: Schema.String },
});

/** Somebody has pressed the button in what was told. */
const takingBack = { pressed: (id: string) => Message.TookBack({ id }), hasKey: true };

/** The page is made with what was true when it was opened, so this is asked for once it is there. */
class GetSurroundings extends UiHttpApi.QueryService<GetSurroundings>()("staff/GetSurroundings", {
  ...outside,
  group: "staffSelf",
  endpoint: "surroundings",
}) {}

class LookNormally extends UiHttpApi.CommandService<LookNormally>()("staff/LookNormally", {
  ...commands,
  invalidates: () => [],
  group: "staffSignIn",
  endpoint: "lookNormally",
}) {}
const LookButton = Action.make("LookButton", Schema.Null, { command: LookNormally, args: () => ({}) });

const props = Schema.Struct({
  route: StaffRoute,
  visit: StaffVisit,
  shared: catalog<SharedMessages>(),
  texts: catalog<StaffTexts>(),
});

/** Whether somebody is signed in and gets any further. Otherwise they see only the way in. */
const isIn = <Session extends { readonly needsService: boolean }>(session: Session | null): session is Session =>
  session !== null && !session.needsService;

/** With what somebody gets in, as far as one word says it: the strongest of what they have. */
const wayIn = ({ vocabulary: { signInWay } }: SharedMessages, { passkeys, passwordSince, totpSince }: SignInView) =>
  Array.isReadonlyArrayNonEmpty(passkeys)
    ? signInWay.passkey
    : totpSince !== null
      ? signInWay.totp
      : passwordSince !== null
        ? signInWay.password
        : signInWay.service;

const Frame = Html.component({
  name: "Frame",
  props,
  model: Schema.Struct({
    route: StaffRoute,
    /** In a small window the menu is in front of the page. Otherwise it is always there. */
    isMenuOpen: Schema.Boolean,
    unfolded: Schema.NullOr(Area),
    areKeysOpen: Schema.Boolean,
    /** Whether they have opened their own menu. Nobody asks for what it tells before. */
    hasSeenAccount: Schema.Boolean,
    mode: Mode,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, offline: Offline.Offline },
  queries: {
    counts: { query: GetCounts, args: ({ props: { visit } }) => (isIn(visit.session) ? {} : undefined) },
    queue: {
      query: CountQueue,
      args: ({ reads: { visit } }) => (visit.sees("Queue") ? { query: { assignee: "mine" as const } } : undefined),
    },
    signIn: { query: GetSignIn, args: ({ model: { hasSeenAccount } }) => (hasSeenAccount ? {} : undefined) },
    keys: {
      query: ListOwnKeys,
      args: ({ model: { hasSeenAccount }, reads: { visit } }) =>
        hasSeenAccount && visit.sees("OwnKeys") ? {} : undefined,
    },
    health: {
      query: GetHealth,
      // The page about it asks for the same, and there the menu says no other number.
      args: ({ model: { hasSeenAccount }, props: { route }, reads: { visit } }) =>
        (hasSeenAccount || route._tag === "Health") && visit.sees("Health") ? {} : undefined,
    },
    problems: {
      query: CountProblems,
      // Whoever comes back from there has it counted again, so that it is never from before what they have read.
      args: ({ props: { route }, reads: { visit } }) =>
        route._tag !== "Health" && visit.sees("Health") ? {} : undefined,
    },
  },
}).make({
  init: ($) => ({
    route: $.props.route,
    isMenuOpen: false,
    unfolded: null,
    areKeysOpen: false,
    hasSeenAccount: false,
    mode: $.props.visit.reading.mode,
  }),
  update: {
    ChangedRoute: ($, { route }) => ({
      ...$.model,
      route,
      isMenuOpen: false,
      unfolded: null,
      areKeysOpen: false,
    }),
    // One signs out there as well.
    ToggledMenu: ($, { isOpen }) =>
      isOpen
        ? $.set({ ...$.model, isMenuOpen: true }).send(Sheets.Sheets, Sheets.Rested())
        : { ...$.model, isMenuOpen: false },
    Unfolded: ($, { area }) => ({ ...$.model, unfolded: $.model.unfolded === area ? null : area }),
    ToggledKeys: ($, { isOpen }) => ({ ...$.model, areKeysOpen: isOpen }),
    Pressed: ($, { tag }) => {
      const { session } = $.props.visit;
      const to = session === null ? [] : leadingFor(session, $.model.route);
      return Array.findFirst(to, (one) => one.tag === tag).pipe(
        Option.flatMap(({ href }) => going(href())),
        Option.match({ onNone: () => $.model, onSome: (command) => $.run(command) }),
      );
    },
    ChoseMode: ($, { mode }) => ({ ...$.model, mode }),
    OpenedAccount: ($) => $.set({ ...$.model, hasSeenAccount: true }).send(Sheets.Sheets, Sheets.Rested()),
    SignedOut: ($) => {
      const { session } = $.props.visit;
      return session === null
        ? $.model
        : $.run(Offline.Forget.make({ owner: session.id }).pipe(Command.map(() => Message.Forgot())));
    },
    Forgot: ($) => $.run(Leave.make({ to: StaffRoute.SignIn.href() }).pipe(Command.asNoop)),
    LookedNormally: ($) => $.run(AskAgain.make().pipe(Command.asNoop)),
    ChoseLanguage: ($, { language }) =>
      $.run(Choose.make({ choice: "language", value: language }).pipe(Command.asNoop)),
    TookBack: ($, { id }) => $.run(Undo.make({ id }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model, props: { visit } }) => [
    Router.subscription(StaffRoute, model.route, (route) => Message.ChangedRoute({ route })),
    visit.session !== null &&
      HtmlSubscription.keySequences(
        [
          { key: "/", mod: true, whileTyping: true, message: Message.ToggledKeys({ isOpen: true }) },
          { key: "?", message: Message.ToggledKeys({ isOpen: true }) },
          ...Array.map(leadingFor(visit.session, model.route), ({ keys, tag }) => ({
            keys,
            message: Message.Pressed({ tag }),
          })),
        ],
        { timeout: "3 seconds" },
      ),
  ],
  head: ({ model: { mode }, props: { visit } }) => [
    titledBy(visit.site.companyName),
    HtmlHead.lang(visit.reading.language),
    HtmlHead.htmlData("data-direction", directionOf(visit.reading.language)),
    HtmlHead.htmlData("data-mode", mode),
    HtmlHead.meta({ name: "robots", content: "noindex" }),
  ],
  view: (h, { areKeysOpen, isMenuOpen, mode, route, unfolded }) => {
    const { texts, visit, words } = h.reads;
    const { session, site } = visit;
    const { common } = words.messages;
    const { frame, titles } = texts;
    const path = StaffRoute.printPath(route);
    // The browser follows it by itself, as only it takes the focus along.
    const skipTo = (id: string) =>
      h.a
        .class("skip")
        .attrs({ href: `#${id}`, rel: "external" })
        .children(common.skip);
    const mark: Making = "data-making";
    const main = h.main
      .class("content")
      .attrs({ id: "content", tabindex: "-1", [mark]: Navigation.isMaking(route) ? path : undefined });
    const waysOn = Navigation.waysOn(texts, words.messages, visit, route);

    if (!isIn(session)) {
      return Telling(h, words, takingBack, () =>
        h.div.class("entrance").children(
          skipTo("content"),
          StaffEntrance(h),
          h.div.class("entrance-page").children(
            Ways(h, { props: waysOn, view: () => main.children(show(h, words, route)) }),
            h.footer.class("foot").children(
              Languages(h, words, StaffRoute.print(route), visit.pagesIn, (language) =>
                Message.ChoseLanguage({ language }),
              ),
              h.a.attr("href", site.sourceUrl).children(common.source),
              h.span.children(common.noWarranty),
              CaptchaNotice(h, words, site),
            ),
          ),
          session !== null && Confirm(h, { props: { realm: "staff" } }),
        ),
      );
    }

    const sections = Navigation.sectionsFor(session, site);
    const here = Navigation.hereIn(sections, route);
    const waiting = waitingOf(
      Option.getOrElse(AsyncResult.value(h.queries.counts), () => ({})),
      Option.match(AsyncResult.value(h.queries.queue), { onNone: () => [], onSome: Struct.get("waiting") }),
      Option.getOrUndefined(
        route._tag === "Health"
          ? Option.map(AsyncResult.value(h.queries.health), ({ findings }) => problemsIn(findings))
          : AsyncResult.value(h.queries.problems),
      ),
    );
    /** How much waits on some pages. */
    const countOf = (pages: ReadonlyArray<Pick<Navigation.Entry, "tag">>) =>
      Number.sumAll(Array.getSomes(Array.map(pages, ({ tag }) => Record.get(waiting, tag))));
    const Count = (count: number) =>
      count > 0 &&
      h.span
        .class("count")
        .children(
          h.span.attr("aria-hidden", "true").children(words.format.number(count)),
          h.span.class("unseen").children(frame.waiting(words.format.number(count))),
        );

    /** How much waits on all pages of an area. */
    const AreaCount = ({ pages }: Navigation.Section) =>
      Count(countOf(Array.flatMap(pages, (one) => [one, ...Array.filter(one.beside, ({ tag }) => tag !== one.tag)])));

    const areaOf = (section: Navigation.Section, place: number) => {
      const { area, icon, pages } = section;
      const isHere = here?.area === area;
      const isUnfolded = unfolded === null ? isHere : unfolded === area;
      const isAlone = pages.length < 2;
      const list = h.id(`area-${area}`);
      return h.li
        .key(area)
        .class("area", isHere && "area-here", isUnfolded && "area-unfolded")
        .style({ "--place": `${place}` })
        .children(
          h.a
            .class("area-link")
            .attrs({ href: pages[0]?.href(), "aria-current": isHere && isAlone ? "page" : undefined })
            .children(Icon(h, icon), h.span.class("area-name").children(frame.areas[area]), AreaCount(section)),
          !isAlone &&
            IconButton(h, {
              icon: isUnfolded ? "up" : "down",
              label: frame.areas[area],
              isBare: true,
              onPress: Message.Unfolded({ area }),
            }).attrs({ "aria-expanded": `${isUnfolded}`, "aria-controls": list }),
          !isAlone &&
            h.ul
              .id(list)
              .attr("aria-label", frame.areas[area])
              .children(
                ...Array.map(pages, (one) =>
                  h.li
                    .key(one.tag)
                    .children(
                      h.a
                        .attrs({ href: one.href(), "aria-current": here?.page.tag === one.tag ? "page" : undefined })
                        .children(Navigation.pageName(texts, one)),
                    ),
                ),
              ),
        );
    };

    const { entered, made } = Navigation.madeBy(session, route);
    const making = (some: typeof made) =>
      Array.isReadonlyArrayNonEmpty(some) &&
      MenuPart(
        h,
        null,
        ...Array.map(some, ({ href, icon, keys, tag }) =>
          MenuLink(h, { label: Navigation.nounOf(texts, tag), icon, href: href(), keys: visit.hinted(caps(keys)) }).key(
            tag,
          ),
        ),
      );
    /** What stands at the ends of the ways to their own pages: with what they sign in, and how many keys they have. */
    const ends: { readonly [Tag in StaffRoute["_tag"]]?: string | undefined } = {
      Security: Option.match(AsyncResult.value(h.queries.signIn), {
        onNone: () => undefined,
        onSome: (signIn) => wayIn(words.messages, signIn),
      }),
      OwnKeys: Option.match(AsyncResult.value(h.queries.keys), {
        onNone: () => undefined,
        onSome: ({ length }) => words.format.number(length),
      }),
    };
    const health = Option.getOrUndefined(
      Option.map(AsyncResult.value(h.queries.health), ({ findings }) =>
        Array.isReadonlyArrayEmpty(findings)
          ? { mood: "good" as const, text: texts.health.health.fine }
          : { mood: "bad" as const, text: texts.health.health.wrong },
      ),
    );
    const about = Array.contains(session.permissions, "all")
      ? `${session.email} · ${texts.permissions.everything}`
      : session.email;
    const lost = Offline.lostWith(texts, words, h.reads.offline.unsent.length + h.reads.offline.drafts);
    const isOpenToThem = Navigation.maySee(session, route._tag) && Navigation.isThere(site, route._tag);
    /**
     * The first page of the setup has all its places already, and what is about all of them needs the room. So does what
     * stands beside a picture of it: a mail, and the pages for customers. The first steps have a column of their own.
     */
    const hasColumn =
      here?.area === "setup" &&
      Option.isSome(Navigation.setupOf(route)) &&
      route._tag !== "FirstSteps" &&
      route._tag !== "FirstStep" &&
      route._tag !== "MailTemplate" &&
      route._tag !== "SitePages" &&
      route._tag !== "OwnTemplate";

    /** What is not as on other days: nothing happens by itself, or customers do not see the pages. Each says where that is changed. */
    const notices = Array.filter(
      [
        site.isPaused ? { text: frame.paused, page: "Health" as const } : null,
        {
          open: null,
          closed: { text: frame.closed, page: "SiteClosing" as const },
          // Whoever is at the first steps reads it there.
          unopened: route._tag === "FirstSteps" ? null : { text: frame.unopened, page: "FirstSteps" as const },
        }[site.pages],
      ],
      Predicate.isNotNull,
    );
    const frameOf = () => (session.singleKeys ? h.div.class("office") : h.div.class("office").onMount(Quiet()));
    const office = () =>
      frameOf().children(
        ToasterRelay(h, {}),
        // The list of all settings is a menu as well, which is the same on each of their pages.
        skipTo(hasColumn ? "setting" : "content"),
        h.nav
          .class("sidebar")
          .attrs({ id: "menu", "aria-label": common.menu })
          .popover("auto", isMenuOpen)
          .on("toggle", ({ open }) => Message.ToggledMenu({ isOpen: open }))
          .children(
            h.div.class("sidebar-head").children(
              IconButton(h, {
                icon: "close",
                label: common.close,
                isBare: true,
                onPress: Message.ToggledMenu({ isOpen: false }),
              }),
              h.a.class("brand").attr("href", StaffRoute.Queue.href()).children(Sign(h), h.span(site.companyName)),
              LinkIconButton(h, {
                icon: "search",
                label: texts.search.label,
                isBare: true,
                href: StaffRoute.Search.href(),
              }),
            ),
            Array.isReadonlyArrayNonEmpty(made) &&
              h.div.class("sidebar-new").children(
                h.button
                  .class("button")
                  .attrs({ type: "button", popovertarget: h.id("create") })
                  .children(Icon(h, "add"), frame.create),
              ),
            h.ul
              .class("areas")
              .style({ "--areas": `${sections.length}` })
              .children(...Array.map(sections, areaOf)),
            h.div.class("sidebar-foot").children(
              Icon(h, "customer"),
              h.div(session.name, h.span.class("sidebar-about").children(about)),
              SignOut(h, {
                props: {
                  subject: "staff",
                  label: common.signOut,
                  look: "text",
                  ...(lost === null ? {} : { doubt: lost }),
                },
                onEmit: { Done: () => Message.SignedOut() },
              }),
            ),
          ),
        h.div.class("office-page").children(
          h.header.class("bar").children(
            h.span.class("bar-company").children(site.companyName),
            SearchField(h, {}),
            Array.isReadonlyArrayNonEmpty(made) &&
              h.div.class("create").children(
                Menu(h, {
                  props: { id: h.id("create"), label: frame.create, icon: "add", look: "side" },
                  slots: { button: null, entries: [making(made), making(entered)] },
                }),
              ),
            Notices(h, {}),
            AccountMenu(h, {
              props: {
                id: h.id("account"),
                realm: "staff",
                name: session.name,
                about,
                ...(session.picture === null ? {} : { picture: portraitAt(site, session.picture) }),
                links: [
                  ...Array.map(Navigation.ownFor(session), ({ href, icon, tag }) => ({
                    label: titles[tag],
                    icon,
                    href: href(),
                    end: ends[tag],
                  })),
                  { label: texts.overview.notices.settings, icon: "bell", href: Navigation.ownPlace("notices") },
                ],
                mode,
                hasSignOut: true,
                doubt: lost,
              },
              slots: {
                late: null,
                more: MenuPart(
                  h,
                  null,
                  MenuLink(h, {
                    label: texts.profile.own.language,
                    icon: "globe",
                    href: Navigation.ownPlace("language"),
                    end: endonymOf(session.language),
                  }),
                  MenuButton(h, {
                    menu: h.id("account"),
                    label: frame.keys.title,
                    icon: "board",
                    keys: withCommand(texts, session.system, "/"),
                    onPress: Message.ToggledKeys({ isOpen: true }),
                  }),
                  MenuLink(h, { label: frame.manual, icon: "book", href: manualAddress, rel: "external" }),
                  MenuLink(h, {
                    label: common.source,
                    icon: "external",
                    href: site.sourceUrl,
                    rel: "external",
                    end: common.noWarranty,
                  }),
                ),
                last:
                  Navigation.maySee(session, "Health") &&
                  MenuLink(h, { label: titles.Health, icon: "server", href: StaffRoute.Health.href(), state: health }),
              },
              onEmit: {
                Opened: () => Message.OpenedAccount(),
                ChoseMode: ({ mode: chosen }) => Message.ChoseMode({ mode: chosen }),
                SignedOut: () => Message.SignedOut(),
              },
            }),
          ),
          Offline.OfflineNotice(h, { props: { hasList: route._tag === "Queue" } }),
          session.looksAs !== null &&
            h.aside
              .class("notice notice-warn")
              .attr("aria-label", frame.looking.as(session.looksAs.name))
              .children(
                Icon(h, "eye"),
                h.p(frame.looking.as(session.looksAs.name)),
                LookButton(h, {
                  props: { subject: null, label: frame.looking.end, look: "side" },
                  onEmit: { Done: () => Message.LookedNormally() },
                }),
              ),
          ...Array.map(notices, ({ page, text }) =>
            h.aside
              .class("notice notice-warn")
              .attr("aria-label", text)
              .children(
                Icon(h, "warning"),
                h.p(text),
                Navigation.maySee(session, page) &&
                  h.a.attr("href", StaffRoute[page].href()).children(texts.titles[page]),
              ),
          ),
          here?.area === "setup" &&
            // They say it themselves.
            route._tag !== "SettingsDraft" &&
            route._tag !== "Setup" &&
            Navigation.maySee(session, "Settings") &&
            DraftNotice(h, { props: {} }),
          Rights(h, {
            // Asking for a page takes no permission.
            props: { granted: session.permissions, usual: isOpenToThem ? usualOn(route) : null },
            view: () =>
              Around(h, {
                props: { shared: isOpenToThem ? Navigation.sharedBy(texts, here, route, session) : null },
                view: () =>
                  Ways(h, {
                    props: waysOn,
                    view: () =>
                      main
                        .class(hasColumn && "content-setup")
                        .children(
                          Path(
                            h,
                            words,
                            isOpenToThem ? Navigation.above(texts, here, route) : Navigation.placeOf(texts, route),
                          ),
                          hasColumn && SetupColumn(h, { props: { route } }),
                          hasColumn && h.span.class("unseen").attrs({ id: "setting", tabindex: "-1" }),
                          isOpenToThem
                            ? show(h, words, route)
                            : Forbidden(h, { key: "forbidden", props: { needs: needsOf(route._tag), path } }),
                        ),
                  }),
              }),
          }),
        ),
        h.nav
          .class("dock")
          .attr("aria-label", frame.dock)
          .children(
            ...Array.map(Navigation.dockOf(sections), (section) =>
              h.a
                .key(section.area)
                .attrs({
                  href: section.pages[0]?.href(),
                  "aria-current": here?.area === section.area ? "true" : undefined,
                })
                .children(Icon(h, section.icon), h.span.children(frame.areas[section.area]), AreaCount(section)),
            ),
            h.button
              .attr("type", "button")
              .on("click", () => Message.ToggledMenu({ isOpen: true }))
              .children(Icon(h, "menu"), h.span.children(common.menu)),
          ),
        KeyList(
          h,
          words,
          texts,
          { route, session },
          {
            isOpen: areKeysOpen,
            onClosed: Message.ToggledKeys({ isOpen: false }),
          },
        ),
        Confirm(h, { props: { realm: "staff" } }),
        Aftermath(h, {}),
        SessionOver(h, { props: { door: StaffRoute.SignIn.href({ search: { next: StaffRoute.print(route) } }) } }),
      );
    return Telling(h, words, takingBack, office);
  },
});

/** The frame with all that its parts read: the texts, the installation, and who looks at it. */
const Provided = Component.provide(Frame, [
  {
    provider: Words,
    props: ({ shared, visit: { openedAt, reading, site } }) => ({ messages: shared, openedAt, reading, site }),
  },
  { provider: Texts, props: ({ texts }) => ({ texts }) },
  { provider: Visit, props: ({ visit }) => visit },
  { provider: Offline.Offline, props: ({ visit }) => ({ owner: isIn(visit.session) ? visit.session.id : null }) },
  Rights,
  Around,
  Side,
  { provider: Sheets.Sheets, props: ({ visit }) => ({ owner: visit.session?.id ?? null }) },
  Answering.Answering,
  Address.layer,
  GetCounts.layer,
  CountQueue.layer,
  FindEverything.layer,
  ListPlugins.layer,
  GetSignIn.layer,
  ListOwnKeys.layer,
  GetHealth.layer,
  CountProblems.layer,
  LookNormally.layer,
  Layer.mergeAll(Answering.layer, Sheets.layer, Offline.layer).pipe(
    Layer.provideMerge(Undo.layer),
    Layer.provideMerge(framing),
  ),
  Choose.layer,
  stepping,
]);

/** The page as the installation is now. Whoever changes its name or a role sees that at once. */
export const App = Html.component({
  name: "App",
  props,
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    surroundings: {
      query: GetSurroundings,
      args: ({ props: { visit } }) => (isIn(visit.session) ? {} : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Provided(h, {
        props: {
          ...h.props,
          visit: { ...h.props.visit, ...Option.getOrNull(AsyncResult.value(h.queries.surroundings)) },
        },
      }),
  })
  .pipe(Component.provide(GetSurroundings.layer));
