// 7TV presence pings (see src-tauri/src/seventv.rs). Overlays such as UChat only show your 7TV
// paint after 7TV announces you in the channel, which happens when it receives a presence ping;
// the 7TV browser extension sends those, so messages sent from Chatzooka need them too.
// Sent when Streamer.bot connects, every 5 minutes, and just before you send a Twitch message.
// Your 7TV user ID is looked up from your Twitch ID (from Streamer.bot), so there's nothing to set.
import { streamerbot } from "../streamerbot/connection.svelte";

const EVERY_MS = 5 * 60_000;
/** A ping this recent is enough before sending a message. */
const FRESH_MS = 30_000;
/** Longest a message waits for the ping before sending anyway. */
const SEND_WAIT_MS = 1500;

const inApp = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

class SevenTvPresence {
  /** Your 7TV user ID, once looked up (null: you have no 7TV account linked). */
  userId = $state<string | null | undefined>(undefined);
  #channelId: string | null = null;
  #lastPing = 0;
  #inFlight: Promise<void> | null = null;
  #warned = false;
  #started = false;

  start(): void {
    if (this.#started || !inApp) return;
    this.#started = true;
    $effect.root(() => {
      $effect(() => {
        const twitchId = streamerbot.status === "connected" ? streamerbot.accounts.twitch?.id : undefined;
        if (!twitchId || twitchId === this.#channelId) return;
        this.#channelId = twitchId;
        this.userId = undefined;
        void this.#lookUp(twitchId).then(() => this.ping());
      });
    });
    setInterval(() => void this.ping(), EVERY_MS);
  }

  async #lookUp(twitchId: string): Promise<void> {
    try {
      const res = await fetch(`https://7tv.io/v3/users/twitch/${encodeURIComponent(twitchId)}`);
      if (res.status === 404) {
        this.userId = null;
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const connection = await res.json();
      this.userId = connection?.user?.id ? String(connection.user.id) : null;
    } catch (e) {
      console.warn("Couldn't look up your 7TV account", e);
    }
  }

  /** Tell 7TV you're in your channel. Never throws. */
  ping(): Promise<void> {
    if (!this.userId || !this.#channelId) return Promise.resolve();
    this.#inFlight ??= (async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("seventv_presence", { userId: this.userId, channelId: this.#channelId });
        this.#lastPing = Date.now();
      } catch (e) {
        if (!this.#warned) console.warn("7TV presence ping failed", e);
        this.#warned = true;
      } finally {
        this.#inFlight = null;
      }
    })();
    return this.#inFlight;
  }

  /** Just before sending a Twitch message: ping unless one went out very recently, without
   *  holding the message up for long. */
  async beforeSend(): Promise<void> {
    if (Date.now() - this.#lastPing < FRESH_MS) return;
    await Promise.race([this.ping(), new Promise((r) => setTimeout(r, SEND_WAIT_MS))]);
  }
}

export const sevenTvPresence = new SevenTvPresence();
