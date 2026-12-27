/** What runs in a browser when a notice arrives there, also if no page is open. */
import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { pushScript } from "#domain/Pushes";

const script = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
  const { title, ...rest } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, rest));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data));
});
`;

export const layer = HttpRouter.add(
  "GET",
  pushScript,
  Effect.succeed(
    HttpServerResponse.text(script, {
      contentType: "text/javascript; charset=utf-8",
      headers: { "cache-control": "no-cache" },
    }),
  ),
);
