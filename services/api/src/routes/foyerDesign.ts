import { Hono } from "hono";
import { schema } from "@house/core";
import { ApiRoutes } from "@house/protocol";
import { deviceAuth } from "../auth";
import type { AppEnv } from "../auth";
import type { Db } from "../db";

/**
 * 玄关设计需求书：数据住在服务端（跟收入文档一个路子）。
 * 整份读写 —— 页面上改的每个数字（柜体尺寸、板厚、层板步距、清单价格）保存时一次提交。
 */

const ROW_ID = 1;

export const EMPTY_FOYER_DESIGN = (): schema.FoyerDesignDto => schema.foyerDesignSchema.parse({});

interface StoredRow {
  doc: string;
  updated_at: string;
}

export function foyerDesignRoutes(db: Db) {
  const app = new Hono<AppEnv>();
  const auth = deviceAuth(db);

  function readRow(): StoredRow | undefined {
    return db
      .prepare("select doc, updated_at from foyer_design_doc where id = ?")
      .get(ROW_ID) as StoredRow | undefined;
  }

  function readDoc(): { doc: schema.FoyerDesignDto; updatedAt: string } {
    const row = readRow();
    if (!row) return { doc: EMPTY_FOYER_DESIGN(), updatedAt: "" };
    try {
      const parsed = schema.foyerDesignSchema.safeParse(JSON.parse(row.doc));
      return { doc: parsed.success ? parsed.data : EMPTY_FOYER_DESIGN(), updatedAt: row.updated_at };
    } catch {
      return { doc: EMPTY_FOYER_DESIGN(), updatedAt: row.updated_at };
    }
  }

  function writeDoc(doc: schema.FoyerDesignDto): string {
    const at = new Date().toISOString();
    db.prepare(
      `insert into foyer_design_doc (id, doc, updated_at) values (?, ?, ?)
       on conflict(id) do update set doc = excluded.doc, updated_at = excluded.updated_at`,
    ).run(ROW_ID, JSON.stringify(doc), at);
    return at;
  }

  app.get(ApiRoutes.foyerDesign, auth, (c) => c.json(readDoc()));

  app.put(ApiRoutes.foyerDesign, auth, async (c) => {
    const doc = schema.foyerDesignSchema.parse(await c.req.json());
    const updatedAt = writeDoc(doc);
    return c.json({ doc, updatedAt });
  });

  return app;
}
