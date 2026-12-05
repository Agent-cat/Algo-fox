"use client";

import { useEffect } from "react";

const CHANNEL_NAME = "algofox-tab-presence";
const PING = "ALGOFOX_TAB_PING";
const PONG = "ALGOFOX_TAB_PONG";

let channel: BroadcastChannel | null = null;
let tabId = "";

function getTabId() {
  if (tabId) return tabId;
  tabId =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return tabId;
}

function ensureChannel() {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (channel) return channel;

  const currentTabId = getTabId();
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent) => {
    if (event.data?.type !== PING) return;
    channel?.postMessage({ type: PONG, tabId: currentTabId });
  };

  return channel;
}

export async function hasOtherAppTabs(): Promise<boolean> {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return false;

  const activeChannel = ensureChannel();
  if (!activeChannel) return false;

  const currentTabId = getTabId();
  const probe = new BroadcastChannel(CHANNEL_NAME);
  const seen = new Set<string>();

  let settle!: (value: boolean) => void;
  const result = new Promise<boolean>((resolve) => {
    settle = resolve;
  });

  let finished = false;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    probe.onmessage = null;
    probe.close();
    settle(seen.size > 0);
  };

  probe.onmessage = (event: MessageEvent) => {
    if (event.data?.type !== PONG || event.data.tabId === currentTabId) return;
    seen.add(event.data.tabId);
  };

  const ping = () => {
    if (finished) return;
    probe.postMessage({ type: PING, tabId: currentTabId });
  };

  ping();
  timers.push(setTimeout(ping, 400), setTimeout(ping, 800), setTimeout(finish, 1200));

  return result;
}

export default function TabPresence() {
  useEffect(() => {
    ensureChannel();
  }, []);

  return null;
}
