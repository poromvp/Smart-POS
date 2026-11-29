package com.smartpos.sales_service.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class VnPayCreateResponse {
    private String paymentUrl;
    private String txnRef;
    private Long orderId;
    private String orderCode;
    private BigDecimal amount;
}
