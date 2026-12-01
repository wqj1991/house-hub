import { z } from "zod";

/** 前后端共用 DTO 校验（TECH-STACK §7 数据类型约定：时间 ISO 字符串、金额元整数、布尔 0/1）。 */

const iso = z.string().min(1);

export const communitySchema = z.object({
  uid: z.string().min(1),
  id: z.number().int().optional(),
  name: z.string().min(1),
  district: z.string(),
  bizcircle: z.string().nullable(),
  lng: z.number(),
  lat: z.number(),
  buildYear: z.number().int().nullable(),
  buildType: z.string().nullable(),
  propertyType: z.string().nullable(),
  price: z.number().nullable(),
  priceTx: z.number().nullable(),
  priceSrcN: z.number().int().nullable(),
  bargain: z.number().nullable(),
  cycleDays: z.number().int().nullable(),
  txN: z.number().int().nullable(),
  online: z.boolean().nullable(),
  address: z.string().nullable(),
  tags: z.array(z.string()),
  source: z.string().nullable(),
  fetchedAt: iso.nullable(),
  rev: z.number().int(),
});

export const qualityRowSchema = z.object({
  itemKey: z.string().min(1),
  valueNum: z.number().nullable(),
  valueText: z.string().nullable(),
  source: z.string().nullable(),
  fetchedAt: iso.nullable(),
});

export const houseInputSchema = z.object({
  id: z.number().int().optional(),
  communityUid: z.string().min(1),
  label: z.string().min(1),
  listed: z.number(),
  deal: z.number(),
  area: z.number(),
  downRatio: z.number(),
  rate: z.number(),
  years: z.number(),
  income: z.number(),
  renovation: z.number(),
  rent: z.number(),
  feePerSqm: z.number(),
  parking: z.number(),
  floorAdj: z.number(),
  decorAdj: z.number(),
  compUnit: z.number().nullable(),
});

/** 一个家庭成员的收支画像；金额一律元，年限可带小数。 */
export const incomeMemberSchema = z.object({
  uid: z.string().min(1).max(64),
  name: z.string().max(40).default(""),
  relation: z.enum(["self", "spouse", "child", "parent", "other"]),
  monthlyNet: z.number().min(0).max(10000000),
  bonusAnnual: z.number().min(0).max(100000000).default(0),
  hfMonthly: z.number().min(0).max(1000000).default(0),
  hfBalance: z.number().min(0).max(100000000).default(0),
  hfYears: z.number().min(0).max(60).default(0),
  hfState: z.enum(["active", "paused", "none"]).default("active"),
  hfInBeijing: z.boolean().default(true),
});

/** 收入与公积金整份文档：成员 + 组合贷测算参数（服务端一行存一份）。 */
export const incomeDocSchema = z.object({
  members: z.array(incomeMemberSchema).max(20),
  dealWan: z.number().min(0).max(100000),
  downRatio: z.number().min(0).max(0.9),
  years: z.number().int().min(1).max(30),
  second: z.boolean(),
  /** 家庭条件（北京户籍 / 二孩及以上）；房子的条件等算房贷时再填。缺省全 false，兼容旧数据 */
  family: z
    .object({
      hukouBeijing: z.boolean().default(false),
      child: z.boolean().default(false),
    })
    .default({ hukouBeijing: false, child: false }),
});

/** 只改测算参数的那半边（成员走 /income/members）。 */
export const incomeSettingsSchema = incomeDocSchema.omit({ members: true }).partial();

export type IncomeDocDto = z.infer<typeof incomeDocSchema>;
export type IncomeMemberDto = z.infer<typeof incomeMemberSchema>;

/** 班车那一条腿：线路 / 站点 / 发车 / 末班，全部可选，空串表示没填。 */
export const shuttlePlanSchema = z.object({
  line: z.string().max(40).default(""),
  stop: z.string().max(40).default(""),
  depart: z.string().max(5).default(""),
  arrive: z.string().max(5).default(""),
  seat: z.enum(["reserved", "firstCome", "unknown"]).default("unknown"),
  lastReturn: z.string().max(5).default(""),
  toGate: z.boolean().default(true),
  note: z.string().max(200).default(""),
});

/** 一处公司 / 园区：到岗时刻是硬约束。 */
export const officeLocationSchema = z.object({
  uid: z.string().min(1).max(64),
  /** 用户自己的叫法，默认填高德返回的 POI 名 */
  name: z.string().min(1).max(60),
  address: z.string().max(160).default(""),
  /** 高德 POI / 提示 id：地点「确实来自高德」的凭据，手填地址给不出它 */
  poiId: z.string().max(64).default(""),
  /** 高德原始名称：用户改名后仍能看出选的是哪栋楼 */
  poiName: z.string().max(80).default(""),
  /** 高德坐标（GCJ-02，六位小数）；以后算通勤时长、直线距离都靠它 */
  lng: z.number().min(-180).max(180).default(0),
  lat: z.number().min(-90).max(90).default(0),
  city: z.string().max(40).default(""),
  district: z.string().max(40).default(""),
  adcode: z.string().max(12).default(""),
  beIn: z.string().max(5).default("09:00"),
  daysPerWeek: z.number().min(0).max(7).default(5),
  note: z.string().max(200).default(""),
});

/** 一条通勤习惯：同一处公司可以有多条（班车 / 地铁 / 自驾各一条）。 */
export const commuteHabitSchema = z.object({
  uid: z.string().min(1).max(64),
  label: z.string().max(40).default(""),
  /** 走法：公共交通 / 公司班车 / 自驾 / 步行 / 电动自行车；老数据的 metro·bus·bike 统一收拢（drive 现在是正式走法，不再收进 transit） */
  vehicle: z
    .preprocess(
      (value) => {
        const legacy: Record<string, string> = { metro: "transit", bus: "transit", bike: "ebike" };
        return typeof value === "string" && legacy[value] ? legacy[value] : value;
      },
      z.enum(["transit", "shuttle", "drive", "walk", "ebike"]),
    )
    .default("transit"),
  minutes: z.number().min(0).max(600),
  departHome: z.string().max(5).default(""),
  arriveWork: z.string().max(5).default(""),
  daysPerWeek: z.number().min(0).max(7).default(5),
  primary: z.boolean().default(false),
  officeUid: z.string().max(64).default(""),
  /** 这条习惯是谁的：对应家庭成员 uid；空串＝全家通用 */
  memberUid: z.string().max(64).default(""),
  /** 家 → 公交/地铁站（公共交通）或 家 → 班车上车点（公司班车） */
  accessHome: z.enum(["walk", "ebike"]).default("walk"),
  /** 出站 → 公司；只有公共交通用得上 */
  accessWork: z.enum(["walk", "ebike"]).default("walk"),
  shuttle: shuttlePlanSchema.nullable().default(null),
  note: z.string().max(200).default(""),
});

/** 班车线路归属：线路号 → 公司地点 uid（线路本体在 line / stop 表，这里只存归属）。 */
export const shuttleBindingSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .regex(/^[A-Za-z][0-9]{1,3}$/, "线路号形如 Y06")
    .transform((value) => value.toUpperCase()),
  officeUid: z.string().max(64).default(""),
});

export type ShuttleBindingDto = z.infer<typeof shuttleBindingSchema>;

/** 通勤画像整份文档：公司地点 + 通勤习惯 + 班车归属（服务端一行存一份）。 */
export const commuteDocSchema = z.object({
  offices: z.array(officeLocationSchema).max(10),
  habits: z.array(commuteHabitSchema).max(20),
  shuttles: z.array(shuttleBindingSchema).max(40).default([]),
});

export type CommuteDocDto = z.infer<typeof commuteDocSchema>;
export type OfficeLocationDto = z.infer<typeof officeLocationSchema>;
export type CommuteHabitDto = z.infer<typeof commuteHabitSchema>;

/** 班车维护：一条线路（uid 就是线路号，如 Y06；line 表没有独立 code 列）。 */
export const shuttleLineInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .regex(/^[A-Za-z][0-9]{1,3}$/, "线路号形如 Y06")
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().min(1).max(40),
  /** 司机姓名；电话单列，入库时拼成「姓名 电话」塞 line.driver */
  driver: z.string().trim().max(20).default(""),
  phone: z.string().trim().max(20).default(""),
  plate: z.string().trim().max(16).default(""),
  /** 到公司（工厂）时刻 */
  arrive: z.string().trim().max(5).default(""),
  active: z.boolean().default(true),
});

/** 线路部分更新：只改传上来的字段（partial 会把没传的补成默认值，路由层按 raw 键挑）。 */
export const shuttleLinePatchSchema = shuttleLineInputSchema.omit({ code: true }).partial();

/** 一个上客点。坐标留空表示还没定位（0,0），不挡保存。 */
export const shuttleStopInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  depart: z.string().trim().max(5).default(""),
  lng: z.number().min(-180).max(180).default(0),
  lat: z.number().min(-90).max(90).default(0),
});

/** 站点整条替换：增删、排序都是一次提交，服务端按顺序重排 seq。 */
export const shuttleStopsInputSchema = z.object({
  stops: z.array(shuttleStopInputSchema).max(40),
});

export type ShuttleLineInputDto = z.infer<typeof shuttleLineInputSchema>;
export type ShuttleStopInputDto = z.infer<typeof shuttleStopInputSchema>;


export const pullQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  tables: z.string().optional(),
});

export const pushBodySchema = z.object({
  deviceId: z.string().min(1),
  items: z
    .array(
      z.object({
        table: z.string().min(1),
        uid: z.string().min(1),
        op: z.enum(["upsert", "delete"]),
        fields: z.record(z.string(), z.unknown()),
        baseRev: z.number().int().min(0).default(0),
        clientTs: z.string().min(1),
      }),
    )
    .max(500),
});

export type CommunityDTO = z.infer<typeof communitySchema>;
export type HouseInputDTO = z.infer<typeof houseInputSchema>;
/* ---------------- 玄关定制柜：给设计师 / 工厂看的需求书 ---------------- */

/** 现场实测条件，全部毫米；数字都是尺子量出来的，不是估的。 */
export const foyerSiteSchema = z.object({
  /** 玄关净宽 */
  widthMm: z.number().int().min(600).max(6000).default(1950),
  /** 玄关净长（进深方向） */
  lengthMm: z.number().int().min(600).max(12000).default(4000),
  /** 玄关可做柜体的净高（到吊顶 / 顶面） */
  ceilingMm: z.number().int().min(1800).max(3600).default(2400),
  /** 入户门净宽 */
  doorWidthMm: z.number().int().min(500).max(2400).default(800),
  /** 入户门洞上沿到玄关尽头（上端墙）的距离 */
  doorToTailMm: z.number().int().min(0).max(12000).default(1700),
  /** 柜位那面墙的可用净长 */
  cabinetWallMm: z.number().int().min(400).max(8000).default(1600),
  /** 柜体两端预留的墙缝（墙面不直 / 踢脚线 / 门套收口） */
  wallGapMm: z.number().int().min(0).max(200).default(10),
  note: z.string().max(300).default("玄关无窗，右侧墙自入户门起：850 实墙 + 800 卫生间干区门 + 1600 实墙（柜位）。精装交付，不砸墙、不改门洞、不动地暖。"),
});

/** 柜体规格：外框尺寸 + 板厚 + 内部分区。 */
export const foyerCabinetSchema = z.object({
  widthMm: z.number().int().min(400).max(6000).default(1600),
  heightMm: z.number().int().min(600).max(3000).default(2400),
  /** 外深（含门板与背板） */
  depthMm: z.number().int().min(250).max(700).default(400),
  /** 柜体板厚 */
  panelMm: z.number().min(9).max(25).default(18),
  /** 门板厚 */
  doorMm: z.number().min(9).max(25).default(18),
  /** 背板厚 */
  backMm: z.number().min(3).max(18).default(9),
  /** 层板孔位步距 = 层板净空 + 板厚（默认 200 + 18） */
  shelfPitchMm: z.number().int().min(32).max(400).default(218),
  /** 底部镂空上层高度（居家拖鞋） */
  toeTopMm: z.number().int().min(0).max(400).default(120),
  /** 底部镂空下层高度（户外鞋 / 短靴） */
  toeBottomMm: z.number().int().min(0).max(400).default(200),
  /** 中间开放格高度（只做浅处，放钥匙口罩） */
  nicheMm: z.number().int().min(0).max(600).default(250),
  drawerCount: z.number().int().min(0).max(6).default(3),
  drawerHeightMm: z.number().int().min(80).max(300).default(165),
  drawerDepthMm: z.number().int().min(150).max(600).default(300),
  /** 中立板数量：18mm 层板跨度超过 800 必须加，兼作抽屉柜体 */
  midPanelCount: z.number().int().min(0).max(4).default(2),
  /** 门高超过 2m 的平开门必须加拉直器 */
  straightener: z.boolean().default(true),
  /** 把手做法：拉槽 / 反弹器 / 明装（窄通道不建议明装） */
  handle: z.enum(["groove", "push", "bar"]).default("groove"),
  /** 自下而上的分区说明 */
  structure: z.string().max(600).default("自下而上：双层镂空 200 + 120（无门）→ 3 个抽屉（高 165、深 300）→ 活动层板 5 档 → 中间开放格 250（只做浅处 200）→ 上部活动层板 3 档 → 顶柜；横向 2 块 18mm 中立板切成 3 格，每格内宽约 510。"),
});

/** 板材、封边、五金、灯：全是要写进合同的条款。 */
export const foyerSpecSchema = z.object({
  body: z.string().max(160).default("柜体 18mm ENF 级颗粒板双饰面"),
  door: z.string().max(160).default("门板 18mm 与柜体同材质同色"),
  back: z.string().max(160).default("背板 9mm 同色颗粒板，开槽嵌入"),
  edge: z.string().max(120).default("封边 PUR（最低 EVA，不允许现场手工贴边）"),
  grade: z.string().max(120).default("环保 ENF ≤0.025 mg/m³，附当年检测报告"),
  brand: z.string().max(160).default("板材品牌：爱格 / 克诺斯邦 / 露水河 / 大亚，任一均可，需板材侧面喷码可查"),
  hardware: z.string().max(200).default("铰链 / 滑轨用百隆或同级；抽屉承重 ≥ 25kg；踢脚抽加阻尼"),
  lamp: z.string().max(200).default("柜底 + 柜内感应灯带 ×2，色温 3000–3500K，充电款免走线，显色 ≥ 90"),
  installNote: z.string().max(1000).default("安装前复尺；柜体不遮挡强电箱 / 弱电箱；打孔避开水管与地暖；踢脚线、门套处收口用同色盖板。"),
});

/** 采购清单一行：柜体本身按投影面积算，不重复列在这里。 */
export const foyerItemSchema = z.object({
  key: z.string().min(1).max(40),
  name: z.string().max(60).default(""),
  spec: z.string().max(120).default(""),
  qty: z.number().int().min(0).max(99).default(1),
  /** 预估单价（元） */
  price: z.number().min(0).max(200000).default(0),
  done: z.boolean().default(false),
});

/** 玄关设计需求书整份文档：服务端一行存一份。 */
export const foyerDesignSchema = z.object({
  title: z.string().max(80).default("玄关定制鞋柜"),
  /** 柜体估价口径：元 / ㎡投影（颗粒板双饰面 700–1100） */
  pricePerSqm: z.number().min(0).max(20000).default(950),
  site: foyerSiteSchema.default(foyerSiteSchema.parse({})),
  cabinet: foyerCabinetSchema.default(foyerCabinetSchema.parse({})),
  spec: foyerSpecSchema.default(foyerSpecSchema.parse({})),
  items: z
    .array(foyerItemSchema)
    .max(30)
    .default([
      { key: "lamp", name: "感应灯带 ×2", spec: "3000–3500K，充电款，柜底 + 柜内", qty: 1, price: 300, done: false },
      { key: "bench", name: "换鞋凳", spec: "成品 700×380×440，带扶手", qty: 1, price: 550, done: false },
      { key: "mirror", name: "全身镜", spec: "60×160，贴墙免钉", qty: 1, price: 350, done: false },
      { key: "mat", name: "落尘地垫", spec: "600×900 圈丝 / PVC，可水洗", qty: 1, price: 200, done: false },
      { key: "hook", name: "挂钩 + 洞洞板", spec: "免钉，玄关侧墙", qty: 1, price: 150, done: false },
    ]),
  note: z.string().max(2000).default(""),
});

export type FoyerDesignDto = z.infer<typeof foyerDesignSchema>;
export type FoyerDesignItemDto = z.infer<typeof foyerItemSchema>;
