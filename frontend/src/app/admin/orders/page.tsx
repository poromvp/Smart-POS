"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  Download,
  Receipt,
  Printer,
  DollarSign,
  CheckCircle2,
  Clock,
  Ban,
  User,
  Filter,
  RefreshCw,
} from "lucide-react";
import StatCard from "@/components/ui/StatCard";
import StatusBadge, { type StatusVariant } from "@/components/ui/StatusBadge";
import OrderDetailModal, { formatCurrency } from "@/components/pos/OrderDetailModal";
import { useToast } from "@/components/ui/ToastProvider";
import { fetchPagedOrders } from "@/lib/api";
import type { OrderResponse, OrderStatus, PaymentMethod } from "@/lib/types/sales";

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Bộ lọc
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [periodFilter, setPeriodFilter] = useState<string>("all");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");

  // Phân trang
  const [page, setPage] = useState(0);
  const [pageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [totalElements, setTotalElements] = useState(0);

  // Modal chi tiết
  const [selectedOrder, setSelectedOrder] = useState<OrderResponse | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const toast = useToast();

  const buildDateRange = React.useCallback((period: string) => {
    const now = new Date();
    let startDate: string | undefined;
    let endDate: string | undefined;

    if (period === "today") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    } else if (period === "yesterday") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
      endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    } else if (period === "week") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).toISOString();
    } else if (period === "month") {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    }
    return { startDate, endDate };
  }, []);

  const loadData = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const { startDate, endDate } = buildDateRange(periodFilter);
      const paged = await fetchPagedOrders({
        status: statusFilter !== "ALL" ? statusFilter : undefined,
        search: searchQuery.trim() || undefined,
        startDate,
        endDate,
        page,
        size: pageSize,
      });

      if (paged && paged.content) {
        setOrders(paged.content);
        setTotalPages(paged.totalPages);
        setTotalElements(paged.totalElements);
      }
    } catch (err) {
      console.error("Lỗi khi tải danh sách đơn hàng:", err);
      toast.error(
        "Lỗi tải dữ liệu",
        err instanceof Error ? err.message : "Không thể tải danh sách hóa đơn"
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [buildDateRange, periodFilter, statusFilter, searchQuery, page, pageSize, toast]);

  useEffect(() => {
    let ignore = false;
    const { startDate, endDate } = buildDateRange(periodFilter);

    fetchPagedOrders({
      status: statusFilter !== "ALL" ? statusFilter : undefined,
      search: searchQuery.trim() || undefined,
      startDate,
      endDate,
      page,
      size: pageSize,
    })
      .then((paged) => {
        if (!ignore && paged && paged.content) {
          setOrders(paged.content);
          setTotalPages(paged.totalPages);
          setTotalElements(paged.totalElements);
        }
      })
      .catch((err) => {
        if (!ignore) {
          console.error("Lỗi khi tải danh sách đơn hàng:", err);
          toast.error(
            "Lỗi tải dữ liệu",
            err instanceof Error ? err.message : "Không thể tải danh sách hóa đơn"
          );
        }
      })
      .finally(() => {
        if (!ignore) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [buildDateRange, periodFilter, statusFilter, searchQuery, page, pageSize, toast]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadData();
    toast.info("Đã đồng bộ", "Dữ liệu hóa đơn đã được cập nhật mới nhất");
  };

  // Chỉ lọc client-side theo phương thức thanh toán (backend đã lọc theo thời gian, trạng thái và từ khóa)
  const filteredOrders = useMemo(() => {
    if (paymentFilter === "ALL") return orders;
    return orders.filter((order) => order.paymentMethod === paymentFilter);
  }, [orders, paymentFilter]);

  // Thống kê nhanh
  const kpiStats = useMemo(() => {
    const completed = filteredOrders.filter((o) => o.status === "COMPLETED");
    const paidCompleted = completed.filter((o) => o.paymentStatus !== "REFUNDED");
    const cancelled = filteredOrders.filter((o) => o.status === "CANCELLED");
    const serving = filteredOrders.filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED");

    const totalRevenue = paidCompleted.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const avgOrderValue = paidCompleted.length > 0 ? Math.round(totalRevenue / paidCompleted.length) : 0;

    return {
      revenue: totalRevenue,
      completedCount: paidCompleted.length,
      servingCount: serving.length,
      cancelledCount: cancelled.length,
      avgOrderValue,
    };
  }, [filteredOrders]);

  // Xuất file CSV / Excel
  const handleExportCsv = () => {
    if (filteredOrders.length === 0) {
      toast.warning("Không có dữ liệu", "Không có hóa đơn nào phù hợp với bộ lọc để xuất.");
      return;
    }

    const headers = [
      "Mã đơn hàng",
      "Số bàn",
      "Loại đơn",
      "Thời gian tạo",
      "Khách hàng",
      "SĐT",
      "Phương thức TT",
      "Tạm tính (VNĐ)",
      "Giảm voucher (VNĐ)",
      "Giảm điểm (VNĐ)",
      "Tổng thanh toán (VNĐ)",
      "Trạng thái đơn",
      "Trạng thái thanh toán",
    ];

    const rows = filteredOrders.map((o) => [
      `"${o.orderCode}"`,
      `"${o.tableNumber || "Mang về"}"`,
      `"${o.orderType === "TAKE_AWAY" ? "Mang về" : "Tại bàn"}"`,
      `"${new Date(o.createdAt).toLocaleString("vi-VN")}"`,
      `"${o.customerName || "Khách vãng lai"}"`,
      `"${o.customerPhone || ""}"`,
      `"${o.paymentMethod || "Chưa chọn"}"`,
      o.subtotal || o.totalAmount,
      o.discountAmount || 0,
      o.pointsDiscountAmount || 0,
      o.totalAmount,
      `"${o.status}"`,
      `"${o.paymentStatus}"`,
    ]);

    const csvContent =
      "\uFEFF" + [headers.join(","), ...rows.map((e) => e.join(","))].join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const fileName = `Bao_Cao_Hoa_Don_SmartPOS_${new Date().toISOString().slice(0, 10)}.csv`;

    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success("Xuất báo cáo thành công", `Đã tải về tệp ${fileName}`);
  };

  const getOrderStatusVariant = (status: OrderStatus): StatusVariant => {
    switch (status) {
      case "COMPLETED":
        return "success";
      case "READY":
        return "serving";
      case "PREPARING":
      case "CONFIRMED":
      case "PENDING":
        return "pending";
      case "CANCELLED":
        return "danger";
      default:
        return "neutral";
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Tiêu đề & Nút xuất báo cáo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-gray-900 tracking-tight">
            Lịch sử hóa đơn bán hàng
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Tra cứu toàn bộ lịch sử giao dịch, chi tiết từng món và trạng thái thanh toán.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 text-sm font-semibold px-3.5 py-2.5 rounded-xl shadow-2xs transition cursor-pointer"
          >
            <RefreshCw size={15} className={isRefreshing ? "animate-spin text-orange-600" : ""} />
            <span>Đồng bộ</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-xs transition cursor-pointer"
          >
            <Download size={16} />
            <span>Xuất file Excel / CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Thống kê nhanh */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Doanh thu thực thu"
          value={formatCurrency(kpiStats.revenue)}
          icon={DollarSign}
        />
        <StatCard
          label="Đơn hoàn tất"
          value={`${kpiStats.completedCount} đơn`}
          icon={CheckCircle2}
        />
        <StatCard
          label="Đang phục vụ"
          value={`${kpiStats.servingCount} đơn`}
          icon={Clock}
        />
        <StatCard
          label="Đơn đã hủy"
          value={`${kpiStats.cancelledCount} đơn`}
          icon={Ban}
          isWarning={kpiStats.cancelledCount > 0}
        />
      </div>

      {/* Thanh Tìm kiếm & Bộ lọc */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Ô tìm kiếm */}
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Mã đơn, bàn, SĐT, tên..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              className="w-full pl-10 pr-4 py-2.5 bg-gray-50/70 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 focus:bg-white outline-none transition"
            />
          </div>

          {/* Lọc thời gian */}
          <select
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              setPage(0);
            }}
            className="bg-white border border-gray-300 text-gray-800 text-sm font-medium rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
          >
            <option value="all">Thời gian: Tất cả</option>
            <option value="today">Hôm nay</option>
            <option value="yesterday">Hôm qua</option>
            <option value="week">7 ngày qua</option>
            <option value="month">Tháng này</option>
          </select>

          {/* Lọc trạng thái đơn */}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(0);
            }}
            className="bg-white border border-gray-300 text-gray-800 text-sm font-medium rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
          >
            <option value="ALL">Trạng thái: Tất cả</option>
            <option value="COMPLETED">Đã hoàn tất (Thanh toán)</option>
            <option value="PENDING">Chờ xác nhận (PENDING)</option>
            <option value="PREPARING">Bếp đang nấu (PREPARING)</option>
            <option value="READY">Món đã sẵn sàng (READY)</option>
            <option value="CANCELLED">Đã hủy đơn (CANCELLED)</option>
          </select>

          {/* Lọc phương thức thanh toán */}
          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value);
              setPage(0);
            }}
            className="bg-white border border-gray-300 text-gray-800 text-sm font-medium rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
          >
            <option value="ALL">Phương thức: Tất cả</option>
            <option value="CASH">Tiền mặt</option>
            <option value="VIETQR">VietQR / Chuyển khoản</option>
            <option value="VNPAY">VNPay Online</option>
            <option value="CREDIT_CARD">Thẻ (POS)</option>
          </select>
        </div>

        <div className="flex items-center justify-between text-xs text-gray-500 pt-1">
          <span>
            {paymentFilter === "ALL" ? (
              <>
                Tìm thấy <strong>{totalElements}</strong> hóa đơn phù hợp (đang hiển thị{" "}
                <strong>{filteredOrders.length}</strong> trên trang)
              </>
            ) : (
              <>
                Hiển thị <strong>{filteredOrders.length}</strong> hóa đơn phù hợp trên trang hiện tại (tổng{" "}
                <strong>{totalElements}</strong> hóa đơn theo bộ lọc máy chủ)
              </>
            )}
          </span>
          {(searchQuery || statusFilter !== "ALL" || periodFilter !== "all" || paymentFilter !== "ALL") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
                setPeriodFilter("all");
                setPaymentFilter("ALL");
                setPage(0);
              }}
              className="text-orange-600 font-semibold hover:underline cursor-pointer"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Bảng Danh sách Hóa đơn */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-gray-100/80 border-b border-gray-200 text-xs font-bold text-gray-600 uppercase">
                <th className="py-3.5 px-6">Mã hóa đơn</th>
                <th className="py-3.5 px-6">Bàn</th>
                <th className="py-3.5 px-6">Thời gian</th>
                <th className="py-3.5 px-6">Khách hàng</th>
                <th className="py-3.5 px-6">Phương thức</th>
                <th className="py-3.5 px-6">Trạng thái</th>
                <th className="py-3.5 px-6 text-right">Tổng tiền</th>
                <th className="py-3.5 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-gray-700">
              {filteredOrders.map((order) => (
                <tr key={order.id} className="hover:bg-orange-50/30 transition-colors">
                  <td className="py-4 px-6 font-bold text-gray-900">
                    #{order.orderCode}
                    {order.paymentStatus === "REFUNDED" && (
                      <span className="ml-1.5 inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        Đã hoàn tiền
                      </span>
                    )}
                  </td>
                  <td className="py-4 px-6 font-semibold text-gray-800">
                    {order.tableNumber ? `Bàn ${order.tableNumber}` : "Mang về"}
                  </td>
                  <td className="py-4 px-6 text-gray-500 text-xs">
                    {new Date(order.paidAt || order.createdAt).toLocaleString("vi-VN")}
                  </td>
                  <td className="py-4 px-6">
                    {order.customerPhone ? (
                      <span className="flex items-center gap-1.5 text-gray-800 font-medium">
                        <User size={13} className="text-orange-600 shrink-0" />
                        <span>{order.customerName ? `${order.customerName} - ` : ""}{order.customerPhone}</span>
                      </span>
                    ) : (
                      <span className="text-gray-400 text-xs">Khách vãng lai</span>
                    )}
                  </td>
                  <td className="py-4 px-6">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        order.paymentMethod === "VIETQR"
                          ? "bg-blue-100 text-blue-700"
                          : order.paymentMethod === "VNPAY"
                          ? "bg-sky-100 text-sky-700"
                          : order.paymentMethod === "CREDIT_CARD"
                          ? "bg-indigo-100 text-indigo-700"
                          : order.paymentMethod === "CASH"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {order.paymentMethod === "VIETQR"
                        ? "VietQR"
                        : order.paymentMethod === "VNPAY"
                        ? "VNPay"
                        : order.paymentMethod === "CREDIT_CARD"
                        ? "Thẻ POS"
                        : order.paymentMethod === "CASH"
                        ? "Tiền mặt"
                        : "Chưa TT"}
                    </span>
                  </td>
                  <td className="py-4 px-6">
                    <StatusBadge
                      label={
                        order.status === "COMPLETED"
                          ? "Đã hoàn tất"
                          : order.status === "CANCELLED"
                          ? "Đã hủy"
                          : order.status === "READY"
                          ? "Đã nấu xong"
                          : "Đang phục vụ"
                      }
                      variant={getOrderStatusVariant(order.status)}
                    />
                  </td>
                  <td className="py-4 px-6 text-right font-extrabold text-orange-600 tabular-nums">
                    {formatCurrency(order.totalAmount)}
                  </td>
                  <td className="py-4 px-6 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrder(order);
                        setIsModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-orange-400 hover:text-orange-600 transition shadow-2xs cursor-pointer"
                    >
                      <Printer size={13} />
                      <span>Xem & In</span>
                    </button>
                  </td>
                </tr>
              ))}

              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-gray-400">
                    <Receipt size={36} className="mx-auto text-gray-300 mb-2" />
                    <p className="font-semibold text-gray-600">Không tìm thấy hóa đơn nào</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Thử điều chỉnh lại bộ lọc hoặc khoảng thời gian tra cứu.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Thanh điều hướng Phân trang (Pagination Bar) */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/50 px-6 py-4">
          <div className="text-xs font-medium text-gray-500">
            Hiển thị trang <span className="font-bold text-gray-800">{page + 1}</span> / <span className="font-bold text-gray-800">{totalPages || 1}</span> (Tổng số {totalElements} đơn hàng)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 0 || isLoading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={page >= totalPages - 1 || isLoading}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Trang sau
            </button>
          </div>
        </div>
      </div>

      {/* Modal Chi tiết hóa đơn & In lại */}
      <OrderDetailModal
        order={selectedOrder}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedOrder(null);
        }}
        onOrderUpdated={(updated) => {
          setSelectedOrder(updated);
          void loadData();
        }}
      />
    </div>
  );
}
