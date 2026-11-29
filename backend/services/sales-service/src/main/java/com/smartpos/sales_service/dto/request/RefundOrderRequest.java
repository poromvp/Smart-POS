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
public class RefundOrderRequest {

    @NotBlank(message = "Lý do hoàn tiền không được để trống")
    private String reason;

    @Builder.Default
    private boolean restoreInventory = false;
}
