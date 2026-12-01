import { api } from "@house/data";
import { ApiRoutes } from "@house/protocol";
import { bootServer } from "./serverClient";
import type { FoyerDesign } from "./foyerDesign";

/** 玄关需求书：整份读写，服务端是唯一真相。 */

export interface FoyerDesignResponse {
  doc: FoyerDesign;
  updatedAt: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  await bootServer();
  return api<T>(path, init);
}

export function fetchFoyerDesign(): Promise<FoyerDesignResponse> {
  return call<FoyerDesignResponse>(ApiRoutes.foyerDesign);
}

export function putFoyerDesign(doc: FoyerDesign): Promise<FoyerDesignResponse> {
  return call<FoyerDesignResponse>(ApiRoutes.foyerDesign, {
    method: "PUT",
    body: JSON.stringify(doc),
  });
}
