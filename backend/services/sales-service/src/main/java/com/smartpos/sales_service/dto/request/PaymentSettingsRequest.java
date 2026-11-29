package com.smartpos.sales_service.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaymentSettingsRequest {

    @NotBlank(message = "Mã ngân hàng (BIN) không được để trống")
    private String bankId;

    @NotBlank(message = "Tên ngân hàng không được để trống")
    private String bankName;

    @NotBlank(message = "Số tài khoản không được để trống")
    private String accountNumber;

    @NotBlank(message = "Tên chủ tài khoản không được để trống")
    private String accountName;

    @Builder.Default
    private String template = "compact2";

    @Builder.Default
    private Boolean isActive = true;
}
