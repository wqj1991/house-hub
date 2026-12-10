import { findApplianceCategory } from "@house/core";
import { mediaUrl } from "./serverClient";

/**
 * 家电产品图：
 *  - 存进数据的是原图地址（电商 CDN 的 URL），换代理、换服务器都不用迁数据；
 *  - 渲染时统一走 /house-api/appliance/image 代理：电商图有防盗链，<img> 直连会被拦。
 *  - 没图就退回品类图标，不留空白格。
 */

/** 原图 URL → 可渲染地址（相对路径原样拼在服务端前缀后） */
export function applianceImageUrl(src: string): string {
  if (!src) return "";
  if (/^https?:\/\//i.test(src)) {
    return mediaUrl("/appliance/image?src=" + encodeURIComponent(src));
  }
  return mediaUrl(src);
}

/** 搜图用的关键词：品牌 + 系列 + 型号，名称兜底（型号最准，名称里常有容量和门型） */
export function applianceImageQuery(input: {
  categoryId?: string;
  name?: string;
  brand?: string;
  series?: string;
  model?: string;
}): string {
  const model = (input.model ?? "").trim();
  const brand = (input.brand ?? "").trim();
  const series = (input.series ?? "").trim();
  // 有完整型号最准：品牌 + 型号就够，名称里常带「637L 法式」这类修饰反而搜偏
  if (model) return [brand, model].filter(Boolean).join(" ");
  // 没型号就用名称（名称本来就含品牌系列），再补个品类词
  const name = (input.name ?? "").trim();
  const category = input.categoryId ? (findApplianceCategory(input.categoryId)?.name ?? "") : "";
  const parts: string[] = [];
  for (const part of [name, category]) {
    if (part && !parts.some((kept) => kept.includes(part))) parts.push(part);
  }
  return parts.join(" ").trim() || [brand, series].filter(Boolean).join(" ");
}
