/**
 * Is loaded before the program where a test starts a server. A run that is killed has no time to end what it has started,
 * but the system closes the pipe between them, whichever way the run ends. The server ends with that.
 */
import { isMainThread } from "node:worker_threads";

// The threads of the server load this as well, and have no such pipe.
if (isMainThread) {
  process.stdin.once("end", () => process.exit(1)).resume();
  // A server that ends by itself does not wait for the run.
  if ("unref" in process.stdin) process.stdin.unref();
}
