import { Hono } from "hono";
import { z } from "zod";
import {
  findApplianceCategory,
  type ApplianceAdvice,
  type ApplianceAdviceItem,
  type ApplianceConfidence,
  type ApplianceParameterSheet,
} from "@house/core";
import { ApiRoutes, ErrorCodes } from "@house/protocol";
import { deviceAuth } from "../auth";
import type { AppEnv } from "../auth";
import type { Config } from "../config";
import type { Db } from "../db";
import type { Logger } from "pino";

/**
 * 家电选购 AI：需求 → 推荐排名；品牌/型号 → 完整参数表。
 *
 * Key 只住服务端（/opt/house-hub/api.env 的 HOUSE_AI_*），前端只拿到结构化结果。
 * 模型走 OpenAI 兼容的 /chat/completions，方便换 DeepSeek / 通义 / 自建网关。
 */

const adviceBody = z.object({
  categoryId: z.string().min(1).max(40),
  need: z.string().trim().min(2).max(2000),
  budget: z.string().trim().max(80).optional(),
  household: z.string().trim().max(80).optional(),
  home: z.string().trim().max(80).optional(),
  priorities: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
});

const paramsBody = z.object({
  categoryId: z.string().min(1).max(40),
  brand: z.string().trim().min(1).max(80),
  model: z.string().trim().max(120).optional(),
  extra: z.string().trim().max(1000).optional(),
});

type ChatConfig = Pick<
  Config,
  | "aiBaseUrl"
  | "aiApiKey"
  | "aiModel"
  | "aiTimeoutMs"
  | "aiFallbackBaseUrl"
  | "aiFallbackApiKey"
  | "aiFallbackModel"
>;

/** 一个可调用的模型端点；主模型和兜底可以不是同一家服务商。 */
interface ModelTarget {
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

function modelTargets(cfg: ChatConfig): ModelTarget[] {
  const targets: ModelTarget[] = [];
  if (cfg.aiBaseUrl && cfg.aiApiKey) {
    targets.push({ label: cfg.aiModel, baseUrl: cfg.aiBaseUrl, apiKey: cfg.aiApiKey, model: cfg.aiModel });
  }
  if (cfg.aiFallbackBaseUrl && cfg.aiFallbackApiKey && cfg.aiFallbackModel) {
    targets.push({
      label: cfg.aiFallbackModel,
      baseUrl: cfg.aiFallbackBaseUrl,
      apiKey: cfg.aiFallbackApiKey,
      model: cfg.aiFallbackModel,
    });
  }
  return targets;
}

class AiUnavailable extends Error {}
class AiBadReply extends Error {}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function strList(value: unknown, limit = 8): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, limit);
}

function confidenceOf(value: unknown): ApplianceConfidence {
  return value === "high" || value === "low" ? value : "medium";
}

function clampScore(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 80;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** 模型偶尔会包 ```json 代码块，或者前后加一句解释；把第一个完整对象抠出来。 */
function parseJsonLoose(raw: string): unknown {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) text = text.slice(start, end + 1);
  return JSON.parse(text);
}

function keyParamsOf(value: unknown): Array<{ name: string; value: string }> {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === "object") {
          const row = item as Record<string, unknown>;
          return { name: str(row.name) || str(row.key), value: str(row.value) };
        }
        return { name: "", value: "" };
      })
      .filter((row) => row.name && row.value)
      .slice(0, 10);
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([name, val]) => ({ name, value: typeof val === "string" ? val : String(val ?? "") }))
      .filter((row) => row.value)
      .slice(0, 10);
  }
  return [];
}

function normalizeAdvice(raw: unknown, categoryName: string): ApplianceAdvice {
  const doc = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(doc.ranked)
    ? doc.ranked
    : Array.isArray(doc.recommendations)
      ? doc.recommendations
      : Array.isArray(doc.items)
        ? doc.items
        : [];

  const ranked: ApplianceAdviceItem[] = list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .slice(0, 5)
    .map((item, index) => ({
      rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : index + 1,
      brand: str(item.brand),
      model: str(item.model),
      name: str(item.name) || str(item.title) || `方案 ${index + 1}`,
      type: str(item.type) || str(item.category),
      priceRange: str(item.priceRange) || str(item.price) || "以实际售价为准",
      score: clampScore(item.score),
      bestFor: str(item.bestFor) || str(item.for) || "",
      reasons: strList(item.reasons, 5),
      keyParams: keyParamsOf(item.keyParams ?? item.params),
      cautions: strList(item.cautions ?? item.risks, 5),
      confidence: confidenceOf(item.confidence),
    }));

  if (ranked.length === 0) throw new AiBadReply("AI 没有返回可用的推荐列表");

  return {
    title: str(doc.title) || `${categoryName}选购建议`,
    verdict: str(doc.verdict) || str(doc.summary) || "",
    category: str(doc.category) || categoryName,
    ranked,
    siteChecks: strList(doc.siteChecks ?? doc.checks ?? doc.measure, 5),
    followUp: strList(doc.followUp ?? doc.questions, 4),
    disclaimer:
      str(doc.disclaimer) ||
      "AI 建议基于通用市场知识，具体型号、价格和能效参数请以下单页/铭牌为准。",
  };
}

function normalizeParameterSheet(raw: unknown, title: string, brand = ""): ApplianceParameterSheet {
  const doc = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawParams = Array.isArray(doc.params)
    ? doc.params
    : Array.isArray(doc.parameters)
      ? doc.parameters
      : doc.params && typeof doc.params === "object"
        ? Object.entries(doc.params as Record<string, unknown>).map(([name, value]) => ({ name, value }))
        : [];

  const params = rawParams
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      group: str(item.group) || "核心参数",
      name: str(item.name) || str(item.key),
      value: str(item.value) || (typeof item.value === "number" ? String(item.value) : ""),
      note: str(item.note) || str(item.why) || "",
    }))
    .filter((row) => row.name && row.value)
    .slice(0, 40);

  if (params.length === 0) throw new AiBadReply("AI 没有返回可用的参数表");

  // 模型偶尔会把品牌“纠正”成别的牌子；品牌以用户输入为准，标题里对不上就用代码拼的。
  const modelTitle = str(doc.title);
  const safeTitle = modelTitle && (!brand || modelTitle.includes(brand)) ? modelTitle : title;

  return {
    title: safeTitle,
    overview: str(doc.overview) || str(doc.summary) || "",
    params,
    missing: strList(doc.missing ?? doc.todo, 10),
    prep: strList(doc.prep ?? doc.installation, 10),
    cautions: strList(doc.cautions ?? doc.risks, 10),
    confidence: confidenceOf(doc.confidence),
  };
}

/** 单个端点调一次；部分网关不认 response_format，400 时去掉再试一次。 */
async function chatOnce(target: ModelTarget, timeoutMs: number, system: string, user: string): Promise<unknown> {
  const url = target.baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/i, "") + "/chat/completions";
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 60_000;

  const baseBody = {
    model: target.model,
    temperature: 0.3,
    max_tokens: 4000,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };

  const send = async (withJsonMode: boolean): Promise<Response> => {
    const body = withJsonMode ? { ...baseBody, response_format: { type: "json_object" } } : baseBody;
    return fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  };

  let res: Response;
  try {
    res = await send(true);
    if (res.status === 400) res = await send(false);
  } catch (err) {
    const message = (err as Error)?.name === "TimeoutError" ? "AI 接口超时" : "AI 接口连不上";
    throw new AiUnavailable(`${message}（${target.label}）`);
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new AiUnavailable(`AI 接口返回 ${res.status}（${target.label}）${detail ? `：${detail.slice(0, 180)}` : ""}`);
  }

  const payload = (await res.json().catch(() => null)) as
    | { choices?: Array<{ message?: { content?: string } }> }
    | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) throw new AiBadReply(`AI 返回为空（${target.label}）`);
  try {
    return parseJsonLoose(content);
  } catch {
    throw new AiBadReply(`AI 返回的不是合法 JSON（${target.label}）`);
  }
}

/** 主模型失败（连不上/超时/报错/不合法 JSON）就换兜底再试；都不行才把最后一个错误抛出去。 */
async function chatJson(cfg: ChatConfig, system: string, user: string, log?: Logger): Promise<unknown> {
  const targets = modelTargets(cfg);
  if (targets.length === 0) {
    throw new AiUnavailable("服务器还没配置 AI 接口：请在 api.env 填 HOUSE_AI_BASE_URL / HOUSE_AI_API_KEY / HOUSE_AI_MODEL");
  }

  let lastError: Error | null = null;
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i] as ModelTarget;
    try {
      const raw = await chatOnce(target, cfg.aiTimeoutMs, system, user);
      if (i > 0) log?.warn({ model: target.label }, "appliance ai fell back");
      return raw;
    } catch (err) {
      lastError = err as Error;
      if (i + 1 < targets.length) {
        log?.warn({ model: target.label, err: lastError.message }, "appliance ai failed, trying fallback");
      }
    }
  }
  throw lastError ?? new AiUnavailable("AI 接口不可用");
}

function categoryGuard(id: string) {
  const category = findApplianceCategory(id);
  if (!category) return null;
  return category;
}

function categoryBrief(id: string): unknown {
  const category = categoryGuard(id);
  if (!category) return null;
  return {
    id: category.id,
    name: category.name,
    oneLiner: category.oneLiner,
    ask: category.ask,
    params: category.params.map((param) => ({
      name: param.name,
      why: param.why,
      guide: param.guide,
      level: param.level,
    })),
    pitfalls: category.pitfalls,
    prep: category.prep,
    budget: category.budget,
  };
}

const ADVICE_SYSTEM = `你是「house-hub 家电选购」的中文家电顾问。用户已经买了房、正在装修或准备入住，你要给能直接照着买的具体机型建议。
规则：
1. 只输出一个 JSON 对象，不要 Markdown、不要代码块、不要解释。
2. ranked 里每一条必须是一个具体在售型号，不是「方向」「方案」「系列」：brand 写品牌（海尔/美的/西门子/小米/方太…），model 写完整型号（如 BCD-501WGHFD14S8U1、MR-531WTPZE），name 写「品牌 + 型号 + 容量或系列特征」。禁止只写「法式多门」「零嵌方向」这类没有型号的条目。
3. 型号要来自你确定存在的产品线；不确定是否仍在售，就在 cautions 写「型号/在售批次需在电商页核对」，confidence 降为 medium 或 low。绝不编造认证、能效等级、噪音值、尺寸。
4. 你无法联网核价。priceRange 写参考到手价区间（如 4500–5500 元），并提醒以实际售价为准。
5. 先过安装关：尺寸、门和抽屉全开、过道、检修空间装不下的机型，直接淘汰或在 cautions 里写清，不要拿来排名。
6. 排名按「用户需求匹配度」而不是价格高低；给 3–5 个型号，尽量来自不同品牌，每个都要说清楚适合谁、为什么、要注意什么。
7. keyParams 给 3–6 条该型号最关键的参数（容积、尺寸、噪音、能效、循环系统等）；不确定的值写「需核对」，不要猜。
8. siteChecks 写 3–5 条「下单前必须先量的数 / 必须问客服的事」，优先尺寸、开门轨迹、过道净空、完工净空、检修通道。
9. 优先使用用户给的品类参数底稿和 ask 话术，不要另起一套口径。
10. 如果用户需求太模糊，也给默认型号，并在 followUp 里最多问 2 个关键问题。`;

const PARAM_SYSTEM = `你是「house-hub 家电选购」的中文参数整理助手。用户给一个家电品牌（可能还有型号），你要把这类家电该看的参数补全成一张可核对的表。
规则：
1. 只输出一个 JSON 对象，不要 Markdown、不要代码块、不要解释。
2. 品牌以用户输入为准，绝对不要替换成别的品牌；如果型号看起来不属于这个品牌，把疑问写进 cautions 或 missing，不要改品牌名。
3. 不要编造具体的能效等级、噪音值、尺寸、价格；不确定的就把 value 写成「需核对」，并在 note 里说清去哪看（铭牌/详情页/安装图）。
4. params 至少 12 行，必须覆盖品类底稿里 level 为 gate 和 core 的参数；分组顺序：安装与尺寸 → 性能 → 使用与清洁 → 售后。
5. 安装前置条件写进 prep；容易翻车的点写进 cautions；把品类 ask 话术里要求商家提供的图（安装图/开门图/规格表）写进 missing 或 prep。
6. missing 写 5–10 条最值得让用户亲自确认的项，不要写成空话。`;

export function applianceAiRoutes(db: Db, cfg: ChatConfig, log: Logger) {
  const app = new Hono<AppEnv>();
  const auth = deviceAuth(db);

  app.post(ApiRoutes.applianceAdvice, auth, async (c) => {
    const body = adviceBody.parse(await c.req.json());
    const category = categoryGuard(body.categoryId);
    if (!category) {
      return c.json({ code: ErrorCodes.badRequest, message: "未知的家电品类" }, 400);
    }

    const user = JSON.stringify(
      {
        品类: categoryBrief(category.id),
        用户需求: body.need,
        预算: body.budget || "未填",
        家庭人数: body.household || "未填",
        户型面积: body.home || "未填",
        优先项: body.priorities?.length ? body.priorities : ["未指定"],
        输出格式: {
          title: "一句话标题",
          verdict: "先给结论：这个需求最该买哪一台/哪个方向",
          category: category.name,
          ranked: [
            {
              rank: 1,
              brand: "品牌名，如 海尔",
              model: "完整型号，如 BCD-501WGHFD14S8U1",
              name: "品牌 + 型号 + 容量/系列特征",
              type: "类型或定位",
              priceRange: "参考价区间，如 3500–5000 元",
              score: 92,
              bestFor: "最适合谁/什么场景",
              reasons: ["理由 1", "理由 2", "理由 3"],
              keyParams: [{ name: "参数名", value: "参数值/建议值" }],
              cautions: ["注意点 1", "注意点 2"],
              confidence: "high | medium | low",
            },
          ],
          siteChecks: ["下单前必须量的数 / 必须问客服的事，3–5 条"],
          followUp: ["最多 2 个需要用户补充的问题"],
          disclaimer: "AI 建议提示",
        },
      },
      null,
      2,
    );

    try {
      const raw = await chatJson(cfg, ADVICE_SYSTEM, user, log);
      return c.json(normalizeAdvice(raw, category.name));
    } catch (err) {
      if (err instanceof AiUnavailable) {
        log.warn({ err: err.message }, "appliance advice unavailable");
        return c.json({ code: ErrorCodes.internal, message: err.message }, 503);
      }
      if (err instanceof AiBadReply) {
        log.warn({ err: err.message }, "appliance advice bad reply");
        return c.json({ code: ErrorCodes.internal, message: err.message }, 502);
      }
      throw err;
    }
  });

  app.post(ApiRoutes.applianceParameters, auth, async (c) => {
    const body = paramsBody.parse(await c.req.json());
    const category = categoryGuard(body.categoryId);
    if (!category) {
      return c.json({ code: ErrorCodes.badRequest, message: "未知的家电品类" }, 400);
    }

    const header = body.model ? `${body.brand} ${body.model}` : `${body.brand}（未指定型号）`;
    const user = JSON.stringify(
      {
        品类: categoryBrief(category.id),
        品牌: body.brand,
        型号: body.model || "未指定",
        补充说明: body.extra || "无",
        输出格式: {
          title: `${category.name}参数档案：${header}`,
          overview: "2–3 句话说明这个品牌/型号的定位和适合人群",
          params: [
            {
              group: "分组名，如 容量与尺寸 / 性能 / 安装 / 售后",
              name: "参数名",
              value: "参数值（不确定就写需核对）",
              note: "为什么看 / 怎么核对",
            },
          ],
          missing: ["需要用户看铭牌/详情页确认的项"],
          prep: ["安装前要留的水电/尺寸条件"],
          cautions: ["容易翻车的点"],
          confidence: "high | medium | low",
        },
      },
      null,
      2,
    );

    try {
      const raw = await chatJson(cfg, PARAM_SYSTEM, user, log);
      return c.json(normalizeParameterSheet(raw, `${category.name}参数档案：${header}`, body.brand));
    } catch (err) {
      if (err instanceof AiUnavailable) {
        log.warn({ err: err.message }, "appliance params unavailable");
        return c.json({ code: ErrorCodes.internal, message: err.message }, 503);
      }
      if (err instanceof AiBadReply) {
        log.warn({ err: err.message }, "appliance params bad reply");
        return c.json({ code: ErrorCodes.internal, message: err.message }, 502);
      }
      throw err;
    }
  });

  return app;
}
