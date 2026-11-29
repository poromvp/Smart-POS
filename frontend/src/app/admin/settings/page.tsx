"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  QrCode,
  Building2,
  CreditCard,
  User,
  Save,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useToast } from "@/components/ui/ToastProvider";
import { fetchPaymentSettings, updatePaymentSettings } from "@/lib/api";
import {
  VIETQR_BANKS,
  buildVietQrImageUrl,
  generateVietQrPayload,
  normalizeAccountName,
} from "@/lib/utils/vietqr";

const CUSTOM_BANK_VALUE = "__CUSTOM__";

export default function AdminPaymentSettingsPage() {
  const toast = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [selectedBankOption, setSelectedBankOption] = useState("970422");
  const [bankId, setBankId] = useState("970422");
  const [bankName, setBankName] = useState("MB Bank (Quân đội)");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [template, setTemplate] = useState("compact2");
  const [isActive, setIsActive] = useState(true);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [previewImgError, setPreviewImgError] = useState(false);

  const applySettingsData = React.useCallback(
    (data: Awaited<ReturnType<typeof fetchPaymentSettings>>) => {
      const matched = VIETQR_BANKS.find((b) => b.bin === data.bankId);
      setSelectedBankOption(matched ? matched.bin : CUSTOM_BANK_VALUE);
      setBankId(data.bankId);
      setBankName(data.bankName);
      setAccountNumber(data.accountNumber);
      setAccountName(data.accountName);
      setTemplate(data.template || "compact2");
      setIsActive(data.isActive);
      setUpdatedBy(data.updatedBy || null);
      setUpdatedAt(data.updatedAt || null);
      setPreviewImgError(false);
    },
    []
  );

  const loadSettings = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchPaymentSettings();
      applySettingsData(data);
    } catch (err) {
      toast.error(
        "Lỗi tải cấu hình",
        err instanceof Error ? err.message : "Không thể tải cấu hình VietQR"
      );
    } finally {
      setIsLoading(false);
    }
  }, [applySettingsData, toast]);

  useEffect(() => {
    let ignore = false;
    fetchPaymentSettings()
      .then((data) => {
        if (!ignore) {
          applySettingsData(data);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          toast.error(
            "Lỗi tải cấu hình",
            err instanceof Error ? err.message : "Không thể tải cấu hình VietQR"
          );
          setIsLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [applySettingsData, toast]);

  const handleBankSelectChange = (value: string) => {
    setSelectedBankOption(value);
    setPreviewImgError(false);
    if (value !== CUSTOM_BANK_VALUE) {
      const bank = VIETQR_BANKS.find((b) => b.bin === value);
      if (bank) {
        setBankId(bank.bin);
        setBankName(bank.name);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankId.trim() || !bankName.trim() || !accountNumber.trim() || !accountName.trim()) {
      toast.warning("Thiếu thông tin", "Vui lòng nhập đầy đủ Ngân hàng, Số tài khoản và Tên chủ tài khoản.");
      return;
    }

    setIsSaving(true);
    try {
      const normalizedName = normalizeAccountName(accountName);
      const updated = await updatePaymentSettings({
        bankId: bankId.trim(),
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim().replace(/\s+/g, ""),
        accountName: normalizedName,
        template,
        isActive,
      });
      setAccountName(updated.accountName);
      setUpdatedBy(updated.updatedBy || null);
      setUpdatedAt(updated.updatedAt || null);
      setPreviewImgError(false);
      toast.success(
        "Lưu cấu hình thành công!",
        "Quầy thu ngân POS sẽ tự động dùng tài khoản mới để sinh mã VietQR."
      );
    } catch (err) {
      toast.error(
        "Lỗi lưu cấu hình",
        err instanceof Error ? err.message : "Không thể cập nhật cấu hình thanh toán"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const previewUrl = useMemo(() => {
    if (!bankId.trim() || !accountNumber.trim()) return "";
    return buildVietQrImageUrl({
      bankId: bankId.trim(),
      accountNumber: accountNumber.trim(),
      template,
      amount: 50000,
      addInfo: "TT TEST SMARTPOS",
      accountName: accountName.trim() || undefined,
    });
  }, [bankId, accountNumber, template, accountName]);

  const previewFallbackPayload = useMemo(() => {
    if (!bankId.trim() || !accountNumber.trim()) return "";
    return generateVietQrPayload({
      bankId: bankId.trim(),
      accountNumber: accountNumber.trim(),
      amount: 50000,
      addInfo: "TT TEST SMARTPOS",
    });
  }, [bankId, accountNumber]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-gray-900 tracking-tight">
            Cấu hình thanh toán VietQR
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Thiết lập tài khoản ngân hàng nhận tiền chuyển khoản động chuẩn NAPAS 247 cho màn hình thu ngân POS.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSettings()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
        >
          <RefreshCw size={14} className={isLoading ? "animate-spin text-orange-600" : ""} />
          <span>Tải lại cấu hình</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form cấu hình */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-5"
        >
          <div className="flex items-center justify-between border-b border-gray-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                <Building2 size={20} />
              </div>
              <div>
                <h3 className="font-bold text-gray-900">Thông tin tài khoản nhận tiền</h3>
                {updatedAt && (
                  <p className="text-[11px] text-gray-400">
                    Cập nhật lần cuối: {new Date(updatedAt).toLocaleString("vi-VN")}
                    {updatedBy ? ` bởi ${updatedBy}` : ""}
                  </p>
                )}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-gray-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded text-orange-600 focus:ring-orange-500"
              />
              <span>Kích hoạt VietQR</span>
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5" htmlFor="bank-select">
                Ngân hàng thụ hưởng
              </label>
              <select
                id="bank-select"
                value={selectedBankOption}
                onChange={(e) => handleBankSelectChange(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-orange-500"
              >
                {VIETQR_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.bin}>
                    {bank.name} — BIN: {bank.bin}
                  </option>
                ))}
                <option value={CUSTOM_BANK_VALUE}>Ngân hàng khác (tự nhập mã BIN)</option>
              </select>
            </div>

            {selectedBankOption === CUSTOM_BANK_VALUE && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3.5 border border-gray-200">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1" htmlFor="custom-bin">
                    Mã BIN ngân hàng (6 chữ số)
                  </label>
                  <input
                    id="custom-bin"
                    type="text"
                    required
                    value={bankId}
                    onChange={(e) => {
                      setBankId(e.target.value);
                      setPreviewImgError(false);
                    }}
                    placeholder="VD: 970422"
                    className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1" htmlFor="custom-bank-name">
                    Tên ngân hàng hiển thị
                  </label>
                  <input
                    id="custom-bank-name"
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="VD: Ngân hàng ABC"
                    className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5" htmlFor="account-number">
                Số tài khoản nhận tiền
              </label>
              <div className="relative">
                <CreditCard className="size-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="account-number"
                  type="text"
                  required
                  value={accountNumber}
                  onChange={(e) => {
                    setAccountNumber(e.target.value.replace(/[^0-9A-Za-z]/g, ""));
                    setPreviewImgError(false);
                  }}
                  placeholder="Nhập số tài khoản ngân hàng..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono font-semibold outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5" htmlFor="account-name">
                Tên chủ tài khoản (tự động viết hoa không dấu khi lưu)
              </label>
              <div className="relative">
                <User className="size-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="account-name"
                  type="text"
                  required
                  value={accountName}
                  onChange={(e) => {
                    setAccountName(e.target.value.toUpperCase());
                    setPreviewImgError(false);
                  }}
                  placeholder="VD: NGUYEN VAN A"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 text-sm font-semibold uppercase outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5" htmlFor="qr-template">
                Mẫu giao diện mã QR (img.vietqr.io)
              </label>
              <select
                id="qr-template"
                value={template}
                onChange={(e) => {
                  setTemplate(e.target.value);
                  setPreviewImgError(false);
                }}
                className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-orange-500"
              >
                <option value="compact2">compact2 — Đầy đủ logo VietQR, số tiền & tên TK (Khuyên dùng)</option>
                <option value="compact">compact — Gọn nhẹ có logo VietQR</option>
                <option value="qr_only">qr_only — Chỉ hiển thị khung mã QR</option>
              </select>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isSaving || isLoading}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-orange-700 disabled:opacity-50 transition cursor-pointer"
            >
              <Save size={16} />
              <span>{isSaving ? "Đang lưu cấu hình..." : "Lưu cấu hình thanh toán"}</span>
            </button>
          </div>
        </form>

        {/* Khung Xem trước Live Preview */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2.5 border-b border-gray-100 pb-4">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <QrCode size={20} />
            </div>
            <div>
              <h3 className="font-bold text-gray-900">Xem trước VietQR mẫu (50.000đ)</h3>
              <p className="text-xs text-gray-500">
                Mở app ngân hàng quét thử để kiểm tra đúng Tên & Số tài khoản
              </p>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50/70 p-5">
            {!bankId || !accountNumber ? (
              <div className="text-center text-gray-400 text-xs py-10">
                <AlertTriangle className="mx-auto mb-2 size-8 text-amber-400" />
                Nhập Mã BIN & Số tài khoản để xem trước mã VietQR
              </div>
            ) : !previewImgError && previewUrl ? (
              <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Xem trước mã VietQR 50.000đ"
                  onError={() => setPreviewImgError(true)}
                  className="max-h-72 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center bg-white p-4 rounded-xl border border-gray-200 shadow-xs">
                <QRCodeSVG value={previewFallbackPayload} size={184} level="M" />
                <p className="mt-2 text-[11px] font-semibold text-amber-700">
                  QR dự phòng offline (không tải được ảnh từ img.vietqr.io)
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-800 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <CheckCircle2 size={14} className="text-emerald-600" />
              <span>Thông tin kiểm tra nhanh:</span>
            </div>
            <p>
              Ngân hàng: <strong>{bankName || "—"}</strong> ({bankId || "—"})
            </p>
            <p>
              Số TK: <strong className="font-mono">{accountNumber || "—"}</strong> • Chủ TK:{" "}
              <strong>{accountName ? normalizeAccountName(accountName) : "—"}</strong>
            </p>
            <p>
              Số tiền mẫu: <strong>50.000đ</strong> • Nội dung: <strong className="font-mono">TT TEST SMARTPOS</strong>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
