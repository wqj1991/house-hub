import { api } from "@house/data";
import { ApiRoutes } from "@house/protocol";
import type {
  ApplianceAdvice,
  ApplianceAdviceInput,
  ApplianceLibraryDoc,
  ApplianceParameterInput,
  ApplianceParameterSheet,
  AppliancePicksDoc,
} from "@house/core";
import { bootServer } from "./serverClient";

/**
 * 家电选购两份数据：
 *  - 参数库（数据库）：查过的型号参数都存一份，不带到手价；
 *  - 我选的家电：要买的那几台 + 自己填的到手价。
 * AI 两个接口只送需求/品牌，Key 和模型调用都在服务端，全部走设备令牌。
 */

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  await bootServer();
  return api<T>(path, init);
}

export interface AppliancePicksResponse {
  doc: AppliancePicksDoc;
  updatedAt: string;
}

export function fetchAppliancePicks(): Promise<AppliancePicksResponse> {
  return call<AppliancePicksResponse>(ApiRoutes.appliancePicks);
}

export function putAppliancePicks(doc: AppliancePicksDoc): Promise<AppliancePicksResponse> {
  return call<AppliancePicksResponse>(ApiRoutes.appliancePicks, {
    method: "PUT",
    body: JSON.stringify(doc),
  });
}

export interface ApplianceLibraryResponse {
  doc: ApplianceLibraryDoc;
  updatedAt: string;
}

export function fetchApplianceLibrary(): Promise<ApplianceLibraryResponse> {
  return call<ApplianceLibraryResponse>(ApiRoutes.applianceLibrary);
}

export function putApplianceLibrary(doc: ApplianceLibraryDoc): Promise<ApplianceLibraryResponse> {
  return call<ApplianceLibraryResponse>(ApiRoutes.applianceLibrary, {
    method: "PUT",
    body: JSON.stringify(doc),
  });
}

export function requestApplianceAdvice(input: ApplianceAdviceInput): Promise<ApplianceAdvice> {
  return call<ApplianceAdvice>(ApiRoutes.applianceAdvice, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function requestApplianceParameters(input: ApplianceParameterInput): Promise<ApplianceParameterSheet> {
  return call<ApplianceParameterSheet>(ApiRoutes.applianceParameters, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ *
 * 产品图：按「品牌 + 型号」去电商抓，Bing 图片搜索返回的就是淘宝/京东的真实商品图。
 * 抓回来的地址存原图 URL，渲染时统一走 /house-api/appliance/image 代理（电商图有防盗链）。
 * ------------------------------------------------------------------ */

export interface ApplianceImageHit {
  /** 已经指向代理的地址（预览用） */
  url: string;
  /** 原图地址：存进 picks / 参数库的是这个 */
  raw: string;
  thumb: string;
  title: string;
}

export async function searchApplianceImages(query: string, limit = 9): Promise<ApplianceImageHit[]> {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({ q, limit: String(limit) });
  const res = await call<{ images?: ApplianceImageHit[] }>(`${ApiRoutes.applianceImages}?${params.toString()}`);
  return res.images ?? [];
}
