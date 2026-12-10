import { describe, expect, it } from "vitest";
import {
  findLibraryHit,
  findLibraryMatch,
  libraryItemKey,
  libraryItemToPick,
  type ApplianceLibraryItem,
  type ApplianceParameterSheet,
} from "../content/appliances";

function sheet(title: string, model: string, refPrice = ""): ApplianceParameterSheet {
  return {
    title,
    overview: "",
    refPrice,
    identity: { name: title, brand: "", series: "", model },
    params: [{ group: "基本信息", name: "总容积", value: "620L", note: "" }],
    missing: [],
    prep: [],
    cautions: [],
    confidence: "medium",
  };
}

function item(over: Partial<ApplianceLibraryItem> & { id: string }): ApplianceLibraryItem {
  const name = over.name ?? over.id;
  const model = over.model ?? "";
  return {
    id: over.id,
    categoryId: over.categoryId ?? "fridge",
    name,
    brand: over.brand ?? "",
    series: over.series ?? "",
    model,
    refPrice: over.refPrice ?? "",
    image: over.image ?? "",
    source: over.source ?? "ai",
    sheet: over.sheet ?? sheet(name, model),
    createdAt: over.createdAt ?? "2026-12-01T00:00:00.000Z",
  };
}

const LIB = [
  item({ id: "a", name: "美的 熊墩墩 620L 对开门冰箱", brand: "美的", series: "熊墩墩", model: "BCD-620WKPZM(E)" }),
  item({ id: "b", name: "容声 大冰象 605L 法式多门冰箱", brand: "容声", model: "BCD-605Q60FZNBD" }),
];

describe("findLibraryMatch", () => {
  it("型号精确命中，空格连字符括号都不影响", () => {
    expect(findLibraryMatch(LIB, "fridge", "bcd 620wkpzm(e)")?.id).toBe("a");
    expect(findLibraryMatch(LIB, null, "BCD-620WKPZME")?.id).toBe("a");
  });

  it("名字写法不同但关键词全中，也算同一台（别再白跑 AI）", () => {
    expect(findLibraryMatch(LIB, "fridge", "美的 熊墩墩 620L 冰箱")?.id).toBe("a");
  });

  it("只中一个泛词不算命中", () => {
    expect(findLibraryMatch(LIB, "fridge", "冰箱")).toBeUndefined();
    expect(findLibraryMatch(LIB, "fridge", "海尔 山茶花 501L")).toBeUndefined();
  });

  it("品类不符时不串门", () => {
    expect(findLibraryMatch(LIB, "washer", "BCD-620WKPZME")).toBeUndefined();
  });

  it("太短的问题直接放弃搜索", () => {
    expect(findLibraryMatch(LIB, null, "b")).toBeUndefined();
  });

  it("findLibraryHit 就是同一个规则", () => {
    expect(findLibraryHit(LIB, "fridge", "容声 605")?.id).toBe("b");
  });
});

describe("libraryItemKey", () => {
  it("同品类同型号视为一条，跟名称无关", () => {
    const one = item({ id: "x", name: "海尔 食神 600L", model: "TR-600E7SFZSD" });
    const two = item({ id: "y", name: "海尔 大薄荷 600Max", model: "TR-600E7SFZSD" });
    expect(libraryItemKey(one)).toBe(libraryItemKey(two));
  });

  it("没型号就按名称，不同品类不合并", () => {
    const a = item({ id: "x", name: "某台机器" });
    const b = item({ id: "y", name: "某台机器", categoryId: "tv" });
    expect(libraryItemKey(a)).not.toBe(libraryItemKey(b));
  });
});

describe("libraryItemToPick", () => {
  it("同一模板每次生成独立条目，到手价和备注留空", () => {
    const source = item({ id: "a", name: "美的 熊墩墩 620L", model: "BCD-620WKPZM(E)", refPrice: "2300–3100 元" });
    const pick = libraryItemToPick(source);
    const another = libraryItemToPick(source);
    expect(new Set([source.id, pick.id, another.id]).size).toBe(3);
    expect(pick.price).toBe("");
    expect(pick.note).toBe("");
    expect(pick.refPrice).toBe("2300–3100 元");
    expect(pick.sheet?.title).toBe(source.sheet.title);
  });
});
