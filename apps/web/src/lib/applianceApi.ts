import { api } from "@house/data";
import { ApiRoutes } from "@house/protocol";
import type {
  ApplianceAdvice,
  ApplianceAdviceInput,
  ApplianceParameterInput,
  ApplianceParameterSheet,
  AppliancePicksDoc,
} from "@house/core";
import { bootServer } from "./serverClient";

/**
 * 家电选购：待选清单走服务端整份读写；AI 两个接口只送需求/品牌，Key 和模型调用都在服务端。
 * 全部走设备令牌，和收入/玄关文档同一套登录态。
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
