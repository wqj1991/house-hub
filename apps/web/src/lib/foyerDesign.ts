import { schema } from "@house/core";

/**
 * 玄关定制柜需求书：默认值直接从 core 的 zod schema 生成，
 * 这样「页面上的默认数」和「服务端存的默认数」永远是同一份，不会各写一套。
 */

export type FoyerDesign = schema.FoyerDesignDto;
export type FoyerItem = schema.FoyerDesignItemDto;
export type FoyerSite = FoyerDesign["site"];
export type FoyerCabinet = FoyerDesign["cabinet"];
export type FoyerSpec = FoyerDesign["spec"];

export function defaultFoyerDesign(): FoyerDesign {
  return schema.foyerDesignSchema.parse({});
}

/** 页面上的派生数：都是在柜体尺寸上算出来的，不单独存。 */
export interface FoyerDerived {
  /** 净深 = 外深 − 门板 − 背板（毫米） */
  netDepthMm: number;
  /** 可用净深 = 净深 − 两侧墙缝 */
  clearDepthMm: number;
  /** 柜体投影面积（㎡） */
  areaSqm: number;
  /** 柜体估价（按投影 × 单价） */
  cabinetCost: number;
  /** 采购清单合计 */
  itemsCost: number;
  /** 总计 */
  total: number;
  /** 每格内宽（按中立板切分后的最小格） */
  bayWidthMm: number;
}

export function deriveFoyer(doc: FoyerDesign): FoyerDerived {
  const { cabinet, site, pricePerSqm, items } = doc;
  const netDepthMm = cabinet.depthMm - cabinet.doorMm - cabinet.backMm;
  const clearDepthMm = netDepthMm - site.wallGapMm;
  const areaSqm = (cabinet.widthMm * cabinet.heightMm) / 1_000_000;
  const cabinetCost = Math.round(areaSqm * pricePerSqm);
  const itemsCost = items.reduce((sum, it) => sum + it.qty * it.price, 0);
  const inner = cabinet.widthMm - cabinet.panelMm * 2;
  const bays = cabinet.midPanelCount + 1;
  const bayWidthMm = Math.round((inner - cabinet.panelMm * cabinet.midPanelCount) / bays);
  return {
    netDepthMm,
    clearDepthMm,
    areaSqm,
    cabinetCost,
    itemsCost,
    total: cabinetCost + itemsCost,
    bayWidthMm,
  };
}

export function yuan(v: number): string {
  return v.toLocaleString("zh-CN");
}

/** 数字输入框的值：留空当 0，别把 NaN 写进文档。 */
export function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
