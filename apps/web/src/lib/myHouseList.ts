import { useSyncExternalStore } from "react";

/**
 * 我的房子：本机档案。
 *
 * 只存「我自己这套」才有的东西 —— 挂了哪个楼盘、楼栋单元房号、户型面积、买入价。
 * 区域 / 环线 / 均价 / 户型图 / 坐标这些小区公共事实仍然从服务端楼盘快照拿，
 * 同一份事实不写两遍，改数据也只改一处。
 */
export interface MyHouse {
  uid: string;
  /** 展示名（小区名，允许比楼盘全名短） */
  name: string;
  /** 服务端楼盘快照 uid（fs-…）；空串表示这套还没挂楼盘 */
  projectUid: string;
  /** 户型名，如 D2臻悦 3室2厅1厨2卫 */
  layout: string;
  /** 建筑面积（㎡） */
  area: number | null;
  building: string;
  unit: string;
  room: string;
  /** 买入总价（万元） */
  totalPrice: number | null;
  /** 买入日期 yyyy-mm-dd */
  buyDate: string;
  note: string;
}

const HOUSES_KEY = "house-hub:my-houses";
const ACTIVE_KEY = "house-hub:my-house-active";

/** 首次打开时预置的那套：用户实买的是禧悦兴城 D2 114㎡。 */
export const DEFAULT_HOUSE: MyHouse = {
  uid: "house-xiyue-xingcheng",
  name: "禧悦兴城",
  projectUid: "fs-1010203707",
  layout: "D2臻悦 3室2厅1厨2卫",
  area: 114,
  building: "2号地2号楼",
  unit: "4单元",
  room: "1002",
  totalPrice: null,
  buyDate: "",
  note: "",
};

export interface HouseState {
  houses: MyHouse[];
  activeUid: string;
}

const listeners = new Set<() => void>();
let state: HouseState | null = null;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** localStorage 里的东西可能被手改过，逐字段挑一遍再信。 */
function normalize(raw: unknown): MyHouse | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const uid = str(row.uid).trim();
  const name = str(row.name).trim();
  if (!uid || !name) return null;
  return {
    uid,
    name,
    projectUid: str(row.projectUid).trim(),
    layout: str(row.layout).trim(),
    area: num(row.area),
    building: str(row.building).trim(),
    unit: str(row.unit).trim(),
    room: str(row.room).trim(),
    totalPrice: num(row.totalPrice),
    buyDate: str(row.buyDate).trim(),
    note: str(row.note).trim(),
  };
}

function load(): HouseState {
  let houses: MyHouse[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HOUSES_KEY) ?? "[]");
    if (Array.isArray(parsed)) {
      houses = parsed.map(normalize).filter((h): h is MyHouse => h !== null);
    }
  } catch {
    houses = [];
  }
  if (houses.length === 0) {
    // 第一次打开（或本地被清空）：先把实买那套放进去，页面不至于空白
    houses = [{ ...DEFAULT_HOUSE }];
  }
  const savedActive = localStorage.getItem(ACTIVE_KEY) ?? "";
  const activeUid = houses.some((h) => h.uid === savedActive) ? savedActive : houses[0]!.uid;
  return { houses, activeUid };
}

function persist(next: HouseState): void {
  try {
    localStorage.setItem(HOUSES_KEY, JSON.stringify(next.houses));
    localStorage.setItem(ACTIVE_KEY, next.activeUid);
  } catch {
    // 隐私模式下写不进去：内存里照常工作，不打断用户
  }
}

function commit(next: HouseState): void {
  state = next;
  persist(next);
  for (const fn of listeners) fn();
}

function ensure(): HouseState {
  if (!state) state = load();
  return state;
}

export function getHouseState(): HouseState {
  return ensure();
}

export function subscribeHouses(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** 当前选中那套；列表空了就回落到预置那套，调用方不用再判空。 */
export function activeOf(snapshot: HouseState): MyHouse {
  return snapshot.houses.find((h) => h.uid === snapshot.activeUid) ?? snapshot.houses[0] ?? DEFAULT_HOUSE;
}

export function newHouseDraft(): MyHouse {
  return {
    uid: "house-" + Date.now().toString(36),
    name: "",
    projectUid: "",
    layout: "",
    area: null,
    building: "",
    unit: "",
    room: "",
    totalPrice: null,
    buyDate: "",
    note: "",
  };
}

/** 新增或整条覆盖（按 uid 匹配）。 */
export function saveHouse(house: MyHouse): void {
  const prev = ensure();
  const exists = prev.houses.some((h) => h.uid === house.uid);
  const houses = exists ? prev.houses.map((h) => (h.uid === house.uid ? house : h)) : [...prev.houses, house];
  commit({ houses, activeUid: house.uid });
}

export function removeHouse(uid: string): void {
  const prev = ensure();
  const houses = prev.houses.filter((h) => h.uid !== uid);
  if (houses.length === prev.houses.length) return;
  const activeUid = prev.activeUid === uid ? (houses[0]?.uid ?? "") : prev.activeUid;
  commit({ houses, activeUid });
}

export function setActiveHouse(uid: string): void {
  const prev = ensure();
  if (prev.activeUid === uid) return;
  commit({ ...prev, activeUid: uid });
}

export function useHouseState(): HouseState {
  return useSyncExternalStore(subscribeHouses, getHouseState, getHouseState);
}

/** 「2号地2号楼 4单元 1002」这样的门牌串；缺哪段就少哪段。 */
export function housePlate(house: MyHouse): string {
  return [house.building, house.unit, house.room].filter(Boolean).join(" ");
}
