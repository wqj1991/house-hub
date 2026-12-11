import {
  effectiveAppliancePrice,
  pickPriceValue,
  sumPickPrices,
  type AppliancePick,
} from "@house/core";

type ExportGroup = { name: string; items: AppliancePick[] };

const WIDTH = 680;
const MARGIN = 28;
const RIGHT = WIDTH - MARGIN;
const ROW_INSET = 18;
const PRICE_WIDTH = 170;
const LINE_HEIGHT = 28;
const FONT = 'system-ui, "Microsoft YaHei", "PingFang SC", sans-serif';
const INK = "#142b3c";
const MUTED = "#496071";
const ACCENT = "#176181";

function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const char of text.replace(/\s+/g, " ").trim()) {
    if (line && ctx.measureText(line + char).width > width) {
      lines.push(line.trimEnd());
      line = char.trimStart();
    } else {
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function money(value: number): string {
  return `¥${value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
}

export async function createApplianceListImage(
  groups: ExportGroup[],
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持生成图片");

  const picks = groups.flatMap(({ items }) => items);
  const priced = picks.filter((pick) => pickPriceValue(effectiveAppliancePrice(pick)) > 0).length;
  const textWidth = RIGHT - MARGIN - ROW_INSET * 2 - PRICE_WIDTH - 20;
  const layout = groups.map(({ name, items }) => ({
    name,
    rows: items.map((pick) => {
      ctx.font = `700 23px ${FONT}`;
      const title = wrapText(ctx, pick.name, textWidth);
      ctx.font = `18px ${FONT}`;
      const model = wrapText(
        ctx,
        [pick.brand, pick.series, pick.model].filter(Boolean).join(" · "),
        textWidth,
      );
      const rawPrice = effectiveAppliancePrice(pick).trim();
      const value = pickPriceValue(rawPrice);
      ctx.font = `600 20px ${FONT}`;
      const price = wrapText(
        ctx,
        value > 0 && !/[^\d\s,.¥￥元]/.test(rawPrice)
          ? money(value)
          : rawPrice || "待填价",
        PRICE_WIDTH,
      );
      const height = 28 + LINE_HEIGHT * Math.max(title.length + model.length, price.length);
      return { title, model, price, height, priced: value > 0 };
    }),
  }));
  const headerHeight = 142;
  const groupHeader = 50;
  const gap = 16;
  const height = layout.reduce(
    (y, { rows }) => y + groupHeader + rows.reduce((h, row) => h + row.height, 0) + gap,
    headerHeight + ROW_INSET,
  );
  // Keep the entire list on one canvas, within common browser pixel limits.
  const scale = Math.min(2, 16384 / height, Math.sqrt(12000000 / (WIDTH * height)));
  canvas.width = Math.floor(WIDTH * scale);
  canvas.height = Math.floor(height * scale);
  ctx.scale(scale, scale);
  ctx.textBaseline = "top";

  const write = (lines: string[], x: number, y: number, font: string, color: string) => {
    ctx.font = `${font} ${FONT}`;
    ctx.fillStyle = color;
    lines.forEach((text, index) => ctx.fillText(text, x, y + index * LINE_HEIGHT));
  };

  ctx.fillStyle = "#eef5f8";
  ctx.fillRect(0, 0, WIDTH, height);
  write(["我选的家电"], MARGIN, 25, "800 36px", INK);
  write([`${picks.length} 台 · ${picks.length - priced} 台待填价`], MARGIN, 76, "19px", MUTED);
  ctx.textAlign = "right";
  write(["已填到手价合计"], RIGHT, 31, "18px", MUTED);
  write([money(sumPickPrices(picks))], RIGHT, 60, "750 30px", ACCENT);
  ctx.textAlign = "left";

  let top = headerHeight;
  for (const { name, rows } of layout) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(MARGIN, top, RIGHT - MARGIN, groupHeader + rows.reduce((h, row) => h + row.height, 0), 12);
    ctx.fill();
    write([`${name} · ${rows.length} 台`], MARGIN + ROW_INSET, top + 14, "750 22px", ACCENT);
    top += groupHeader;
    for (const row of rows) {
      ctx.fillStyle = "#dce7ed";
      ctx.fillRect(MARGIN + ROW_INSET, top, RIGHT - MARGIN - 2 * ROW_INSET, 1);
      const textTop = top + 14;
      write(row.title, MARGIN + ROW_INSET, textTop, "700 23px", INK);
      write(row.model, MARGIN + ROW_INSET, textTop + row.title.length * LINE_HEIGHT, "18px", MUTED);
      ctx.textAlign = "right";
      write(row.price, RIGHT - ROW_INSET, textTop, "600 20px", row.priced ? INK : MUTED);
      ctx.textAlign = "left";
      top += row.height;
    }
    top += gap;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("没能生成 PNG 图片"));
    }, "image/png");
  });
}
