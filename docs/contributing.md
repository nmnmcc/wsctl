---
title: Contributing
description: How to set up the development environment, check a change, and add a language, a panel or a page.
order: 17
---

Read [AGENTS.md](https://github.com/nmnmcc/wsctl/blob/main/AGENTS.md) before you change something. It has the rules of
the source, and it is short. The [architecture](architecture.md) is the map.

## The environment

The development environment is [devenv](https://devenv.sh). It brings Node.js, pnpm, PostgreSQL, a mailbox for tests, the
fonts and a browser, each in a fixed version.

```bash
nix profile add nixpkgs#devenv
git clone https://github.com/nmnmcc/wsctl && cd wsctl
devenv shell
devenv up
```

`devenv up` starts PostgreSQL, the mailbox, Vite, and wsctl, which starts anew when its source changes. In a second
`devenv shell`, two more commands make an administrator and something to look at. The second one signs in as exactly this
administrator, and needs the database besides, as nobody in the sample has a mailbox in which to confirm an address:

```bash
WSCTL_ADMIN_PASSWORD='correct horse battery staple' pnpm wsctl install \
  --company 'Aoi Hosting' --language en --time-zone Asia/Tokyo --currency EUR \
  --name Ada --email ada@example.com
node src/demo/furnish.ts http://localhost:8080
```

Without Nix you need what [Installation](installation.md#what-you-need) lists, the Chromium, Firefox and WebKit that belong to the
version of Playwright, and a second, empty database in `WSCTL_TEST_DATABASE_URL`.

## Check a change

```bash
pnpm check                              # format, lint, types
pnpm test                               # all tests
pnpm test test/server/Billing.test.ts   # some of them
devenv test                             # what CI runs
```

`pnpm fmt` formats everything. After a change in `src/server/database/schema`, `pnpm migration --name <what>` writes the
migration. Read it before you commit it.

A change of behaviour comes with a test that fails without it. Many files of tests share a process, so a test puts
back what it changes of it, such as the clock or an environment variable. A file that does not fails.

## Release a version

1. Write the number into `package.json` and `packages/client/package.json`, and its line, such as `0.2`, into `compose.yaml` as what
   `WSCTL_VERSION` is without anything in `.env`.
2. Once that is on `main`, push a tag: `git tag v0.2.0 && git push origin v0.2.0`.

The tag starts `.github/workflows/release.yml`, which nothing else does. It compares the numbers, runs all tests, and sets the image
up, updates it and takes it back as [Installation](installation.md#with-docker) and [Operating wsctl](operating.md#updates)
say. Then it publishes the image for x86 and ARM as `ghcr.io/nmnmcc/wsctl`, and a release on GitHub with `compose.yaml`, the files for
machines without Docker, the [client of the API](api.md#typescript), and their checksums. Last of all, the tag of the line moves to the new image, which those take who
[update by themselves](operating.md#by-itself).

With Docker, the same test runs on your machine. It names its containers, volumes and images after itself, and removes them:

```bash
docker build --file Containerfile --tag wsctl:test .
WSCTL_TEST_IMAGE=wsctl:test pnpm test test/image
```

## Add a language

A language can be a [plugin](plugin-looks.md#a-language), with no change to wsctl, as Spanish is in `plugins/spanish`. One that is part of wsctl is
there for staff as well, and a change that adds a text has to add it in that language too, or it does not compile.

1. Add its tag to `OwnLanguage` in `src/domain/Language.ts`, and its own name to `endonyms`.
2. Run `pnpm typecheck`. It now lists what is missing: the plural forms, the catalog, the loading of texts in the browser,
   and the names that Stripe, PayPal and Plesk have for the language.
3. Copy `src/localization/catalogs/en` to a folder with the tag, and translate it. A text that is missing does not compile.
   The plugins that come with wsctl have their texts in `plugins/*/src/texts.ts`, and a test finds those that are missing.
4. Add the words of the language to [GLOSSARY.md](https://github.com/nmnmcc/wsctl/blob/main/GLOSSARY.md), so that the
   same thing has the same name everywhere. A test looks for the words that the glossary rules out.

Translate what is meant and not the words, as a technical writer with this mother tongue would say it. Run the tests with the
browser, which find pages that a long word breaks.

## Add a panel, a registrar or a payment provider

Everything that wsctl speaks to is a plugin, and [Writing a plugin](writing-plugins.md) says how one is made. You can publish it
yourself. One that is to come with wsctl is a package in `plugins`:

1. Copy a folder that is like yours: `plugins/cpanel` is a good one to start from for a panel, `plugins/namesilo` for a
   registrar, and `plugins/mollie` for a payment provider. It may import the plugin API, Effect and Drizzle, and nothing
   of `src`; the linter sees to that.
2. Give it its texts in every language. A test asks for them, as the plugins of others need only English.
3. Write the driver. The important part is what happens if a call is repeated: creating an account that is there already
   has to succeed, if it is the very account, and so has deleting one that is gone.
4. Write a test beside it, with answers as the other system gives them.
5. Add it to `src/server/plugins/Bundled.ts`, to [the table](plugins.md#the-plugins-that-come-with-wsctl), and to
   [Panels, registrars and payments](integrations.md).

Every request goes through `Http.exchange`, which sees to timeouts and keeps secrets out of messages. Fail with
`Failure.refused` if asking again is no use, with `Failure.unreachable` if it may be, and with `Failure.unsupported` if the
other system cannot do it at all. `Http.json`, `Http.unreadable` and `Failure.undocumented` tell staff what to look at when an
answer is not what the documentation says. Say in your pull request whether you tried the driver with a real account.

## Add a page

Start from a page that is like yours, such as `src/staff/pages/content/Announcements.ts` for a list with a form.

1. If it needs a new call: its shape in `src/domain`, the call in `src/domain/api`, what it does in a module of `src/server`,
   and the handler in `src/server/http`.
2. The address in `routes.ts` of its side. For staff, the permission that it needs stands there too. Forms and buttons are offered
   to those who may change what the page is about. One that needs something else says so with `needs`.
3. The page in `pages/<area>/<Route>.ts`, with the name of its route, and the line for it in `Pages.ts`.
4. Its texts in every catalog, and for staff the entry in `Navigation.ts`.

A list whose rows have a page each, and that people work with, is made by `src/components/List.ts`, dense and with keys. What can be done with several
rows goes into the bar of `src/components/Several.ts` around it. If people are to put the list in order, its filter in
`src/domain` takes the fields of an `ordering` from `src/domain/Page.ts`, and `src/server/database/Ordered.ts` reads the
part that they ask for. The list of customers has all of it. Whoever works through a list has the open entry
beside it: `src/components/Panes.ts` lays both out, and the list is told with `open` which row that is. The focus stays in the
list, so `Panes` says what the open entry is called to those who do not see it.

The test of the pages finds it as soon as a link leads to it. It fails on errors in the console, on what is not accessible,
on what does not fit a small screen, on text that is cut off, and on a star at a field that may be blank, or a field without one
that may not. It also looks at the pages as someone who may change nothing, and fails on a button that is offered all the same.

It comes to each page once more by a link, as someone who only hears it, and fails if the page is not announced by its name. It fails
as well on buttons that are called alike but do different things, and on a list in a narrow window whose values do not say of
which column they are. A button says what it is about with `about` or `object`, and a link beside the name of a part is a
`PartLink`.

## The guides

These guides are the Markdown files in `docs`. What they say has to be true of the source in the same commit, so a change of
behaviour changes them too.
