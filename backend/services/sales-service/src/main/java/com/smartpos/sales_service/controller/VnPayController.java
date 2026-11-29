package com.smartpos.sales_service.controller;

import com.smartpos.sales_service.dto.request.CreateVnPayUrlRequest;
import com.smartpos.sales_service.dto.response.ApiResponse;
import com.smartpos.sales_service.dto.response.VnPayCallbackResponse;
import com.smartpos.sales_service.dto.response.VnPayCreateResponse;
import com.smartpos.sales_service.security.RequirePermissions;
import com.smartpos.sales_service.service.VnPayService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/payments/vnpay")
@RequiredArgsConstructor
@Tag(name = "VNPay Controller", description = "Thanh toán Online qua cổng VNPay Sandbox 2.1.0")
public class VnPayController {

    private final VnPayService vnPayService;

    @PostMapping("/create-url")
    @RequirePermissions(allowPublic = true)
    @Operation(summary = "Tạo URL thanh toán VNPay cho đơn hàng (hỗ trợ cả POS và QR /cart)")
    public ResponseEntity<ApiResponse<VnPayCreateResponse>> createPaymentUrl(
            @Valid @RequestBody CreateVnPayUrlRequest request,
            HttpServletRequest httpRequest) {
        VnPayCreateResponse response = vnPayService.createPaymentUrl(request, httpRequest);
        return ResponseEntity.ok(ApiResponse.success(response, "Tạo liên kết thanh toán VNPay thành công"));
    }

    @GetMapping("/ipn")
    @RequirePermissions(allowPublic = true)
    @Operation(summary = "Webhook IPN từ server VNPay gọi vào để xác nhận thanh toán")
    public ResponseEntity<Map<String, String>> handleIpnCallback(@RequestParam Map<String, String> params) {
        Map<String, String> result = vnPayService.processIpnCallback(params);
        return ResponseEntity.ok(result);
    }

    @GetMapping("/verify-return")
    @RequirePermissions(allowPublic = true)
    @Operation(summary = "Xác thực kết quả Return URL khi khách hàng quay lại từ cổng VNPay")
    public ResponseEntity<ApiResponse<VnPayCallbackResponse>> verifyReturnCallback(
            @RequestParam Map<String, String> params) {
        VnPayCallbackResponse response = vnPayService.verifyReturnCallback(params);
        return ResponseEntity.ok(ApiResponse.success(response, response.getMessage()));
    }
}
