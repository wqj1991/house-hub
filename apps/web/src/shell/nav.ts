export type DesktopView = "house" | "renovation" | "appliance" | "flow" | "commute" | "components" | "profile" | "think";

export interface DesktopNavItem {
  /** 导轨项自身的 key，同时用于高亮判断 */
  key: string;
  /** 点击后切换到的视图容器 */
  view: DesktopView;
  icon: string;
  label: string;
  badge?: string;
}

/** 左侧导轨：短链项（待选/算钱/品质/对比）统一落到通勤工作台，与 v1 行为一致；
 *  通勤档案收在「我的」里，不再单列「通勤选房」菜单。 */
export const DESKTOP_NAV: DesktopNavItem[] = [
  // 房子已买定，选房入口收起：先看自己这套（房子 / 小区 / 通勤 / 周边），再看流程和算钱
  { key: "house", view: "house", icon: "🏠", label: "我的房子", badge: "已买" },
  // 房子定了就该盯工地：精装房按房间记软装进度 + 花费，本机记录
  { key: "renovation", view: "renovation", icon: "🔨", label: "装修", badge: "10区域" },
  // 装修要买家电：先看每类该比什么参数，再让 AI 按需求排名 / 按品牌补参数
  { key: "appliance", view: "appliance", icon: "🔌", label: "家电选购", badge: "13类" },
  // 流程是「怎么做」：9 步操作手册 + 可打钩清单
  { key: "flow", view: "flow", icon: "🧭", label: "购房流程", badge: "9步" },
  { key: "shortlist", view: "commute", icon: "⭐", label: "待选池", badge: "3" },
  { key: "money", view: "commute", icon: "🧮", label: "算钱计算器" },
  { key: "quality", view: "commute", icon: "⚖️", label: "品质打分", badge: "25项" },
  { key: "compare", view: "commute", icon: "📊", label: "小区三维对比" },
  { key: "components", view: "components", icon: "🧩", label: "组件库规范", badge: "6模块" },
  { key: "profile", view: "profile", icon: "⚙️", label: "我的与主题" },
  // 最后一页：装修这条路上想过什么、为什么这么定。只记结论和理由，不记流水账
  { key: "think", view: "think", icon: "🧠", label: "思考" },
];

export const VIEW_TITLE: Record<DesktopView, string> = {
  house: "我的房子 · 房子 / 小区 / 通勤 / 周边",
  renovation: "装修 · 按区域记进度、花费、备注",
  appliance: "家电选购 · 分类参数速查 + AI 推荐与补参数",
  flow: "购房流程 · 北京新房 9 步操作手册（含夫妻共同署名）",
  commute: "通勤选房工作台",
  components: "交互组件库规范 · 液态玻璃全景",
  profile: "我的 · 主题 / 账号 / 收入与公积金",
  think: "思考 · 装修决策台账（结论 + 理由 / 问题 + 卡点）",
};

export interface MobileTabItem {
  key: string;
  label: string;
  /** 移动端屏 key，必须与 registry 的 MOBILE_SCREENS key 一一对应 */
  screen: string;
}

/** 底部 tab：房子与桌面同一入口（我的房子），装修进度占原来「概览」的位置；
 *  最后一格是「思考」——决策台账，装修/流程里定下来的事都归到那儿。 */
export const MOBILE_TABS: MobileTabItem[] = [
  { key: "hs", label: "房子", screen: "hs" },
  { key: "fl", label: "流程", screen: "fl" },
  { key: "zx", label: "装修", screen: "zx" },
  { key: "jd", label: "家电", screen: "jd" },
  { key: "my", label: "算钱", screen: "my" },
  { key: "me", label: "我的", screen: "me" },
  { key: "tk", label: "思考", screen: "tk" },
];
