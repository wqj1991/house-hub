import { Hono } from "hono";
import {
  applianceLibrarySchema,
  appliancePicksSchema,
  emptyApplianceLibrary,
  emptyAppliancePicks,
  libraryItemKey,
  type ApplianceLibraryDoc,
  type AppliancePicksDoc,
} from "@house/core";
import { ApiRoutes } from "@house/protocol";
import { deviceAuth } from "../auth";
import type { AppEnv } from "../auth";
import type { Db } from "../db";

/**
 * 家电选购两份数据，都住在服务端：
 *  1) 参数库（appliance_library_doc）——数据库：查过的型号参数都留一份，不带到手价；
 *  2) 我选的家电（appliance_picks_doc）——要买的那几台 + 自己填的到手价 / 备注。
 * 整份读写：加一台、改价、删一台、AI 补的参数表，保存时一次提交。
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

  /* ---------------- 参数库（数据库） ---------------- */

  function readLibrary(): { doc: ApplianceLibraryDoc; updatedAt: string } {
    const row = db
      .prepare("select doc, updated_at from appliance_library_doc where id = ?")
      .get(ROW_ID) as StoredRow | undefined;
    if (!row) {
      // 老库：只有「我选的家电」时，把里面带参数表的机型视为库里已有，避免用户白跑一遍 AI
      const seeded = seedLibraryFromPicks();
      return { doc: seeded, updatedAt: seeded.items.length ? writeLibrary(seeded) : "" };
    }
    try {
      const parsed = applianceLibrarySchema.safeParse(JSON.parse(row.doc));
      return { doc: parsed.success ? parsed.data : emptyApplianceLibrary(), updatedAt: row.updated_at };
    } catch {
      return { doc: emptyApplianceLibrary(), updatedAt: row.updated_at };
    }
  }

  function seedLibraryFromPicks(): ApplianceLibraryDoc {
    const { doc } = readDoc();
    const items = doc.picks
      .filter((pick) => pick.sheet)
      .map((pick) => ({
        id: `seed-${pick.id}`,
        categoryId: pick.categoryId,
        name: pick.name,
        brand: pick.brand,
        series: pick.series,
        model: pick.model,
        refPrice: pick.refPrice || pick.sheet?.refPrice || "",
        image: pick.image,
        source: pick.source,
        // filter 已保证 sheet 非空，这里断言只是让类型收窄
        sheet: pick.sheet!,
        createdAt: pick.createdAt,
      }));
    return { items };
  }

  function writeLibrary(doc: ApplianceLibraryDoc): string {
    const at = new Date().toISOString();
    db.prepare(
      `insert into appliance_library_doc (id, doc, updated_at) values (?, ?, ?)
       on conflict(id) do update set doc = excluded.doc, updated_at = excluded.updated_at`,
    ).run(ROW_ID, JSON.stringify(doc), at);
    return at;
  }

  app.get(ApiRoutes.applianceLibrary, auth, (c) => c.json(readLibrary()));

  app.put(ApiRoutes.applianceLibrary, auth, async (c) => {
    const incoming = applianceLibrarySchema.parse(await c.req.json());
    // 同品类同型号只留一条（AI 重查会生成新 id，别让库里长出一堆双胞胎）
    const seen = new Set<string>();
    const items = incoming.items.filter((item) => {
      const key = libraryItemKey(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const doc: ApplianceLibraryDoc = { items };
    const updatedAt = writeLibrary(doc);
    return c.json({ doc, updatedAt });
  });

  return app;
}
