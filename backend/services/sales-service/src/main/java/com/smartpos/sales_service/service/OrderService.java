package com.smartpos.sales_service.service;

import com.smartpos.sales_service.dto.request.CheckoutOrderRequest;
import com.smartpos.sales_service.dto.request.CreateOrderItemRequest;
import com.smartpos.sales_service.dto.request.CreateOrderRequest;
import com.smartpos.sales_service.dto.request.InstantCheckoutRequest;
import com.smartpos.sales_service.dto.request.MergeTableRequest;
import com.smartpos.sales_service.dto.request.RefundOrderRequest;
import com.smartpos.sales_service.dto.request.SplitOrderRequest;
import com.smartpos.sales_service.dto.request.TransferTableRequest;
import com.smartpos.sales_service.dto.request.UpdatePaymentRequest;
import com.smartpos.sales_service.dto.response.OrderResponse;
import com.smartpos.sales_service.dto.response.PageResponse;
import com.smartpos.sales_service.dto.response.SalesStatisticsResponse;
import com.smartpos.sales_service.dto.response.SplitOrderResponse;
import com.smartpos.sales_service.entity.ItemKdsStatus;
import com.smartpos.sales_service.entity.Order;
import com.smartpos.sales_service.entity.OrderStatus;
import com.smartpos.sales_service.entity.OrderType;
import com.smartpos.sales_service.entity.Payment;
import com.smartpos.sales_service.entity.PaymentMethod;

import java.time.LocalDateTime;
import java.util.List;

public interface OrderService {
    OrderResponse createOrder(CreateOrderRequest request);

    OrderResponse getOrderById(Long id);

    OrderResponse getOrderByCode(String orderCode);

    List<OrderResponse> getOrders(OrderStatus status, String tableNumber);

    PageResponse<OrderResponse> getPagedOrders(OrderStatus status,
                                               String tableNumber,
                                               LocalDateTime startDate,
                                               LocalDateTime endDate,
                                               String search,
                                               int page,
                                               int size,
                                               String sort);

    OrderResponse updateOrderStatus(Long id, OrderStatus status);

    OrderResponse completeOrder(Long id);

    OrderResponse checkoutOrder(Long id, CheckoutOrderRequest request);

    OrderResponse createAndCheckout(InstantCheckoutRequest request);

    OrderResponse addItemsToOrder(Long id, List<CreateOrderItemRequest> newItems);

    OrderResponse addItemsToOrder(Long id, List<CreateOrderItemRequest> newItems, String promotionCode);

    OrderResponse syncOrderItems(Long id, List<CreateOrderItemRequest> items);

    OrderResponse refundOrder(Long id, RefundOrderRequest request);

    OrderResponse updateOrderItemKdsStatus(Long orderId, Long itemId, ItemKdsStatus status);

    OrderResponse updatePayment(Long id, UpdatePaymentRequest request);

    void cancelOrder(Long id);

    void cancelOrder(Long id, String reason);

    OrderResponse transferTable(Long id, TransferTableRequest request);

    OrderResponse mergeOrders(Long sourceOrderId, MergeTableRequest request);

    SplitOrderResponse splitOrder(Long sourceOrderId, SplitOrderRequest request);

    SalesStatisticsResponse getSalesStatistics(String period);

    Order preparePendingOrderForPayment(Long orderId,
                                        Long tableId,
                                        String tableNumber,
                                        Long staffId,
                                        OrderType orderType,
                                        String note,
                                        Long customerId,
                                        String customerPhone,
                                        String promotionCode,
                                        Integer pointsToRedeem,
                                        List<CreateOrderItemRequest> items);

    OrderResponse completeExternalPaidOrder(Order order, PaymentMethod paymentMethod, Payment paidPayment);

    OrderResponse mapOrderToResponse(Order order);
}
