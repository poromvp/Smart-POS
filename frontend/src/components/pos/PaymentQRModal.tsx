"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  QrCode,
  CreditCard,
  Wallet,
  ExternalLink,
  RefreshCw,
  X,
  CheckCircle2,
  Copy,
  Check,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { formatCurrency } from "./InvoicePanel";
import type { RestaurantTable } from "./TableMap";
import type {
  PaymentMethod,
  PaymentSettingsResponse,
  VnPayCreateResponse,
} from "@/lib/types/sales";
import { fetchPaymentSettings } from "@/lib/api";
import {
  buildVietQrImageUrl,
  buildVietQrTransferInfo,
  generateVietQrPayload,
} from "@/lib/utils/vietqr";

export interface PaymentConfirmationPayload {
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  transactionRef?: string;
  paymentNote?: string;
}

export interface PaymentQRModalProps {
  isOpen: boolean;
  table: RestaurantTable | null;
  total: number;
  orderCode?: string | null;
  paymentSettings?: PaymentSettingsResponse | null;
  onClose: () => void;
  onPaymentSuccess: (payload: PaymentConfirmationPayload) => Promise<void> | void;
  onStartVnPay?: (bankCode?: string) => Promise<VnPayCreateResponse | void> | VnPayCreateResponse | void;
  onCheckVnPayStatus?: () => Promise<void> | void;
}

export default function PaymentQRModal({
  isOpen,
  table,
  total,
  orderCode,
  paymentSettings: initialSettings,
  onClose,
  onPaymentSuccess,
  onStartVnPay,
  onCheckVnPayStatus,
}: PaymentQRModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [method, setMethod] = useState<"cash" | "qr" | "card" | "vnpay">("cash");
  const [received, setReceived] = useState(() => String(total));
  const [transactionRef, setTransactionRef] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [vnpayBankCode, setVnpayBankCode] = useState("");
  const [vnpaySession, setVnpaySession] = useState<VnPayCreateResponse | null>(null);
  const [vnpayError, setVnpayError] = useState<string | null>(null);
  const [isCheckingVnPay, setIsCheckingVnPay] = useState(false);

  const [fetchedSettings, setFetchedSettings] = useState<PaymentSettingsResponse | null>(null);
  const [settingsLoadDone, setSettingsLoadDone] = useState(Boolean(initialSettings));
  const [qrImgFailed, setQrImgFailed] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const settings = initialSettings ?? fetchedSettings;
  const isLoadingSettings = isOpen && !initialSettings && !settingsLoadDone;

  const amount = Number(received);
  const validCash =
    received !== "" && Number.isSafeInteger(amount) && amount >= total && total > 0;

  useEffect(() => {
    if (!isOpen) {
      dialog.current?.close();
      return;
    }

    dialog.current?.showModal();
    if (initialSettings) return;

    let active = true;
    fetchPaymentSettings()
      .then((res) => {
        if (active) setFetchedSettings(res);
      })
      .catch(() => {
        // Giữ fallback cấu hình nếu không tải được
      })
      .finally(() => {
        if (active) setSettingsLoadDone(true);
      });

    return () => {
      active = false;
    };
  }, [isOpen, initialSettings]);

  const transferInfo = useMemo(
    () => buildVietQrTransferInfo(orderCode, table?.name),
    [orderCode, table?.name]
  );

  const qrImageUrl = useMemo(() => {
    if (!settings || !settings.bankId || !settings.accountNumber) return "";
    return buildVietQrImageUrl({
      bankId: settings.bankId,
      accountNumber: settings.accountNumber,
      template: settings.template || "compact2",
      amount: total,
      addInfo: transferInfo,
      accountName: settings.accountName,
    });
  }, [settings, total, transferInfo]);

  const fallbackQrPayload = useMemo(() => {
    if (!settings || !settings.bankId || !settings.accountNumber) return "";
    return generateVietQrPayload({
      bankId: settings.bankId,
      accountNumber: settings.accountNumber,
      amount: total,
      addInfo: transferInfo,
    });
  }, [settings, total, transferInfo]);

  if (!isOpen) return null;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const submitPayment = async (payload: PaymentConfirmationPayload) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onPaymentSuccess(payload);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCash = () => {
    if (!validCash) return;
    void submitPayment({
      paymentMethod: "CASH",
      cashReceived: amount,
    });
  };

  const handleConfirmQR = () => {
    void submitPayment({
      paymentMethod: "VIETQR",
      transactionRef: transactionRef.trim() || undefined,
      paymentNote: paymentNote.trim() || undefined,
    });
  };

  const handleConfirmCard = () => {
    void submitPayment({
      paymentMethod: "CREDIT_CARD",
      transactionRef: transactionRef.trim() || undefined,
      paymentNote: paymentNote.trim() || undefined,
    });
  };

  const handleOpenVnPay = async () => {
    if (!onStartVnPay || isSubmitting || total < 5000) return;
    setIsSubmitting(true);
    setVnpayError(null);
    try {
      const res = await onStartVnPay(vnpayBankCode || undefined);
      if (res && typeof res === "object" && res.paymentUrl) {
        setVnpaySession(res);
        window.open(res.paymentUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setVnpayError(
        err instanceof Error ? err.message : "Không thể khởi tạo liên kết thanh toán VNPay."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualCheckVnPay = async () => {
    if (!onCheckVnPayStatus || isCheckingVnPay) return;
    setIsCheckingVnPay(true);
    try {
      await onCheckVnPayStatus();
    } finally {
      setIsCheckingVnPay(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="payment-title"
      className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/50"
    >
      <div className="flex items-center justify-between border-b border-slate-100 p-5">
        <div>
          <p className="text-xs font-semibold text-slate-500">
            THANH TOÁN HÓA ĐƠN {orderCode ? `• #${orderCode}` : ""}
          </p>
          <h2 id="payment-title" className="mt-1 text-xl font-bold">
            {table?.name ?? "Đơn hàng tại quầy"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thanh toán"
          className="flex size-11 items-center justify-center rounded-xl hover:bg-slate-100 cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      <div className="p-5">
        <div className="mb-4 flex items-center justify-between rounded-xl bg-orange-50 p-4">
          <span className="text-sm font-medium text-slate-700">Khách cần thanh toán</span>
          <strong className="text-3xl tabular-nums font-black text-orange-600">
            {formatCurrency(total)}
          </strong>
        </div>

        {/* 3 Tab Phương thức thanh toán */}
        <div className="mb-5 grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              ["cash", "Tiền mặt", Banknote],
              ["qr", "VietQR / Chuyển khoản", QrCode],
              ["vnpay", "VNPay", Wallet],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={method === value}
              onClick={() => setMethod(value)}
              className={`flex min-h-12 flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                method === value
                  ? "border-orange-500 bg-orange-50 text-orange-700 shadow-xs ring-1 ring-orange-400"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Icon size={17} className="shrink-0" />
              <span className="text-center leading-tight">{label}</span>
            </button>
          ))}
        </div>

        {method === "cash" && (
          <>
            <label className="block text-sm font-semibold" htmlFor="cash-received">
              Tiền khách đưa (đ)
            </label>
            <input
              id="cash-received"
              inputMode="numeric"
              autoComplete="off"
              value={received}
              onChange={(event) => {
                if (/^\d{0,12}$/.test(event.target.value)) setReceived(event.target.value);
              }}
              placeholder="Nhập số tiền"
              className="mt-2 h-12 w-full rounded-xl border border-slate-300 px-3 text-lg tabular-nums outline-none focus:ring-2 focus:ring-orange-300"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {Array.from(
                new Set(
                  [total, 50000, 100000, 200000, 500000].filter((value) => value >= total)
                )
              )
                .sort((a, b) => a - b)
                .map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setReceived(String(value))}
                    className="min-h-10 rounded-lg bg-slate-100 px-3 text-sm font-semibold hover:bg-slate-200 transition cursor-pointer"
                  >
                    {value === total ? "Đủ tiền" : formatCurrency(value)}
                  </button>
                ))}
            </div>

            <div
              aria-live="polite"
              className={`my-5 flex justify-between rounded-xl p-4 ${
                validCash ? "bg-emerald-50 text-emerald-800" : "bg-slate-50 text-slate-600"
              }`}
            >
              <span>{received && amount < total ? "Còn thiếu" : "Tiền thừa trả khách"}</span>
              <strong className="tabular-nums font-bold">
                {formatCurrency(
                  received && amount < total ? total - amount : Math.max(0, amount - total)
                )}
              </strong>
            </div>

            <button
              type="button"
              disabled={!validCash || isSubmitting}
              onClick={handleConfirmCash}
              className="min-h-12 w-full rounded-xl bg-orange-500 px-4 font-bold text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 transition cursor-pointer"
            >
              {isSubmitting ? "Đang xử lý thanh toán..." : "Hoàn tất thanh toán tiền mặt"}
            </button>
          </>
        )}

        {method === "qr" && (
          <div className="space-y-4">
            {isLoadingSettings ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-12 text-slate-500">
                <Loader2 className="size-8 animate-spin text-orange-500" />
                <p className="mt-2 text-xs font-medium">Đang tải thông tin tài khoản VietQR...</p>
              </div>
            ) : !settings || !settings.accountNumber || !settings.bankId ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800">
                <AlertTriangle className="mx-auto mb-2 size-7 text-amber-600" />
                <p className="font-bold">Chưa cấu hình tài khoản ngân hàng VietQR</p>
                <p className="mt-1 text-xs">
                  Vui lòng vào mục <strong>Cấu hình thanh toán</strong> trong trang Quản trị để thiết lập số tài khoản nhận tiền.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                {!settings.isActive && (
                  <div className="mb-3 rounded-lg bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-800">
                    Lưu ý: Phương thức VietQR đang tạm tắt trong cấu hình Admin.
                  </div>
                )}

                <div className="flex flex-col items-center">
                  {!qrImgFailed && qrImageUrl ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrImageUrl}
                        alt={`Mã VietQR thanh toán ${formatCurrency(total)}`}
                        onError={() => setQrImgFailed(true)}
                        className="h-64 w-auto max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                      <QRCodeSVG value={fallbackQrPayload} size={184} level="M" />
                      <span className="mt-2 text-[11px] font-medium text-amber-700">
                        Chế độ QR dự phòng (ngoại tuyến chuẩn NAPAS 247)
                      </span>
                    </div>
                  )}
                </div>

                {/* Thông tin chuyển khoản chi tiết + Copy */}
                <div className="mt-4 space-y-2 rounded-xl bg-white p-3.5 text-xs border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Ngân hàng</span>
                    <strong className="text-slate-900">{settings.bankName}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Số tài khoản</span>
                    <div className="flex items-center gap-1.5">
                      <strong className="font-mono text-sm text-slate-900">
                        {settings.accountNumber}
                      </strong>
                      <button
                        type="button"
                        onClick={() => handleCopy("acc", settings.accountNumber)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-orange-600 cursor-pointer"
                        title="Sao chép số tài khoản"
                      >
                        {copiedKey === "acc" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Chủ tài khoản</span>
                    <strong className="text-slate-900 uppercase">{settings.accountName}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Số tiền</span>
                    <strong className="text-sm text-orange-600 tabular-nums">{formatCurrency(total)}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    <span className="text-slate-500 shrink-0">Nội dung CK</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <strong className="font-mono text-slate-900 truncate">{transferInfo}</strong>
                      <button
                        type="button"
                        onClick={() => handleCopy("info", transferInfo)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-orange-600 cursor-pointer shrink-0"
                        title="Sao chép nội dung chuyển khoản"
                      >
                        {copiedKey === "info" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="qr-tx-ref">
                Mã giao dịch / Số bút toán ngân hàng (không bắt buộc)
              </label>
              <input
                id="qr-tx-ref"
                type="text"
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="VD: FT2633019283..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-orange-300"
              />
            </div>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmQR}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-bold text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 transition cursor-pointer"
            >
              <CheckCircle2 size={18} />
              {isSubmitting ? "Đang xác nhận..." : "Xác nhận đã nhận chuyển khoản"}
            </button>
          </div>
        )}

        {method === "card" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <CreditCard size={18} className="text-indigo-600" />
                <span>Thanh toán qua máy quẹt thẻ (POS / Visa / Mastercard / Napas)</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Thực hiện quẹt/chạm thẻ số tiền <strong className="text-orange-600">{formatCurrency(total)}</strong> trên máy POS ngân hàng, sau đó nhập mã chuẩn chi hoặc 4 số cuối thẻ để đối soát cuối ca.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="card-tx-ref">
                  Mã chuẩn chi / 4 số cuối thẻ
                </label>
                <input
                  id="card-tx-ref"
                  type="text"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="VD: AUTH-889210 hoặc ****4242"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="card-note">
                  Ghi chú thêm (tùy chọn)
                </label>
                <input
                  id="card-note"
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="VD: Máy POS quầy 1 - Visa"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmCard}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 font-bold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 transition cursor-pointer"
            >
              <CheckCircle2 size={18} />
              {isSubmitting ? "Đang xử lý..." : "Hoàn tất thanh toán thẻ"}
            </button>
          </div>
        )}

        {method === "vnpay" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-sky-900">
                <Wallet size={18} className="text-sky-600" />
                <span>Cổng thanh toán Online VNPay (Sandbox 2.1.0)</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Hệ thống tạo liên kết thanh toán VNPay cho hóa đơn <strong className="text-orange-600">{formatCurrency(total)}</strong>. Sau khi khách hoàn tất giao dịch trên cổng VNPay, đơn hàng sẽ tự động đồng bộ và giải phóng bàn.
              </p>

              {total < 5000 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
                  <span>VNPay yêu cầu giá trị giao dịch tối thiểu 5.000đ.</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="vnpay-bank-code">
                  Phương thức / Ngân hàng (tùy chọn)
                </label>
                <select
                  id="vnpay-bank-code"
                  value={vnpayBankCode}
                  onChange={(e) => setVnpayBankCode(e.target.value)}
                  disabled={Boolean(vnpaySession)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-300"
                >
                  <option value="">Để khách chọn trên cổng VNPay</option>
                  <option value="NCB">Thẻ ATM nội địa NCB (Sandbox test)</option>
                  <option value="VNPAYQR">Quét mã VNPAY-QR</option>
                  <option value="VNBANK">Thẻ ATM / Tài khoản ngân hàng nội địa</option>
                  <option value="INTCARD">Thẻ quốc tế (Visa / Mastercard / JCB)</option>
                </select>
              </div>
            </div>

            {vnpayError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {vnpayError}
              </div>
            )}

            {!vnpaySession ? (
              <button
                type="button"
                disabled={isSubmitting || total < 5000 || !onStartVnPay}
                onClick={handleOpenVnPay}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 font-bold text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400 transition cursor-pointer"
              >
                {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <ExternalLink size={18} />}
                {isSubmitting ? "Đang tạo liên kết VNPay..." : "Mở cổng thanh toán VNPay"}
              </button>
            ) : (
              <div className="rounded-xl border border-sky-200 bg-white p-4 space-y-3 text-center">
                <div className="flex items-center justify-center gap-2 text-sm font-bold text-sky-700">
                  <Loader2 size={16} className="animate-spin" />
                  <span>Đang chờ xác nhận từ VNPay...</span>
                </div>
                <p className="text-xs text-slate-500">
                  Mã tham chiếu: <span className="font-mono font-bold text-slate-800">{vnpaySession.txnRef}</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <a
                    href={vnpaySession.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 text-xs font-bold text-sky-700 hover:bg-sky-100 transition"
                  >
                    <ExternalLink size={14} />
                    Mở lại cổng VNPay
                  </a>
                  <button
                    type="button"
                    disabled={isCheckingVnPay}
                    onClick={handleManualCheckVnPay}
                    className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    <RefreshCw size={14} className={isCheckingVnPay ? "animate-spin" : ""} />
                    Kiểm tra trạng thái ngay
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-3 min-h-11 w-full text-sm font-semibold text-slate-600 hover:text-slate-900 transition cursor-pointer"
        >
          Quay lại hóa đơn
        </button>
      </div>
    </dialog>
  );
}
