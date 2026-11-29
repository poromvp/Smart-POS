package com.smartpos.sales_service.dto.response;

import com.smartpos.sales_service.entity.PaymentMethod;
import com.smartpos.sales_service.entity.PaymentStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaymentRecordResponse {
    private Long id;
    private PaymentMethod paymentMethod;
    private BigDecimal amount;
    private PaymentStatus status;
    private String transactionRef;
    private LocalDateTime paidAt;
    private BigDecimal cashReceived;
    private BigDecimal changeAmount;
    private String verifiedBy;
    private String note;
    private LocalDateTime createdAt;
}
