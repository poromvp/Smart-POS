"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  GitMerge,
  Split,
  X,
  Minus,
  Plus,
  AlertTriangle,
  AlertCircle,
  Loader2,
} from "lucide-react";
import type { RestaurantTable } from "./TableMap";
import type { OrderResponse } from "@/lib/types/sales";
import {
  transferOrderTable,
  mergeOrderTables,
  splitOrderTable,
} from "@/lib/api";

type ModalTab = "transfer" | "merge" | "split";

export interface TableActionCompletedPayload {
  action: ModalTab;
  targetTableId: string;
  targetTableName: string;
}

export interface TableTransferMergeSplitModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceTable: RestaurantTable | null;
  sourceOrder: OrderResponse | null;
  tables: RestaurantTable[];
  backendOrdersByTable: Record<string, OrderResponse>;
  onCompleted: (payload: TableActionCompletedPayload) => Promise<void> | void;
}

function getTableNumberOnly(tableId: string): string {
  return tableId.replace(/[^0-9]/g, "") || tableId;
}

const formatCurrency = (amount: number) => `${amount.toLocaleString("vi-VN")}đ`;

export default function TableTransferMergeSplitModal({
  isOpen,
  onClose,
  sourceTable,
  sourceOrder,
  tables,
  backendOrdersByTable,
  onCompleted,
}: TableTransferMergeSplitModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>("transfer");
  const [selectedTargetTableId, setSelectedTargetTableId] = useState<string>("");
  const [splitQuantities, setSplitQuantities] = useState<Record<number, number>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab("transfer");
    setSelectedTargetTableId("");
    setSplitQuantities({});
    setErrorMsg(null);
    setIsSubmitting(false);
  }, [isOpen, sourceOrder?.id]);

  const emptyTables = useMemo(() => {
    if (!sourceTable) return [];
    return tables.filter(
      (t) =>
        t.id !== sourceTable.id &&
        t.status === "empty" &&
        !backendOrdersByTable[t.id]
    );
  }, [tables, sourceTable, backendOrdersByTable]);

  const occupiedTables = useMemo(() => {
    if (!sourceTable) return [];
    return tables.filter(
      (t) => t.id !== sourceTable.id && Boolean(backendOrdersByTable[t.id])
    );
  }, [tables, sourceTable, backendOrdersByTable]);

  const orderItems = sourceOrder?.items ?? [];
  const totalSourceQty = useMemo(
    () => orderItems.reduce((sum, item) => sum + item.quantity, 0),
    [orderItems]
  );
  const totalSplitQty = useMemo(
    () => Object.values(splitQuantities).reduce((sum, qty) => sum + qty, 0),
    [splitQuantities]
  );
  const isSplittingAll = totalSourceQty > 0 && totalSplitQty >= totalSourceQty;

  if (!isOpen || !sourceTable || !sourceOrder) return null;

  const handleTabChange = (tab: ModalTab) => {
    setActiveTab(tab);
    setSelectedTargetTableId("");
    setErrorMsg(null);
  };

  const handleUpdateSplitQty = (orderItemId: number, maxQty: number, nextQty: number) => {
    const clamped = Math.max(0, Math.min(maxQty, nextQty));
    setSplitQuantities((prev) => ({
      ...prev,
      [orderItemId]: clamped,
    }));
    setErrorMsg(null);
  };

  const handleSubmit = async () => {
    if (!selectedTargetTableId) {
      setErrorMsg("Vui lòng chọn bàn đích.");
      return;
    }

    const targetTable = tables.find((t) => t.id === selectedTargetTableId);
    const targetTableName = targetTable?.name ?? selectedTargetTableId;
    const targetTableNumber = getTableNumberOnly(selectedTargetTableId);

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (activeTab === "transfer") {
        await transferOrderTable(sourceOrder.id, targetTableNumber);
      } else if (activeTab === "merge") {
        const targetOrder = backendOrdersByTable[selectedTargetTableId];
        if (!targetOrder) {
          throw new Error("Không tìm thấy đơn hàng hợp lệ ở bàn đích.");
        }
        await mergeOrderTables(sourceOrder.id, targetOrder.id);
      } else {
        if (totalSplitQty <= 0) {
          throw new Error("Vui lòng chọn ít nhất 1 món để tách sang bàn mới.");
        }
        if (isSplittingAll) {
          throw new Error(
            "Không thể tách toàn bộ món. Vui lòng giữ lại ít nhất 1 phần hoặc dùng Chuyển bàn."
          );
        }
        const itemsPayload = orderItems
          .map((item) => ({
            orderItemId: item.id,
            quantity: splitQuantities[item.id] ?? 0,
          }))
          .filter((item) => item.quantity > 0);

        await splitOrderTable(sourceOrder.id, {
          targetTableNumber,
          items: itemsPayload,
        });
      }

      await onCompleted({
        action: activeTab,
        targetTableId: selectedTargetTableId,
        targetTableName,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Thao tác không thành công. Vui lòng thử lại."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const canSubmit =
    !isSubmitting &&
    Boolean(selectedTargetTableId) &&
    (activeTab !== "split" || (totalSplitQty > 0 && !isSplittingAll));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="table-action-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-orange-50/50 px-5 py-4">
          <div>
            <h3
              id="table-action-modal-title"
              className="text-base font-bold text-slate-900"
            >
              Chuyển / Gộp / Tách bàn — {sourceTable.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Đơn #{sourceOrder.orderCode} · {totalSourceQty} phần ·{" "}
              {formatCurrency(sourceOrder.totalAmount)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-100 bg-slate-50 p-2">
          <button
            type="button"
            onClick={() => handleTabChange("transfer")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition cursor-pointer ${
              activeTab === "transfer"
                ? "bg-white text-orange-600 shadow-xs border border-orange-200"
                : "text-slate-600 hover:bg-white/60"
            }`}
          >
            <ArrowLeftRight size={15} />
            <span>Chuyển bàn</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("merge")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition cursor-pointer ${
              activeTab === "merge"
                ? "bg-white text-orange-600 shadow-xs border border-orange-200"
                : "text-slate-600 hover:bg-white/60"
            }`}
          >
            <GitMerge size={15} />
            <span>Gộp bàn</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("split")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition cursor-pointer ${
              activeTab === "split"
                ? "bg-white text-orange-600 shadow-xs border border-orange-200"
                : "text-slate-600 hover:bg-white/60"
            }`}
          >
            <Split size={15} />
            <span>Tách bàn</span>
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Tab 1: Chuyển bàn */}
          {activeTab === "transfer" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">
                Chọn <strong>bàn trống</strong> để chuyển toàn bộ đơn{" "}
                <strong>#{sourceOrder.orderCode}</strong> từ{" "}
                <strong>{sourceTable.name}</strong> sang:
              </p>
              {emptyTables.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Hiện không có bàn trống nào khả dụng.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {emptyTables.map((t) => {
                    const selected = selectedTargetTableId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setSelectedTargetTableId(t.id);
                          setErrorMsg(null);
                        }}
                        className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                          selected
                            ? "border-orange-500 bg-orange-50 ring-2 ring-orange-500/20"
                            : "border-slate-200 bg-white hover:border-orange-300 hover:bg-orange-50/40"
                        }`}
                      >
                        <p className="text-xs font-bold text-slate-800">{t.name}</p>
                        <p className="mt-0.5 text-[11px] font-medium text-emerald-600">
                          Bàn trống
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Gộp bàn */}
          {activeTab === "merge" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">
                Chọn <strong>bàn đang có đơn</strong> để gộp tất cả món từ{" "}
                <strong>{sourceTable.name}</strong> vào bàn đó:
              </p>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
                Đơn hiện tại của {sourceTable.name} (#{sourceOrder.orderCode}) sẽ được
                chuyển các món sang đơn đích và đánh dấu hủy (không tính doanh thu trùng).
              </div>
              {occupiedTables.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Không có bàn nào khác đang có đơn hàng để gộp.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {occupiedTables.map((t) => {
                    const targetOrder = backendOrdersByTable[t.id];
                    const selected = selectedTargetTableId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setSelectedTargetTableId(t.id);
                          setErrorMsg(null);
                        }}
                        className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                          selected
                            ? "border-orange-500 bg-orange-50 ring-2 ring-orange-500/20"
                            : "border-slate-200 bg-white hover:border-orange-300 hover:bg-orange-50/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-slate-800">{t.name}</span>
                          <span className="text-[10px] font-semibold text-orange-600">
                            #{targetOrder.orderCode}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {(targetOrder.items || []).reduce((s, i) => s + i.quantity, 0)} phần ·{" "}
                          <span className="font-bold text-slate-700">
                            {formatCurrency(targetOrder.totalAmount)}
                          </span>
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Tách bàn */}
          {activeTab === "split" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  1. Chọn bàn trống nhận món tách:
                </p>
                {emptyTables.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                    Hiện không có bàn trống nào khả dụng.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {emptyTables.map((t) => {
                      const selected = selectedTargetTableId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedTargetTableId(t.id);
                            setErrorMsg(null);
                          }}
                          className={`rounded-xl border px-3 py-2 text-center transition cursor-pointer ${
                            selected
                              ? "border-orange-500 bg-orange-50 ring-2 ring-orange-500/20"
                              : "border-slate-200 bg-white hover:border-orange-300"
                          }`}
                        >
                          <p className="text-xs font-bold text-slate-800">{t.name}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">
                    2. Chọn số lượng món cần tách ({totalSplitQty}/{totalSourceQty} phần):
                  </p>
                </div>

                {totalSourceQty <= 1 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <span>
                      Đơn hàng chỉ có 1 phần nên không thể tách bàn. Vui lòng dùng{" "}
                      <strong>Chuyển bàn</strong>.
                    </span>
                  </div>
                )}

                {isSplittingAll && totalSourceQty > 1 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <span>
                      Không thể tách 100% món sang bàn mới. Vui lòng giữ lại ít nhất 1 phần
                      ở {sourceTable.name} hoặc dùng <strong>Chuyển bàn</strong>.
                    </span>
                  </div>
                )}

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {orderItems.map((item) => {
                    const splitQty = splitQuantities[item.id] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Hiện có: {item.quantity} ·{" "}
                            {formatCurrency(item.unitPrice + (item.modifierTotal || 0))}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              aria-label={`Giảm số lượng tách ${item.name}`}
                              onClick={() =>
                                handleUpdateSplitQty(item.id, item.quantity, splitQty - 1)
                              }
                              disabled={splitQty <= 0}
                              className="flex size-8 items-center justify-center rounded-l-lg hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="w-8 text-center text-xs font-bold tabular-nums">
                              {splitQty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Tăng số lượng tách ${item.name}`}
                              onClick={() =>
                                handleUpdateSplitQty(item.id, item.quantity, splitQty + 1)
                              }
                              disabled={splitQty >= item.quantity}
                              className="flex size-8 items-center justify-center rounded-r-lg hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer transition"
          >
            {isSubmitting && <Loader2 size={14} className="animate-spin" />}
            <span>
              {activeTab === "transfer"
                ? "Xác nhận chuyển bàn"
                : activeTab === "merge"
                ? "Xác nhận gộp bàn"
                : "Xác nhận tách bàn"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
