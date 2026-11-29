import type { AccessibleWorkspaces } from "./auth-routing.ts";

export type PortalCardKey = "admin" | "pos" | "kds" | "order-taking";

export interface PortalCardConfig {
  key: PortalCardKey;
  title: string;
  description: string;
  href: string;
  accentBg: string;
  accentText: string;
  badge: string;
  workspaceKey: keyof Pick<
    AccessibleWorkspaces,
    "admin" | "pos" | "kds" | "orderTaking"
  >;
}

export const PORTAL_CARD_CONFIGS: readonly PortalCardConfig[] = [
  {
    key: "admin",
    title: "Quản trị hệ thống",
    description:
      "Quản lý doanh thu, thực đơn, kho hàng, nhân sự và ma trận vai trò phân quyền.",
    href: "/admin",
    accentBg: "bg-indigo-50 border-indigo-100",
    accentText: "text-indigo-600",
    badge: "ADMIN / MANAGER",
    workspaceKey: "admin",
  },
  {
    key: "pos",
    title: "Quầy Thu ngân (POS)",
    description:
      "Theo dõi sơ đồ bàn, lập hóa đơn, áp dụng khuyến mãi và thanh toán tiền mặt / VietQR.",
    href: "/pos",
    accentBg: "bg-orange-50 border-orange-100",
    accentText: "text-orange-600",
    badge: "POS ACCESS",
    workspaceKey: "pos",
  },
  {
    key: "kds",
    title: "Điều phối Bếp (KDS)",
    description:
      "Nhận danh sách món theo trạm bếp thời gian thực, cập nhật chế biến và kho nguyên liệu.",
    href: "/kds",
    accentBg: "bg-emerald-50 border-emerald-100",
    accentText: "text-emerald-600",
    badge: "KDS VIEW",
    workspaceKey: "kds",
  },
  {
    key: "order-taking",
    title: "Phục vụ Gọi món",
    description:
      "Ghi nhận món tại bàn nhanh chóng cho nhân viên phục vụ và gửi trực tiếp về bếp.",
    href: "/order-taking",
    accentBg: "bg-amber-50 border-amber-100",
    accentText: "text-amber-600",
    badge: "WAITER",
    workspaceKey: "orderTaking",
  },
];

export function getVisiblePortalCards(
  accessible: AccessibleWorkspaces
): PortalCardConfig[] {
  return PORTAL_CARD_CONFIGS.filter((card) => accessible[card.workspaceKey]);
}

export interface InternalSidebarTab {
  id: string;
  label: string;
}

export const POS_SIDEBAR_TABS: readonly InternalSidebarTab[] = [
  { id: "tables", label: "Sơ đồ bàn (POS)" },
  { id: "history", label: "Lịch sử hóa đơn" },
];

export const KDS_SIDEBAR_TABS: readonly InternalSidebarTab[] = [
  { id: "tasks", label: "Điều phối món" },
  { id: "inventory", label: "Kho nguyên liệu" },
];

export const ORDER_TAKING_SIDEBAR_TABS: readonly InternalSidebarTab[] = [
  { id: "tables", label: "Chọn bàn gọi món" },
];
