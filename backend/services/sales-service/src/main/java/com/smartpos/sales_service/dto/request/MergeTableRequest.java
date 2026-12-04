package com.smartpos.sales_service.dto.request;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MergeTableRequest {

    @NotNull(message = "ID đơn hàng đích không được để trống")
    private Long targetOrderId;
}
