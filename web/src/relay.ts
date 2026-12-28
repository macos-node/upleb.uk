import { ANNOUNCEMENT, STATE, type NostrEvent } from "./graph";

export type RelayState = "connecting" | "live" | "down";

const SILENCE_MS = 15_000;
const RETRY_MS = 10_000;

/** Reads every repo announcement, then stays connected so a new one arrives by
 *  itself. Reconnects for as long as the page is open; each connection starts
 *  from a full read, so a deleted repo disappears too. */
export function watchRepos(url: string, onRepos: (e: NostrEvent[]) => void, onState: (s: RelayState) => void) {
  let ws: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const drop = () => {
    clearTimeout(timer);
    const old = ws;
    ws = undefined; // first, so its onclose is ignored
    old?.close();
  };
  const fail = () => {
    drop();
    onState("down");
    timer = setTimeout(connect, RETRY_MS);
  };
  function connect() {
    drop();
    const sock = new WebSocket(url);
    ws = sock;
    timer = setTimeout(fail, SILENCE_MS);
    let events: NostrEvent[] = [];
    let ready = false;

    sock.onopen = () =>
      sock.send(JSON.stringify(["REQ", "repos", { kinds: [ANNOUNCEMENT, STATE], limit: 1000 }]));
    sock.onmessage = (m) => {
      if (ws !== sock) return;
      let msg: unknown;
      try {
        msg = JSON.parse(m.data);
      } catch {
        return;
      }
      if (!Array.isArray(msg) || msg[1] !== "repos") return;
      if (msg[0] === "EVENT" && Array.isArray(msg[2]?.tags)) {
        events = [...events, msg[2]];
        if (ready) onRepos(events);
        else {
          clearTimeout(timer);
          timer = setTimeout(fail, SILENCE_MS);
        }
      } else if (msg[0] === "EOSE") {
        clearTimeout(timer);
        ready = true;
        onRepos(events);
        onState("live");
      } else if (msg[0] === "CLOSED") fail();
    };
    sock.onclose = () => {
      if (ws === sock) fail();
    };
  }
  window.addEventListener("offline", fail);
  window.addEventListener("online", connect);
  connect();
}
