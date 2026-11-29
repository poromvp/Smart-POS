package com.smartpos.sales_service.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smartpos.sales_service.dto.request.CreateVnPayUrlRequest;
import com.smartpos.sales_service.dto.response.OrderResponse;
import com.smartpos.sales_service.dto.response.VnPayCallbackResponse;
import com.smartpos.sales_service.dto.response.VnPayCreateResponse;
import com.smartpos.sales_service.entity.OrderStatus;
import com.smartpos.sales_service.service.VnPayService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ActiveProfiles("test")
@WebMvcTest(VnPayController.class)
class VnPayControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @MockitoBean
    private VnPayService vnPayService;

    @Test
    @DisplayName("POST /api/payments/vnpay/create-url công khai trả về paymentUrl hợp lệ")
    void createPaymentUrl_PublicOk() throws Exception {
        VnPayCreateResponse mockRes = VnPayCreateResponse.builder()
                .paymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=VNP1T123")
                .txnRef("VNP1T123")
                .orderId(1L)
                .orderCode("ORD-01")
                .amount(new BigDecimal("100000"))
                .build();
        when(vnPayService.createPaymentUrl(any(), any())).thenReturn(mockRes);

        CreateVnPayUrlRequest req = CreateVnPayUrlRequest.builder()
                .orderId(1L)
                .build();

        mockMvc.perform(post("/api/payments/vnpay/create-url")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.txnRef").value("VNP1T123"))
                .andExpect(jsonPath("$.data.paymentUrl").value("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=VNP1T123"));
    }

    @Test
    @DisplayName("GET /api/payments/vnpay/ipn trả thẳng JSON RspCode/Message theo chuẩn VNPay")
    void handleIpn_ReturnsRawRspCode() throws Exception {
        when(vnPayService.processIpnCallback(any()))
                .thenReturn(Map.of("RspCode", "00", "Message", "Confirm Success"));

        mockMvc.perform(get("/api/payments/vnpay/ipn")
                        .param("vnp_TxnRef", "VNP1T123")
                        .param("vnp_ResponseCode", "00")
                        .param("vnp_SecureHash", "abc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.RspCode").value("00"))
                .andExpect(jsonPath("$.Message").value("Confirm Success"))
                .andExpect(jsonPath("$.success").doesNotExist());
    }

    @Test
    @DisplayName("GET /api/payments/vnpay/verify-return trả ApiResponse chứa VnPayCallbackResponse")
    void verifyReturn_ReturnsCallbackResponse() throws Exception {
        VnPayCallbackResponse mockRes = VnPayCallbackResponse.builder()
                .success(true)
                .responseCode("00")
                .message("Thanh toán VNPay thành công!")
                .txnRef("VNP1T123")
                .bankCode("NCB")
                .transactionNo("14500123")
                .order(OrderResponse.builder().id(1L).orderCode("ORD-01").status(OrderStatus.COMPLETED).build())
                .build();
        when(vnPayService.verifyReturnCallback(any())).thenReturn(mockRes);

        mockMvc.perform(get("/api/payments/vnpay/verify-return")
                        .param("vnp_TxnRef", "VNP1T123")
                        .param("vnp_ResponseCode", "00")
                        .param("vnp_SecureHash", "abc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.success").value(true))
                .andExpect(jsonPath("$.data.bankCode").value("NCB"))
                .andExpect(jsonPath("$.data.order.status").value("COMPLETED"));
    }
}
