import type { ReactNode } from "react";
import { CommuteView } from "./desktop/CommuteView";
import { ComponentsView } from "./desktop/ComponentsView";
import { FlowView } from "./desktop/FlowView";
import { ProfileView } from "./desktop/ProfileView";
import { CmScreen } from "./mobile/CmScreen";
import { CpScreen } from "./mobile/CpScreen";
import { FlScreen } from "./mobile/FlScreen";
import { MeScreen } from "./mobile/MeScreen";
import { MyScreen } from "./mobile/MyScreen";
import { ApplianceDoc } from "./shared/ApplianceDoc";
import { MyHouseDoc } from "./shared/MyHouseDoc";
import { RenovationDoc } from "./shared/RenovationDoc";
import { ThinkDoc } from "./shared/ThinkDoc";
import type { DesktopView } from "@/shell/nav";

export const DESKTOP_VIEWS: Record<DesktopView, () => ReactNode> = {
  house: () => <MyHouseDoc variant="desktop" />,
  renovation: () => <RenovationDoc variant="desktop" />,
  appliance: () => <ApplianceDoc variant="desktop" />,
  flow: () => <FlowView />,
  commute: () => <CommuteView />,
  components: () => <ComponentsView />,
  profile: () => <ProfileView />,
  think: () => <ThinkDoc variant="desktop" />,
};

export const MOBILE_SCREENS: Array<{ key: string; node: ReactNode }> = [
  { key: "hs", node: <MyHouseDoc variant="mobile" /> },
  { key: "fl", node: <FlScreen /> },
  { key: "zx", node: <RenovationDoc variant="mobile" /> },
  { key: "jd", node: <ApplianceDoc variant="mobile" /> },
  { key: "cm", node: <CmScreen /> },
  { key: "my", node: <MyScreen /> },
  { key: "cp", node: <CpScreen /> },
  { key: "tk", node: <ThinkDoc variant="mobile" /> },
  { key: "me", node: <MeScreen /> },
];
