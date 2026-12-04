"use client";

import { useState } from "react";
import TopHeader from "@/components/layout/TopHeader";
import WorkspaceSidebar, { type WorkspaceNavItem } from "@/components/layout/WorkspaceSidebar";
import Link from "next/link";
import { UtensilsCrossed, ClipboardList } from "lucide-react";
import { ORDER_TAKING_SIDEBAR_TABS } from "@/lib/workspace-nav";
import { ALL_TABLE_NUMBERS, TABLE_AREAS, type TableArea } from "@/lib/table-areas";

export default function OrderTakingPage() {
  const [selectedArea, setSelectedArea] = useState<"all" | TableArea>("all");

  const visibleTables =
    selectedArea === "all"
      ? ALL_TABLE_NUMBERS
      : TABLE_AREAS.find((a) => a.name === selectedArea)?.tableNumbers ?? ALL_TABLE_NUMBERS;
  const orderTakingSidebarItems: WorkspaceNavItem[] = ORDER_TAKING_SIDEBAR_TABS.map((tab) => ({
    id: tab.id,
    label: tab.label,
    icon: ClipboardList,
    active: true,
    onClick: () => {},
  }));

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-gradient-to-br from-amber-50 via-white to-orange-100 text-slate-900">
      <TopHeader
        title="Phục vụ & Ghi nhận đơn"
        branchName="Chi nhánh chính"
        showPortalLink={true}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <WorkspaceSidebar
          defaultCollapsed={false}
          items={orderTakingSidebarItems}
          title="Phục vụ"
        />

        <main className="flex flex-1 items-center justify-center p-6 lg:p-12 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-3xl border border-amber-200 bg-white p-8 shadow-xl shadow-orange-100/70">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-orange-500">
              <ClipboardList className="h-4 w-4" />
              <span>Waiter Panel</span>
            </div>
            <h2 className="mt-4 text-3xl sm:text-4xl font-black text-slate-900">
              Phục vụ &amp; Ghi nhận đơn
            </h2>
            <p className="mt-4 max-w-xl text-slate-600 leading-relaxed">
              Chọn nhanh bàn phục vụ bên dưới hoặc mở thực đơn tổng quát để ghi nhận món tại bàn và gửi order trực tiếp về quầy bếp.
            </p>

            <div className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Chọn nhanh bàn gọi món
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedArea("all")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      selectedArea === "all"
                        ? "bg-orange-600 text-white"
                        : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                    }`}
                  >
                    Tất cả
                  </button>
                  {TABLE_AREAS.map((area) => (
                    <button
                      key={area.name}
                      type="button"
                      onClick={() => setSelectedArea(area.name)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        selectedArea === area.name
                          ? "bg-orange-600 text-white"
                          : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                      }`}
                    >
                      {area.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
                {visibleTables.map((tableNum) => (
                  <Link
                    key={tableNum}
                    href={`/menu?table=${tableNum}`}
                    className="flex items-center justify-center rounded-xl border border-amber-200 bg-amber-50/50 py-2.5 text-sm font-bold text-slate-800 hover:border-orange-500 hover:bg-orange-600 hover:text-white transition-colors"
                  >
                    Bàn {tableNum}
                  </Link>
                ))}
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-amber-100 flex flex-wrap gap-3">
              <Link
                href="/menu"
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 transition-colors"
              >
                <UtensilsCrossed className="h-4 w-4" />
                <span>Mở thực đơn gọi món</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
