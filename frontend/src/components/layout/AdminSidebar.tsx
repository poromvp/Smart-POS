"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ReceiptText,
  UtensilsCrossed,
  Layers,
  Package,
  Truck,
  Tag,
  UserCheck,
  Users,
  QrCode,
  CreditCard,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

interface AdminNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  badge?: string;
}

const adminNavItems: AdminNavItem[] = [
  {
    label: "Tổng quan",
    href: "/admin",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    label: "Lịch sử hóa đơn",
    href: "/admin/orders",
    icon: ReceiptText,
  },
  {
    label: "Món ăn & Thực đơn",
    href: "/admin/products",
    icon: UtensilsCrossed,
  },
  {
    label: "Định lượng BOM",
    href: "/admin/menu-bom",
    icon: Layers,
  },
  {
    label: "Quản lý kho",
    href: "/admin/inventory",
    icon: Package,
  },
  {
    label: "Nhập kho & NCC",
    href: "/admin/purchasing",
    icon: Truck,
  },
  {
    label: "Mã khuyến mãi",
    href: "/admin/promotions",
    icon: Tag,
  },
  {
    label: "Khách hàng",
    href: "/admin/customers",
    icon: UserCheck,
  },
  {
    label: "Nhân sự",
    href: "/admin/staff",
    icon: Users,
  },
  {
    label: "Bàn & mã QR",
    href: "/admin/tables",
    icon: QrCode,
  },
  {
    label: "Cấu hình thanh toán",
    href: "/admin/settings",
    icon: CreditCard,
  },
];

export default function AdminSidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      className={`${
        collapsed ? "w-18" : "w-18 md:w-64"
      } bg-white border-r border-gray-200 flex flex-col shrink-0 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto transition-all duration-200 p-3 md:p-4 select-none`}
    >
      <div className="flex items-center justify-between px-2 py-2 mb-2">
        {!collapsed && (
          <span className="hidden md:inline text-xs font-bold uppercase tracking-wider text-gray-400">
            Quản trị
          </span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="hidden md:inline-flex p-1.5 rounded-lg text-gray-400 hover:text-orange-600 hover:bg-orange-50 transition-colors cursor-pointer ml-auto"
          title={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      <nav className="space-y-1.5">
        {adminNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              className={`group flex items-center ${
                collapsed ? "justify-center px-2" : "justify-center md:justify-between px-2 md:px-3.5"
              } py-2.5 rounded-xl text-sm transition-all ${
                isActive
                  ? "bg-orange-600 text-white font-semibold shadow-xs shadow-orange-500/25"
                  : "text-gray-600 font-medium hover:bg-orange-50 hover:text-orange-600"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-5 h-5 shrink-0 transition-colors ${
                    isActive
                      ? "text-white"
                      : "text-gray-400 group-hover:text-orange-600"
                  }`}
                />
                {!collapsed && (
                  <span className="hidden md:inline truncate">{item.label}</span>
                )}
              </div>

              {!collapsed &&
                (item.badge ? (
                  <span
                    className={`hidden md:inline px-2 py-0.5 text-xs font-bold rounded-full ${
                      isActive
                        ? "bg-white text-orange-600"
                        : "bg-orange-100 text-orange-700"
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : (
                  isActive && (
                    <ChevronRight className="hidden md:block w-4 h-4 text-white/80 shrink-0" />
                  )
                ))}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
