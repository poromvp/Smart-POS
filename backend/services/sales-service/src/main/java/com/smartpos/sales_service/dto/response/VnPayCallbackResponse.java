package com.smartpos.sales_service.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class VnPayCallbackResponse {
    private boolean success;
    private String responseCode;
    private String message;
    private String txnRef;
    private String bankCode;
    private String transactionNo;
    private OrderResponse order;
}
