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
public class TransferTableRequest {

    @NotBlank(message = "Số bàn đích không được để trống")
    private String targetTableNumber;
}
