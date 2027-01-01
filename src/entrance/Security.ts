/** How someone signs in, where they are signed in, and what makes that safer. Customers, contacts and staff have the same. */
import { Array, type DateTime, Schema } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { SwitchButton } from "#components/Button";
import type { Sender } from "#components/Form";
import { Log } from "#components/Log";
import { Part } from "#components/Record";
import { Day, Notice, Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import * as Toggle from "#components/Toggle";
import type { Wording } from "#components/Words";
import { hasSecondStep, lastStep, type NoticeChoice, type SignInPart, type SignInView } from "#domain/Credentials";
import type { Departure, Destination, IdentityView } from "#domain/Identities";
import { PasskeyId, SecondStepId, SessionId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { codesEach } from "#domain/Password";
import type { SessionView, SignInEvent } from "#domain/Sessions";
import { Slug } from "#domain/Text";
import { SignInNotice } from "#domain/Vocabulary";
import { moduleName } from "#localization/Cells";

/** What a side can do about it on the page itself. */
interface Calls<Forget, Disable, Remove, SetOut, RemoveStep, End, EndOthers, Choose, Connect, Disconnect> {
  readonly removePassword: Sender<{}, void, Forget>;
  readonly disableTotp: Sender<{}, void, Disable>;
  readonly removePasskey: Sender<{ readonly params: { readonly id: PasskeyId } }, void, Remove>;
  readonly setOutToAddSecondStep: Sender<
    { readonly params: { readonly service: ModuleName }; readonly payload: typeof Departure.Type },
    typeof Destination.Type,
    SetOut
  >;
  readonly removeSecondStep: Sender<{ readonly params: { readonly id: SecondStepId } }, void, RemoveStep>;
  readonly endSession: Sender<{ readonly params: { readonly id: SessionId } }, void, End>;
  readonly endOtherSessions: Sender<{}, void, EndOthers>;
  readonly chooseNotice: Sender<
    { readonly params: { readonly notice: SignInNotice }; readonly payload: typeof NoticeChoice.Type },
    void,
    Choose
  >;
  readonly connectService: Sender<
    { readonly params: { readonly slug: Slug }; readonly payload: typeof Departure.Type },
    typeof Destination.Type,
    Connect
  >;
  readonly disconnectService: Sender<{ readonly params: { readonly slug: Slug } }, void, Disconnect>;
}

type Cell<M> = View.Children<M>[number];

/** One way to sign in, which is on or off, and can be changed. */
interface Way<Switch, Change> {
  readonly key: string;
  readonly name: string;
  readonly details: string;
  readonly lastUsedAt: DateTime.Utc | null;
  readonly toggle: Switch;
  readonly change: Change;
}

/** Says at the top of the page that someone has to set up a second step, if they were sent there for that, and how to go on once they did. */
export const Demand = <M>(
  h: Html.H<M>,
  { messages }: Wording,
  signIn: SignInView,
  /** Where someone goes on who was sent here to set up a second step before anything else. */
  onward: string | null,
) => {
  const { demanded, goOn, ready } = messages.entrance.security;
  if (!hasSecondStep(signIn)) {
    return signIn.isDemanded ? Notice(h, "bad", demanded) : null;
  }
  return onward === null ? null : h.p(ready, " ", h.a.attrs({ href: onward, rel: "external" }).children(goOn));
};

/** A link at the end of a row, which says of what it is to whoever only hears it. */
export const ChangeLink = <M>(h: Html.H<M>, { messages: { common, entrance } }: Wording, of: string, href: string) => {
  const { change } = entrance.security.password;
  return h.a.attrs({ href, "aria-label": common.about(change, of) }).children(change);
};

/** The same as one kind of thing, whatever they are switched and changed with. */
const alike = <One extends Way<unknown, unknown>>(way: One): Way<One["toggle"], One["change"]> => way;

const WaysTable = <M, Switch extends Cell<M>, Change extends Cell<M>>(
  h: Html.H<M>,
  words: Wording,
  ways: ReadonlyArray<Way<Switch, Change>>,
) => {
  const { security } = words.messages.entrance;
  const own = security.ways;
  return Part(
    h,
    { title: own.title },
    Table(h, words, {
      rows: ways,
      empty: { add: null },
      key: ({ key }) => key,
      columns: [
        { name: own.way, cell: ({ name }) => name },
        { name: own.details, cell: ({ details }) => details },
        {
          name: security.lastUsed,
          cell: ({ lastUsedAt }) => (lastUsedAt === null ? null : Day(h, words, words.format.dayOf(lastUsedAt))),
        },
        // On a narrow screen it stands beside the name of the way, where its place says what it switches.
        { name: own.isOn, isShort: true, isBeside: true, room: 3, cell: ({ toggle }) => toggle },
        { name: null, isShort: true, cell: ({ change }) => change },
      ],
    }),
  );
};

export const Ways = <M, One extends Way<Cell<M>, Cell<M>>>(h: Html.H<M>, words: Wording, ways: ReadonlyArray<One>) =>
  WaysTable(h, words, Array.map(ways, alike));

/** Which place it is that somebody can be signed out of, for whoever hears the button and not the row. */
export const placeName = ({ format, messages }: Wording, { createdAt, device, ip }: SessionView): string =>
  messages.common.about(`${messages.device(device)} · ${ip}`, format.instant(createdAt));

type Whereabouts = Pick<SignInEvent, "country" | "ip">;

/** The address that somebody came from, and the country of its network where that is known. */
export const placeText = ({ format }: Wording, { country, ip }: Whereabouts): string =>
  country === null ? ip : `${ip} · ${format.country(country)}`;

/** The same in a table. */
export const Place = <M>(h: Html.H<M>, { format }: Wording, { country, ip }: Whereabouts) =>
  h.div(h.code(ip), country !== null && h.div.class("small faint").children(format.country(country)));

/** With what somebody is signed in, and on which own website of the operator, if it was not on the pages of wsctl. */
export const DeviceAt = <M>(
  h: Html.H<M>,
  { messages }: Wording,
  { device, origin }: Pick<SessionView, "device" | "origin">,
) => h.div(messages.device(device), origin !== null && h.div.class("small faint").children(new URL(origin).host));

/** The last times that somebody signed in or tried to. */
export const SignInLog = <M>(h: Html.H<M>, words: Wording, events: ReadonlyArray<SignInEvent>) => {
  const { format, messages } = words;
  const { log } = messages.entrance.security;
  return Part(
    h,
    { title: log.title },
    Array.isReadonlyArrayEmpty(events)
      ? h.p.class("faint").children(log.none)
      : Log(
          h,
          Array.map(events, ({ at, country, device, id, ip, outcome }) => ({
            key: id,
            when: format.instant(at),
            who: `${messages.device(device)} · ${placeText(words, { country, ip })}`,
            what:
              outcome._tag === "Entered"
                ? Array.isReadonlyArrayNonEmpty(outcome.ways)
                  ? format.list(Array.map(outcome.ways, (way) => messages.vocabulary.signInWay[way]))
                  : log.unknown
                : Status(h, "bad", log.times(messages.vocabulary.guessed[outcome.guessed], outcome.times)),
          })),
        ),
  );
};

/** Makes what is on the page for one of the two sides, with its calls. */
export const make = <Forget, Disable, Remove, SetOut, RemoveStep, End, EndOthers, Choose, Connect, Disconnect>(
  calls: Calls<Forget, Disable, Remove, SetOut, RemoveStep, End, EndOthers, Choose, Connect, Disconnect>,
) => {
  const PasswordSwitch = Action.make("PasswordSwitch", Schema.Null, {
    command: calls.removePassword,
    args: () => ({}),
  });
  const AuthenticatorSwitch = Action.make("AuthenticatorSwitch", Schema.Null, {
    command: calls.disableTotp,
    args: () => ({}),
  });
  const PasskeyRemoval = Action.make("PasskeyRemoval", PasskeyId, {
    command: calls.removePasskey,
    args: (id) => ({ params: { id } }),
  });
  const StepButton = Action.make("StepButton", Schema.Struct({ service: ModuleName, next: Schema.String }), {
    command: calls.setOutToAddSecondStep,
    args: ({ next, service }) => ({ params: { service }, payload: { next } }),
  });
  const StepRemoval = Action.make("StepRemoval", SecondStepId, {
    command: calls.removeSecondStep,
    args: (id) => ({ params: { id } }),
  });
  const EndSession = Action.make("EndSession", SessionId, {
    command: calls.endSession,
    args: (id) => ({ params: { id } }),
  });
  const EndOtherSessions = Action.make("EndOtherSessions", Schema.Null, {
    command: calls.endOtherSessions,
    args: () => ({}),
  });
  const ConnectButton = Action.make("ConnectButton", Schema.Struct({ slug: Slug, next: Schema.String }), {
    command: calls.connectService,
    args: ({ next, slug }) => ({ params: { slug }, payload: { next } }),
  });
  const DisconnectButton = Action.make("DisconnectButton", Slug, {
    command: calls.disconnectService,
    args: (slug) => ({ params: { slug } }),
  });
  const NoticeSwitch = Toggle.make("NoticeSwitch", SignInNotice, (notice, isWanted) =>
    calls.chooseNotice.make({ params: { notice }, payload: { isWanted } }),
  );

  return {
    Passkeys: <M>(h: Html.H<M>, words: Wording, signIn: SignInView, adding: string) => {
      const { onlyWay, passkeys: all } = signIn;
      const { format, messages } = words;
      const isKept = all.length === 1 && (onlyWay === "passkey" || lastStep(signIn) === "passkey");
      const { added, lastUsed, name: nameOf, never, passkeys, remove } = messages.entrance.security;
      return Part(
        h,
        { title: passkeys.title, more: words.knowsPasskeys && h.a.attr("href", adding).children(passkeys.add) },
        Table(h, words, {
          rows: all,
          empty: { text: passkeys.none, add: null },
          key: ({ id }) => id,
          columns: [
            {
              name: nameOf,
              cell: ({ isAlone, name }) =>
                isAlone ? name : h.div(name, h.div.class("faint small").children(passkeys.untried)),
            },
            { name: added, cell: ({ createdAt }) => Day(h, words, format.dayOf(createdAt)) },
            {
              name: lastUsed,
              cell: ({ lastUsedAt }) => (lastUsedAt === null ? never : Recent(h, words, lastUsedAt)),
            },
            {
              name: null,
              isShort: true,
              cell: ({ id, name }) =>
                PasskeyRemoval(h, {
                  key: id,
                  props: {
                    subject: id,
                    label: remove,
                    look: "text",
                    isOff: isKept,
                    doubt: { question: passkeys.question(name), consequence: passkeys.consequence },
                  },
                }),
            },
          ],
        }),
      );
    },

    /** What somebody has set up at services that plugins bring. Whoever has none and is offered none sees nothing of it. */
    SecondSteps: <M>(
      h: Html.H<M>,
      words: Wording,
      signIn: SignInView,
      {
        away,
        hrefTo,
        next,
      }: {
        /** Where they show a code of a service for the first time. */
        readonly hrefTo: (service: ModuleName) => string;
        /** Where they go on once they come back from the pages of a service. */
        readonly next: string;
        /** The browser goes there. */
        readonly away: (url: string) => M;
      },
    ) => {
      const { secondSteps: all, stepServices } = signIn;
      const { format, messages, naming } = words;
      const { added, lastUsed, name: nameOf, never, remove, steps } = messages.entrance.security;
      const isKept = lastStep(signIn) === "second_step";
      if (Array.isReadonlyArrayEmpty([...all, ...stepServices])) return null;
      const adding = Array.map(stepServices, ({ service, shape }) => {
        const label = steps.add(moduleName(service, naming));
        return shape === "code"
          ? h.a.key(service).attr("href", hrefTo(service)).children(label)
          : StepButton(h, {
              key: service,
              props: { subject: { service, next }, label, look: "text" },
              onEmit: { Done: ({ result }) => away(result.url) },
            });
      });
      return Part(
        h,
        { title: steps.title, more: Array.isReadonlyArrayNonEmpty(adding) && h.div.class("row").children(...adding) },
        Table(h, words, {
          rows: all,
          empty: { text: steps.none, add: null },
          key: ({ id }) => id,
          columns: [
            { name: nameOf, cell: ({ name }) => name },
            { name: steps.service, cell: ({ service }) => moduleName(service, naming) },
            { name: added, cell: ({ createdAt }) => Day(h, words, format.dayOf(createdAt)) },
            { name: lastUsed, cell: ({ lastUsedAt }) => (lastUsedAt === null ? never : Recent(h, words, lastUsedAt)) },
            {
              name: null,
              isShort: true,
              cell: ({ id, name }) =>
                StepRemoval(h, {
                  key: id,
                  props: {
                    subject: id,
                    label: remove,
                    look: "text",
                    isOff: isKept,
                    doubt: { question: steps.question(name), consequence: steps.consequence },
                  },
                }),
            },
          ],
        }),
      );
    },

    /** What everybody has: a password, an authenticator, and codes for when all else is lost. */
    ways: <M>(
      h: Html.H<M>,
      words: Wording,
      signIn: SignInView,
      /** Where each is changed, and what has it open. */
      hrefTo: (part: SignInPart) => string,
      opening: (part: SignInPart) => M,
    ) => {
      const { format, messages } = words;
      const { codes, password, totp } = messages.entrance.security;
      const { codesLeft, lastUses, onlyWay, passwordSince, totpSince } = signIn;
      const day = (at: DateTime.Utc) => format.day(format.dayOf(at));
      const setUp = (label: string, part: SignInPart) =>
        SwitchButton(h, { label, isOn: false, onPress: opening(part) });
      return [
        {
          key: "password",
          name: password.title,
          details: passwordSince === null ? "" : password.changed(day(passwordSince)),
          lastUsedAt: lastUses.password,
          toggle:
            passwordSince === null
              ? setUp(password.title, "password")
              : PasswordSwitch(h, {
                  props: {
                    subject: null,
                    label: password.title,
                    isOn: true,
                    isOff: onlyWay === "password",
                    doubt: { question: password.question, consequence: password.consequence },
                  },
                }),
          change: passwordSince !== null && ChangeLink(h, words, password.title, hrefTo("password")),
        },
        {
          key: "authenticator",
          name: totp.title,
          details: totpSince === null ? "" : totp.since(day(totpSince)),
          lastUsedAt: lastUses.totp,
          toggle:
            totpSince === null
              ? setUp(totp.title, "authenticator")
              : AuthenticatorSwitch(h, {
                  props: {
                    subject: null,
                    label: totp.title,
                    isOn: true,
                    isOff: lastStep(signIn) === "totp",
                    doubt: { question: totp.question, consequence: totp.consequence },
                  },
                }),
          change: totpSince !== null && ChangeLink(h, words, totp.title, hrefTo("authenticator")),
        },
        ...(hasSecondStep(signIn)
          ? [
              {
                key: "codes",
                name: codes.title,
                details: codes.left(format.number(codesLeft), format.number(codesEach)),
                lastUsedAt: lastUses.recovery_code,
                toggle: null,
                change: h.a.attr("href", hrefTo("codes")).children(codes.renew),
              },
            ]
          : []),
      ];
    },

    /** The accounts at other services with which somebody signs in, and the services at which they can connect one. */
    services: <M>(
      h: Html.H<M>,
      words: Wording,
      {
        connected,
        next,
        offered,
        onlyWay,
      }: Pick<SignInView, "onlyWay"> & {
        readonly connected: ReadonlyArray<IdentityView>;
        readonly offered: ReadonlyArray<{ readonly name: string; readonly slug: Slug }>;
        /** Where they go on once they have connected one. */
        readonly next: string;
      },
      /** The browser goes to the service. */
      away: (url: string) => M,
    ) => {
      const own = words.messages.entrance.security.services;
      const isOff = onlyWay === "service";
      const onEmit = { Done: ({ result }: { readonly result: typeof Destination.Type }) => away(result.url) };
      const open = Array.filter(offered, ({ slug }) => !Array.some(connected, (identity) => identity.slug === slug));
      return [
        ...Array.map(connected, ({ email, lastUsedAt, name, slug }) => {
          const props = { subject: slug, isOff, doubt: { question: own.question(name), consequence: own.consequence } };
          return {
            key: slug,
            name,
            details: email ?? "",
            lastUsedAt,
            toggle: DisconnectButton(h, { key: `${slug} switch`, props: { ...props, label: name, isOn: true } }),
            change: DisconnectButton(h, {
              key: slug,
              props: { ...props, label: own.disconnect, look: "text", object: name },
            }),
          };
        }),
        ...Array.map(open, ({ name, slug }) => {
          const subject = { slug, next };
          return {
            key: slug,
            name,
            details: "",
            lastUsedAt: null,
            toggle: ConnectButton(h, {
              key: `${slug} switch`,
              props: { subject, label: name, isOn: false },
              onEmit,
            }),
            change: ConnectButton(h, {
              key: slug,
              props: { subject, object: name, label: own.connect, look: "text" },
              onEmit,
            }),
          };
        }),
      ];
    },

    /** Where somebody is signed in. */
    Devices: <M>(h: Html.H<M>, words: Wording, sessions: ReadonlyArray<SessionView>) => {
      const { messages } = words;
      const { devices, lastUsed } = messages.entrance.security;
      return Part(
        h,
        {
          title: devices.title,
          more:
            sessions.length > 1 &&
            EndOtherSessions(h, {
              props: {
                subject: null,
                label: devices.others,
                look: "text",
                doubt: { question: devices.question, consequence: devices.consequence },
              },
            }),
        },
        Table(h, words, {
          rows: sessions,
          empty: { add: null },
          key: ({ id }) => id,
          columns: [
            { name: devices.device, cell: (session) => DeviceAt(h, words, session) },
            { name: devices.network, cell: (session) => Place(h, words, session) },
            { name: devices.since, cell: ({ createdAt }) => Day(h, words, words.format.dayOf(createdAt)) },
            {
              name: lastUsed,
              cell: ({ isHere, seenAt }) => (isHere ? devices.isHere : Recent(h, words, seenAt)),
            },
            { name: devices.until, cell: ({ expiresAt }) => Recent(h, words, expiresAt) },
            {
              name: null,
              isShort: true,
              room: 5,
              cell: (session) =>
                !session.isHere &&
                EndSession(h, {
                  key: session.id,
                  props: {
                    subject: session.id,
                    object: placeName(words, session),
                    label: messages.common.signOutThere,
                    look: "text",
                  },
                }),
            },
          ],
        }),
      );
    },

    /** What somebody has mails about that concerns all this. */
    Notices: <M>(h: Html.H<M>, { messages: { entrance, vocabulary } }: Wording, { notices: chosen }: SignInView) => {
      const { off, on, title } = entrance.security.notices;
      return Part(
        h,
        { title },
        h.div.class("field").children(
          ...Array.map(SignInNotice.literals, (notice) =>
            NoticeSwitch(h, {
              key: notice,
              props: {
                subject: notice,
                id: `sign-in ${notice}`,
                isOn: Array.contains(chosen, notice),
                label: vocabulary.signInNotice[notice],
                told: { on, off },
              },
            }),
          ),
        ),
      );
    },
  };
};
