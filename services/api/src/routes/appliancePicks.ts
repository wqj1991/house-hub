import { Hono } from "hono";
import { appliancePicksSchema, emptyAppliancePicks, type AppliancePicksDoc } from "@house/core";
import { ApiRoutes } from "@house/protocol";
import { deviceAuth } from "../auth";
import type { AppEnv } from "../auth";
import type { Db } from "../db";

/**
 * 家电选购 · 待选清单：数据住在服务端（跟玄关需求书一个路子）。
 * 整份读写 —— 加一台、改价、删一台、AI 补的参数表，保存时一次提交。
 */

const ROW_ID = 1;

interface StoredRow {
  doc: string;
  updated_at: string;
}

export function appliancePickRoutes(db: Db) {
  const app = new Hono<AppEnv>();
  const auth = deviceAuth(db);

  function readDoc(): { doc: AppliancePicksDoc; updatedAt: string } {
    const row = db
      .prepare("select doc, updated_at from appliance_picks_doc where id = ?")
      .get(ROW_ID) as StoredRow | undefined;
    if (!row) return { doc: emptyAppliancePicks(), updatedAt: "" };
    try {
      const parsed = appliancePicksSchema.safeParse(JSON.parse(row.doc));
      return { doc: parsed.success ? parsed.data : emptyAppliancePicks(), updatedAt: row.updated_at };
    } catch {
      return { doc: emptyAppliancePicks(), updatedAt: row.updated_at };
    }
  }

  function writeDoc(doc: AppliancePicksDoc): string {
    const at = new Date().toISOString();
    db.prepare(
      `insert into appliance_picks_doc (id, doc, updated_at) values (?, ?, ?)
       on conflict(id) do update set doc = excluded.doc, updated_at = excluded.updated_at`,
    ).run(ROW_ID, JSON.stringify(doc), at);
    return at;
  }

  app.get(ApiRoutes.appliancePicks, auth, (c) => c.json(readDoc()));

  app.put(ApiRoutes.appliancePicks, auth, async (c) => {
    const doc = appliancePicksSchema.parse(await c.req.json());
    const updatedAt = writeDoc(doc);
    return c.json({ doc, updatedAt });
  });

  return app;
}
