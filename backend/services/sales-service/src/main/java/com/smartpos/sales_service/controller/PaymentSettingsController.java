package com.smartpos.sales_service.controller;

import com.smartpos.sales_service.dto.request.PaymentSettingsRequest;
import com.smartpos.sales_service.dto.response.ApiResponse;
import com.smartpos.sales_service.dto.response.PaymentSettingsResponse;
import com.smartpos.sales_service.security.RequirePermissions;
import com.smartpos.sales_service.service.PaymentSettingsService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/payment-settings")
@RequiredArgsConstructor
@Tag(name = "Payment Settings Controller", description = "Cấu hình tài khoản ngân hàng nhận VietQR của cửa hàng")
public class PaymentSettingsController {

    private final PaymentSettingsService paymentSettingsService;

    @GetMapping
    @RequirePermissions(anyOf = {"POS_ACCESS", "PAYMENT_PROCESS", "ADMIN_DASHBOARD", "REPORT_VIEW"})
    @Operation(summary = "Lấy thông tin cấu hình tài khoản VietQR")
    public ResponseEntity<ApiResponse<PaymentSettingsResponse>> getPaymentSettings() {
        PaymentSettingsResponse settings = paymentSettingsService.getSettings();
        return ResponseEntity.ok(ApiResponse.success(settings, "Lấy cấu hình thanh toán thành công"));
    }

    @PutMapping
    @RequirePermissions(anyOf = {"ADMIN_DASHBOARD"})
    @Operation(summary = "Cập nhật thông tin tài khoản ngân hàng nhận VietQR (chỉ Admin)")
    public ResponseEntity<ApiResponse<PaymentSettingsResponse>> updatePaymentSettings(
            @Valid @RequestBody PaymentSettingsRequest request) {
        PaymentSettingsResponse updated = paymentSettingsService.updateSettings(request);
        return ResponseEntity.ok(ApiResponse.success(updated, "Cập nhật cấu hình thanh toán thành công"));
    }
}
