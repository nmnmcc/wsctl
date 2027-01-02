---
title: Themes and languages
description: How a plugin brings a theme for the pages for customers, or everything that wsctl says in one more language.
order: 13.5
---

[Writing a plugin](writing-plugins.md) has what every plugin needs, such as [its package](writing-plugins.md#the-package). To change colours, words or the menu of one installation, you need none: see
[How it looks](customizing.md).

## A theme

`Theme.make` brings a look for the pages for customers, which the [operator chooses](customizing.md#themes) under **Settings → Branding**. The emails
follow it. The pages for staff always look like wsctl, and documents are black on white. This is `src/paper.ts`:

```ts
import { Theme } from "@nmnmcc/wsctl/plugin";

export const paper = Theme.make({
  color: "#7a3e1d",
  corners: "soft",
  grounds: {
    light: { base: "#f3eee3", surface: "#fffdf8", ink: "#221d16" },
    dark: { base: "#14110c", surface: "#211d17", ink: "#f5efe3" },
  },
  typeface: "fonts/paper.woff2",
  styles: "h1 { font-weight: 600; }",
});
```

- **`grounds`** are the ground of a page (`base`), what stands on it (`surface`), and the text (`ink`), for light pages and for dark ones.
  wsctl makes every grey between them, and colours for whoever wants more contrast, so that every text can be read. For that the text needs a
  contrast of at least 10 to 1 to both grounds. With less, the plugin does not load, and says which one it is.
- **`color`**, **`palette`** and **`corners`** are what the form is filled in with when somebody chooses the theme. They belong to the company, so it
  can change them, and a new version of the theme leaves them alone.
- **`typeface`** is a file in the format WOFF2 of at most a megabyte in the package, best a variable one from regular to bold. A typeface that the operator has sent
  comes before it, and letters that it lacks come from the system. Name the file in `files` of `package.json`, and put its licence beside it.
- **`styles`** is a style sheet for the rest. It comes after everything of wsctl and before the [style sheet of the
  operator](customizing.md#a-style-sheet-of-your-own), so neither needs `!important`. Take colours from the custom properties, such as `--main`,
  `--surface` and `--edge`: then dark pages and those with more contrast need nothing more. Pictures and fonts from other addresses do not load.

The names of the classes are no promise. A theme that uses them says in its `peerDependencies` for which versions of wsctl it was made, as in
[the package](writing-plugins.md#the-package). `problemsOf` in a [test](writing-plugins.md#testing) says whether everything can be read, and a [preview](customizing.md#colour-shades-and-corners) shows
the rest before anybody else sees it.

A theme that is switched off with its plugin gives the pages the look of wsctl at once, and gets them back when it is switched on. As long as the
settings or the draft name a theme, its plugin cannot be removed.

## A language

`Language.make` brings all that wsctl says to customers in a language that it does not have: the pages, the emails, the documents and the
answers of the [API](api.md). Where the plugin has the texts of the pages for staff too, administrators can choose the language for
themselves. Once it is installed, the operator [offers it to customers](languages.md#more-languages). That of the Spanish one begins like this:

```ts
import { Language, Plugin } from "@nmnmcc/wsctl/plugin";

import * as customer from "./catalog/customer/index.ts";
import { messages } from "./catalog/index.ts";
import { registryFields } from "./catalog/registryFields.ts";

export default Plugin.make({
  name: "spanish",
  texts: {
    en: {
      about: "Spanish for customers",
      languages: { es: { label: "Spanish", about: "Spanish as it is understood in every country" } },
    },
  },
  provides: {
    languages: { es: Language.make({ messages, registryFields, customer, folder: "src/catalog" }) },
  },
});
```

The name of the language is its tag in small letters, such as `es`, `pt-pt` or `sr-latn`. It is one that wsctl lacks and that Node.js knows:
from the tag come how numbers, days, amounts and lists are written, the names of countries, and the direction of the pages.

Begin with a copy of the English texts, from
[`src/localization/catalogs/en`](https://github.com/nmnmcc/wsctl/tree/main/src/localization/catalogs/en), or of Spanish, from
[`plugins/spanish`](https://github.com/nmnmcc/wsctl/tree/main/plugins/spanish), which has the forms that a plugin needs. The types are
those of the English texts, so the compiler names each text that is missing.

- **`messages`** are what emails, documents and the API say. `Language.draftsOf` makes the drafts of all emails from the words in
  `letters.ts`.
- **`registryFields`** are the questions that some registries ask, such as the one of `.es` for the number of an identity card.
- **`customer`** are the pages for customers, and **`staff`** those for staff. Each is a module that exports `shared` and `texts`.
- **`folder`** is where all of it lies, by its path in the package. Browsers load the texts of the pages from there, file by file:
  those of customers from `customer/index.ts`, or `.js`, and those of staff from `staff/index.ts`. wsctl takes away the types, so nothing has
  to be built for it.

What browsers load can import the other files of the folder and `@nmnmcc/wsctl/plugin/catalog`, and nothing else. That module has what texts are
made with, such as `pluralsOf`, which chooses the form of a word with a number. Spanish has three:

```ts
import { pluralsOf } from "@nmnmcc/wsctl/plugin/catalog";

const plural = pluralsOf<"one" | "many" | "other">("es");
```

Name the forms that [CLDR has for the language](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html).
A word that lacks one of them does not compile.

A new version of wsctl says more than the plugin knows of. Until the plugin has it too, those texts are in English, and when wsctl starts, its
log counts and names them. An author finds them at once, as the plugin no longer compiles with the new version.

When the plugin is turned off, whoever reads its language reads that of the company instead, or English if that is the one that is gone.
Customers keep the language that they have chosen, and texts that the operator has written in it stay, so that everything is as before once it is
turned on again. As long as the language is offered to customers, the plugin cannot be removed.

What other plugins say, such as the name of a payment provider, is theirs to translate: each can have texts in this language as in any
[other](writing-plugins.md#texts). Documents are set from left to right only, so a language that is written from right to left has pages and emails that run
that way, and PDF files that do not.
