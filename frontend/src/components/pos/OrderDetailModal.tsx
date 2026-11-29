"use client";

import React, { useRef, useState } from "react";
import {
  X,
  Printer,
  CheckCircle2,
  Clock,
  MapPin,
  Receipt,
  User,
  Tag,
  Sparkles,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import type { OrderResponse, PaymentMethod } from "@/lib/types/sales";
import { refundOrder } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/components/ui/ToastProvider";

interface OrderDetailModalProps {
  order: OrderResponse | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderUpdated?: (updated: OrderResponse) => void;
}

export const formatCurrency = (amount?: number | null) =>
  amount !== undefined && amount !== null ? `${amount.toLocaleString("vi-VN")}đ` : "0đ";

function formatPaymentMethodLabel(method?: PaymentMethod | null): string {
  switch (method) {
    case "VIETQR":
      return "VietQR / Chuyển khoản";
    case "CREDIT_CARD":
      return "Thẻ (POS)";
    case "VNPAY":
      return "VNPay";
    case "CASH":
      return "Tiền mặt";
    default:
      return "Chưa thanh toán";
  }
}

export default function OrderDetailModal({
  order,
  isOpen,
  onClose,
  onOrderUpdated,
}: OrderDetailModalProps) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const { hasPermission } = useAuth();
  const toast = useToast();

  const [showRefundDialog, setShowRefundDialog] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [restoreInventory, setRestoreInventory] = useState(false);
  const [isRefunding, setIsRefunding] = useState(false);

  if (!isOpen || !order) return null;

  const canRefund =
    order.status === "COMPLETED" &&
    order.paymentStatus === "PAID" &&
    hasPermission("ADMIN_DASHBOARD");

  const effectivePaidAt = order.paidAt || order.createdAt;

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundReason.trim() || isRefunding) return;
    setIsRefunding(true);
    try {
      const updated = await refundOrder(order.id, {
        reason: refundReason.trim(),
        restoreInventory,
      });
      toast.success(
        "Hoàn tiền thành công",
        `Đơn #${order.orderCode} đã chuyển sang trạng thái REFUNDED.`
      );
      setShowRefundDialog(false);
      setRefundReason("");
      setRestoreInventory(false);
      onOrderUpdated?.(updated);
    } catch (err) {
      toast.error(
        "Lỗi hoàn tiền",
        err instanceof Error ? err.message : "Không thể hoàn tiền đơn hàng"
      );
    } finally {
      setIsRefunding(false);
    }
  };

  const handlePrint = () => {
    const printWindow = window.open("", "_blank", "width=420,height=720");
    if (!printWindow) {
      window.print();
      return;
    }

    const itemsHtml = (order.items || [])
      .map(
        (item) => `
        <div class="item-row">
          <div class="item-left">
            <div class="item-name">${item.name} x${item.quantity}</div>
            ${item.toppings ? `<div class="item-sub">+ ${item.toppings}</div>` : ""}
            ${item.note ? `<div class="item-note">* ${item.note}</div>` : ""}
          </div>
          <div class="item-price">
            ${(item.subTotal || item.unitPrice * item.quantity).toLocaleString("vi-VN")}đ
          </div>
        </div>
      `
      )
      .join("");

    const cashBlock =
      order.paymentMethod === "CASH" && order.cashReceived != null
        ? `
          <div class="row"><span>Tiền khách đưa:</span><span>${formatCurrency(order.cashReceived)}</span></div>
          <div class="row"><span>Tiền thối lại:</span><span>${formatCurrency(order.changeAmount ?? 0)}</span></div>
        `
        : "";

    const refundNote =
      order.paymentStatus === "REFUNDED"
        ? `<div class="refund-banner">*** ĐÃ HOÀN TIỀN (REFUNDED) ***</div>`
        : "";

    printWindow.document.write(`
      <!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8" />
          <title>Hóa đơn #${order.orderCode}</title>
          <style>
            @page { size: 80mm auto; margin: 4mm; }
            * { box-sizing: border-box; }
            body {
              width: 72mm;
              margin: 0 auto;
              padding: 4mm 2mm;
              font-family: "Courier New", monospace, sans-serif;
              color: #000;
              font-size: 12px;
              line-height: 1.4;
            }
            .text-center { text-align: center; }
            .divider { border-top: 1px dashed #333; margin: 8px 0; }
            .row { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 3px; }
            .item-row { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
            .item-left { flex: 1; min-width: 0; }
            .item-name { font-weight: bold; }
            .item-sub { font-size: 11px; color: #444; }
            .item-note { font-size: 11px; color: #555; font-style: italic; }
            .item-price { font-weight: bold; white-space: nowrap; }
            .total { font-size: 15px; font-weight: bold; }
            .refund-banner {
              text-align: center;
              font-weight: bold;
              border: 1px solid #000;
              padding: 4px;
              margin: 6px 0;
            }
            @media print {
              body { width: 72mm; margin: 0; padding: 0; }
            }
          </style>
        </head>
        <body>
          <div class="text-center">
            <h2 style="margin: 0; font-size: 16px; text-transform: uppercase;">SMART POS RESTAURANT</h2>
            <div style="font-size: 11px; margin-top: 2px;">Chi nhánh chính - Hotline: 0123.456.789</div>
            <div style="font-weight: bold; margin-top: 6px; font-size: 13px;">PHIẾU THANH TOÁN (K80)</div>
          </div>
          ${refundNote}
          <div class="divider"></div>
          <div class="row"><span>Mã đơn:</span><strong>#${order.orderCode}</strong></div>
          <div class="row"><span>Số bàn:</span><strong>${order.tableNumber || "Mang về"}</strong></div>
          <div class="row"><span>Thanh toán:</span><span>${new Date(effectivePaidAt).toLocaleString("vi-VN")}</span></div>
          <div class="row"><span>Phương thức:</span><strong>${formatPaymentMethodLabel(order.paymentMethod)}</strong></div>
          ${order.transactionRef ? `<div class="row"><span>Mã tham chiếu:</span><span>${order.transactionRef}</span></div>` : ""}
          ${order.customerName || order.customerPhone ? `<div class="row"><span>Khách hàng:</span><span>${order.customerName || ""} (${order.customerPhone || ""})</span></div>` : ""}
          <div class="divider"></div>
          <div style="margin-bottom: 6px; font-weight: bold;">CHI TIẾT MÓN:</div>
          ${itemsHtml}
          <div class="divider"></div>
          <div class="row"><span>Tạm tính:</span><span>${formatCurrency(order.subtotal || order.totalAmount)}</span></div>
          ${order.discountAmount ? `<div class="row"><span>Giảm voucher ${order.promotionCode ? `(${order.promotionCode})` : ""}:</span><span>-${formatCurrency(order.discountAmount)}</span></div>` : ""}
          ${order.pointsDiscountAmount ? `<div class="row"><span>Giảm điểm thưởng:</span><span>-${formatCurrency(order.pointsDiscountAmount)}</span></div>` : ""}
          <div class="divider"></div>
          <div class="row total">
            <span>TỔNG CỘNG:</span>
            <span>${formatCurrency(order.totalAmount)}</span>
          </div>
          ${cashBlock}
          <div class="divider"></div>
          <div class="text-center" style="font-size: 11px; margin-top: 10px;">
            Xin cảm ơn Quý khách & Hẹn gặp lại!
          </div>
        </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 350);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Receipt className="size-5 text-orange-600" />
            <div>
              <h3 className="font-bold text-slate-900 text-base">Chi tiết hóa đơn</h3>
              <p className="text-xs font-semibold text-slate-500">#{order.orderCode}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div ref={receiptRef} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Status & Table Badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-orange-50/50 p-3.5 border border-orange-100">
            <div className="flex items-center gap-2 text-sm">
              <MapPin className="size-4 text-orange-600 shrink-0" />
              <span className="font-bold text-slate-800">
                {order.tableNumber ? `Bàn ${order.tableNumber}` : "Đơn mang về"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  order.status === "COMPLETED"
                    ? "bg-green-100 text-green-700"
                    : order.status === "CANCELLED"
                    ? "bg-red-100 text-red-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                <CheckCircle2 size={12} />
                {order.status === "COMPLETED"
                  ? "Đã hoàn tất"
                  : order.status === "CANCELLED"
                  ? "Đã hủy"
                  : order.status}
              </span>
              {order.paymentStatus === "REFUNDED" && (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                  Đã hoàn tiền
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {formatPaymentMethodLabel(order.paymentMethod)}
              </span>
            </div>
          </div>

          {/* Time, Transaction Ref & Customer Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-slate-400 shrink-0" />
              <span>
                {order.paidAt ? "TT lúc: " : ""}
                {new Date(effectivePaidAt).toLocaleString("vi-VN")}
              </span>
            </div>
            {order.customerPhone ? (
              <div className="flex items-center gap-1.5 sm:justify-end">
                <User className="size-3.5 text-orange-500 shrink-0" />
                <span className="font-semibold text-slate-800">
                  {order.customerName ? `${order.customerName} · ` : ""}
                  {order.customerPhone}
                </span>
              </div>
            ) : (
              <div className="sm:text-right text-slate-400">Khách vãng lai</div>
            )}
            {order.transactionRef && (
              <div className="sm:col-span-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                Mã tham chiếu giao dịch: <strong className="font-mono text-slate-900">{order.transactionRef}</strong>
              </div>
            )}
          </div>

          {/* Itemized List */}
          <div>
            <div className="flex justify-between border-b border-slate-200 pb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Món ăn ({order.items?.length || 0})</span>
              <span>Thành tiền</span>
            </div>
            <div className="divide-y divide-slate-100">
              {(order.items || []).map((item) => (
                <div key={item.id} className="py-2.5 flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">
                      {item.name} <span className="text-orange-600 font-bold">x{item.quantity}</span>
                    </p>
                    {item.toppings && (
                      <p className="text-xs text-slate-500 mt-0.5">+ {item.toppings}</p>
                    )}
                    {item.note && (
                      <p className="text-xs text-slate-400 italic mt-0.5">* {item.note}</p>
                    )}
                  </div>
                  <span className="font-bold tabular-nums text-slate-900 shrink-0">
                    {formatCurrency(item.subTotal || item.unitPrice * item.quantity)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Financial Breakdown */}
          <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-sm border border-slate-100">
            <div className="flex justify-between text-slate-600">
              <span>Tạm tính</span>
              <span className="font-semibold tabular-nums">
                {formatCurrency(order.subtotal || order.totalAmount)}
              </span>
            </div>

            {order.discountAmount && order.discountAmount > 0 ? (
              <div className="flex justify-between text-emerald-600 font-medium">
                <span className="flex items-center gap-1">
                  <Tag className="size-3.5" />
                  Giảm giá voucher {order.promotionCode && `(${order.promotionCode})`}
                </span>
                <span className="tabular-nums">-{formatCurrency(order.discountAmount)}</span>
              </div>
            ) : null}

            {order.pointsDiscountAmount && order.pointsDiscountAmount > 0 ? (
              <div className="flex justify-between text-emerald-600 font-medium">
                <span className="flex items-center gap-1">
                  <Sparkles className="size-3.5" />
                  Giảm giá điểm thưởng
                </span>
                <span className="tabular-nums">-{formatCurrency(order.pointsDiscountAmount)}</span>
              </div>
            ) : null}

            <div className="border-t border-slate-200 pt-2 flex justify-between items-baseline">
              <span className="font-bold text-slate-900 text-base">Tổng thanh toán</span>
              <span className="text-xl font-extrabold text-orange-600 tabular-nums">
                {formatCurrency(order.totalAmount)}
              </span>
            </div>

            {order.paymentMethod === "CASH" && order.cashReceived != null && (
              <div className="border-t border-dashed border-slate-200 pt-2 space-y-1 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Tiền khách đưa</span>
                  <span className="font-semibold tabular-nums">{formatCurrency(order.cashReceived)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tiền thối lại</span>
                  <span className="font-semibold tabular-nums">{formatCurrency(order.changeAmount ?? 0)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Lịch sử giao dịch bảng payments (nếu có hoàn tiền hoặc nhiều lần ghi nhận) */}
          {order.payments && order.payments.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Lịch sử giao dịch thanh toán
              </p>
              <div className="space-y-1.5">
                {order.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800">
                        {p.status === "REFUNDED" ? "Hoàn tiền" : "Thu tiền"} • {formatPaymentMethodLabel(p.paymentMethod)}
                      </span>
                      {p.note && <p className="text-slate-500 mt-0.5">{p.note}</p>}
                      {p.verifiedBy && (
                        <p className="text-[11px] text-slate-400">
                          Xác nhận bởi: {p.verifiedBy}
                        </p>
                      )}
                    </div>
                    <span
                      className={`font-bold tabular-nums ${
                        p.status === "REFUNDED" ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {formatCurrency(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 p-4">
          <div>
            {canRefund && (
              <button
                type="button"
                onClick={() => setShowRefundDialog(true)}
                className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
              >
                <RotateCcw size={14} />
                Hoàn tiền đơn hàng
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-orange-700 transition cursor-pointer"
            >
              <Printer size={16} />
              In lại hóa đơn (K80)
            </button>
          </div>
        </div>
      </div>

      {/* Dialog Xác nhận Hoàn tiền (Admin) */}
      {showRefundDialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleConfirmRefund}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-rose-100 space-y-4"
          >
            <div className="flex items-center gap-3 text-rose-600">
              <div className="flex size-10 items-center justify-center rounded-full bg-rose-100">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 className="font-bold text-slate-900">Xác nhận hoàn tiền đơn #{order.orderCode}</h4>
                <p className="text-xs text-slate-500">
                  Số tiền hoàn: <strong>{formatCurrency(order.totalAmount)}</strong>
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="refund-reason">
                Lý do hoàn tiền <span className="text-rose-600">*</span>
              </label>
              <textarea
                id="refund-reason"
                required
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="VD: Thu nhầm món / Khách trả món do sự cố bếp..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-rose-300"
              />
            </div>

            <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={restoreInventory}
                onChange={(e) => setRestoreInventory(e.target.checked)}
                className="mt-0.5 rounded text-rose-600"
              />
              <span>
                Đánh dấu cần kiểm tra lại kho nguyên liệu (Lưu ý: nguyên liệu đã chế biến sẽ không tự cộng ngược vào tồn kho).
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRefundDialog(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={!refundReason.trim() || isRefunding}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {isRefunding ? "Đang xử lý..." : "Xác nhận hoàn tiền"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
