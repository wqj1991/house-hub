import { useSyncExternalStore } from "react";

/**
 * 装修：本机档案（精装房按「区域」评，不按全屋工序评）。
 *
 * 跟「我的房子」一个路子 —— 只存这台电脑上录的东西（每个空间做到哪一步、花了多少、备注），
 * 不碰服务端；换设备就重新记，别指望同步。
 */
export type RegionStatus = "todo" | "doing" | "done";

export const REGION_STATUS_LABEL: Record<RegionStatus, string> = {
  todo: "未动",
  doing: "进行中",
  done: "已做",
};

/**
 * 这户的平面图（114㎡ 建面 / 套内约 80.3㎡）上的 10 个空间，按进门动线排。
 * 面积照抄图纸标注，用于按单价摊预算。
 */
export const DEFAULT_REGIONS: Array<{ key: string; name: string; area: number }> = [
  { key: "foyer", name: "玄关", area: 7.2 },
  { key: "living", name: "客厅", area: 18.2 },
  { key: "balcony", name: "阳台", area: 3.9 },
  { key: "kitchen", name: "厨房", area: 6.3 },
  { key: "bathDry", name: "卫生间干区", area: 2.5 },
  { key: "bath", name: "卫生间", area: 3.6 },
  { key: "master", name: "主卧", area: 14.8 },
  { key: "masterBath", name: "主卫", area: 4.1 },
  { key: "second", name: "次卧", area: 10.9 },
  { key: "kids", name: "儿童间", area: 8.8 },
];

/**
 * 整体选材：砖、瓷砖胶、门、柜子这些东西是「一件管全屋」，记到房间里就要记十份，
 * 所以单开一层，全屋只留一条。状态只有三档，跟房间一样的循环点法。
 */
export type MaterialStatus = "todo" | "picked" | "bought" | "skip";

export const MATERIAL_STATUS_LABEL: Record<MaterialStatus, string> = {
  todo: "没定",
  picked: "已定",
  bought: "已买",
  skip: "不需要",
};

/**
 * 这户真要买的整屋材料，按进场顺序排：拆旧之后先地面，再门、柜，最后软装。
 * 换房子就改这份表（房间也是这么写死的）。
 */
export const DEFAULT_MATERIALS: Array<{ key: string; name: string; group?: string }> = [
  // 地砖按房间拆：卫生间/厨房要防滑 R11、阳台要抗冻，跟客卧不是一款
  { key: "tileLiving", name: "客厅地砖", group: "地砖" },
  { key: "tileBalcony", name: "阳台地砖", group: "地砖" },
  { key: "tileKitchen", name: "厨房地砖", group: "地砖" },
  { key: "tileBath", name: "卫生间地砖", group: "地砖" },
  { key: "tileBedroom", name: "卧室地砖", group: "地砖" },
  // 墙砖只三处：厨卫按惯例整墙到顶，阳台有洗衣、晾晒才做；客卧墙面不贴砖
  { key: "tileKitchenWall", name: "厨房墙砖", group: "墙砖" },
  { key: "tileBathWall", name: "卫生间墙砖", group: "墙砖" },
  { key: "tileBalconyWall", name: "阳台墙砖", group: "墙砖" },
  // 瓷砖胶不按房间买，按性能等级买袋数：JC/T 547-2017 只分 C1/C2 和 T/E/S1 等附加特性，
  // 不分地砖胶、墙砖胶。真正决定型号的是砖（吸水率、规格自重）+ 部位（上墙抗滑移）。
  // 所以这里按等级留 4 条，哪个房间用哪种，靠报价单/用量备注对应。
  { key: "glueC2teS1", name: "墙面胶 C2TE S1（抗滑移·大板上墙）", group: "瓷砖胶" },
  { key: "glueC2", name: "地面胶 C2（抗压·普通瓷质砖）", group: "瓷砖胶" },
  { key: "glueBack", name: "背胶（玻化砖·大板用）", group: "瓷砖胶" },
  { key: "gluePrimer", name: "界面剂", group: "瓷砖胶" },
  { key: "grout", name: "美缝（同色）" },
  { key: "baseboard", name: "踢脚线" },
  // 门按位置拆 4 条：入户门是防盗门（可以先只换 C 级锁芯），卧室/卫生间/厨房才是常规「装修门」
  { key: "entryDoor", name: "入户门", group: "门" },
  { key: "bedroomDoor", name: "卧室门", group: "门" },
  { key: "bathDoor", name: "卫生间门", group: "门" },
  { key: "kitchenDoor", name: "厨房门", group: "门" },
  // 灯具按房间拆：湿区要 IP44 以上、卧室要更暖，混成一条只能记住总数
  { key: "lightLiving", name: "客厅 · 餐厅灯（主灯 / 吊灯）", group: "灯具" },
  { key: "lightBedroom", name: "卧室灯", group: "灯具" },
  { key: "lightKitchen", name: "厨房灯（含吊柜灯带）", group: "灯具" },
  { key: "lightBath", name: "卫生间灯（含镜前灯）", group: "灯具" },
  { key: "lightBalcony", name: "阳台灯", group: "灯具" },
  { key: "lightHall", name: "玄关 · 走廊（筒灯 / 射灯 / 灯带）", group: "灯具" },
  // 窗帘按房间拆：遮光率、布型、轨道都不一样（卧室要遮光、厨房要防油、阳台要隔热）
  { key: "curtainLiving", name: "客厅窗帘（纱 + 布）", group: "窗帘" },
  { key: "curtainBedroom", name: "卧室窗帘（遮光）", group: "窗帘" },
  { key: "curtainKitchen", name: "厨房窗帘", group: "窗帘" },
  { key: "curtainBath", name: "卫生间窗帘（防水）", group: "窗帘" },
  { key: "curtainBalcony", name: "阳台窗帘（隔热）", group: "窗帘" },
  // 墙面按「基层 + 各房间面漆」拆：基层是全屋一次、也是预算最大变量（铲不铲墙差几千）；面漆按房间分色号买
  { key: "wall", name: "墙面基层（铲墙 · 腻子 · 挂网）", group: "墙面" },
  { key: "wallPaintLiving", name: "客厅 · 餐厅乳胶漆", group: "墙面" },
  { key: "wallPaintBedroom", name: "卧室乳胶漆", group: "墙面" },
  { key: "wallPaintBalcony", name: "阳台墙面（刷漆）", group: "墙面" },

  // 家电按「必须提前定、决定水电和尺寸」的顺序排：先定柜里嵌的，再定挂墙上、放地上的
  { key: "applianceFridge", name: "冰箱（嵌柜 / 独立）", group: "家电" },
  { key: "applianceDishwasher", name: "洗碗机", group: "家电" },
  { key: "applianceHobHood", name: "烟机 + 灶具", group: "家电" },
  { key: "applianceSteamOven", name: "蒸烤一体 / 烤箱", group: "家电" },
  { key: "applianceWaterHeater", name: "热水器（燃气 / 零冷水）", group: "家电" },
  { key: "applianceWaterPurifier", name: "净水（前置 + 末端 RO）", group: "家电" },
  { key: "applianceLaundry", name: "洗衣机 + 烘干机", group: "家电" },
  // 空调按房间各记一条：客厅与卧室的机型、匹数、价差太大，塞一行没法记
  // 旧 key applianceAircon 留给客厅餐厅（语义最近，老数据不会丢）
  { key: "applianceAircon", name: "空调 · 客厅餐厅（风管机 / 挂机）", group: "家电" },
  { key: "acMasterBedroom", name: "空调 · 主卧（挂机）", group: "家电" },
  { key: "acSecondBedroom", name: "空调 · 次卧（挂机）", group: "家电" },
  { key: "acKidsRoom", name: "空调 · 儿童间（挂机）", group: "家电" },
  { key: "applianceBathHeater", name: "风暖浴霸", group: "家电" },
  { key: "applianceKitchenCool", name: "凉霸 / 厨房专用空调", group: "家电" },
  { key: "applianceTv", name: "电视 / 投影", group: "家电" },
  { key: "applianceRobotVac", name: "扫地机器人（含基站）", group: "家电" },
  { key: "entryShoe", name: "玄关鞋柜", group: "柜子" },
  { key: "livingCabinet", name: "客厅柜（电视柜 · 餐边柜）", group: "柜子" },
  { key: "kitchenCabinet", name: "厨房橱柜", group: "柜子" },
  { key: "bathCabinet", name: "卫生间浴室柜", group: "柜子" },
  { key: "bedroomWardrobe", name: "卧室衣柜", group: "柜子" },
  { key: "balconyCabinet", name: "阳台柜（洗衣机柜）", group: "柜子" },
];

export interface RenovationMaterial {
  key: string;
  name: string;
  /**
   * 归到哪个小标题下：地砖拆成 5 条房间项，共用一个「地砖」分组标题占一行；
   * 空串表示不进组，自己占一行。仅用于展示，不影响钱和计数。
   */
  group: string;
  status: MaterialStatus;
  /** 找的谁：品牌 / 商家 / 工长 */
  supplier: string;
  /** 型号规格：品牌型号、色号、等级（如 C2TE S1）、宽度都写这儿 */
  spec: string;
  /** 详情页里选中的那一档（常用类型里的名字），空串表示还没选 */
  variant: string;
  /** 详情页里选中的颜色 / 色号 / 色温，空串表示还没选 */
  color: string;
  /**
   * 其余维度的选择（铺法、留缝、门套、开启方向……），键是 materialGuide 里维度的 key。
   * 每类要定的维度都不一样，定长字段放不下，所以用字典存，空串等于没选。
   */
  picks: Record<string, string>;
  /** 谈下来的整屋报价（万元）；null 表示还没问价 */
  cost: number | null;
}

export interface RenovationRegion {
  key: string;
  name: string;
  /** 图纸标注的套内面积（㎡） */
  area: number;
  status: RegionStatus;
  /** 这个区域实际花掉的（万元）；null 表示还没记 */
  cost: number | null;
  /** 买了什么 / 还差什么 / 找的谁 */
  note: string;
}

export interface RenovationPlan {
  /** 装修单价（元/㎡），用来按面积摊预算 */
  pricePerSqm: number;
  regions: RenovationRegion[];
  /** 整屋选材，跟区域的 cost 是两个口径，别把同一笔钱两边都填 */
  materials: RenovationMaterial[];
}

const KEY = "house-hub:renovation";
/** 北京简装到精装的常见区间中点，用户可改。 */
const DEFAULT_PRICE_PER_SQM = 2200;

const listeners = new Set<() => void>();
let state: RenovationPlan | null = null;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function money(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function areaOf(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function statusOf(value: unknown): RegionStatus {
  return value === "done" || value === "doing" ? value : "todo";
}

function materialStatusOf(value: unknown): MaterialStatus {
  return value === "bought" || value === "picked" || value === "skip" ? value : "todo";
}

/** 只留字符串型的键值，localStorage 里可能是任意脏数据 */
function picksOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const picked = str(entry).trim();
    if (key && picked) out[key] = picked;
  }
  return out;
}

function blankPlan(): RenovationPlan {
  return {
    pricePerSqm: DEFAULT_PRICE_PER_SQM,
    regions: DEFAULT_REGIONS.map((r) => ({
      key: r.key,
      name: r.name,
      area: r.area,
      status: "todo",
      cost: null,
      note: "",
    })),
    materials: DEFAULT_MATERIALS.map((m) => ({
      key: m.key,
      name: m.name,
      group: m.group ?? "",
      status: "todo",
      supplier: "",
      spec: "",
      variant: "",
      color: "",
      picks: {},
      cost: null,
    })),
  };
}

/** localStorage 里的东西可能被手改过，逐字段挑一遍再信。 */
function normalize(raw: unknown): RenovationPlan {
  const base = blankPlan();
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  const price = money(row.pricePerSqm);
  const saved = Array.isArray(row.regions) ? row.regions : [];
  const regions = base.regions.map((fallback) => {
    const hit = saved.find((s) => s && typeof s === "object" && str((s as Record<string, unknown>).key) === fallback.key);
    if (!hit) return fallback;
    const entry = hit as Record<string, unknown>;
    return {
      key: fallback.key,
      name: str(entry.name, fallback.name) || fallback.name,
      area: areaOf(entry.area, fallback.area),
      status: statusOf(entry.status),
      cost: money(entry.cost),
      note: str(entry.note).trim(),
    };
  });
  const savedMaterials = Array.isArray(row.materials) ? row.materials : [];
  const materials = base.materials.map((fallback) => {
    const hit = savedMaterials.find(
      (s) => s && typeof s === "object" && str((s as Record<string, unknown>).key) === fallback.key,
    );
    if (!hit) return fallback;
    const entry = hit as Record<string, unknown>;
    return {
      key: fallback.key,
      name: str(entry.name, fallback.name) || fallback.name,
      group: str(entry.group, fallback.group) || fallback.group,
      status: materialStatusOf(entry.status),
      supplier: str(entry.supplier).trim(),
      spec: str(entry.spec).trim(),
      variant: str(entry.variant).trim(),
      color: str(entry.color).trim(),
      picks: picksOf(entry.picks),
      cost: money(entry.cost),
    };
  });
  return { pricePerSqm: price && price > 0 ? price : base.pricePerSqm, regions, materials };
}

function load(): RenovationPlan {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return blankPlan();
  }
}

function commit(next: RenovationPlan): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 隐私模式下写不进去：内存里照常工作
  }
  for (const fn of listeners) fn();
}

function ensure(): RenovationPlan {
  if (!state) state = load();
  return state;
}

export function getRenovation(): RenovationPlan {
  return ensure();
}

export function subscribeRenovation(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useRenovation(): RenovationPlan {
  return useSyncExternalStore(subscribeRenovation, getRenovation, getRenovation);
}

export function setPricePerSqm(price: number | null): void {
  const prev = ensure();
  commit({ ...prev, pricePerSqm: price && price > 0 ? price : DEFAULT_PRICE_PER_SQM });
}

export function setRegionStatus(key: string, status: RegionStatus): void {
  const prev = ensure();
  commit({ ...prev, regions: prev.regions.map((r) => (r.key === key ? { ...r, status } : r)) });
}

/** 点一下往后推一格：未动 → 进行中 → 已做 → 未动。 */
export function nextStatus(status: RegionStatus): RegionStatus {
  return status === "todo" ? "doing" : status === "doing" ? "done" : "todo";
}

export function setRegion(key: string, patch: Partial<Pick<RenovationRegion, "cost" | "note">>): void {
  const prev = ensure();
  commit({
    ...prev,
    regions: prev.regions.map((r) => (r.key === key ? { ...r, ...patch } : r)),
  });
}

export function setMaterialStatus(key: string, status: MaterialStatus): void {
  const prev = ensure();
  commit({ ...prev, materials: prev.materials.map((m) => (m.key === key ? { ...m, status } : m)) });
}

/** 点一下往后推一格：没定 → 已定 → 已买 → 不需要 → 没定。 */
export function nextMaterialStatus(status: MaterialStatus): MaterialStatus {
  if (status === "todo") return "picked";
  if (status === "picked") return "bought";
  if (status === "bought") return "skip";
  return "todo";
}

export function setMaterial(
  key: string,
  patch: Partial<Pick<RenovationMaterial, "supplier" | "spec" | "variant" | "color" | "picks" | "cost">>,
): void {
  const prev = ensure();
  commit({
    ...prev,
    materials: prev.materials.map((m) => (m.key === key ? { ...m, ...patch } : m)),
  });
}

export function resetPlan(): void {
  commit(blankPlan());
}

export interface RenovationSummary {
  /** 套内合计面积（㎡）：各区域面积之和 */
  innerArea: number;
  /** 估算总预算（万元）：套内合计 × 单价 */
  budgetWan: number;
  /** 各区域已记花费之和（万元） */
  spentWan: number;
  /** 已经做完的区域数 */
  done: number;
  total: number;
  /** 进行中的那个区域；都做完或都没开始时为 null */
  current: RenovationRegion | null;
  /** 还没动的区域，按面积从大到小 */
  untouched: RenovationRegion[];
  /** 花费是否越过预算 */
  over: boolean;
  /** 选材清单里已填报价的合计（万元）—— 计划口径，跟「已花」不叠加 */
  materialWan: number;
  /** 已经定下来（已定 + 已买）的项数 */
  materialPicked: number;
  /** 标成「不需要」的项数——不计入进度，也不催 */
  materialSkipped: number;
  /** 真要买的项数 = 总数 - 不需要 */
  materialNeed: number;
  materialTotal: number;
  /** 电器（冰箱、空调、热水器…）单独一张卡：不并进建材的进度和报价 */
  applianceWan: number;
  appliancePicked: number;
  applianceSkipped: number;
  applianceNeed: number;
  applianceTotal: number;
}

export function summarize(plan: RenovationPlan): RenovationSummary {
  const regions = plan.regions;
  const spentWan = regions.reduce((sum, r) => sum + (r.cost ?? 0), 0);
  const innerArea = regions.reduce((sum, r) => sum + r.area, 0);
  const budgetWan = (innerArea * plan.pricePerSqm) / 10000;
  // 电器和建材共用一张清单、一套状态机和同一份指南，但算账要分开：
  // 建材是「装完就不动了」，电器是「搬家还能带走」，混在一起两个数都不准。
  const mats = plan.materials.filter((m) => m.group !== "家电");
  const apps = plan.materials.filter((m) => m.group === "家电");
  const wan = (list: typeof plan.materials) => list.reduce((sum, m) => sum + (m.cost ?? 0), 0);
  const picked = (list: typeof plan.materials) =>
    list.filter((m) => m.status === "picked" || m.status === "bought").length;
  const skipped = (list: typeof plan.materials) => list.filter((m) => m.status === "skip").length;
  return {
    innerArea,
    budgetWan,
    spentWan,
    done: regions.filter((r) => r.status === "done").length,
    total: regions.length,
    current: regions.find((r) => r.status === "doing") ?? null,
    untouched: regions.filter((r) => r.status === "todo").sort((a, b) => b.area - a.area),
    over: budgetWan > 0 && spentWan > budgetWan,
    materialWan: wan(mats),
    materialPicked: picked(mats),
    materialSkipped: skipped(mats),
    materialNeed: mats.filter((m) => m.status !== "skip").length,
    materialTotal: mats.length,
    applianceWan: wan(apps),
    appliancePicked: picked(apps),
    applianceSkipped: skipped(apps),
    applianceNeed: apps.filter((m) => m.status !== "skip").length,
    applianceTotal: apps.length,
  };
}
