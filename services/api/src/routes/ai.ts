import { Hono } from "hono";
import { z } from "zod";
import {
  findApplianceCategory,
  type ApplianceAdvice,
  type ApplianceAdviceItem,
  type ApplianceConfidence,
  type ApplianceParameterSheet,
  type ApplianceParamRow,
  type ApplianceSpecRow,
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

const paramsBody = z
  .object({
    categoryId: z.string().min(1).max(40),
    /** 用户原话，如「海尔山茶花 BCD-501WGHFD14S8U1」 */
    query: z.string().trim().max(200).optional(),
    brand: z.string().trim().max(80).optional(),
    model: z.string().trim().max(120).optional(),
    extra: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Boolean(value.query || value.brand), { message: "至少给一句话或一个品牌" });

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

/** 家电常见品牌：AI 没给品牌时，从用户那句话里兜底认一个，别让详情页出现「未标注」。 */
const KNOWN_BRANDS = [
  "A.O.史密斯", "AO史密斯", "史密斯",
  "海信", "海尔", "卡萨帝", "统帅", "美的", "COLMO", "小天鹅", "格力", "TCL", "创维", "长虹", "康佳",
  "索尼", "三星", "LG", "松下", "夏普", "东芝", "日立", "三菱", "大金", "西门子", "博世", "惠而浦",
  "容声", "美菱", "华凌", "奥克斯", "小米", "华为", "荣耀", "戴森", "飞利浦", "九阳", "苏泊尔",
  "方太", "老板", "华帝", "帅康", "樱花", "万和", "万家乐", "林内", "能率", "奥普", "雷士",
  "沁园", "安吉尔", "怡口", "科沃斯", "石头", "追觅", "云鲸", "添可", "iRobot",
];

/** 国标型号前缀（BCD 冰箱 / KFR 空调 / XQG 洗衣机…），永远不是系列名。 */
const TYPE_CODES = /^(BCD|BCDW?|KFRD?|KF|XQG|XQB|XQS|FCD|FCR|GR|MR|SR|CS|DW|WB|JS|AC)$/;

function detectBrand(text: string): string {
  const flat = text.replace(/\s+/g, "").toUpperCase();
  if (!flat) return "";
  const hit = KNOWN_BRANDS.filter((brand) => flat.includes(brand.toUpperCase())).sort(
    (a, b) => b.length - a.length,
  )[0];
  return hit || "";
}

/** 从一句话里挑出最像型号的英文数字串，如 BCD-501WGHFD14S8U1 / TR-600E7SFZSD。 */
function detectModel(text: string): string {
  const tokens = text.match(/[A-Za-z][A-Za-z0-9]*(?:[-/_][A-Za-z0-9]+)*/g) || [];
  const candidates = tokens.filter((token) => token.length >= 4 && /\d/.test(token));
  if (!candidates.length) return "";
  const best = candidates.sort((a, b) => b.length - a.length)[0];
  // 型号尾巴上的括号别丢：BCD-508WTPZM(E) 的 (E) 是版本号。
  const tail = text.match(new RegExp(`${best.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*([(（][^)）]{1,6}[)）])`));
  return tail ? `${best}${tail[1]}` : best;
}

/** 系列名打分：0 完全像系列名；1 能看（只是碰巧是型号里的一段字母）；2 不能用（含数字/占位词/国标型号前缀）。 */
function seriesTier(series: string, model: string): 0 | 1 | 2 {
  const flat = series.replace(/\s+/g, "");
  if (!flat) return 2;
  if (/\d/.test(flat)) return 2;
  if (/^(系列|无|未标注|不支持)$/.test(flat)) return 2;
  if (TYPE_CODES.test(flat.toUpperCase())) return 2;
  const modelFlat = model.replace(/[-\s]/g, "").toUpperCase();
  // 纯字母短串且就是型号开头（QDP6626A 的 QDP、GX800 的 GX、S770 的 S）都不是系列名，宁可不填
  if (/^[A-Za-z]{1,4}$/.test(flat) && modelFlat.startsWith(flat.toUpperCase())) return 2;
  return modelFlat.includes(flat.toUpperCase()) ? 1 : 0;
}

/** 型号之外的纯字母串当系列名，如「海信 SFZSD TR-600E7SFZSD」里的 SFZSD。 */
function detectSeries(text: string, brand: string, model: string): string {
  const tokens = text.match(/[A-Za-z][A-Za-z0-9]*/g) || [];
  const brandFlat = brand.toUpperCase();
  const modelFlat = model.toUpperCase().replace(/[-\s]/g, "");
  const hit = tokens.filter((token) => {
    const flat = token.toUpperCase();
    return (
      /^[A-Za-z]{3,12}$/.test(token) &&
      !/\d/.test(token) &&
      token !== model &&
      flat !== brandFlat &&
      // BCD / KFR / XQG 这类国标型号前缀不是系列名，也不该从型号里拆出系列
      !TYPE_CODES.test(flat) &&
      !modelFlat.startsWith(flat)
    );
  });
  return hit[0] || "";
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

function firstArray(...candidates: unknown[]): unknown[] {
  for (const value of candidates) if (Array.isArray(value)) return value;
  return [];
}

/** 兼容模型给的 params / parameters（数组或 { 名称: 值 } 对象）三种形态。 */
function readParamRows(doc: Record<string, unknown>): unknown[] {
  const arr = firstArray(doc.params, doc.parameters);
  if (arr.length > 0) return arr;
  const obj = doc.params;
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    return Object.entries(obj as Record<string, unknown>).map(([name, value]) => ({ name, value }));
  }
  return [];
}

function normalizeAdvice(raw: unknown, categoryName: string): ApplianceAdvice {
  const doc = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = firstArray(doc.ranked, doc.recommendations, doc.items);

  const ranked: ApplianceAdviceItem[] = list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .slice(0, 5)
    .map((item, index) => {
      const rawName = str(item.name) || str(item.title);
      const seed = [rawName, str(item.model), str(item.series)].filter(Boolean).join(" ");
      const brand = str(item.brand) || detectBrand(seed);
      const model = str(item.model) || detectModel(seed);
      const series = str(item.series) || str(item.seriesName) || str(item.line) || detectSeries(seed, brand, model);
      // 名称要能一眼看出是什么机器：只填了品牌/型号的，用「品牌 + 系列 + 型号」兜底
      const name =
        rawName.trim() && rawName.trim() !== brand && rawName.trim() !== model
          ? rawName.trim()
          : [brand, series, model].filter(Boolean).join(" ") || `${categoryName}方案 ${index + 1}`;
      return {
        rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : index + 1,
        brand,
        model,
        series,
        name,
        type: str(item.type) || str(item.category),
        priceRange: str(item.priceRange) || str(item.price) || "以实际售价为准",
        score: clampScore(item.score),
        bestFor: str(item.bestFor) || str(item.for) || "",
        reasons: strList(item.reasons, 5),
        keyParams: keyParamsOf(item.keyParams ?? item.params),
        cautions: strList(item.cautions ?? item.risks, 5),
        confidence: confidenceOf(item.confidence),
      };
    });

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

/** 清单里查不到的行统一写这个，别让空值行被丢掉（对比表要能对齐）。 */
const SPEC_UNKNOWN = "未标注";

function rowKey(name: string): string {
  return name
    .replace(/（[^）]*）|\([^)]*\)/g, "")
    .replace(/[\s·、，,。.()（）/／\\-—_]/g, "")
    .toLowerCase();
}

/** 先精确匹配，再退一步做包含匹配（`冷藏室容积` ↔ `冷藏室`），避免模型换说法就丢值。 */
function findRow(map: Map<string, ApplianceParamRow>, name: string): ApplianceParamRow | undefined {
  const key = rowKey(name);
  const exact = map.get(key);
  if (exact) return exact;
  if (key.length < 3) return undefined;
  for (const [other, row] of map) {
    if (other.length >= 3 && (key.includes(other) || other.includes(key))) return row;
  }
  return undefined;
}

function toParamRows(rawParams: unknown[]): ApplianceParamRow[] {
  return rawParams
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      group: str(item.group) || "核心参数",
      name: str(item.name) || str(item.key),
      value: str(item.value) || (typeof item.value === "number" ? String(item.value) : ""),
      note: str(item.note) || str(item.why) || "",
    }))
    .filter((row) => row.name && row.value);
}

/**
 * 按字典排序并补行：清单里的行名一律以字典为准（对比表靠它对齐），查不到的写「未标注」；
 * 模型额外给的真实规格排在后面，不丢。
 */
function applySpecRows(rows: ApplianceParamRow[], specRows?: ApplianceSpecRow[]): ApplianceParamRow[] {
  if (!specRows || specRows.length === 0) return rows;
  const byName = new Map<string, ApplianceParamRow>();
  for (const row of rows) {
    const key = rowKey(row.name);
    if (!byName.has(key)) byName.set(key, row);
  }
  const out: ApplianceParamRow[] = [];
  for (const spec of specRows) {
    const hit = findRow(byName, spec.name);
    out.push({ group: spec.group, name: spec.name, value: hit?.value || SPEC_UNKNOWN, note: hit?.note || "" });
  }
  for (const row of rows) {
    if (!out.some((item) => rowKey(item.name) === rowKey(row.name))) out.push(row);
  }
  return out;
}

function unknownSpecRows(rows: ApplianceParamRow[], specRows?: ApplianceSpecRow[]): ApplianceSpecRow[] {
  if (!specRows) return [];
  const known = new Set(
    rows
      .filter((row) => row.value && row.value !== SPEC_UNKNOWN)
      .map((row) => rowKey(row.name)),
  );
  return specRows.filter((spec) => !known.has(rowKey(spec.name)) && !findRow(new Map(rows.filter((row) => row.value && row.value !== SPEC_UNKNOWN).map((row) => [rowKey(row.name), row])), spec.name));
}

/** 把「只补缺失行」那次请求的结果并回表里。 */
function mergeSpecPatch(rows: ApplianceParamRow[], patch: unknown): ApplianceParamRow[] {
  const doc = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const rawParams = firstArray(doc.params, doc.parameters);
  const extra = toParamRows(rawParams);
  if (extra.length === 0) return rows;
  const byName = new Map<string, ApplianceParamRow>();
  for (const row of extra) if (!byName.has(rowKey(row.name))) byName.set(rowKey(row.name), row);
  return rows.map((row) => {
    if (row.value && row.value !== SPEC_UNKNOWN) return row;
    const hit = findRow(byName, row.name);
    return hit ? { ...row, value: hit.value, note: hit.note } : row;
  });
}

/** 模型爱把查不到的身份字段写成「未识别系列」「未知」，这类占位值当空处理，交给兜底。 */
const IDENTITY_PLACEHOLDER = /^(未标注|未识别.*|未知|不详|不明|无|没有|n\/?a|none|unknown|[-—–]{1,2})$/i;

function idField(value: string): string {
  return value && !IDENTITY_PLACEHOLDER.test(value.trim()) ? value : "";
}

function normalizeParameterSheet(
  raw: unknown,
  title: string,
  brand = "",
  source = "",
  specRows?: ApplianceSpecRow[],
): ApplianceParameterSheet {
  const doc = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const identityDoc =
    doc.identity && typeof doc.identity === "object" ? (doc.identity as Record<string, unknown>) : {};
  // 用户只输一句话时，名称/品牌/系列/型号都靠 AI 从这句话里认；AI 漏了就用代码兜底从原文里抠。
  const seen = [str(identityDoc.name), str(doc.name), source].filter(Boolean).join(" ");
  const brandOut = idField(str(identityDoc.brand)) || str(doc.brand) || brand || detectBrand(seen);
  // 用户自己写的型号优先级最高（模型偶尔会把 BCD-508WTPZM 写成 WKPZM），没写才用 AI 的。
  const modelFromText = detectModel(source);
  const modelOut = modelFromText || idField(str(identityDoc.model)) || str(doc.model) || detectModel(seen);
  const seriesOut =
    idField(str(identityDoc.series)) ||
    str(doc.series) ||
    str(doc.seriesName) ||
    detectSeries(source, brandOut, modelOut);
  // 系列名要经得起看：模型爱把型号前缀（TR、BCD、WPJD）或「600L 大容量」当系列，这种就换回原文里的真系列，换不出来宁可为空。
  const seriesHead = seriesOut
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/\s*系列$/, "")
    .trim();
  const guessedSeries = detectSeries(source, brandOut, modelOut);
  // 先要完全像系列名的；没有就拿「只是型号里一段字母」的（同分优先用用户原话里抠出的）；都没有就留空，不编。
  const tiered = [guessedSeries, seriesHead]
    .map((value) => ({ value, tier: seriesTier(value, modelOut) }))
    .filter((item) => item.tier < 2)
    .sort((a, b) => a.tier - b.tier);
  const seriesFinal = tiered[0]?.value ?? "";
  const assembled = [brandOut, seriesFinal, modelOut].filter(Boolean).join(" ");
  // 模型偶尔把「行名」当成商品名交回来（identity.name = "机型"），这种就不能用。
  const rawParams = readParamRows(doc);
  const params = applySpecRows(toParamRows(rawParams).slice(0, 40), specRows);
  const rowNames = new Set([
    ...(specRows ?? []).map((row) => rowKey(row.name)),
    ...params.map((row) => rowKey(row.name)),
  ]);
  const nameCandidate = str(identityDoc.name) || str(doc.name);
  const nameUsable =
    nameCandidate.length >= 3 && !rowNames.has(rowKey(nameCandidate)) && !/^(机型|品牌|型号|参数|规格|产品)$/.test(nameCandidate);
  const nameOut = nameUsable ? nameCandidate : assembled || str(doc.title) || title;
  const identity = { name: nameOut, brand: brandOut, series: seriesFinal, model: modelOut };

  if (params.length === 0) throw new AiBadReply("AI 没有返回可用的参数表");

  // 模型偶尔会把品牌“纠正”成别的牌子；品牌以用户输入为准，标题里对不上就用代码拼的。
  const modelTitle = str(doc.title);
  const safeTitle = modelTitle && (!brand || modelTitle.includes(brand)) ? modelTitle : title;

  return {
    title: safeTitle,
    overview: str(doc.overview) || str(doc.summary) || "",
    refPrice: str(doc.refPrice) || str(doc.priceRange) || str(doc.price) || "",
    identity,
    params,
    missing: strList(doc.missing ?? doc.todo, 3),
    prep: strList(doc.prep ?? doc.installation, 3),
    cautions: strList(doc.cautions ?? doc.risks, 3),
    confidence: confidenceOf(doc.confidence),
  };
}

/** 单个端点调一次；部分网关不认 response_format，400 时去掉再试一次。 */
async function chatOnce(target: ModelTarget, timeoutMs: number, system: string, user: string): Promise<unknown> {
  const base = target.baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/i, "");
  const url = `${base}/chat/completions`;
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
    specRows: category.specRows ?? [],
  };
}

const ADVICE_SYSTEM = `你是「house-hub 家电选购」的中文家电顾问。用户已经买了房、正在装修或准备入住，你要给能直接照着买的具体机型建议。
规则：
1. 只输出一个 JSON 对象，不要 Markdown、不要代码块、不要解释。
2. ranked 里每一条必须是一个具体在售型号，不是「方向」「方案」：brand 写品牌（海尔/美的/西门子/小米/方太…），series 写系列/子系列名（如 山茶花、熊墩墩、大薄荷600max、纤美176），model 写完整型号（如 BCD-501WGHFD14S8U1、MR-531WTPZE），name 写「品牌 + 系列 + 型号或容量特征」（如「海尔 山茶花 501L 十字对开门冰箱」）。brand / model / name 三个字段都必须填，name 不能只写品牌或只写型号，也不能为空。series 不确定就填空字符串，绝不编系列名。禁止只写「法式多门」「零嵌方向」这类没有型号的条目。
3. 型号要来自你确定存在的产品线；不确定是否仍在售，就在 cautions 写「型号/在售批次需在电商页核对」，confidence 降为 medium 或 low。绝不编造认证、能效等级、噪音值、尺寸。
4. 你无法联网核价。priceRange 写参考到手价区间（如 4500–5500 元），并提醒以实际售价为准。
5. 先过安装关：尺寸、门和抽屉全开、过道、检修空间装不下的机型，直接淘汰或在 cautions 里写清，不要拿来排名。
6. 排名按「用户需求匹配度」而不是价格高低；给 3–5 个型号，尽量来自不同品牌，每个都要说清楚适合谁、为什么、要注意什么。
7. keyParams 给 3–6 条该型号最关键的参数（容积、尺寸、噪音、能效、循环系统等）；不确定的值写「需核对」，不要猜。
8. siteChecks 写 3–5 条「下单前必须先量的数 / 必须问客服的事」，优先尺寸、开门轨迹、过道净空、完工净空、检修通道。
9. 优先使用用户给的品类参数底稿和 ask 话术，不要另起一套口径。
10. 如果用户需求太模糊，也给默认型号，并在 followUp 里最多问 2 个关键问题。`;

const PARAM_SYSTEM = `你是「house-hub 家电选购」的规格整理助手。用户可能只给一句话（如「海尔山茶花 BCD-501WGHFD14S8U1」或「美的熊墩墩 508 冰箱」），你先从这句话里认出品牌、系列名、完整型号和产品名，然后按这台机器的真实规格给参数表。
规则：
1. 只输出一个 JSON 对象，不要 Markdown、不要代码块、不要解释。
2. identity 四个字段都必须输出，一个都不许留空：name（产品名，中文人话：品牌 + 系列/容量特征 + 品类，如「海尔 山茶花 501L 十字对开门冰箱」，不要原样复读用户输入）、brand（品牌）、series（系列名，如 山茶花 / 熊墩墩 / 大薄荷600max）、model（完整型号，如 BCD-501WGHFD14S8U1）。用户那句话里出现了品牌就必须填 brand（「格力 云锦三代」→ brand 格力）；系列、型号实在认不出来时，宁可给最接近的候选也不要空着，且绝不要把品牌、型号写进 series。
3. 品牌以用户输入为准：用户写了「海尔」就填 海尔，不要换成相近品牌；用户只给了字母代号（如 BCD-501WGHFD14S8U1）时，按真实产品补全品牌。
3.5. refPrice 写这台机器现在的电商到手参考价，给区间（如「4500–5500 元」），不编精确到个位的价、不假装查过实时价；末尾不用加「仅供参考」，界面会自己标。
4. params 就是商品详情页的规格表。底稿里给了 specRows 清单时，必须照清单逐行输出：group 和 name 一字不改、顺序不乱、不许合并、不许省略、不许换说法；清单之外的真实规格可以补在对应分组的末尾，但绝不能拿别的行替换清单行。没有 specRows 的品类按 8–12 行（最多 3 组：基本信息 / 性能 / 尺寸与安装）写，宁可少写几行也不能整表空缺。
5. 清单里的行一行都不许跳过：查不到的字段也要保留那一行，value 直接写「未标注」（是/否类字段写「不支持」或「未标注」）。整表行数不得少于清单行数；没有清单的品类整表不得少于 8 行，不确定的通用规格（尺寸、净重、保修、额定电压/频率等）按行业常规写出来。不要写「需核对」「建议」「以实物为准」这类空话。
5.1 除菌类字段要写清是「主动除菌」还是「被动抗菌」以及具体技术名（如 主动除菌 · DEO 净味）；制冰要写清是手动冰盒还是自动制冰、是否需接水或自带水箱；循环系统写清单/双/三系统，并单独一行写冷藏冷冻是否独立风道。
6. 每行 note 输出空字符串（界面不再展示长解释）。
7. overview 一句话（≤40 字）说清这台机器是什么；missing / prep / cautions 各最多 3 条短句，没有就给空数组。`;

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
              series: "系列/子系列名，如 山茶花、熊墩墩、大薄荷600max；不确定填空字符串",
              model: "完整型号，如 BCD-501WGHFD14S8U1",
              name: "品牌 + 系列 + 型号或容量特征",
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

    let header = `${body.brand}（未指定型号）`;
    if (body.model) header = `${body.brand} ${body.model}`;
    if (body.query) header = body.query;
    const user = JSON.stringify(
      {
        品类: categoryBrief(category.id),
        用户输入: body.query || "无",
        品牌: body.brand || "未指定（请从用户输入里认）",
        型号: body.model || "未指定（请从用户输入里认）",
        补充说明: body.extra || "无",
        输出格式: {
          identity: {
            name: "产品名：品牌 + 系列 + 型号/容量特征，如「海尔 山茶花 501L 十字对开门冰箱」",
            brand: "品牌，如 海尔",
            series: "系列名，如 山茶花 / 熊墩墩 / 大薄荷600max；认不出来留空字符串",
            model: "完整型号，如 BCD-501WGHFD14S8U1；认不出来留空字符串",
          },
          title: `${category.name}参数档案：${header}`,
          overview: "2–3 句话说明这个品牌/型号的定位和适合人群",
          refPrice: "参考到手价区间，如「4500–5500 元」",
          params: [
            {
              group: "分组名：用参数底稿 specRows 里的 group；没有清单时才用 基本信息 / 性能 / 尺寸与安装",
              name: "参数名：照 specRows 的 name 一字不改，顺序也不要变",
              value: "参数值，如 501L；查不到就写「未标注」，不要省略这一行",
              note: "空字符串",
            },
          ],
          missing: ["最多 3 条短句"],
          prep: ["最多 3 条短句"],
          cautions: ["最多 3 条短句"],
          confidence: "high | medium | low",
        },
      },
      null,
      2,
    );

    try {
      // 模型偶尔把整张参数表省掉（只回 identity）→ 补一句硬要求重试一次，别直接把空表丢给用户。
      let sheet: ApplianceParameterSheet;
      try {
        const raw = await chatJson(cfg, PARAM_SYSTEM, user, log);
        sheet = normalizeParameterSheet(raw, `${category.name}参数档案：${header}`, body.brand ?? "", header, category.specRows);
      } catch (retryErr) {
        if (!(retryErr instanceof AiBadReply)) throw retryErr;
        log.warn({ err: retryErr.message }, "appliance params empty, retry once");
        const raw = await chatJson(
          cfg,
          PARAM_SYSTEM,
          `${user}\n\n注意：params 必须按 specRows 逐行输出（行名一字不改），绝对不能是空数组。`,
          log,
        );
        sheet = normalizeParameterSheet(raw, `${category.name}参数档案：${header}`, body.brand ?? "", header, category.specRows);
      }

      // 清单里还有「未标注」的行 → 单独问，最多补三轮；某轮没有新进展就停。
      for (let round = 0; round < 3; round += 1) {
        const pending = unknownSpecRows(sheet.params, category.specRows);
        if (pending.length === 0) break;
        const ask = JSON.stringify(
          {
            品类: category.name,
            机型: sheet.identity.name || header,
            待补参数: pending.map((spec) => ({ group: spec.group, name: spec.name, 提示: spec.hint })),
          },
          null,
          2,
        );
        try {
          const patch = await chatJson(
            cfg,
            `${PARAM_SYSTEM}\n\n这一次只输出补齐缺失行的 JSON：{"params":[{"group":"","name":"","value":"","note":""}]}，其它字段可以省略，行名一字不改。`,
            `${ask}\n\n逐行给值：按提示去官方参数页 / 能效标识 / 安装说明里对号入座，绝大多数行都查得到。功能确实没有就写「不支持」或「无」，只有真的查不到才写「未标注」。`,
            log,
          );
          const before = pending.length;
          const merged = mergeSpecPatch(sheet.params, patch);
          const after = unknownSpecRows(merged, category.specRows).length;
          sheet = { ...sheet, params: merged };
          if (after === 0 || after >= before) break;
        } catch (patchErr) {
          log.warn(
            { err: patchErr instanceof Error ? patchErr.message : String(patchErr), round },
            "appliance params spec patch skipped",
          );
          break;
        }
      }

      return c.json(sheet);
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
