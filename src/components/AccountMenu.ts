/** The menu of whoever is signed in, at the end of the bar above every page. */
import { Array, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Realm } from "#domain/Access";
import { Mode } from "#domain/Site";

import { Legend } from "./Control.ts";
import { tell } from "./Cookie.ts";
import { Doubt, Doubting } from "./Doubt.ts";
import { Icon, IconName } from "./Icon.ts";
import { Menu, MenuButton, MenuLink, MenuPart } from "./Menu.ts";
import { End } from "./SignOut.ts";
import { Words } from "./Words.ts";

const Message = UiSchema.TaggedEnum({
  Opened: {},
  PickedMode: { mode: Mode },
  /** They want to sign out, and are asked whether they mean it. */
  Asked: {},
  Left: {},
  SignedOut: {},
  Stayed: {},
});

const Events = UiSchema.TaggedEnum({
  Opened: {},
  /** The page is light or dark from now on. */
  ChoseMode: { mode: Mode },
  SignedOut: {},
});

/** The browser keeps it, as it belongs to the device and not to the account. */
const KeepMode = Command.make("KeepMode", { args: { mode: Mode } }, ({ mode }) => tell("mode", mode));

export const AccountMenu = Html.component({
  name: "AccountMenu",
  props: Schema.Struct({
    /** What the entries that are added name to close it. */
    id: Schema.String,
    realm: Realm,
    /** Who is signed in. */
    name: Schema.String,
    /** What the account is called in which they are, unless that is their own name. */
    account: Schema.optionalKey(Schema.String),
    /** Their address, and what they may do if that is not the same for everyone. Without it only the button names them. */
    about: Schema.optionalKey(Schema.String),
    /** The address of the picture that stands for them, if there is one. */
    picture: Schema.optionalKey(Schema.String),
    links: Schema.Array(
      Schema.Struct({
        label: Schema.String,
        icon: IconName,
        href: Schema.String,
        /** What there is to know before one goes there, such as how many there are. */
        end: Schema.optional(Schema.String),
      }),
    ),
    mode: Mode,
    /** Staff who act for a customer leave another way. */
    hasSignOut: Schema.Boolean,
    /** What they are asked before, if they lose something by it. */
    doubt: Schema.optionalKey(Schema.NullOr(Doubt)),
  }),
  model: Schema.Struct({ isAsking: Schema.Boolean }),
  message: Message,
  events: Events,
  reads: { words: Words },
  /**
   * What else stands in it, such as the list of keys, what stands beside signing out, and what is only asked for once it
   * opens, such as the accounts.
   */
  slots: ["more", "last", "late"],
})
  .make({
    init: () => ({ isAsking: false }),
    update: ($, message) =>
      Message.match(message, {
        Opened: () => $.emit(Events.Opened()),
        PickedMode: ({ mode }) => $.run(KeepMode.make({ mode }).pipe(Command.asNoop)).emit(Events.ChoseMode({ mode })),
        Asked: () => ({ isAsking: true }),
        Left: () =>
          $.set({ isAsking: false }).run(
            End.make({ realm: $.props.realm }).pipe(
              Command.match({ onSuccess: () => Message.SignedOut(), onFailure: () => Message.Stayed() }),
            ),
          ),
        SignedOut: () => $.emit(Events.SignedOut()),
        Stayed: () => ({ isAsking: false }),
      }),
    view: (h, { isAsking }) => {
      const { about, account, doubt = null, hasSignOut, id, links, mode, name, picture } = h.props;
      const { common } = h.reads.words.messages;
      const said = about ?? account;
      const menu = Menu(h, {
        props: { id, label: common.accountOf(account === undefined ? name : `${name} · ${account}`) },
        onEmit: { Opened: () => Message.Opened() },
        slots: {
          button: h.span.class("account").children(
            picture === undefined ? Icon(h, "customer") : h.img.attrs({ src: picture, alt: "" }),
            h.span
              .class("account-name")
              // The space keeps the two apart for whoever hears them.
              .children(name, " ", account !== undefined && h.span.class("menu-about").children(account)),
            Icon(h, "down"),
          ),
          entries: [
            said !== undefined &&
              h.div.class("account-who").children(h.strong(name), h.span.class("menu-about").children(said)),
            MenuPart(h, null, ...Array.map(links, (link) => MenuLink(h, link).key(link.href))),
            h.fieldset.class("menu-part modes").children(
              Legend(h, "menu-title", common.appearance),
              ...Array.map(Mode.literals, (value) =>
                h.label.key(value).children(
                  h.input
                    .attrs({ type: "radio", name: h.id("mode"), value })
                    .checked(value === mode)
                    .on("change", Message.PickedMode({ mode: value })),
                  h.span.class("modes-picture", `modes-${value}`),
                  common.modes[value],
                ),
              ),
            ),
            h.slots.more,
            hasSignOut &&
              MenuPart(
                h,
                null,
                h.slots.last,
                MenuButton(h, {
                  menu: id,
                  label: common.signOut,
                  icon: "logout",
                  onPress: doubt === null ? Message.Left() : Message.Asked(),
                }),
              ),
            h.slots.late,
          ],
        },
      });
      return h.div.class("as-is").children(
        menu,
        doubt !== null &&
          Doubting(h, h.reads.words, {
            doubt,
            isOpen: isAsking,
            isBad: true,
            label: common.signOut,
            onClosed: Message.Stayed(),
            onConfirmed: Message.Left(),
          }),
      );
    },
  })
  .pipe(Component.provide(End.layer));
