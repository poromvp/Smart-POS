package com.smartpos.sales_service.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smartpos.sales_service.dto.request.PaymentSettingsRequest;
import com.smartpos.sales_service.dto.response.PaymentSettingsResponse;
import com.smartpos.sales_service.security.UserContextFilter;
import com.smartpos.sales_service.service.PaymentSettingsService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ActiveProfiles("test")
@WebMvcTest(PaymentSettingsController.class)
class PaymentSettingsControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @MockitoBean
    private PaymentSettingsService paymentSettingsService;

    @Test
    @DisplayName("GET /api/payment-settings cho phép thu ngân POS_ACCESS và chặn CHEF không có quyền")
    void testGetPaymentSettings_RbacAndOk() throws Exception {
        PaymentSettingsResponse res = PaymentSettingsResponse.builder()
                .id(1L)
                .bankId("970422")
                .bankName("MB Bank (Quân đội)")
                .accountNumber("0901234567")
                .accountName("NGUYEN VAN A")
                .template("compact2")
                .isActive(true)
                .build();

        when(paymentSettingsService.getSettings()).thenReturn(res);

        // Thu ngân (POS_ACCESS) -> 200 OK
        mockMvc.perform(get("/api/payment-settings")
                        .header(UserContextFilter.HEADER_USER_ROLE, "CASHIER")
                        .header(UserContextFilter.HEADER_USER_PERMISSIONS, "POS_ACCESS,PAYMENT_PROCESS"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.bankId").value("970422"))
                .andExpect(jsonPath("$.data.accountNumber").value("0901234567"));

        // Bếp (CHEF chỉ có KDS_VIEW) -> 403 Forbidden
        mockMvc.perform(get("/api/payment-settings")
                        .header(UserContextFilter.HEADER_USER_ROLE, "CHEF")
                        .header(UserContextFilter.HEADER_USER_PERMISSIONS, "KDS_VIEW,KDS_UPDATE"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("PUT /api/payment-settings chỉ cho phép ADMIN_DASHBOARD, chặn CASHIER 403 và validate 400")
    void testUpdatePaymentSettings_RbacAndValidation() throws Exception {
        PaymentSettingsRequest validReq = PaymentSettingsRequest.builder()
                .bankId("970436")
                .bankName("Vietcombank (VCB)")
                .accountNumber("1029384756")
                .accountName("TRAN THI B")
                .template("compact2")
                .isActive(true)
                .build();

        // CASHIER cố sửa cấu hình ngân hàng -> 403 Forbidden
        mockMvc.perform(put("/api/payment-settings")
                        .header(UserContextFilter.HEADER_USER_ROLE, "CASHIER")
                        .header(UserContextFilter.HEADER_USER_PERMISSIONS, "POS_ACCESS,PAYMENT_PROCESS")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validReq)))
                .andExpect(status().isForbidden());

        // Dữ liệu trống số tài khoản với ADMIN -> 400 Bad Request
        PaymentSettingsRequest invalidReq = PaymentSettingsRequest.builder()
                .bankId("970436")
                .bankName("Vietcombank")
                .accountNumber("")
                .accountName("TRAN THI B")
                .build();

        mockMvc.perform(put("/api/payment-settings")
                        .header(UserContextFilter.HEADER_USER_ROLE, "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        // ADMIN hợp lệ -> 200 OK
        PaymentSettingsResponse updatedRes = PaymentSettingsResponse.builder()
                .id(1L)
                .bankId("970436")
                .bankName("Vietcombank (VCB)")
                .accountNumber("1029384756")
                .accountName("TRAN THI B")
                .template("compact2")
                .isActive(true)
                .build();
        when(paymentSettingsService.updateSettings(any(PaymentSettingsRequest.class))).thenReturn(updatedRes);

        mockMvc.perform(put("/api/payment-settings")
                        .header(UserContextFilter.HEADER_USER_ROLE, "MANAGER")
                        .header(UserContextFilter.HEADER_USER_PERMISSIONS, "ADMIN_DASHBOARD")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.bankId").value("970436"))
                .andExpect(jsonPath("$.data.accountNumber").value("1029384756"));
    }
}
