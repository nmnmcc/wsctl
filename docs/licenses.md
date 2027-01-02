---
title: Licenses for software
description: How you sell software of your own with wsctl, and how a program asks whether its license is good.
order: 7.7
---

If you sell a plugin, a theme or a program of your own, wsctl can make the license keys. The program asks wsctl whether it may
run, and gets an answer that wsctl has signed. It can trust that answer for some days without asking again, so that the
websites of your customers go on when wsctl or the network is away.

## A product that makes keys

Create the product as [any other](first-steps.md), and choose **License key for software** as its **Panel**. There is nothing to
set up then: the service is **Active** as soon as its time has come, and has a key. The products say further:

| Setting                            | What it does                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Key begins with**                | Stands before the key, such as `SHOP` in `SHOP-7KQ4M-XW2PD-9RTHB-C6VNE`. It can stay empty                                                                                                                                             |
| **Bound to**                       | By what a license knows its place: the domain of the website, the IP address from which the program asks, or the folder in which it is. All that are ticked have to fit. Without any, it runs anywhere, as often as the customer wants |
| **Releases by customers per year** | How often customers can move a license to another place by themselves. With 0 only staff can                                                                                                                                           |
| **Runs without a new check for**   | For how many days the program can trust an answer, 7 if you say nothing else                                                                                                                                                           |

What you change holds from the next time on that a program asks. Services that were there before the product made keys get one as
well.

Options and add-ons reach the program too. Give an option a **Setting at the panel**, such as `seats`, and the answer has it with
its value under `features`. An add-on that is set up by a **Change to the account of the service** does the same. Every other
add-on that runs is in the answer by name.

## What customers and staff see

The customer finds the key in the welcome mail and on the page of the service, for whoever may get into services. The first place
where the program asks is the one where the license belongs: that page says since when, and when the program has asked the last
time. With **Release** the license is free again, and belongs to the next place that asks. So the program has to be gone from the
old place first, or it asks there again and keeps the license.

Staff see all of that on the page of the service, and below it every place from which programs have asked with the key, with their version and what they
were told. Old entries go with [the other logs](operating.md). Staff can release a license as often as they want, and
**Replace key**. If the customer has had a key in another system, type that one in, so that nothing changes for the program but
the address where it asks.

Whoever has the key has the license, as a program shows nothing else. So among the staff only those read it, and type one in,
who have the permission **Passwords, transfer codes and license keys**. The others see everything but the key, and can have a new one made.
The search finds a service by its whole key, as a customer writes it to the support, and not by a part of it. A mail has the
key only for those who get into the service, and neither **Sent emails** nor a copy of a mail has it.

## What a program is told

The program asks with a `POST` to `/api/license-checks`, and sends five things as JSON. All of them have to be there, and those
that do not fit the program can be blank:

| Field       | What the program sends                                                                                                       |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `key`       | The license key                                                                                                              |
| `domain`    | The name of the website that the program is, such as `shop.example`. Blank for a program that is no website                  |
| `directory` | The folder in which it is, or blank                                                                                          |
| `version`   | Its own version, which your staff see, or blank                                                                              |
| `nonce`     | 8 to 128 random characters, which are others each time. The answer has them too, so that nobody gives the program an old one |

The answer has a `token`, a JSON Web Token that is signed with `EdDSA`. On the page **Setup** of the product, below **For the software**, stand the address and the public key with which the program checks
that. Build both into it. They are the same for all your products, and stay so: a new key would stop every program that has the old one
built in, so there is no way to change it.

| Field       | What it says                                                                                                                                                                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`     | `active`: it may run. `suspended` and `ended`: so is the service. `elsewhere`: the license belongs to another place. `unknown`: there is no such key                                                                                                                                        |
| `exp`       | Until when the program can trust the answer, in seconds since 1970. It is never later than the day on which the service ends, as far as that is known already. What is not `active` holds for an hour, so that the program soon hears when the license was released or the invoice was paid |
| `product`   | The ID and the name of the product. Compare the ID with those of your products, as all of them are signed with the same key                                                                                                                                                                 |
| `customer`  | The name of the company or the customer                                                                                                                                                                                                                                                     |
| `paidUntil` | The day on which it is paid for next, or nothing if it is paid once                                                                                                                                                                                                                         |
| `quantity`  | How many the customer has of it                                                                                                                                                                                                                                                             |
| `features`  | The options and what add-ons set, each by its name. What can be had with the product and was not bought is blank                                                                                                                                                                            |
| `addons`    | The other add-ons that run, each with its ID, name and quantity                                                                                                                                                                                                                             |
| `nonce`     | What the program has sent. If that is something else, somebody has given it an old answer                                                                                                                                                                                                   |
| `domain`    | The website that the program has named. If that is not the one where it is, the answer is about another place: somebody has copied what the program keeps, or has changed its question on the way                                                                                           |
| `directory` | The folder that the program has named, which it compares in the same way                                                                                                                                                                                                                    |

A program that asks more than 60 times an hour with one key gets the status 429 and keeps the last answer. The two programs below
ask when half of the time of an answer is over, and at most every 10 minutes while wsctl does not answer.

Nobody can forge an answer, but whoever has your program can change it, as with every license. What has to hold is for the
contract with your customer.

Take the domain from what your program knows of itself, such as the address that it was set up with, and not from a header of
the request, which every visitor chooses.

## PHP

Save this as `license.php`. It needs PHP 8.1 and the extension `sodium`, which comes with PHP.

```php
<?php

/** Opens an answer, if wsctl has signed it and it is about this key at this place. */
function license_open(string $token, array $settings): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 3) {
        return null;
    }
    $read = fn(string $text) => sodium_base642bin($text, SODIUM_BASE64_VARIANT_URLSAFE_NO_PADDING);
    try {
        $isSigned = sodium_crypto_sign_verify_detached(
            $read($parts[2]),
            "$parts[0].$parts[1]",
            $read($settings['publicKey']),
        );
        $answer = $isSigned ? json_decode($read($parts[1]), true) : null;
    } catch (SodiumException) {
        return null;
    }
    $asked = [$settings['key'], trim($settings['domain']), trim($settings['directory'] ?? '')];
    return [$answer['key'] ?? null, $answer['domain'] ?? null, $answer['directory'] ?? null] === $asked ? $answer : null;
}

/** What holds for the license now, or nothing if nobody knows. The last answer is kept in a file. */
function license(array $settings): ?array
{
    $kept = json_decode((string) @file_get_contents($settings['file']), true) ?: [];
    $answer = license_open($kept['token'] ?? '', $settings);
    $now = time();
    $isFresh = $answer !== null && $now < ($answer['iat'] + $answer['exp']) / 2;
    if (!$isFresh && $now >= ($kept['triedAt'] ?? 0) + 600) {
        $nonce = bin2hex(random_bytes(16));
        $question = [
            'key' => $settings['key'],
            'domain' => $settings['domain'],
            'directory' => $settings['directory'] ?? '',
            'version' => $settings['version'] ?? '',
            'nonce' => $nonce,
        ];
        $said = @file_get_contents($settings['url'], false, stream_context_create(['http' => [
            'method' => 'POST',
            'header' => 'content-type: application/json',
            'content' => json_encode($question),
            'timeout' => 10,
        ]]));
        $token = json_decode((string) $said, true)['token'] ?? '';
        $new = license_open($token, $settings);
        if ($new !== null && hash_equals($nonce, $new['nonce'])) {
            [$answer, $kept] = [$new, ['token' => $token]];
        }
        $kept['triedAt'] = $now;
        file_put_contents($settings['file'], json_encode($kept), LOCK_EX);
    }
    return $answer !== null && $now < $answer['exp'] ? $answer : null;
}
```

Your program asks it where it starts:

```php
require __DIR__ . '/license.php';

$license = license([
    'url' => 'https://my.example.com/api/license-checks',
    'publicKey' => 'The public key from wsctl',
    'key' => $settings['license_key'],
    'domain' => parse_url($settings['site_url'], PHP_URL_HOST),
    'directory' => __DIR__,
    'version' => '2.1',
    'file' => __DIR__ . '/cache/license.json',
]);

$isGood = $license !== null
    && $license['state'] === 'active'
    && $license['product']['id'] === 'The ID of the product';
```

Keep the file where nobody can fetch it from the web. What the program does without a good license is up to you. Say what is wrong
with it on its page for administrators, and leave the visitors of a website alone.

## TypeScript

Save this as `license.ts`. It runs in Node.js from version 20 on, in Deno, in Bun and in current browsers, and needs no package.

```ts
export interface Settings {
  /** Where wsctl is asked, and the key with which its answers are checked. */
  readonly url: string;
  readonly publicKey: string;
  readonly key: string;
  readonly domain: string;
  readonly directory?: string;
  readonly version?: string;
  /** Keep the last answer, such as in a file. */
  readonly read: () => Promise<string | null>;
  readonly write: (kept: string) => Promise<void>;
}

export interface Answer {
  readonly state: "active" | "suspended" | "ended" | "elsewhere" | "unknown";
  readonly iat: number;
  readonly exp: number;
  readonly nonce: string;
  readonly key: string;
  readonly domain: string;
  readonly directory: string;
  readonly product: { readonly id: string; readonly name: string } | null;
  readonly customer: string;
  readonly paidUntil: string | null;
  readonly quantity: number;
  readonly features: Readonly<Record<string, string>>;
  readonly addons: ReadonlyArray<{ readonly id: string; readonly name: string; readonly quantity: number }>;
}

const bytes = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));

/** What wsctl reads of a name: nothing around it, and each character in one form. */
const read = (name: string) => name.trim().normalize("NFC");

/** Opens an answer, if wsctl has signed it and it is about this key at this place. */
const open = async (token: string, settings: Settings): Promise<Answer | null> => {
  const { directory = "", domain, key, publicKey } = settings;
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return null;
  const signer = await crypto.subtle.importKey("raw", bytes(publicKey), "Ed25519", false, ["verify"]);
  const signed = new TextEncoder().encode(`${head}.${body}`);
  if (!(await crypto.subtle.verify("Ed25519", signer, bytes(signature), signed))) return null;
  const answer: Answer = JSON.parse(new TextDecoder().decode(bytes(body)));
  const isAsked = answer.key === key && answer.domain === read(domain) && answer.directory === read(directory);
  return isAsked ? answer : null;
};

const ask = async (settings: Settings, nonce: string): Promise<string> => {
  const { directory = "", domain, key, url, version = "" } = settings;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, domain, directory, version, nonce }),
      signal: AbortSignal.timeout(10_000),
    });
    return (await response.json()).token ?? "";
  } catch {
    // wsctl is away. The last answer holds as long as it is good.
    return "";
  }
};

/** What holds for the license now, or nothing if nobody knows. */
export const license = async (settings: Settings): Promise<Answer | null> => {
  const now = Date.now() / 1000;
  const kept: { token?: string; triedAt?: number } = JSON.parse((await settings.read()) ?? "{}");
  let answer = await open(kept.token ?? "", settings);
  const isFresh = answer !== null && now < (answer.iat + answer.exp) / 2;
  if (!isFresh && now >= (kept.triedAt ?? 0) + 600) {
    const nonce = crypto.randomUUID();
    const token = await ask(settings, nonce);
    const next = await open(token, settings);
    if (next?.nonce === nonce) {
      answer = next;
      kept.token = token;
    }
    await settings.write(JSON.stringify({ ...kept, triedAt: now }));
  }
  return answer !== null && now < answer.exp ? answer : null;
};
```

It is used in the same way:

```ts
const found = await license({
  url: "https://my.example.com/api/license-checks",
  publicKey: "The public key from wsctl",
  key: process.env.LICENSE_KEY ?? "",
  domain: "shop.example",
  read: () => readFile("license.json", "utf8").catch(() => null),
  write: (kept) => writeFile("license.json", kept),
});

const isGood = found?.state === "active" && found.product?.id === "The ID of the product";
```

Any other language that can check a signature with Ed25519 does the same: split the token at its dots, check the third part over
the first two with the dot between them, and read the second.
