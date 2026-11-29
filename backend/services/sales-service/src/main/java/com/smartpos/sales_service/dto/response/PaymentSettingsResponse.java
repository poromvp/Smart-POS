package com.smartpos.sales_service.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaymentSettingsResponse {
    private Long id;
    private String bankId;
    private String bankName;
    private String accountNumber;
    private String accountName;
    private String template;
    private Boolean isActive;
    private String updatedBy;
    private LocalDateTime updatedAt;
}
