"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle, Loader2, ArrowLeft, ReceiptText, CreditCard } from "lucide-react";
import { verifyVnPayReturn } from "@/lib/api";
import type { VnPayCallbackResponse } from "@/lib/types/sales";

const formatCurrency = (amount?: number | null) =>
  amount !== undefined && amount !== null ? `${amount.toLocaleString("vi-VN")}đ` : "0đ";

function formatVnPayErrorDetail(code?: string | null, fallback?: string): string {
  if (fallback) return fallback;
  switch (code) {
    case "24":
      return "Giao dịch đã bị hủy theo yêu cầu của khách hàng.";
    case "51":
      return "Tài khoản không đủ số dư để thực hiện giao dịch.";
    case "11":
      return "Đã hết hạn chờ thanh toán VNPay. Vui lòng tạo lại giao dịch.";
    default:
      return "Thanh toán chưa hoàn tất hoặc có lỗi từ cổng VNPay.";
  }
}

function VnPayReturnContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawQuery = searchParams.toString();

  const hasValidParams = Boolean(rawQuery && searchParams.get("vnp_TxnRef"));
  const [status, setStatus] = useState<"loading" | "success" | "failed">("loading");
  const [result, setResult] = useState<VnPayCallbackResponse | null>(null);
  const [errorText, setErrorText] = useState<string>("");

  useEffect(() => {
    if (!hasValidParams) {
      return;
    }

    let active = true;
    verifyVnPayReturn(rawQuery)
      .then((res) => {
        if (!active) return;
        setResult(res);
        setStatus(res.success ? "success" : "failed");
      })
      .catch((err) => {
        if (!active) return;
        setStatus("failed");
        setErrorText(
          err instanceof Error ? err.message : "Không thể xác thực giao dịch VNPay với máy chủ."
        );
      });

    return () => {
      active = false;
    };
  }, [hasValidParams, rawQuery]);

  const effectiveStatus = hasValidParams ? status : "failed";
  const effectiveErrorText = hasValidParams
    ? errorText
    : "Thiếu tham số giao dịch VNPay trên đường dẫn trả về.";

  const tableNumber = result?.order?.tableNumber;
  const menuTarget = tableNumber ? `/menu?table=${encodeURIComponent(tableNumber)}` : "/menu";

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fffaf5] px-4 py-10 text-slate-900">
      <section className="w-full max-w-lg rounded-3xl border border-orange-100 bg-white p-7 shadow-xl shadow-orange-100/60">
        {effectiveStatus === "loading" && (
          <div className="py-10 text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
              <Loader2 size={32} className="animate-spin" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Đang xác thực kết quả thanh toán VNPay...
            </h1>
            <p className="text-sm text-slate-500">
              Vui lòng giữ nguyên trang trong giây lát để hệ thống đối soát chữ ký giao dịch.
            </p>
          </div>
        )}

        {effectiveStatus === "success" && (
          <div className="text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 size={38} />
            </div>

            <div>
              <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                VNPay • Giao dịch thành công
              </span>
              <h1 className="mt-3 text-2xl font-extrabold text-slate-900">
                Thanh toán hoàn tất!
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Đơn hàng của bạn đã được xác nhận thanh toán tự động và đồng bộ về quầy bếp / thu ngân.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-sm space-y-2.5">
              {result?.order?.orderCode && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Mã đơn hàng</span>
                  <span className="font-bold text-slate-900">#{result.order.orderCode}</span>
                </div>
              )}
              {tableNumber && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Bàn phục vụ</span>
                  <span className="font-semibold text-slate-800">Bàn {tableNumber}</span>
                </div>
              )}
              {result?.order?.totalAmount != null && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Số tiền đã thanh toán</span>
                  <span className="text-lg font-extrabold text-emerald-700 tabular-nums">
                    {formatCurrency(result.order.totalAmount)}
                  </span>
                </div>
              )}
              {result?.bankCode && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Ngân hàng</span>
                  <span className="font-semibold text-slate-800">{result.bankCode}</span>
                </div>
              )}
              {result?.transactionNo && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Mã giao dịch VNPay</span>
                  <span className="font-mono text-xs font-bold text-slate-800">{result.transactionNo}</span>
                </div>
              )}
              {result?.txnRef && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Mã tham chiếu</span>
                  <span className="font-mono text-xs text-slate-600">{result.txnRef}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => router.push(menuTarget)}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#b42318] px-4 font-bold text-white shadow-md hover:bg-[#8f1d15] transition cursor-pointer"
              >
                <ArrowLeft size={16} />
                Về thực đơn
              </button>
              <button
                type="button"
                onClick={() => router.push("/pos")}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <ReceiptText size={16} />
                Quầy thu ngân
              </button>
            </div>
          </div>
        )}

        {effectiveStatus === "failed" && (
          <div className="text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <XCircle size={38} />
            </div>

            <div>
              <span className="inline-block rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-700">
                Mã phản hồi: {result?.responseCode || "ERROR"}
              </span>
              <h1 className="mt-3 text-2xl font-extrabold text-slate-900">
                Thanh toán chưa thành công
              </h1>
              <p className="mt-2 text-sm text-rose-700 font-medium">
                {formatVnPayErrorDetail(result?.responseCode, result?.message || effectiveErrorText)}
              </p>
            </div>

            {result?.order?.orderCode && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 text-left">
                Đơn hàng <strong>#{result.order.orderCode}</strong> vẫn đang được giữ ở trạng thái chờ thanh toán. Bạn có thể chọn thanh toán lại hoặc thanh toán trực tiếp tại quầy.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => router.push(menuTarget)}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#b42318] px-4 font-bold text-white shadow-md hover:bg-[#8f1d15] transition cursor-pointer"
              >
                <CreditCard size={16} />
                Quay lại thực đơn
              </button>
              <button
                type="button"
                onClick={() => router.push("/pos")}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <ArrowLeft size={16} />
                Về trang POS
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export default function VnPayReturnPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#fffaf5] text-slate-600">
          Đang tải kết quả giao dịch VNPay...
        </main>
      }
    >
      <VnPayReturnContent />
    </Suspense>
  );
}
