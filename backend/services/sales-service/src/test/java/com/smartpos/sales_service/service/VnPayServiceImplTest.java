package com.smartpos.sales_service.service;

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
import com.smartpos.sales_service.service.impl.VnPayServiceImpl;
import com.smartpos.sales_service.util.VnPayCryptoUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;

import java.math.BigDecimal;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class VnPayServiceImplTest {

    private static final String TEST_SECRET = "VNPAYTESTSECRETKEY0123456789ABCDEF";
    private static final String TEST_TMN = "TESTTMN1";

    @Mock
    private PaymentRepository paymentRepository;

    @Mock
    private OrderService orderService;

    private VnPayProperties vnPayProperties;
    private VnPayServiceImpl vnPayService;

    @BeforeEach
    void setUp() {
        vnPayProperties = new VnPayProperties();
        vnPayProperties.setTmnCode(TEST_TMN);
        vnPayProperties.setHashSecret(TEST_SECRET);
        vnPayProperties.setPayUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html");
        vnPayProperties.setReturnUrl("http://localhost:3000/payment/vnpay-return");
        vnPayProperties.setVersion("2.1.0");
        vnPayProperties.setCommand("pay");
        vnPayProperties.setOrderType("other");
        vnPayProperties.setExpireMinutes(15);

        vnPayService = new VnPayServiceImpl(vnPayProperties, paymentRepository, orderService);
    }

    @Test
    @DisplayName("createPaymentUrl tạo URL hợp lệ nhân 100 số tiền, lưu Payment UNPAID và ký HMAC-SHA512")
    void createPaymentUrl_Success() {
        Order order = Order.builder()
                .id(15L)
                .orderCode("ORD-20261127-015")
                .status(OrderStatus.PENDING)
                .totalAmount(new BigDecimal("125000"))
                .build();

        when(orderService.preparePendingOrderForPayment(
                eq(15L), any(), any(), any(), any(), any(), any(), any(), any(), any(), any()
        )).thenReturn(order);
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        CreateVnPayUrlRequest request = CreateVnPayUrlRequest.builder()
                .orderId(15L)
                .returnUrl("http://localhost:3000/payment/vnpay-return")
                .build();

        MockHttpServletRequest httpRequest = new MockHttpServletRequest();
        httpRequest.setServerName("localhost");
        httpRequest.setRemoteAddr("127.0.0.1");

        VnPayCreateResponse response = vnPayService.createPaymentUrl(request, httpRequest);

        assertThat(response.getOrderId()).isEqualTo(15L);
        assertThat(response.getOrderCode()).isEqualTo("ORD-20261127-015");
        assertThat(response.getAmount()).isEqualByComparingTo("125000");
        assertThat(response.getTxnRef()).startsWith("VNP15T");
        assertThat(response.getPaymentUrl()).startsWith("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?");

        Map<String, String> query = parseQuery(response.getPaymentUrl());
        assertThat(query.get("vnp_Amount")).isEqualTo("12500000");
        assertThat(query.get("vnp_TmnCode")).isEqualTo(TEST_TMN);
        assertThat(query.get("vnp_TxnRef")).isEqualTo(response.getTxnRef());
        assertThat(query.get("vnp_ReturnUrl")).isEqualTo("http://localhost:3000/payment/vnpay-return");
        assertThat(query.get("vnp_CreateDate")).hasSize(14);
        assertThat(query.get("vnp_ExpireDate")).hasSize(14);
        assertThat(VnPayCryptoUtil.verifySignature(query, TEST_SECRET)).isTrue();

        ArgumentCaptor<Payment> paymentCaptor = ArgumentCaptor.forClass(Payment.class);
        verify(paymentRepository).save(paymentCaptor.capture());
        Payment saved = paymentCaptor.getValue();
        assertThat(saved.getPaymentMethod()).isEqualTo(PaymentMethod.VNPAY);
        assertThat(saved.getStatus()).isEqualTo(PaymentStatus.UNPAID);
        assertThat(saved.getTransactionRef()).isEqualTo(response.getTxnRef());
    }

    @Test
    @DisplayName("createPaymentUrl chặn giao dịch dưới 5.000đ theo quy định VNPay")
    void createPaymentUrl_ThrowsWhenAmountBelowMinimum() {
        Order order = Order.builder()
                .id(16L)
                .orderCode("ORD-SMALL")
                .status(OrderStatus.PENDING)
                .totalAmount(new BigDecimal("4500"))
                .build();
        when(orderService.preparePendingOrderForPayment(any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(order);

        CreateVnPayUrlRequest request = CreateVnPayUrlRequest.builder().orderId(16L).build();
        assertThatThrownBy(() -> vnPayService.createPaymentUrl(request, new MockHttpServletRequest()))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("5.000");

        verify(paymentRepository, never()).save(any());
    }

    @Test
    @DisplayName("createPaymentUrl từ chối returnUrl tên miền lạ để chống Open Redirect")
    void createPaymentUrl_SanitizesUntrustedReturnUrl() {
        Order order = Order.builder()
                .id(17L)
                .orderCode("ORD-SAFE")
                .status(OrderStatus.PENDING)
                .totalAmount(new BigDecimal("50000"))
                .build();
        when(orderService.preparePendingOrderForPayment(any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(order);
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        CreateVnPayUrlRequest request = CreateVnPayUrlRequest.builder()
                .orderId(17L)
                .returnUrl("https://evil-phishing.example.com/steal")
                .build();

        VnPayCreateResponse response = vnPayService.createPaymentUrl(request, new MockHttpServletRequest());
        Map<String, String> query = parseQuery(response.getPaymentUrl());
        assertThat(query.get("vnp_ReturnUrl")).isEqualTo("http://localhost:3000/payment/vnpay-return");
    }

    @Test
    @DisplayName("processIpnCallback trả mã 97 khi chữ ký không hợp lệ")
    void processIpnCallback_InvalidSignature_Returns97() {
        Map<String, String> params = new HashMap<>();
        params.put("vnp_TxnRef", "VNP15T123");
        params.put("vnp_Amount", "10000000");
        params.put("vnp_SecureHash", "invalid-signature");

        Map<String, String> result = vnPayService.processIpnCallback(params);
        assertThat(result).containsEntry("RspCode", "97");
    }

    @Test
    @DisplayName("processIpnCallback trả mã 01 khi không tìm thấy giao dịch")
    void processIpnCallback_OrderNotFound_Returns01() {
        Map<String, String> params = signedParams("VNP999T1", "10000000", "00", "00");
        when(paymentRepository.findByTransactionRef("VNP999T1")).thenReturn(Optional.empty());

        Map<String, String> result = vnPayService.processIpnCallback(params);
        assertThat(result).containsEntry("RspCode", "01");
    }

    @Test
    @DisplayName("processIpnCallback trả mã 04 khi lệch số tiền")
    void processIpnCallback_AmountMismatch_Returns04() {
        Order order = Order.builder().id(18L).orderCode("ORD-18").status(OrderStatus.PENDING).totalAmount(new BigDecimal("100000")).build();
        Payment payment = Payment.builder().id(1L).order(order).amount(new BigDecimal("100000")).status(PaymentStatus.UNPAID).transactionRef("VNP18T1").build();
        when(paymentRepository.findByTransactionRef("VNP18T1")).thenReturn(Optional.of(payment));

        Map<String, String> params = signedParams("VNP18T1", "5000000", "00", "00");
        Map<String, String> result = vnPayService.processIpnCallback(params);
        assertThat(result).containsEntry("RspCode", "04");
        verify(orderService, never()).completeExternalPaidOrder(any(), any(), any());
    }

    @Test
    @DisplayName("processIpnCallback trả mã 02 idempotent nếu đơn đã PAID")
    void processIpnCallback_AlreadyConfirmed_Returns02() {
        Order order = Order.builder().id(19L).orderCode("ORD-19").status(OrderStatus.COMPLETED).totalAmount(new BigDecimal("100000")).build();
        Payment payment = Payment.builder().id(2L).order(order).amount(new BigDecimal("100000")).status(PaymentStatus.PAID).transactionRef("VNP19T1").build();
        when(paymentRepository.findByTransactionRef("VNP19T1")).thenReturn(Optional.of(payment));

        Map<String, String> params = signedParams("VNP19T1", "10000000", "00", "00");
        Map<String, String> result = vnPayService.processIpnCallback(params);
        assertThat(result).containsEntry("RspCode", "02");
        verify(orderService, never()).completeExternalPaidOrder(any(), any(), any());
    }

    @Test
    @DisplayName("processIpnCallback mã 00 chốt đơn COMPLETED, đánh dấu PAID và trừ kho qua OrderService")
    void processIpnCallback_Success_FinalizesOrder() {
        Order order = Order.builder().id(20L).orderCode("ORD-20").status(OrderStatus.PENDING).totalAmount(new BigDecimal("120000")).build();
        Payment payment = Payment.builder().id(3L).order(order).paymentMethod(PaymentMethod.VNPAY).amount(new BigDecimal("120000")).status(PaymentStatus.UNPAID).transactionRef("VNP20T1").build();
        when(paymentRepository.findByTransactionRef("VNP20T1")).thenReturn(Optional.of(payment));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(orderService.completeExternalPaidOrder(eq(order), eq(PaymentMethod.VNPAY), any(Payment.class)))
                .thenReturn(OrderResponse.builder().id(20L).orderCode("ORD-20").status(OrderStatus.COMPLETED).build());

        Map<String, String> params = signedParams("VNP20T1", "12000000", "00", "00");
        Map<String, String> result = vnPayService.processIpnCallback(params);

        assertThat(result).containsEntry("RspCode", "00");
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PAID);
        assertThat(payment.getVerifiedBy()).isEqualTo("VNPAY_IPN");
        verify(orderService).completeExternalPaidOrder(eq(order), eq(PaymentMethod.VNPAY), any(Payment.class));
    }

    @Test
    @DisplayName("processIpnCallback mã 24 (khách hủy) giữ đơn UNPAID và không chốt đơn")
    void processIpnCallback_CancelledByCustomer_DoesNotFinalizeOrder() {
        Order order = Order.builder().id(21L).orderCode("ORD-21").status(OrderStatus.PENDING).totalAmount(new BigDecimal("80000")).build();
        Payment payment = Payment.builder().id(4L).order(order).paymentMethod(PaymentMethod.VNPAY).amount(new BigDecimal("80000")).status(PaymentStatus.UNPAID).transactionRef("VNP21T1").build();
        when(paymentRepository.findByTransactionRef("VNP21T1")).thenReturn(Optional.of(payment));

        Map<String, String> params = signedParams("VNP21T1", "8000000", "24", "02");
        Map<String, String> result = vnPayService.processIpnCallback(params);

        assertThat(result).containsEntry("RspCode", "00");
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.UNPAID);
        verify(orderService, never()).completeExternalPaidOrder(any(), any(), any());
    }

    @Test
    @DisplayName("verifyReturnCallback hoàn tất đơn nếu IPN chưa chạy và trả thông báo tiếng Việt khi thất bại")
    void verifyReturnCallback_HandlesSuccessAndFailure() {
        Order order = Order.builder().id(22L).orderCode("ORD-22").status(OrderStatus.PENDING).totalAmount(new BigDecimal("95000")).build();
        Payment payment = Payment.builder().id(5L).order(order).paymentMethod(PaymentMethod.VNPAY).amount(new BigDecimal("95000")).status(PaymentStatus.UNPAID).transactionRef("VNP22T1").build();
        when(paymentRepository.findByTransactionRef("VNP22T1")).thenReturn(Optional.of(payment));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(orderService.completeExternalPaidOrder(eq(order), eq(PaymentMethod.VNPAY), any(Payment.class)))
                .thenReturn(OrderResponse.builder().id(22L).orderCode("ORD-22").status(OrderStatus.COMPLETED).build());

        Map<String, String> okParams = signedParams("VNP22T1", "9500000", "00", "00");
        VnPayCallbackResponse okRes = vnPayService.verifyReturnCallback(okParams);

        assertThat(okRes.isSuccess()).isTrue();
        assertThat(okRes.getResponseCode()).isEqualTo("00");
        assertThat(okRes.getOrder().getStatus()).isEqualTo(OrderStatus.COMPLETED);
        assertThat(payment.getVerifiedBy()).isEqualTo("VNPAY_RETURN");

        // Failure case on unpaid order
        Payment failedPayment = Payment.builder().id(6L).order(order).paymentMethod(PaymentMethod.VNPAY).amount(new BigDecimal("95000")).status(PaymentStatus.UNPAID).transactionRef("VNP22T2").build();
        when(paymentRepository.findByTransactionRef("VNP22T2")).thenReturn(Optional.of(failedPayment));
        when(orderService.mapOrderToResponse(order)).thenReturn(OrderResponse.builder().id(22L).orderCode("ORD-22").status(OrderStatus.PENDING).build());

        Map<String, String> failParams = signedParams("VNP22T2", "9500000", "24", "02");
        VnPayCallbackResponse failRes = vnPayService.verifyReturnCallback(failParams);

        assertThat(failRes.isSuccess()).isFalse();
        assertThat(failRes.getResponseCode()).isEqualTo("24");
        assertThat(failRes.getMessage()).contains("hủy");
    }

    private Map<String, String> signedParams(String txnRef, String amount, String responseCode, String txStatus) {
        Map<String, String> params = new HashMap<>();
        params.put("vnp_TmnCode", TEST_TMN);
        params.put("vnp_Amount", amount);
        params.put("vnp_BankCode", "NCB");
        params.put("vnp_TxnRef", txnRef);
        params.put("vnp_TransactionNo", "14500123");
        params.put("vnp_ResponseCode", responseCode);
        params.put("vnp_TransactionStatus", txStatus);
        String url = VnPayCryptoUtil.buildSignedQueryUrl("https://localhost/cb", params, TEST_SECRET);
        return parseQuery(url);
    }

    private Map<String, String> parseQuery(String url) {
        String rawQuery = URI.create(url).getRawQuery();
        Map<String, String> result = new HashMap<>();
        for (String pair : rawQuery.split("&")) {
            int idx = pair.indexOf('=');
            String key = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.US_ASCII);
            String value = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.US_ASCII);
            result.put(key, value);
        }
        return result;
    }
}
