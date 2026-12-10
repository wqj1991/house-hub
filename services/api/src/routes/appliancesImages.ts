import { Hono } from "hono";
import type { AppEnv } from "../auth";

/**
 * 家电产品图：按「品牌 + 型号」去电商抓图。
 *
 * 为什么不调 AI 画：AI 画的是示意图，不是这台机器的样子，选家电时反而误导。
 * 这里走 Bing 图片搜索（async 分片接口，返回的就是淘宝/京东/知乎的真实商品图），
 * 前端挑一张存进 picks / 参数库，下次同型号直接从库里带出来，不再抓。
 *
 * 图片本体走 /appliance/image 代理：电商图靠 Referer 防盗链，浏览器直连 <img> 会被拦；
 * 服务端转一手，顺便把 host 限制在常见图床，避免变成任意 URL 的转发器（SSRF）。
 */

/** 允许代理的图床后缀：常见电商 / 图床 / 搜索缩略图 */
const ALLOWED_HOSTS = [
  "alicdn.com",
  "taobao.com",
  "tmall.com",
  "jd.com",
  "360buyimg.com",
  "jdimg.com",
  "suning.com",
  "suningcdn.com",
  "zhimg.com",
  "zdmimg.com",
  "smzdm.com",
  "pinduoduo.com",
  "yangkeduo.com",
  "bing.net",
  "bing.com",
  "googleusercontent.com",
  "doubanio.com",
  "sinaimg.cn",
  "zol-img.com.cn",
  "zol.com.cn",
  "gtimg.com",
  "126.net",
  "hdslb.com",
  "douyinpic.com",
  "baidu.com",
  "hc360.com",
  "itc.cn",
  "ikcon.com",
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export interface ApplianceImageHit {
  /** 代理后的地址，前端直接 <img src> */
  url: string;
  /** 原图地址（调试 / 万一代理挂了备用） */
  raw: string;
  thumb: string;
  title: string;
}

/** 单个 URL 是否可代理：scheme、账号、内网地址、图床后缀都过一遍 */
function isAllowedImageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (PRIVATE_HOST.test(host)) return false;
  return ALLOWED_HOSTS.some((suffix) => host === suffix || host.endsWith("." + suffix));
}

/** 内网地址一律不放行，哪怕是白名单域名的子域也别想 */
const PRIVATE_HOST = /^(localhost|127\.|0\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/;

/** 代理回来的图：读上游字节 + 限定大小和类型 */
async function readImage(url: URL): Promise<{ buf: ArrayBuffer; type: string } | null> {
  const res = await fetch(url.href, {
    headers: { "user-agent": UA, referer: url.origin + "/", accept: "image/*,*/*;q=0.8" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "image/jpeg";
  if (!type.startsWith("image/")) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength > 8 * 1024 * 1024) return null;
  return { buf, type };
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function proxied(src: string): string {
  return `/house-api/appliance/image?src=${encodeURIComponent(src)}`;
}

/**
 * Bing 的 async 分片里 JSON 是 HTML 转义过的（`murl&quot;:&quot;http…&quot;`），
 * 不同 UA / 地区偶尔给未转义的原样，所以两种引号都认。
 */
function fieldValues(html: string, key: "murl" | "turl" | "title"): string[] {
  // Bing 把结果 JSON 做了 HTML 转义（`murl&quot;:&quot;http…&quot;`），个别 UA 直接给原样，两种引号都认
  const open = key === "title" ? '(?:&quot;|")t(?:&quot;|")' : key + '(?:&quot;|")';
  // [^]*? 是「任意字符（含换行）尽量少」，URL 里的 & 不会误伤，也不需要写 \s 转义
  const re = new RegExp(open + "[^:]*:[ 	]*(?:&quot;|\")([^]*?)(?=&quot;|\")", "g");
  const out: string[] = [];
  for (const match of html.matchAll(re)) out.push(decodeEntities(match[1]));
  return out;
}

/** 从 Bing 图片 async 分片里抠 murl / turl / 标题：三条正则在结果里是成组顺序出现的 */
export function parseBingImages(html: string, limit: number): ApplianceImageHit[] {
  const murls = fieldValues(html, "murl");
  const turls = fieldValues(html, "turl");
  const titles = fieldValues(html, "title");
  // 标题只是给人看的提示，数量对不上就不用（顺序可能被其它字段打乱）
  const titleAligned = titles.length === murls.length;

  const hits: ApplianceImageHit[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < murls.length && hits.length < limit; i += 1) {
    const raw = murls[i];
    if (!raw || seen.has(raw)) continue;
    // 代理不出去的图（不在白名单）干脆不返回，别在网格里留个裂图
    if (!isAllowedImageUrl(raw)) continue;
    seen.add(raw);
    hits.push({
      url: proxied(raw),
      raw,
      thumb: proxied(turls[i] || raw),
      title: titleAligned ? (titles[i] || "").slice(0, 80) : "",
    });
  }
  return hits;
}

export function applianceImageRoutes() {
  const app = new Hono<AppEnv>();

  app.get("/appliance/images", async (c) => {
    const q = (c.req.query("q") || "").trim();
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 9), 1), 20);
    if (!q) return c.json({ images: [] });

    try {
      // 固定的 bing 主机 + 只有 query 是变量（已 encodeURIComponent），不会打到内网
      const res = await fetch(
        "https://www.bing.com/images/async?q=" +
          encodeURIComponent(q) +
          `&first=1&count=${Math.max(limit * 4, 20)}&mmasync=1`,
        {
          headers: { "user-agent": UA, "accept-language": "zh-CN,zh;q=0.9" },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (!res.ok) return c.json({ images: [], error: `search ${res.status}` });
      const html = await res.text();
      return c.json({ images: parseBingImages(html, limit) });
    } catch (err) {
      return c.json({ images: [], error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 不挂 deviceAuth：<img> 带不了 Authorization，图本身也不敏感
  app.get("/appliance/image", async (c) => {
    const src = c.req.query("src");
    if (!src) return c.text("missing src", 400);
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      return c.text("bad src", 400);
    }

    // 白名单在这一层拦死：scheme、账号、内网地址、图床后缀全部过一遍才允许发请求
    const host = url.hostname.toLowerCase();
    const schemeOk = url.protocol === "http:" || url.protocol === "https:";
    const hostAllowed = ALLOWED_HOSTS.some((suffix) => host === suffix || host.endsWith("." + suffix));
    if (!schemeOk || url.username || url.password || PRIVATE_HOST.test(host) || !hostAllowed) {
      return c.text("host not allowed", 403);
    }

    try {
      const image = await readImage(url);
      if (!image) return c.text("upstream rejected", 502);
      c.header("content-type", image.type);
      c.header("cache-control", "public, max-age=604800");
      return c.body(image.buf);
    } catch (err) {
      return c.text(err instanceof Error ? err.message : String(err), 502);
    }
  });

  return app;
}
