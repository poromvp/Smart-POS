import type { OrderResponse } from "../types/sales.ts";

export interface PosComparableItem {
  productId?: number | null;
  variantId?: number | null;
  modifierOptionIds?: number[];
  quantity: number;
  note?: string | null;
}

export function buildPosItemComparisonKey(item: PosComparableItem): string {
  const mods = (item.modifierOptionIds || []).slice().sort((a, b) => a - b).join(",");
  return `${item.productId ?? ""}|${item.variantId ?? ""}|${mods}|${item.quantity}|${(item.note || "").trim()}`;
}

export function hasUnsavedOrderChanges(
  localItems: PosComparableItem[],
  backendOrder?: OrderResponse
): boolean {
  if (!backendOrder) return false;
  const backendItems = backendOrder.items || [];
  if (localItems.length !== backendItems.length) return true;
  const localKeys = localItems.map((i) => buildPosItemComparisonKey(i)).sort();
  const backendKeys = backendItems.map((i) => buildPosItemComparisonKey(i)).sort();
  return localKeys.some((k, idx) => k !== backendKeys[idx]);
}

/**
 * Gộp danh sách đơn hàng mới từ backend vào state POS local:
 * 1. Giữ nguyên món đang chỉnh dở trên POS nếu thu ngân chưa bấm "Cập nhật bếp".
 * 2. Xóa các bàn trước đây có đơn backend nhưng nay đã COMPLETED/CANCELLED ở thiết bị khác.
 * 3. Giữ nguyên các bàn chỉ mới chọn món local (chưa gửi bếp).
 */
export function mergeOrdersAfterSync<T extends PosComparableItem>(
  prevOrdersByTable: Record<string, T[]>,
  prevBackendOrdersByTable: Record<string, OrderResponse>,
  newOrdersByTable: Record<string, T[]>,
  newBackendOrdersByTable: Record<string, OrderResponse>
): Record<string, T[]> {
  const updated: Record<string, T[]> = { ...prevOrdersByTable };

  for (const oldTableId of Object.keys(prevBackendOrdersByTable)) {
    if (!newBackendOrdersByTable[oldTableId]) {
      delete updated[oldTableId];
    }
  }

  for (const [tableId, serverItems] of Object.entries(newOrdersByTable)) {
    const hadUnsaved = hasUnsavedOrderChanges(
      prevOrdersByTable[tableId] || [],
      prevBackendOrdersByTable[tableId]
    );
    if (!hadUnsaved) {
      updated[tableId] = serverItems;
    }
  }

  return updated;
}
