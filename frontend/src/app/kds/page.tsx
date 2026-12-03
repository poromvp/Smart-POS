"use client";

import {
  Flame,
  Salad,
  Soup,
  Printer,
  LayoutGrid,
  List,
  RefreshCw,
  ChefHat,
  Boxes,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import KitchenTaskCard, { type KitchenTask } from "@/components/kds/KitchenTaskCard";
import ExpiryPrintModal from "@/components/kds/ExpiryPrintModal";
import KitchenInventoryView from "@/components/kds/KitchenInventoryView";
import TopHeader from "@/components/layout/TopHeader";
import WorkspaceSidebar, { type WorkspaceNavItem } from "@/components/layout/WorkspaceSidebar";
import StatusBadge from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import { KDS_SIDEBAR_TABS } from "@/lib/workspace-nav";
import { fetchOrders, updateOrderItemKdsStatus } from "@/lib/api";
import { wsManager } from "@/lib/websocket";

type StationId = "hot" | "cold" | "bar";

const STATION_TABS: { id: StationId; label: string; icon: typeof Flame }[] = [
  { id: "hot", label: "Bếp nóng", icon: Flame },
  { id: "cold", label: "Đồ lạnh", icon: Salad },
  { id: "bar", label: "Quầy bar", icon: Soup },
];

function determineStation(productName: string): StationId {
  const name = productName.toLowerCase();
  if (
    name.includes("trà") ||
    name.includes("cà phê") ||
    name.includes("matcha") ||
    name.includes("pepsi") ||
    name.includes("sinh tố") ||
    name.includes("nước")
  ) {
    return "bar";
  }
  if (
    name.includes("gỏi") ||
    name.includes("salad") ||
    name.includes("kim chi") ||
    name.includes("kem")
  ) {
    return "cold";
  }
  return "hot";
}

function playKdsNotificationChime(audioCtxRef: React.MutableRefObject<AudioContext | null>) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const notes = [880, 1174.66]; // A5 -> D6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.48);
    });
  } catch (err) {
    console.warn("Không thể phát âm thanh thông báo KDS:", err);
  }
}

export default function KdsPage() {
  const [activeMainView, setActiveMainView] = useState<"tasks" | "inventory">("tasks");
  const [tasks, setTasks] = useState<KitchenTask[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const [activeStation, setActiveStation] = useState<StationId>("hot");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [isExpiryModalOpen, setIsExpiryModalOpen] = useState(false);
  const [presetPrintItem, setPresetPrintItem] = useState<string | undefined>(
    undefined
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const knownTaskIdsRef = useRef<Set<string> | null>(null);

  const toast = useToast();

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const unlockAudio = () => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Tải danh sách đơn hàng thực tế từ Sales Service (lọc theo kdsStatus bền vững trong DB)
  const loadKitchenTasks = useCallback(async () => {
    try {
      const orders = await fetchOrders();
      if (!orders) return;

      // Lấy các đơn đang chờ hoặc đang chế biến
      const activeOrders = orders.filter(
        (o) =>
          o.status === "PENDING" ||
          o.status === "CONFIRMED" ||
          o.status === "PREPARING"
      );

      const kitchenTasks: KitchenTask[] = [];

      for (const order of activeOrders) {
        for (const item of order.items || []) {
          // Bỏ qua các món đã nấu xong (kdsStatus = READY hoặc SERVED)
          if (item.kdsStatus === "READY" || item.kdsStatus === "SERVED") continue;

          const taskId = `task-${order.id}-${item.id}`;
          const modifiers = [item.toppings, item.sweetness, item.note]
            .filter(Boolean)
            .join(" • ");

          kitchenTasks.push({
            id: taskId,
            orderId: order.orderCode,
            tableName: order.tableNumber ? `Bàn ${order.tableNumber}` : "Mang đi",
            orderType: order.orderType === "TAKE_AWAY" ? "Mang đi" : "Tại bàn",
            productName: item.name,
            quantity: item.quantity,
            modifiers: modifiers || undefined,
            startTime: item.createdAt || order.createdAt || new Date().toISOString(),
            targetTime: 10,
            stationId: determineStation(item.name),
          });
        }
      }

      if (knownTaskIdsRef.current === null) {
        knownTaskIdsRef.current = new Set(kitchenTasks.map((t) => t.id));
      } else {
        const newlyArrived = kitchenTasks.filter((t) => !knownTaskIdsRef.current!.has(t.id));
        knownTaskIdsRef.current = new Set(kitchenTasks.map((t) => t.id));
        if (newlyArrived.length > 0) {
          if (soundEnabledRef.current) {
            playKdsNotificationChime(audioCtxRef);
          }
          const first = newlyArrived[0];
          toast.info(
            `Có ${newlyArrived.length} món mới cần chế biến`,
            `${first.tableName ?? first.orderId}: ${first.quantity}× ${first.productName}`
          );
        }
      }

      setTasks(kitchenTasks);
    } catch (err) {
      console.warn("Chưa thể đồng bộ đơn hàng với KDS:", err);
    }
  }, [toast]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void loadKitchenTasks();
      }
    });

    // Subscribe WebSocket sự kiện Bếp KDS thời gian thực (< 100ms)
    const unsubscribe = wsManager.subscribe("/topic/kds", () => {
      loadKitchenTasks();
    });

    // Fallback polling mỗi 60 giây đề phòng mất kết nối mạng
    const interval = setInterval(loadKitchenTasks, 60000);

    return () => {
      active = false;
      unsubscribe();
      clearInterval(interval);
    };
  }, [loadKitchenTasks]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await loadKitchenTasks();
    setIsRefreshing(false);
    toast.info("Đã đồng bộ KDS", "Danh sách món cần nấu đã được cập nhật mới nhất");
  };

  // Hoàn tất từng món ăn: Cập nhật trạng thái bền vững trong CSDL qua API
  const handleCompleteTask = async (taskId: string) => {
    const completedItem = tasks.find((t) => t.id === taskId);
    if (!completedItem) return;

    const parts = taskId.split("-");
    const orderId = Number(parts[1]);
    const itemId = Number(parts[2]);

    // Ẩn món ngay trên giao diện
    setTasks((prev) => prev.filter((task) => task.id !== taskId));

    try {
      if (!isNaN(orderId) && !isNaN(itemId)) {
        await updateOrderItemKdsStatus(orderId, itemId, "READY");
        toast.success(
          `Đã xong: ${completedItem.productName}`,
          `${completedItem.tableName ?? completedItem.orderId} đã chế biến xong.`
        );
      }
      await loadKitchenTasks();
    } catch (error) {
      toast.error(
        "Không thể cập nhật món",
        error instanceof Error ? error.message : "Vui lòng thử lại."
      );
      await loadKitchenTasks();
    }
  };

  const handleOpenExpiryModal = (itemName?: string) => {
    setPresetPrintItem(itemName);
    setIsExpiryModalOpen(true);
  };

  const handlePrintExpirySuccess = (
    itemName: string,
    copies: number,
    expiryStr: string
  ) => {
    toast.success(
      `Đã gửi lệnh in ${copies} tem HSD`,
      `${itemName} • Hạn hủy: ${expiryStr}`
    );
  };

  const filteredTasks = tasks.filter((t) => t.stationId === activeStation);

  // Thanh điều hướng thanh bên tùy biến cho Bếp (chỉ giữ chức năng nội bộ)
  const kdsSidebarItems: WorkspaceNavItem[] = KDS_SIDEBAR_TABS.map((tab) => {
    if (tab.id === "inventory") {
      return {
        id: tab.id,
        label: tab.label,
        icon: Boxes,
        active: activeMainView === "inventory",
        onClick: () => setActiveMainView("inventory"),
      };
    }

    return {
      id: tab.id,
      label: tab.label,
      icon: ChefHat,
      active: activeMainView === "tasks",
      badge: tasks.length > 0 ? tasks.length : undefined,
      onClick: () => setActiveMainView("tasks"),
    };
  });

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-gray-50 text-stone-900">
      <TopHeader
        title="Điều phối bếp (KDS)"
        showPortalLink={true}
        rightContent={
          <div className="flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) {
                  playKdsNotificationChime(audioCtxRef);
                }
              }}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                soundEnabled
                  ? "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                  : "border-stone-200 bg-white text-stone-500 hover:bg-stone-100"
              }`}
              title={soundEnabled ? "Tắt chuông báo món mới" : "Bật chuông báo món mới"}
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundEnabled ? "Chuông: Bật" : "Chuông: Tắt"}</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition cursor-pointer"
              title="Đồng bộ lại danh sách món"
            >
              <RefreshCw
                size={14}
                className={isRefreshing ? "animate-spin text-orange-500" : ""}
              />
              <span>Đồng bộ</span>
            </button>
            <StatusBadge label="Hệ thống trực tuyến" variant="success" />
          </div>
        }
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <WorkspaceSidebar
          defaultCollapsed={false}
          items={kdsSidebarItems}
          title="Bếp KDS"
        />

        {activeMainView === "inventory" ? (
          /* ==================== VIEW 2: KHO NGUYÊN LIỆU BẾP ==================== */
          <KitchenInventoryView
            onPrintExpiry={(itemName) => handleOpenExpiryModal(itemName)}
            onBackToTasks={() => setActiveMainView("tasks")}
          />
        ) : (
          /* ==================== VIEW 1: ĐIỀU PHỐI MÓN BẾP ==================== */
          <main className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
            <nav className="border-b border-gray-200 bg-white px-5 lg:px-7 shrink-0">
              <div className="mx-auto flex flex-wrap max-w-[1800px] items-center justify-between gap-3">
                <div className="flex gap-1">
                  {STATION_TABS.map(({ id, label, icon: Icon }) => {
                    const isActive = activeStation === id;
                    const count = tasks.filter((t) => t.stationId === id).length;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setActiveStation(id)}
                        className={[
                          "relative flex items-center gap-2 px-5 py-3.5 text-sm font-semibold transition cursor-pointer",
                          isActive
                            ? "text-orange-600"
                            : "text-stone-500 hover:text-stone-800",
                        ].join(" ")}
                      >
                        <Icon size={16} />
                        {label}
                        {count > 0 && (
                          <span
                            className={[
                              "ml-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold",
                              isActive
                                ? "bg-orange-600 text-white"
                                : "bg-stone-200 text-stone-600",
                            ].join(" ")}
                          >
                            {count}
                          </span>
                        )}
                        {isActive && (
                          <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-orange-600" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5 py-2">
                  <div className="flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200">
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      title="Hiển thị lưới dọc"
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        viewMode === "grid"
                          ? "bg-white text-orange-600 shadow-2xs"
                          : "text-stone-500 hover:text-stone-800"
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Lưới dọc</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      title="Hiển thị danh sách dọc"
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        viewMode === "list"
                          ? "bg-white text-orange-600 shadow-2xs"
                          : "text-stone-500 hover:text-stone-800"
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Hàng dọc</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenExpiryModal(undefined)}
                    className="inline-flex items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-700 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs shadow-orange-500/20 transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <Printer className="w-4 h-4" />
                    <span>In hạn sử dụng</span>
                  </button>
                </div>
              </div>
            </nav>

            <section className="flex-1 overflow-y-auto px-5 py-5 lg:px-7">
              <div className="mx-auto max-w-[1800px]">
                {filteredTasks.length === 0 ? (
                  <div className="flex h-64 items-center justify-center rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 text-center">
                    <div>
                      <div className="text-3xl text-orange-500 font-bold">✓</div>
                      <p className="mt-2 text-sm font-semibold text-stone-600">
                        Không có món chờ tại trạm này
                      </p>
                    </div>
                  </div>
                ) : viewMode === "grid" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pb-6">
                    {filteredTasks.map((task) => (
                      <KitchenTaskCard
                        key={task.id}
                        task={task}
                        currentTime={currentTime}
                        layout="grid"
                        onComplete={handleCompleteTask}
                        onQuickPrintLabel={(productName) =>
                          handleOpenExpiryModal(productName)
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 pb-6">
                    {filteredTasks.map((task) => (
                      <KitchenTaskCard
                        key={task.id}
                        task={task}
                        currentTime={currentTime}
                        layout="list"
                        onComplete={handleCompleteTask}
                        onQuickPrintLabel={(productName) =>
                          handleOpenExpiryModal(productName)
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>

            <footer className="border-t border-gray-200 bg-white px-5 py-3 lg:px-7 shrink-0">
              <div className="mx-auto flex flex-wrap max-w-[1800px] items-center justify-between gap-3 text-xs text-stone-500">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-stone-700">Trạng thái:</span>
                  <StatusBadge label="Mới nhận (< 1p)" variant="success" />
                  <StatusBadge label="Đang chế biến (1-6p)" variant="serving" />
                  <StatusBadge label="Chờ lâu (6-10p)" variant="pending" />
                  <StatusBadge label="Quá thời gian (> 10p)" variant="danger" />
                </div>

                <span className="text-[11px] font-medium text-stone-400">
                  Máy in nhãn nhiệt: Sẵn sàng (Khổ 60×40mm)
                </span>
              </div>
            </footer>
          </main>
        )}
      </div>

      <ExpiryPrintModal
        isOpen={isExpiryModalOpen}
        initialItemName={presetPrintItem}
        onClose={() => setIsExpiryModalOpen(false)}
        onPrintSuccess={handlePrintExpirySuccess}
      />
    </div>
  );
}
