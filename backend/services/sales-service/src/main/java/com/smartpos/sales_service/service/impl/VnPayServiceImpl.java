package com.smartpos.sales_service.service.impl;

import com.smartpos.sales_service.config.VnPayProperties;
import com.smartpos.sales_service.dto.request.CreateVnPayUrlRequest;
import com.smartpos.sales_service.dto.response.OrderResponse;
import com.smartpos.sales_service.dto.response.VnPayCallbackResponse;
import com.smartpos.sales_service.dto.response.VnPayCreateResponse;
import com.smartpos.sales_service.entity.Order;
import com.smartpos.sales_service.entity.OrderStatus;
import com.smartpos.sales_service.entity.Payment;
import com.smartpos.sales_service.entity.PaymentMethod;
import com.smartpos.sales_service.entity.PaymentStatus;
import com.smartpos.sales_service.exception.BusinessException;
import com.smartpos.sales_service.repository.PaymentRepository;
import com.smartpos.sales_service.service.OrderService;
import com.smartpos.sales_service.service.VnPayService;
import com.smartpos.sales_service.util.VnPayCryptoUtil;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.net.URI;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class VnPayServiceImpl implements VnPayService {

    private static final ZoneId VNPAY_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter VNPAY_DATE_FORMAT = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");
    private static final BigDecimal VNPAY_MIN_AMOUNT = new BigDecimal("5000");

    private final VnPayProperties vnPayProperties;
    private final PaymentRepository paymentRepository;
    private final OrderService orderService;

    @Override
    @Transactional
    public VnPayCreateResponse createPaymentUrl(CreateVnPayUrlRequest request, HttpServletRequest httpRequest) {
        if (vnPayProperties.getTmnCode() == null || vnPayProperties.getTmnCode().isBlank()
                || vnPayProperties.getHashSecret() == null || vnPayProperties.getHashSecret().isBlank()) {
            throw new BusinessException("Cổng thanh toán VNPay chưa được cấu hình trên máy chủ.");
        }

        Order order = orderService.preparePendingOrderForPayment(
                request.getOrderId(),
                request.getTableId(),
                request.getTableNumber(),
                request.getStaffId(),
                request.getOrderType(),
                request.getNote(),
                request.getCustomerId(),
                request.getCustomerPhone(),
                request.getPromotionCode(),
                request.getPointsToRedeem(),
                request.getItems()
        );

        BigDecimal totalAmount = order.getTotalAmount();
        if (totalAmount == null || totalAmount.compareTo(VNPAY_MIN_AMOUNT) < 0) {
            throw new BusinessException("VNPay yêu cầu giá trị thanh toán tối thiểu 5.000đ (hiện tại: "
                    + (totalAmount != null ? totalAmount.stripTrailingZeros().toPlainString() : "0") + "đ).");
        }

        String vnpTxnRef = "VNP" + order.getId() + "T" + System.currentTimeMillis();

        Payment payment = Payment.builder()
                .order(order)
                .paymentMethod(PaymentMethod.VNPAY)
                .amount(totalAmount)
                .status(PaymentStatus.UNPAID)
                .transactionRef(vnpTxnRef)
                .note("Khởi tạo giao dịch VNPay")
                .build();
        paymentRepository.save(payment);

        ZonedDateTime nowVn = ZonedDateTime.now(VNPAY_ZONE);
        ZonedDateTime expireVn = nowVn.plusMinutes(Math.max(5, vnPayProperties.getExpireMinutes()));

        Map<String, String> vnpParams = new HashMap<>();
        vnpParams.put("vnp_Version", vnPayProperties.getVersion());
        vnpParams.put("vnp_Command", vnPayProperties.getCommand());
        vnpParams.put("vnp_TmnCode", vnPayProperties.getTmnCode().trim());
        vnpParams.put("vnp_Amount", totalAmount.multiply(BigDecimal.valueOf(100)).toBigInteger().toString());
        vnpParams.put("vnp_CurrCode", "VND");
        if (request.getBankCode() != null && !request.getBankCode().isBlank()) {
            vnpParams.put("vnp_BankCode", request.getBankCode().trim());
        }
        vnpParams.put("vnp_TxnRef", vnpTxnRef);
        vnpParams.put("vnp_OrderInfo", "Thanh toan don hang " + order.getOrderCode());
        vnpParams.put("vnp_OrderType", vnPayProperties.getOrderType());
        vnpParams.put("vnp_Locale", "vn");
        vnpParams.put("vnp_ReturnUrl", resolveSafeReturnUrl(request.getReturnUrl(), httpRequest));
        vnpParams.put("vnp_IpAddr", extractClientIp(httpRequest));
        vnpParams.put("vnp_CreateDate", nowVn.format(VNPAY_DATE_FORMAT));
        vnpParams.put("vnp_ExpireDate", expireVn.format(VNPAY_DATE_FORMAT));

        String paymentUrl = VnPayCryptoUtil.buildSignedQueryUrl(
                vnPayProperties.getPayUrl(),
                vnpParams,
                vnPayProperties.getHashSecret()
        );

        return VnPayCreateResponse.builder()
                .paymentUrl(paymentUrl)
                .txnRef(vnpTxnRef)
                .orderId(order.getId())
                .orderCode(order.getOrderCode())
                .amount(totalAmount)
                .build();
    }

    @Override
    @Transactional
    public Map<String, String> processIpnCallback(Map<String, String> params) {
        if (!VnPayCryptoUtil.verifySignature(params, vnPayProperties.getHashSecret())) {
            log.warn("[VNPay IPN] Chữ ký không hợp lệ: txnRef={}", params != null ? params.get("vnp_TxnRef") : null);
            return ipnResponse("97", "Invalid Signature");
        }

        String txnRef = params.get("vnp_TxnRef");
        Payment payment = paymentRepository.findByTransactionRef(txnRef).orElse(null);
        if (payment == null) {
            log.warn("[VNPay IPN] Không tìm thấy giao dịch txnRef={}", txnRef);
            return ipnResponse("01", "Order not found");
        }

        if (!isAmountMatched(params.get("vnp_Amount"), payment.getAmount())) {
            log.warn("[VNPay IPN] Sai lệch số tiền cho txnRef={}", txnRef);
            return ipnResponse("04", "Invalid Amount");
        }

        Order order = payment.getOrder();
        if (payment.getStatus() == PaymentStatus.PAID || order.getStatus() == OrderStatus.COMPLETED) {
            return ipnResponse("02", "Order already confirmed");
        }

        if (order.getStatus() == OrderStatus.CANCELLED) {
            return ipnResponse("02", "Order already cancelled");
        }

        String responseCode = params.get("vnp_ResponseCode");
        String txStatus = params.get("vnp_TransactionStatus");
        if ("00".equals(responseCode) && "00".equals(txStatus)) {
            finalizePaidOrder(order, payment, params, "VNPAY_IPN");
        } else {
            payment.setNote("VNPay thất bại/hủy - ResponseCode: " + responseCode
                    + (txStatus != null ? ", TxStatus: " + txStatus : ""));
            paymentRepository.save(payment);
            log.info("[VNPay IPN] Ghi nhận giao dịch không thành công txnRef={}, code={}", txnRef, responseCode);
        }

        return ipnResponse("00", "Confirm Success");
    }

    @Override
    @Transactional
    public VnPayCallbackResponse verifyReturnCallback(Map<String, String> params) {
        String txnRef = params != null ? params.get("vnp_TxnRef") : null;
        String responseCode = params != null ? params.get("vnp_ResponseCode") : null;
        String bankCode = params != null ? params.get("vnp_BankCode") : null;
        String transactionNo = params != null ? params.get("vnp_TransactionNo") : null;

        if (!VnPayCryptoUtil.verifySignature(params, vnPayProperties.getHashSecret())) {
            return VnPayCallbackResponse.builder()
                    .success(false)
                    .responseCode("97")
                    .message("Chữ ký xác thực từ VNPay không hợp lệ.")
                    .txnRef(txnRef)
                    .bankCode(bankCode)
                    .transactionNo(transactionNo)
                    .build();
        }

        Payment payment = paymentRepository.findByTransactionRef(txnRef).orElse(null);
        if (payment == null) {
            return VnPayCallbackResponse.builder()
                    .success(false)
                    .responseCode("01")
                    .message("Không tìm thấy giao dịch tương ứng trong hệ thống.")
                    .txnRef(txnRef)
                    .bankCode(bankCode)
                    .transactionNo(transactionNo)
                    .build();
        }

        if (!isAmountMatched(params.get("vnp_Amount"), payment.getAmount())) {
            return VnPayCallbackResponse.builder()
                    .success(false)
                    .responseCode("04")
                    .message("Số tiền thanh toán từ VNPay không khớp với giá trị đơn hàng.")
                    .txnRef(txnRef)
                    .bankCode(bankCode)
                    .transactionNo(transactionNo)
                    .build();
        }

        Order order = payment.getOrder();
        String txStatus = params.get("vnp_TransactionStatus");
        boolean isVnPaySuccess = "00".equals(responseCode) && (txStatus == null || "00".equals(txStatus));

        OrderResponse orderResponse;
        if (isVnPaySuccess) {
            if (payment.getStatus() == PaymentStatus.UNPAID
                    && order.getStatus() != OrderStatus.COMPLETED
                    && order.getStatus() != OrderStatus.CANCELLED) {
                orderResponse = finalizePaidOrder(order, payment, params, "VNPAY_RETURN");
            } else {
                orderResponse = orderService.mapOrderToResponse(order);
            }

            return VnPayCallbackResponse.builder()
                    .success(true)
                    .responseCode("00")
                    .message("Thanh toán VNPay thành công!")
                    .txnRef(txnRef)
                    .bankCode(bankCode)
                    .transactionNo(transactionNo)
                    .order(orderResponse)
                    .build();
        }

        if (payment.getStatus() == PaymentStatus.UNPAID) {
            payment.setNote("VNPay thất bại/hủy - Code: " + responseCode);
            paymentRepository.save(payment);
        }
        orderResponse = orderService.mapOrderToResponse(order);

        return VnPayCallbackResponse.builder()
                .success(false)
                .responseCode(responseCode != null ? responseCode : "99")
                .message(mapVnPayErrorMessage(responseCode))
                .txnRef(txnRef)
                .bankCode(bankCode)
                .transactionNo(transactionNo)
                .order(orderResponse)
                .build();
    }

    private OrderResponse finalizePaidOrder(Order order, Payment payment, Map<String, String> params, String source) {
        String bankCode = params.get("vnp_BankCode");
        String transactionNo = params.get("vnp_TransactionNo");

        payment.setStatus(PaymentStatus.PAID);
        payment.setPaidAt(LocalDateTime.now());
        payment.setVerifiedBy(source);
        payment.setNote("VNPay thành công"
                + (bankCode != null && !bankCode.isBlank() ? " • NH: " + bankCode : "")
                + (transactionNo != null && !transactionNo.isBlank() ? " • Mã GD: " + transactionNo : ""));
        Payment savedPayment = paymentRepository.save(payment);

        log.info("[VNPay {}] Hoàn tất đơn hàng {} (txnRef={})", source, order.getOrderCode(), payment.getTransactionRef());
        return orderService.completeExternalPaidOrder(order, PaymentMethod.VNPAY, savedPayment != null ? savedPayment : payment);
    }

    private boolean isAmountMatched(String vnpAmountStr, BigDecimal expectedAmount) {
        if (vnpAmountStr == null || expectedAmount == null) {
            return false;
        }
        try {
            long received = Long.parseLong(vnpAmountStr.trim());
            long expected = expectedAmount.multiply(BigDecimal.valueOf(100)).longValue();
            return received == expected;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private String resolveSafeReturnUrl(String requestedReturnUrl, HttpServletRequest httpRequest) {
        String fallback = vnPayProperties.getReturnUrl();
        if (requestedReturnUrl == null || requestedReturnUrl.isBlank()) {
            return fallback;
        }
        String trimmed = requestedReturnUrl.trim();
        if (trimmed.startsWith("/")) {
            String baseOrigin = extractOriginFromUrl(fallback);
            if (baseOrigin != null) {
                return baseOrigin + trimmed;
            }
            return trimmed;
        }
        try {
            URI candidate = URI.create(trimmed);
            if (!"http".equalsIgnoreCase(candidate.getScheme()) && !"https".equalsIgnoreCase(candidate.getScheme())) {
                return fallback;
            }
            String candidateHost = candidate.getHost();
            if (candidateHost == null) {
                return fallback;
            }
            URI configuredUri = URI.create(fallback);
            boolean matchesConfigured = configuredUri.getHost() != null
                    && candidateHost.equalsIgnoreCase(configuredUri.getHost());
            boolean matchesRequest = httpRequest != null && httpRequest.getServerName() != null
                    && candidateHost.equalsIgnoreCase(httpRequest.getServerName());
            boolean isLocal = "localhost".equalsIgnoreCase(candidateHost) || "127.0.0.1".equals(candidateHost);

            if (matchesConfigured || matchesRequest || isLocal) {
                return trimmed;
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private String extractOriginFromUrl(String url) {
        try {
            URI uri = URI.create(url);
            if (uri.getScheme() != null && uri.getHost() != null) {
                int port = uri.getPort();
                return uri.getScheme() + "://" + uri.getHost() + (port > 0 ? ":" + port : "");
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private String extractClientIp(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            String first = xff.split(",")[0].trim();
            if (!first.isEmpty()) {
                return normalizeIp(first);
            }
        }
        String xRealIp = request.getHeader("X-Real-IP");
        if (xRealIp != null && !xRealIp.isBlank()) {
            return normalizeIp(xRealIp.trim());
        }
        return normalizeIp(request.getRemoteAddr());
    }

    private String normalizeIp(String ip) {
        if (ip == null || ip.isBlank() || "0:0:0:0:0:0:0:1".equals(ip) || "::1".equals(ip)) {
            return "127.0.0.1";
        }
        return ip;
    }

    private Map<String, String> ipnResponse(String rspCode, String message) {
        Map<String, String> res = new LinkedHashMap<>();
        res.put("RspCode", rspCode);
        res.put("Message", message);
        return res;
    }

    private String mapVnPayErrorMessage(String code) {
        if (code == null) {
            return "Thanh toán VNPay thất bại hoặc không xác định.";
        }
        return switch (code) {
            case "07" -> "Trừ tiền thành công nhưng giao dịch bị nghi ngờ gian lận.";
            case "09" -> "Thẻ/Tài khoản chưa đăng ký dịch vụ InternetBanking tại ngân hàng.";
            case "10" -> "Khách hàng xác thực thông tin thẻ/tài khoản sai quá 3 lần.";
            case "11" -> "Đã hết hạn chờ thanh toán (timeout). Vui lòng tạo giao dịch mới.";
            case "12" -> "Thẻ/Tài khoản ngân hàng hiện đang bị khóa.";
            case "13" -> "Nhập sai mật khẩu xác thực giao dịch (OTP).";
            case "15" -> "Giao dịch đã quá thời gian chờ xử lý tại VNPay.";
            case "24" -> "Khách hàng đã hủy giao dịch thanh toán.";
            case "51" -> "Tài khoản không đủ số dư để thực hiện giao dịch.";
            case "65" -> "Tài khoản đã vượt quá hạn mức giao dịch trong ngày.";
            case "75" -> "Ngân hàng thanh toán đang bảo trì.";
            case "79" -> "Nhập sai mật khẩu thanh toán quá số lần quy định.";
            default -> "Thanh toán VNPay không thành công (Mã lỗi: " + code + ").";
        };
    }
}
