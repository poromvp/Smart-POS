import assert from "node:assert/strict";
import test from "node:test";
import { mergeOrdersAfterSync, type PosComparableItem } from "../src/lib/utils/posOrderMerge.ts";
import type { OrderResponse } from "../src/lib/types/sales.ts";

function mockBackendOrder(id: number, tableNumber: string, items: { productId: number; quantity: number }[]): OrderResponse {
  return {
    id,
    orderCode: `ORD-${id}`,
    tableNumber,
    orderType: "DINE_IN",
    status: "PREPARING",
    paymentStatus: "UNPAID",
    totalAmount: 100000,
    createdAt: "2026-11-26T10:00:00Z",
    updatedAt: "2026-11-26T10:00:00Z",
    items: items.map((it, idx) => ({
      id: idx + 1,
      productId: it.productId,
      name: `Mon ${it.productId}`,
      quantity: it.quantity,
      unitPrice: 50000,
      modifierTotal: 0,
      subTotal: 50000 * it.quantity,
    })),
  };
}

test("mergeOrdersAfterSync preserves unsaved local edits when WebSocket refreshes orders", () => {
  const prevBackend = {
    "table-5": mockBackendOrder(5, "5", [{ productId: 1, quantity: 1 }]),
  };
  const prevOrders: Record<string, PosComparableItem[]> = {
    // Thu ngân vừa bấm tăng số lượng lên 2 & thêm món 9 nhưng chưa bấm Cập nhật bếp
    "table-5": [
      { productId: 1, quantity: 2 },
      { productId: 9, quantity: 1 },
    ],
    // Bàn 7 chỉ mới thêm món local chưa gửi bếp
    "table-7": [{ productId: 3, quantity: 1 }],
  };

  // Bàn 2 vừa quét QR tạo đơn mới -> WebSocket bắn loadActiveOrders()
  const newBackend = {
    "table-5": mockBackendOrder(5, "5", [{ productId: 1, quantity: 1 }]),
    "table-2": mockBackendOrder(2, "2", [{ productId: 4, quantity: 1 }]),
  };
  const newOrders: Record<string, PosComparableItem[]> = {
    "table-5": [{ productId: 1, quantity: 1 }],
    "table-2": [{ productId: 4, quantity: 1 }],
  };

  const merged = mergeOrdersAfterSync(prevOrders, prevBackend, newOrders, newBackend);

  assert.equal(merged["table-5"].length, 2);
  assert.equal(merged["table-5"][0].quantity, 2);
  assert.equal(merged["table-7"].length, 1);
  assert.equal(merged["table-2"].length, 1);
});

test("mergeOrdersAfterSync removes tables cancelled or completed on another terminal", () => {
  const prevBackend = {
    "table-3": mockBackendOrder(3, "3", [{ productId: 2, quantity: 1 }]),
    "table-5": mockBackendOrder(5, "5", [{ productId: 1, quantity: 1 }]),
  };
  const prevOrders: Record<string, PosComparableItem[]> = {
    "table-3": [{ productId: 2, quantity: 1 }],
    "table-5": [{ productId: 1, quantity: 1 }],
  };

  // Bàn 3 đã bị hủy/thanh toán ở máy khác -> biến mất khỏi active orders
  const newBackend = {
    "table-5": mockBackendOrder(5, "5", [{ productId: 1, quantity: 1 }]),
  };
  const newOrders: Record<string, PosComparableItem[]> = {
    "table-5": [{ productId: 1, quantity: 1 }],
  };

  const merged = mergeOrdersAfterSync(prevOrders, prevBackend, newOrders, newBackend);

  assert.equal(merged["table-3"], undefined);
  assert.equal(merged["table-5"].length, 1);
});
