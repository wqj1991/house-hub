import { useSyncExternalStore } from "react";

/**
 * 「思考」：装修这条路上想过的每一个决定。
 *
 * 只记两件事：定下来了什么（结论 + 理由），以及还没想明白什么（问题 + 卡在哪）。
 * 全屋选材表回答的是「买哪款」，这里回答的是「为什么是这款」——回头翻才想得起来。
 * 跟装修一样是本机档案（`house-hub:think`），不同步。
 */

export type ThinkStatus = "thinking" | "decided";

export const THINK_STATUS_LABEL: Record<ThinkStatus, string> = {
  thinking: "待想",
  decided: "已定",
};

export interface ThinkEntry {
  /** 稳定 id：不按数组下标，删一条不会把别条的编辑状态带走 */
  id: string;
  /** 一句话：定下的事，或者还没想明白的问题 */
  title: string;
  status: ThinkStatus;
  /** 已定写理由，待想写卡在哪一步 */
  note: string;
  /** 定下来 / 提出来的日子（YYYY-MM-DD） */
  date: string;
}

const KEY = "house-hub:think";

/**
 * 头一版带 5 条真实记录打底（就是这轮装修里真做过的决定），
 * 删光了就空着，不再塞回来。
 */
const DEFAULT_ENTRIES: ThinkEntry[] = [
  {
    id: "seed-glue-grade",
    title: "瓷砖胶按性能等级买，不按房间拆",
    status: "decided",
    note: "JC/T 547 只分 C1/C2 加 T/E/S1 附加特性，不分「地砖胶」「墙砖胶」；全屋留墙面胶 / 地面胶 / 背胶 / 界面剂 4 条采购项。",
    date: "2026-12-01",
  },
  {
    id: "seed-tile-room",
    title: "地砖按房间拆 5 条，不全屋一款",
    status: "decided",
    note: "卫生间要防滑 R11、阳台要抗冻找坡，跟客卧不是一款砖，合在一起就会买错。",
    date: "2026-11-28",
  },
  {
    id: "seed-wall-scope",
    title: "墙砖只做厨卫，阳台看需求",
    status: "decided",
    note: "客卧墙面不贴砖（乳胶漆/护墙板）；阳台有洗衣机、晾晒才贴到 1.2m 以上。",
    date: "2026-11-28",
  },
  {
    id: "seed-bath-slab",
    title: "卫生间要不要上 750×1500 大板？",
    status: "thinking",
    note: "卡在人工：大板要 C2TE S1 + 背胶 + 机械挂件，铺贴费按块算，比 400×800 贵一倍。",
    date: "2026-12-01",
  },
  {
    id: "seed-balcony-wall",
    title: "阳台墙砖到底贴不贴？",
    status: "thinking",
    note: "卡在洗衣机位要不要留 1.2m 防水墙裙；不留的话墙面返潮、柜背发霉。",
    date: "2026-11-30",
  },
];

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function statusOf(value: unknown): ThinkStatus {
  return value === "decided" ? "decided" : "thinking";
}

function normalize(raw: unknown): ThinkEntry[] {
  const list = Array.isArray(raw) ? raw : null;
  if (!list) return DEFAULT_ENTRIES.map((entry) => ({ ...entry }));
  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      id: text(item.id) || `id-${Math.random().toString(36).slice(2, 9)}`,
      title: text(item.title).trim(),
      status: statusOf(item.status),
      note: text(item.note).trim(),
      date: text(item.date),
    }))
    .filter((entry) => entry.title !== "");
}

const listeners = new Set<() => void>();
let state: ThinkEntry[] | null = null;

function load(): ThinkEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    // 没存过 ≠ 存了空数组：前者给初始记录，后者尊重「已经全删了」
    return raw === null ? normalize(null) : normalize(JSON.parse(raw));
  } catch {
    return normalize(null);
  }
}

function commit(next: ThinkEntry[]): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 隐私模式写不进去：内存里照常工作
  }
  for (const fn of listeners) fn();
}

function ensure(): ThinkEntry[] {
  if (!state) state = load();
  return state;
}

export function getThink(): ThinkEntry[] {
  return ensure();
}

export function subscribeThink(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useThink(): ThinkEntry[] {
  return useSyncExternalStore(subscribeThink, getThink, getThink);
}

function today(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** 新记一条：默认挂在「待想」下，想明白了再点成已定。 */
export function addThink(title: string, note: string): void {
  const clean = title.trim();
  if (!clean) return;
  commit([
    { id: `t${Date.now().toString(36)}`, title: clean, status: "thinking", note: note.trim(), date: today() },
    ...ensure(),
  ]);
}

export function patchThink(id: string, patch: Partial<Pick<ThinkEntry, "title" | "note" | "status">>): void {
  commit(
    ensure().map((entry) => {
      if (entry.id !== id) return entry;
      const next = { ...entry, ...patch };
      // 从「待想」翻成「已定」那天，日期跟着更新成定下来的日子
      if (patch.status === "decided" && entry.status !== "decided") next.date = today();
      return { ...next, title: next.title.trim(), note: next.note.trim() };
    }),
  );
}

export function toggleThinkStatus(id: string): void {
  const hit = ensure().find((entry) => entry.id === id);
  if (hit) patchThink(id, { status: hit.status === "decided" ? "thinking" : "decided" });
}

export function removeThink(id: string): void {
  commit(ensure().filter((entry) => entry.id !== id));
}

export interface ThinkSummary {
  decided: number;
  thinking: number;
  total: number;
}

export function summarizeThink(entries: ThinkEntry[]): ThinkSummary {
  const decided = entries.filter((entry) => entry.status === "decided").length;
  return { decided, thinking: entries.length - decided, total: entries.length };
}
