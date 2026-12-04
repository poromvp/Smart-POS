package com.smartpos.sales_service.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smartpos.sales_service.client.InventoryClient;
import com.smartpos.sales_service.client.dto.DeductInventoryRequest;
import com.smartpos.sales_service.client.dto.DeductInventoryResponse;
import com.smartpos.sales_service.client.dto.DeductItemRequest;
import com.smartpos.sales_service.dto.request.CheckoutOrderRequest;
import com.smartpos.sales_service.dto.request.CreateOrderItemRequest;
import com.smartpos.sales_service.dto.request.CreateOrderRequest;
import com.smartpos.sales_service.dto.request.InstantCheckoutRequest;
import com.smartpos.sales_service.dto.request.MergeTableRequest;
import com.smartpos.sales_service.dto.request.RefundOrderRequest;
import com.smartpos.sales_service.dto.request.SplitOrderItemRequest;
import com.smartpos.sales_service.dto.request.SplitOrderRequest;
import com.smartpos.sales_service.dto.request.TransferTableRequest;
import com.smartpos.sales_service.dto.request.UpdatePaymentRequest;
import com.smartpos.sales_service.dto.response.ApiResponse;
import com.smartpos.sales_service.dto.response.OrderItemResponse;
import com.smartpos.sales_service.dto.response.OrderResponse;
import com.smartpos.sales_service.dto.response.PageResponse;
import com.smartpos.sales_service.dto.response.PaymentRecordResponse;
import com.smartpos.sales_service.dto.response.SalesStatisticsResponse;
import com.smartpos.sales_service.dto.response.SplitOrderResponse;
import com.smartpos.sales_service.entity.*;
import com.smartpos.sales_service.exception.BusinessException;
import com.smartpos.sales_service.exception.ResourceNotFoundException;
import com.smartpos.sales_service.repository.CustomerRepository;
import com.smartpos.sales_service.repository.OrderRepository;
import com.smartpos.sales_service.repository.PaymentRepository;
import com.smartpos.sales_service.repository.PointTransactionRepository;
import com.smartpos.sales_service.repository.PromotionRepository;
import com.smartpos.sales_service.security.UserContext;
import com.smartpos.sales_service.security.UserContextHolder;
import com.smartpos.sales_service.service.OrderService;
import feign.FeignException;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class OrderServiceImpl implements OrderService {

    private final OrderRepository orderRepository;
    private final CustomerRepository customerRepository;
    private final PromotionRepository promotionRepository;
    private final PointTransactionRepository pointTransactionRepository;
    private final PaymentRepository paymentRepository;
    private final InventoryClient inventoryClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Autowired(required = false)
    private SimpMessagingTemplate messagingTemplate;

    private void publishOrderEvent(OrderResponse response) {
        if (messagingTemplate == null || response == null) {
            return;
        }
        Runnable sendTask = () -> {
            try {
                messagingTemplate.convertAndSend("/topic/orders", response);
                messagingTemplate.convertAndSend("/topic/kds", response);
                if (response.getTableNumber() != null && !response.getTableNumber().isBlank()) {
                    messagingTemplate.convertAndSend("/topic/tables/" + response.getTableNumber(), response);
                }
            } catch (Exception e) {
                log.warn("Không thể gửi thông điệp WebSocket: {}", e.getMessage());
            }
        };

        // Đợi transaction commit xong rồi mới phát STOMP để client fetch lại không đọc dữ liệu chưa commit
        if (TransactionSynchronizationManager.isActualTransactionActive()
                && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    sendTask.run();
                }
            });
        } else {
            sendTask.run();
        }
    }

    @Override
    @Transactional
    public OrderResponse createOrder(CreateOrderRequest request) {
        Order order = buildNewOrderEntity(
                request.getTableId(),
                request.getTableNumber(),
                request.getStaffId(),
                request.getOrderType(),
                request.getNote(),
                request.getItems()
        );

        BigDecimal subtotal = order.getSubtotal();
        BigDecimal discountAmount = applyPromotionIfPresent(order, request.getPromotionCode(), subtotal, false);

        Customer customer = resolveCustomer(request.getCustomerId(), request.getCustomerPhone(), false);
        BigDecimal pointsDiscountAmount = applyPointsPreview(order, customer, request.getPointsToRedeem(), subtotal, discountAmount);

        BigDecimal totalAmount = subtotal.subtract(discountAmount).subtract(pointsDiscountAmount);
        if (totalAmount.compareTo(BigDecimal.ZERO) < 0) {
            totalAmount = BigDecimal.ZERO;
        }
        order.setTotalAmount(totalAmount);

        reserveInventoryForItems(order.getOrderCode(), order.getItems());

        Order savedOrder = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(savedOrder);
        publishOrderEvent(response);
        return response;
    }

    private Order buildNewOrderEntity(Long tableId,
                                      String tableNumber,
                                      Long requestedStaffId,
                                      OrderType orderType,
                                      String note,
                                      List<CreateOrderItemRequest> itemReqs) {
        String orderCode = generateOrderCode();
        Long staffId = resolveStaffId(requestedStaffId);

        Order order = Order.builder()
                .orderCode(orderCode)
                .tableId(tableId)
                .tableNumber(tableNumber)
                .staffId(staffId)
                .orderType(orderType != null ? orderType : OrderType.DINE_IN)
                .note(note)
                .status(OrderStatus.PENDING)
                .build();

        BigDecimal subtotal = BigDecimal.ZERO;
        for (CreateOrderItemRequest itemReq : itemReqs) {
            OrderItem orderItem = buildOrderItemEntity(itemReq, ItemKdsStatus.PENDING);
            subtotal = subtotal.add(orderItem.getTotalPrice());
            order.addItem(orderItem);
        }

        order.setSubtotal(subtotal);
        return order;
    }

    private Long resolveStaffId(Long requestedStaffId) {
        if (requestedStaffId != null) {
            return requestedStaffId;
        }
        UserContext ctx = UserContextHolder.getContext();
        if (ctx != null && ctx.getUserId() != null) {
            try {
                return Long.parseLong(ctx.getUserId());
            } catch (NumberFormatException ignored) {
            }
        }
        return null;
    }

    private OrderItem buildOrderItemEntity(CreateOrderItemRequest itemReq, ItemKdsStatus kdsStatus) {
        BigDecimal modifierTotal = itemReq.getModifierTotal() != null ? itemReq.getModifierTotal() : BigDecimal.ZERO;
        BigDecimal itemTotal = itemReq.getBasePrice().add(modifierTotal)
                .multiply(BigDecimal.valueOf(itemReq.getQuantity()));

        String toppingsStr = itemReq.getToppings() != null && !itemReq.getToppings().isEmpty()
                ? String.join(", ", itemReq.getToppings())
                : null;

        Long productId = itemReq.getProductId();
        if (productId == null && itemReq.getItemId() != null) {
            try {
                productId = Long.parseLong(itemReq.getItemId());
            } catch (NumberFormatException ignored) {
            }
        }

        List<Long> modifierOptionIds = itemReq.getModifierOptionIds() != null
                ? new ArrayList<>(itemReq.getModifierOptionIds())
                : new ArrayList<>();

        String itemIdStr = itemReq.getItemId() != null
                ? itemReq.getItemId()
                : (productId != null ? String.valueOf(productId) : null);

        return OrderItem.builder()
                .productId(productId)
                .variantId(itemReq.getVariantId())
                .modifierOptionIds(modifierOptionIds)
                .itemId(itemIdStr)
                .name(itemReq.getName())
                .quantity(itemReq.getQuantity())
                .unitPrice(itemReq.getBasePrice())
                .totalPrice(itemTotal)
                .modifierTotal(modifierTotal)
                .toppings(toppingsStr)
                .sweetness(itemReq.getSweetness())
                .note(itemReq.getNote())
                .kdsStatus(kdsStatus)
                .build();
    }

    private Customer resolveCustomer(Long customerId, String customerPhone, boolean createIfNotFound) {
        if (customerId != null) {
            return customerRepository.findById(customerId).orElse(null);
        }
        if (customerPhone != null && !customerPhone.isBlank()) {
            String phone = customerPhone.trim();
            if (createIfNotFound) {
                return customerRepository.findByPhone(phone).orElseGet(() ->
                        customerRepository.save(Customer.builder()
                                .phone(phone)
                                .fullName("Khách hàng " + phone)
                                .currentPoints(0)
                                .totalSpent(BigDecimal.ZERO)
                                .build())
                );
            }
            return customerRepository.findByPhone(phone).orElse(null);
        }
        return null;
    }

    private BigDecimal applyPromotionIfPresent(Order order, String promoCode, BigDecimal subtotal, boolean strict) {
        BigDecimal discountAmount = BigDecimal.ZERO;
        if (promoCode == null || promoCode.isBlank()) {
            order.setPromotion(null);
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        String code = promoCode.trim();
        Promotion promotion = promotionRepository.findByCodeIgnoreCase(code).orElse(null);
        if (promotion == null) {
            if (strict) {
                throw new BusinessException("Mã khuyến mãi '" + code + "' không tồn tại.");
            }
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        if (!Boolean.TRUE.equals(promotion.getIsActive())) {
            if (strict) {
                throw new BusinessException("Mã khuyến mãi '" + code + "' hiện đang tạm ngưng áp dụng.");
            }
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        LocalDateTime now = LocalDateTime.now();
        if (now.isBefore(promotion.getStartDate()) || now.isAfter(promotion.getEndDate())) {
            if (strict) {
                throw new BusinessException("Mã khuyến mãi '" + code + "' đã hết hạn hoặc chưa đến thời gian áp dụng.");
            }
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        if (promotion.getUsageLimit() != null && promotion.getUsedCount() != null
                && promotion.getUsedCount() >= promotion.getUsageLimit()) {
            if (strict) {
                throw new BusinessException("Mã khuyến mãi '" + code + "' đã hết lượt sử dụng.");
            }
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        if (promotion.getMinOrderAmount() != null && subtotal.compareTo(promotion.getMinOrderAmount()) < 0) {
            if (strict) {
                throw new BusinessException("Đơn hàng chưa đạt giá trị tối thiểu ("
                        + promotion.getMinOrderAmount().stripTrailingZeros().toPlainString()
                        + "đ) để áp dụng mã '" + code + "'.");
            }
            order.setDiscountAmount(discountAmount);
            return discountAmount;
        }

        BigDecimal calculated = subtotal.multiply(promotion.getDiscountPercent())
                .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
        if (promotion.getMaxDiscountAmount() != null && calculated.compareTo(promotion.getMaxDiscountAmount()) > 0) {
            calculated = promotion.getMaxDiscountAmount();
        }
        discountAmount = calculated;
        order.setPromotion(promotion);
        order.setDiscountAmount(discountAmount);
        return discountAmount;
    }

    private BigDecimal applyPointsPreview(Order order, Customer customer, Integer pointsToRedeem,
                                          BigDecimal subtotal, BigDecimal discountAmount) {
        BigDecimal pointsDiscountAmount = BigDecimal.ZERO;
        if (customer != null) {
            order.setCustomer(customer);
            if (pointsToRedeem != null && pointsToRedeem > 0) {
                int availablePoints = customer.getCurrentPoints() != null ? customer.getCurrentPoints() : 0;
                int pointsToUse = Math.min(pointsToRedeem, availablePoints);

                BigDecimal potentialPointsDiscount = BigDecimal.valueOf(pointsToUse).multiply(BigDecimal.valueOf(1000));
                BigDecimal maxAllowedDiscount = subtotal.subtract(discountAmount);
                if (maxAllowedDiscount.compareTo(BigDecimal.ZERO) < 0) {
                    maxAllowedDiscount = BigDecimal.ZERO;
                }
                if (potentialPointsDiscount.compareTo(maxAllowedDiscount) > 0) {
                    potentialPointsDiscount = maxAllowedDiscount;
                }
                pointsDiscountAmount = potentialPointsDiscount;
            }
        }
        order.setPointsDiscountAmount(pointsDiscountAmount);
        return pointsDiscountAmount;
    }

    @Override
    @Transactional(readOnly = true)
    public OrderResponse getOrderById(Long id) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));
        return mapToOrderResponse(order);
    }

    @Override
    @Transactional(readOnly = true)
    public OrderResponse getOrderByCode(String orderCode) {
        Order order = orderRepository.findByOrderCode(orderCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với mã: " + orderCode));
        return mapToOrderResponse(order);
    }

    @Override
    @Transactional(readOnly = true)
    public List<OrderResponse> getOrders(OrderStatus status, String tableNumber) {
        List<Order> orders;
        if (status != null && tableNumber != null && !tableNumber.isBlank()) {
            orders = orderRepository.findByStatus(status).stream()
                    .filter(o -> tableNumber.equalsIgnoreCase(o.getTableNumber()))
                    .collect(Collectors.toList());
        } else if (status != null) {
            orders = orderRepository.findByStatus(status);
        } else if (tableNumber != null && !tableNumber.isBlank()) {
            orders = orderRepository.findByTableNumber(tableNumber);
        } else {
            orders = orderRepository.findAll();
        }

        List<Order> sorted = orders.stream()
                .sorted(Comparator.comparing(Order::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .collect(Collectors.toList());
        return mapToOrderResponses(sorted);
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponse<OrderResponse> getPagedOrders(OrderStatus status,
                                                       String tableNumber,
                                                       LocalDateTime startDate,
                                                       LocalDateTime endDate,
                                                       String search,
                                                       int page,
                                                       int size,
                                                       String sort) {
        Specification<Order> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            if (tableNumber != null && !tableNumber.isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("tableNumber")), tableNumber.trim().toLowerCase()));
            }

            if (startDate != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), startDate));
            }

            if (endDate != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), endDate));
            }

            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                Predicate orderCodeMatch = cb.like(cb.lower(root.get("orderCode")), pattern);
                Predicate tableMatch = cb.like(cb.lower(root.get("tableNumber")), pattern);

                Join<Order, Customer> customerJoin = root.join("customer", JoinType.LEFT);
                Predicate customerNameMatch = cb.like(cb.lower(customerJoin.get("fullName")), pattern);
                Predicate customerPhoneMatch = cb.like(cb.lower(customerJoin.get("phone")), pattern);

                predicates.add(cb.or(orderCodeMatch, tableMatch, customerNameMatch, customerPhoneMatch));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Sort sortObj = Sort.by(Sort.Direction.DESC, "createdAt");
        if (sort != null && !sort.isBlank()) {
            String[] parts = sort.split(",");
            String property = parts[0].trim();
            Sort.Direction direction = (parts.length > 1 && parts[1].trim().equalsIgnoreCase("asc"))
                    ? Sort.Direction.ASC
                    : Sort.Direction.DESC;
            sortObj = Sort.by(direction, property);
        }

        Pageable pageable = PageRequest.of(Math.max(0, page), Math.max(1, size), sortObj);
        Page<Order> orderPage = orderRepository.findAll(spec, pageable);

        List<OrderResponse> responses = mapToOrderResponses(orderPage.getContent());

        return PageResponse.<OrderResponse>builder()
                .content(responses)
                .pageNumber(orderPage.getNumber())
                .pageSize(orderPage.getSize())
                .totalElements(orderPage.getTotalElements())
                .totalPages(orderPage.getTotalPages())
                .last(orderPage.isLast())
                .build();
    }

    @Override
    @Transactional
    public OrderResponse updateOrderStatus(Long id, OrderStatus status) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        OrderStatus oldStatus = order.getStatus();

        // Kiểm soát State Machine (hỗ trợ Idempotency)
        if (oldStatus == OrderStatus.COMPLETED) {
            if (status == OrderStatus.COMPLETED) {
                return mapToOrderResponse(orderRepository.save(order));
            }
            throw new BusinessException("Không thể thay đổi trạng thái của đơn hàng đã hoàn tất.");
        }
        if (oldStatus == OrderStatus.CANCELLED) {
            if (status == OrderStatus.CANCELLED) {
                return mapToOrderResponse(orderRepository.save(order));
            }
            throw new BusinessException("Không thể thay đổi trạng thái của đơn hàng đã bị hủy.");
        }

        order.setStatus(status);

        // Tự động kích hoạt trừ kho và xử lý tích điểm/voucher khi đơn hàng chuyển sang trạng thái COMPLETED
        if (status == OrderStatus.COMPLETED) {
            deductInventoryForOrder(order, true);
            processLoyaltyAndPromotion(order);
        } else if (status == OrderStatus.CANCELLED) {
            if (order.getPaymentStatus() == PaymentStatus.PAID) {
                throw new BusinessException("Không thể hủy đơn hàng đã thanh toán. Vui lòng sử dụng chức năng hoàn tiền.");
            }
            releaseInventoryForItems(order.getOrderCode(), order.getItems());
        }

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse completeOrder(Long id) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        OrderStatus oldStatus = order.getStatus();
        if (oldStatus == OrderStatus.COMPLETED) {
            return mapToOrderResponse(order);
        }
        if (oldStatus == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể hoàn tất đơn hàng đã bị hủy.");
        }

        order.setStatus(OrderStatus.COMPLETED);
        deductInventoryForOrder(order, true);
        processLoyaltyAndPromotion(order);

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse checkoutOrder(Long id, CheckoutOrderRequest request) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getStatus() == OrderStatus.COMPLETED) {
            throw new BusinessException("Đơn hàng đã được thanh toán và hoàn tất trước đó.");
        }
        if (order.getStatus() == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể thanh toán đơn hàng đã bị hủy.");
        }

        return executeCheckoutOnOrder(
                order,
                request.getPaymentMethod(),
                request.getCustomerId(),
                request.getCustomerPhone(),
                request.getPromotionCode(),
                request.getPointsToRedeem(),
                request.getStaffId(),
                request.getCashReceived(),
                request.getTransactionRef(),
                request.getPaymentNote(),
                true
        );
    }

    @Override
    @Transactional
    public OrderResponse createAndCheckout(InstantCheckoutRequest request) {
        Order order = buildNewOrderEntity(
                request.getTableId(),
                request.getTableNumber(),
                request.getStaffId(),
                request.getOrderType(),
                request.getNote(),
                request.getItems()
        );
        // Lưu trước để order có ID gắn với Payment & PointTransaction
        order = orderRepository.save(order);

        return executeCheckoutOnOrder(
                order,
                request.getPaymentMethod(),
                request.getCustomerId(),
                request.getCustomerPhone(),
                request.getPromotionCode(),
                request.getPointsToRedeem(),
                request.getStaffId(),
                request.getCashReceived(),
                request.getTransactionRef(),
                request.getPaymentNote(),
                false
        );
    }

    private void recalculateOrderTotalsForPayment(Order order,
                                                    Long customerId,
                                                    String customerPhone,
                                                    String requestedPromoCode,
                                                    Integer pointsToRedeem,
                                                    Long requestedStaffId) {
        Long resolvedStaffId = resolveStaffId(requestedStaffId);
        if (resolvedStaffId != null) {
            order.setStaffId(resolvedStaffId);
        }

        // 1. Gắn hoặc cập nhật khách hàng (bảo toàn khách đã gắn nếu request không truyền)
        Customer customer = resolveCustomer(customerId, customerPhone, true);
        if (customer == null && order.getCustomer() != null) {
            customer = order.getCustomer();
        }
        if (customer != null) {
            order.setCustomer(customer);
        }

        // 2. Đảm bảo subtotal chính xác từ items
        BigDecimal subtotal = order.getItems().stream()
                .map(i -> (i.getUnitPrice().add(i.getModifierTotal() != null ? i.getModifierTotal() : BigDecimal.ZERO))
                        .multiply(BigDecimal.valueOf(i.getQuantity())))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        order.setSubtotal(subtotal);

        // 3. Xử lý & validate chặt Voucher / Promotion (bảo toàn voucher đã gắn nếu request không truyền)
        String promoCode = requestedPromoCode;
        if ((promoCode == null || promoCode.isBlank()) && order.getPromotion() != null) {
            promoCode = order.getPromotion().getCode();
        }
        BigDecimal discountAmount = applyPromotionIfPresent(order, promoCode, subtotal, true);

        // 4. Xử lý điểm tích lũy
        BigDecimal pointsDiscountAmount = applyPointsPreview(order, customer, pointsToRedeem, subtotal, discountAmount);

        // 5. Tổng thanh toán
        BigDecimal totalAmount = subtotal.subtract(discountAmount).subtract(pointsDiscountAmount);
        if (totalAmount.compareTo(BigDecimal.ZERO) < 0) {
            totalAmount = BigDecimal.ZERO;
        }
        order.setTotalAmount(totalAmount);
    }

    private OrderResponse executeCheckoutOnOrder(Order order,
                                                 PaymentMethod paymentMethod,
                                                 Long customerId,
                                                 String customerPhone,
                                                 String requestedPromoCode,
                                                 Integer pointsToRedeem,
                                                 Long requestedStaffId,
                                                 BigDecimal cashReceived,
                                                 String transactionRef,
                                                 String paymentNote,
                                                 boolean releaseReserved) {
        recalculateOrderTotalsForPayment(
                order, customerId, customerPhone, requestedPromoCode, pointsToRedeem, requestedStaffId
        );

        BigDecimal totalAmount = order.getTotalAmount();

        // Validate & tính tiền thối cho phương thức TIỀN MẶT (CASH)
        BigDecimal recordedCashReceived = null;
        BigDecimal changeAmount = BigDecimal.ZERO;
        if (paymentMethod == PaymentMethod.CASH) {
            if (cashReceived != null) {
                if (cashReceived.compareTo(totalAmount) < 0) {
                    throw new BusinessException("Số tiền khách đưa chưa đủ để thanh toán ("
                            + cashReceived.stripTrailingZeros().toPlainString() + "đ < "
                            + totalAmount.stripTrailingZeros().toPlainString() + "đ).");
                }
                recordedCashReceived = cashReceived;
                changeAmount = cashReceived.subtract(totalAmount);
            } else {
                recordedCashReceived = totalAmount;
                changeAmount = BigDecimal.ZERO;
            }
        }

        OrderResponse preCompleteResponse = finalizeOrderAndDeductInventory(order, paymentMethod, releaseReserved);
        Order updated = orderRepository.findById(preCompleteResponse.getId()).orElse(order);

        // Ghi nhận bản ghi thanh toán chuẩn kế toán vào bảng payments
        UserContext ctx = UserContextHolder.getContext();
        String verifiedBy = (ctx != null && ctx.getUsername() != null && !ctx.getUsername().isBlank())
                ? ctx.getUsername()
                : "Staff";

        String resolvedTxRef = transactionRef != null && !transactionRef.isBlank()
                ? transactionRef.trim()
                : (paymentMethod == PaymentMethod.VIETQR ? "VQR-" + updated.getOrderCode() : null);

        Payment payment = Payment.builder()
                .order(updated)
                .paymentMethod(paymentMethod)
                .amount(totalAmount)
                .status(PaymentStatus.PAID)
                .transactionRef(resolvedTxRef)
                .paidAt(LocalDateTime.now())
                .cashReceived(recordedCashReceived)
                .changeAmount(changeAmount)
                .verifiedBy(verifiedBy)
                .note(paymentNote)
                .build();
        Payment savedPayment = paymentRepository.save(payment);

        List<Payment> payments = savedPayment != null ? List.of(savedPayment) : List.of(payment);
        OrderResponse response = mapToOrderResponse(updated, payments);
        publishOrderEvent(response);
        return response;
    }

    private OrderResponse finalizeOrderAndDeductInventory(Order order, PaymentMethod paymentMethod, boolean releaseReserved) {
        order.setPaymentMethod(paymentMethod);
        order.setPaymentStatus(PaymentStatus.PAID);
        order.setStatus(OrderStatus.COMPLETED);

        for (OrderItem item : order.getItems()) {
            if (item.getKdsStatus() != ItemKdsStatus.SERVED) {
                item.setKdsStatus(ItemKdsStatus.SERVED);
            }
        }

        deductInventoryForOrder(order, releaseReserved);
        processLoyaltyAndPromotion(order);

        Order updated = orderRepository.save(order);
        return mapToOrderResponse(updated, Collections.emptyList());
    }

    @Override
    @Transactional
    public Order preparePendingOrderForPayment(Long orderId,
                                               Long tableId,
                                               String tableNumber,
                                               Long staffId,
                                               OrderType orderType,
                                               String note,
                                               Long customerId,
                                               String customerPhone,
                                               String promotionCode,
                                               Integer pointsToRedeem,
                                               List<CreateOrderItemRequest> items) {
        Order order;
        if (orderId != null) {
            order = orderRepository.findById(orderId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + orderId));
            if (order.getStatus() == OrderStatus.COMPLETED) {
                throw new BusinessException("Đơn hàng đã được thanh toán và hoàn tất trước đó.");
            }
            if (order.getStatus() == OrderStatus.CANCELLED) {
                throw new BusinessException("Không thể thanh toán đơn hàng đã bị hủy.");
            }
        } else {
            if (items == null || items.isEmpty()) {
                throw new BusinessException("Danh sách món ăn không được để trống.");
            }
            order = buildNewOrderEntity(tableId, tableNumber, staffId, orderType, note, items);
            reserveInventoryForItems(order.getOrderCode(), order.getItems());
        }

        recalculateOrderTotalsForPayment(order, customerId, customerPhone, promotionCode, pointsToRedeem, staffId);
        return orderRepository.save(order);
    }

    @Override
    @Transactional
    public OrderResponse completeExternalPaidOrder(Order order, PaymentMethod paymentMethod, Payment paidPayment) {
        finalizeOrderAndDeductInventory(order, paymentMethod, true);
        List<Payment> payments = paidPayment != null ? List.of(paidPayment) : Collections.emptyList();
        OrderResponse response = mapToOrderResponse(order, payments);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional(readOnly = true)
    public OrderResponse mapOrderToResponse(Order order) {
        return mapToOrderResponse(order);
    }

    @Override
    @Transactional
    public OrderResponse syncOrderItems(Long id, List<CreateOrderItemRequest> newItems) {
        if (newItems == null || newItems.isEmpty()) {
            throw new BusinessException("Danh sách món ăn đồng bộ không được rỗng.");
        }

        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getStatus() == OrderStatus.COMPLETED || order.getStatus() == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể chỉnh sửa món cho đơn hàng đã hoàn tất hoặc đã bị hủy.");
        }

        // Lưu map trạng thái KDS cũ theo chữ ký món để không mất tiến độ bếp của các món giữ nguyên
        Map<String, Deque<OrderItem>> existingBySignature = new HashMap<>();
        Map<String, DeductItemRequest> oldBomTemplate = new LinkedHashMap<>();
        Map<String, Integer> oldBomQty = new LinkedHashMap<>();
        for (OrderItem oldItem : order.getItems()) {
            String sig = buildItemSignature(oldItem.getProductId(), oldItem.getVariantId(), oldItem.getModifierOptionIds(), oldItem.getNote());
            existingBySignature.computeIfAbsent(sig, k -> new ArrayDeque<>()).add(oldItem);

            String bomKey = buildBomKey(oldItem.getProductId(), oldItem.getVariantId(), oldItem.getModifierOptionIds());
            oldBomQty.merge(bomKey, oldItem.getQuantity(), Integer::sum);
            oldBomTemplate.putIfAbsent(bomKey, DeductItemRequest.builder()
                    .productId(oldItem.getProductId())
                    .variantId(oldItem.getVariantId())
                    .modifierOptionIds(oldItem.getModifierOptionIds() != null
                            ? new HashSet<>(oldItem.getModifierOptionIds())
                            : new HashSet<>())
                    .quantity(0)
                    .build());
        }

        Map<String, DeductItemRequest> newBomTemplate = new LinkedHashMap<>();
        Map<String, Integer> newBomQty = new LinkedHashMap<>();
        for (CreateOrderItemRequest itemReq : newItems) {
            Long pId = resolveProductId(itemReq);
            List<Long> modIds = itemReq.getModifierOptionIds() != null ? itemReq.getModifierOptionIds() : List.of();
            String bomKey = buildBomKey(pId, itemReq.getVariantId(), modIds);
            newBomQty.merge(bomKey, itemReq.getQuantity(), Integer::sum);
            newBomTemplate.putIfAbsent(bomKey, DeductItemRequest.builder()
                    .productId(pId)
                    .variantId(itemReq.getVariantId())
                    .modifierOptionIds(new HashSet<>(modIds))
                    .quantity(0)
                    .build());
        }

        List<DeductItemRequest> toReserve = new ArrayList<>();
        List<DeductItemRequest> toRelease = new ArrayList<>();
        Set<String> allBomKeys = new LinkedHashSet<>();
        allBomKeys.addAll(oldBomQty.keySet());
        allBomKeys.addAll(newBomQty.keySet());
        for (String key : allBomKeys) {
            int delta = newBomQty.getOrDefault(key, 0) - oldBomQty.getOrDefault(key, 0);
            if (delta > 0) {
                DeductItemRequest tpl = newBomTemplate.get(key);
                toReserve.add(DeductItemRequest.builder()
                        .productId(tpl.getProductId())
                        .variantId(tpl.getVariantId())
                        .modifierOptionIds(tpl.getModifierOptionIds())
                        .quantity(delta)
                        .build());
            } else if (delta < 0) {
                DeductItemRequest tpl = oldBomTemplate.get(key);
                toRelease.add(DeductItemRequest.builder()
                        .productId(tpl.getProductId())
                        .variantId(tpl.getVariantId())
                        .modifierOptionIds(tpl.getModifierOptionIds())
                        .quantity(-delta)
                        .build());
            }
        }

        if (!toReserve.isEmpty()) {
            callReserveInventory(order.getOrderCode(), toReserve);
        }
        if (!toRelease.isEmpty()) {
            callReleaseInventory(order.getOrderCode(), toRelease);
        }

        order.getItems().clear();
        BigDecimal newSubtotal = BigDecimal.ZERO;
        boolean hasNewOrIncreasedKitchenItem = false;

        for (CreateOrderItemRequest itemReq : newItems) {
            Long productId = itemReq.getProductId();
            if (productId == null && itemReq.getItemId() != null) {
                try {
                    productId = Long.parseLong(itemReq.getItemId());
                } catch (NumberFormatException ignored) {
                }
            }
            List<Long> modIds = itemReq.getModifierOptionIds() != null ? itemReq.getModifierOptionIds() : List.of();
            String sig = buildItemSignature(productId, itemReq.getVariantId(), modIds, itemReq.getNote());

            Deque<OrderItem> matchedQueue = existingBySignature.get(sig);
            OrderItem prev = (matchedQueue != null && !matchedQueue.isEmpty()) ? matchedQueue.pollFirst() : null;

            ItemKdsStatus kdsStatus = ItemKdsStatus.PENDING;
            if (prev != null) {
                if (itemReq.getQuantity() <= prev.getQuantity()) {
                    kdsStatus = prev.getKdsStatus() != null ? prev.getKdsStatus() : ItemKdsStatus.PENDING;
                } else {
                    hasNewOrIncreasedKitchenItem = true;
                    kdsStatus = prev.getKdsStatus() == ItemKdsStatus.SERVED ? ItemKdsStatus.COOKING
                            : (prev.getKdsStatus() != null ? prev.getKdsStatus() : ItemKdsStatus.PENDING);
                }
            } else {
                hasNewOrIncreasedKitchenItem = true;
            }

            OrderItem rebuilt = buildOrderItemEntity(itemReq, kdsStatus);
            if (prev != null && prev.getCreatedAt() != null) {
                rebuilt.setCreatedAt(prev.getCreatedAt());
            }
            newSubtotal = newSubtotal.add(rebuilt.getTotalPrice());
            order.addItem(rebuilt);
        }

        order.setSubtotal(newSubtotal);

        BigDecimal discountAmount = BigDecimal.ZERO;
        if (order.getPromotion() != null) {
            Promotion promotion = order.getPromotion();
            BigDecimal calculated = newSubtotal.multiply(promotion.getDiscountPercent())
                    .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
            if (promotion.getMaxDiscountAmount() != null && calculated.compareTo(promotion.getMaxDiscountAmount()) > 0) {
                calculated = promotion.getMaxDiscountAmount();
            }
            discountAmount = calculated;
        }
        order.setDiscountAmount(discountAmount);

        BigDecimal pointsDiscount = order.getPointsDiscountAmount() != null ? order.getPointsDiscountAmount() : BigDecimal.ZERO;
        BigDecimal totalAmount = newSubtotal.subtract(discountAmount).subtract(pointsDiscount);
        if (totalAmount.compareTo(BigDecimal.ZERO) < 0) {
            totalAmount = BigDecimal.ZERO;
        }
        order.setTotalAmount(totalAmount);

        if (hasNewOrIncreasedKitchenItem && (order.getStatus() == OrderStatus.READY || order.getStatus() == OrderStatus.SERVED)) {
            order.setStatus(OrderStatus.PREPARING);
        }

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    private String buildItemSignature(Long productId, Long variantId, List<Long> modifierIds, String note) {
        String mods = modifierIds == null ? "" : modifierIds.stream()
                .sorted()
                .map(String::valueOf)
                .collect(Collectors.joining(","));
        return (productId != null ? productId : "null") + "|"
                + (variantId != null ? variantId : "null") + "|"
                + mods + "|"
                + (note != null ? note.trim() : "");
    }

    @Override
    @Transactional
    public OrderResponse refundOrder(Long id, RefundOrderRequest request) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getStatus() != OrderStatus.COMPLETED || order.getPaymentStatus() != PaymentStatus.PAID) {
            throw new BusinessException("Chỉ hỗ trợ hoàn tiền cho đơn hàng đã hoàn tất và đã thanh toán (PAID).");
        }

        order.setPaymentStatus(PaymentStatus.REFUNDED);

        UserContext ctx = UserContextHolder.getContext();
        String verifiedBy = (ctx != null && ctx.getUsername() != null && !ctx.getUsername().isBlank())
                ? ctx.getUsername()
                : "Admin";

        String refundNote = "Hoàn tiền: " + request.getReason().trim()
                + (request.isRestoreInventory() ? " (Đã đánh dấu kiểm tra kho nguyên liệu)" : "");

        Payment refundPayment = Payment.builder()
                .order(order)
                .paymentMethod(order.getPaymentMethod() != null ? order.getPaymentMethod() : PaymentMethod.CASH)
                .amount(order.getTotalAmount() != null ? order.getTotalAmount().negate() : BigDecimal.ZERO)
                .status(PaymentStatus.REFUNDED)
                .transactionRef("REFUND-" + order.getOrderCode())
                .paidAt(LocalDateTime.now())
                .changeAmount(BigDecimal.ZERO)
                .verifiedBy(verifiedBy)
                .note(refundNote)
                .build();
        paymentRepository.save(refundPayment);

        // Hoàn tác khuyến mãi & điểm thưởng
        if (order.getPromotion() != null) {
            Promotion promo = order.getPromotion();
            int currentUsed = promo.getUsedCount() != null ? promo.getUsedCount() : 0;
            promo.setUsedCount(Math.max(0, currentUsed - 1));
            promotionRepository.save(promo);
        }

        if (order.getCustomer() != null) {
            Customer customer = order.getCustomer();
            List<PointTransaction> pointTxs = pointTransactionRepository.findByOrderId(order.getId());
            for (PointTransaction tx : pointTxs) {
                if ("EARN".equalsIgnoreCase(tx.getType()) && tx.getPointsChange() != null && tx.getPointsChange() > 0) {
                    int currentPts = customer.getCurrentPoints() != null ? customer.getCurrentPoints() : 0;
                    customer.setCurrentPoints(Math.max(0, currentPts - tx.getPointsChange()));
                    pointTransactionRepository.save(PointTransaction.builder()
                            .customer(customer)
                            .order(order)
                            .pointsChange(-tx.getPointsChange())
                            .type("REFUND")
                            .build());
                } else if ("REDEEM".equalsIgnoreCase(tx.getType()) && tx.getPointsChange() != null && tx.getPointsChange() < 0) {
                    int refundedPts = Math.abs(tx.getPointsChange());
                    int currentPts = customer.getCurrentPoints() != null ? customer.getCurrentPoints() : 0;
                    customer.setCurrentPoints(currentPts + refundedPts);
                    pointTransactionRepository.save(PointTransaction.builder()
                            .customer(customer)
                            .order(order)
                            .pointsChange(refundedPts)
                            .type("REFUND")
                            .build());
                }
            }

            if (order.getTotalAmount() != null && order.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
                BigDecimal currentSpent = customer.getTotalSpent() != null ? customer.getTotalSpent() : BigDecimal.ZERO;
                BigDecimal updatedSpent = currentSpent.subtract(order.getTotalAmount());
                customer.setTotalSpent(updatedSpent.compareTo(BigDecimal.ZERO) < 0 ? BigDecimal.ZERO : updatedSpent);
            }
            customerRepository.save(customer);
        }

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse addItemsToOrder(Long id, List<CreateOrderItemRequest> newItems) {
        return addItemsToOrder(id, newItems, null);
    }

    @Override
    @Transactional
    public OrderResponse addItemsToOrder(Long id, List<CreateOrderItemRequest> newItems, String promotionCode) {
        if (newItems == null || newItems.isEmpty()) {
            throw new BusinessException("Danh sách món ăn thêm mới không được rỗng.");
        }

        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getStatus() == OrderStatus.COMPLETED || order.getStatus() == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể thêm món vào đơn hàng đã hoàn tất hoặc đã bị hủy.");
        }

        BigDecimal addedSubtotal = BigDecimal.ZERO;
        List<OrderItem> addedItems = new ArrayList<>();

        for (CreateOrderItemRequest itemReq : newItems) {
            BigDecimal modifierTotal = itemReq.getModifierTotal() != null ? itemReq.getModifierTotal() : BigDecimal.ZERO;
            BigDecimal itemTotal = itemReq.getBasePrice().add(modifierTotal)
                    .multiply(BigDecimal.valueOf(itemReq.getQuantity()));
            addedSubtotal = addedSubtotal.add(itemTotal);

            String toppingsStr = itemReq.getToppings() != null && !itemReq.getToppings().isEmpty()
                    ? String.join(", ", itemReq.getToppings())
                    : null;

            Long productId = itemReq.getProductId();
            if (productId == null && itemReq.getItemId() != null) {
                try {
                    productId = Long.parseLong(itemReq.getItemId());
                } catch (NumberFormatException ignored) {
                }
            }

            List<Long> modifierOptionIds = itemReq.getModifierOptionIds() != null
                    ? new ArrayList<>(itemReq.getModifierOptionIds())
                    : new ArrayList<>();

            String itemIdStr = itemReq.getItemId() != null
                    ? itemReq.getItemId()
                    : (productId != null ? String.valueOf(productId) : null);

            OrderItem orderItem = OrderItem.builder()
                    .productId(productId)
                    .variantId(itemReq.getVariantId())
                    .modifierOptionIds(modifierOptionIds)
                    .itemId(itemIdStr)
                    .name(itemReq.getName())
                    .quantity(itemReq.getQuantity())
                    .unitPrice(itemReq.getBasePrice())
                    .totalPrice(itemTotal)
                    .modifierTotal(modifierTotal)
                    .toppings(toppingsStr)
                    .sweetness(itemReq.getSweetness())
                    .note(itemReq.getNote())
                    .kdsStatus(ItemKdsStatus.PENDING)
                    .build();

            order.addItem(orderItem);
            addedItems.add(orderItem);
        }

        reserveInventoryForItems(order.getOrderCode(), addedItems);

        BigDecimal newSubtotal = (order.getSubtotal() != null ? order.getSubtotal() : BigDecimal.ZERO).add(addedSubtotal);
        order.setSubtotal(newSubtotal);

        // Tính lại chiết khấu voucher nếu có mã mới truyền lên hoặc đơn đã gắn mã từ trước
        BigDecimal discountAmount = BigDecimal.ZERO;
        if (promotionCode != null && !promotionCode.isBlank()) {
            discountAmount = applyPromotionIfPresent(order, promotionCode, newSubtotal, false);
        } else if (order.getPromotion() != null) {
            Promotion promotion = order.getPromotion();
            BigDecimal calculated = newSubtotal.multiply(promotion.getDiscountPercent())
                    .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
            if (promotion.getMaxDiscountAmount() != null && calculated.compareTo(promotion.getMaxDiscountAmount()) > 0) {
                calculated = promotion.getMaxDiscountAmount();
            }
            discountAmount = calculated;
            order.setDiscountAmount(discountAmount);
        } else {
            order.setDiscountAmount(discountAmount);
        }

        BigDecimal pointsDiscount = order.getPointsDiscountAmount() != null ? order.getPointsDiscountAmount() : BigDecimal.ZERO;
        BigDecimal totalAmount = newSubtotal.subtract(discountAmount).subtract(pointsDiscount);
        if (totalAmount.compareTo(BigDecimal.ZERO) < 0) {
            totalAmount = BigDecimal.ZERO;
        }
        order.setTotalAmount(totalAmount);

        // Nếu đơn hàng đang ở trạng thái READY, chuyển về PREPARING vì có món mới cần chế biến
        if (order.getStatus() == OrderStatus.READY) {
            order.setStatus(OrderStatus.PREPARING);
        }

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse updateOrderItemKdsStatus(Long orderId, Long itemId, ItemKdsStatus status) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + orderId));

        OrderItem targetItem = order.getItems().stream()
                .filter(i -> i.getId() != null && i.getId().equals(itemId))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy món ăn với ID " + itemId + " trong đơn hàng " + orderId));

        targetItem.setKdsStatus(status);

        boolean allReadyOrServed = order.getItems().stream()
                .allMatch(i -> i.getKdsStatus() == ItemKdsStatus.READY || i.getKdsStatus() == ItemKdsStatus.SERVED);
        boolean anyCooking = order.getItems().stream()
                .anyMatch(i -> i.getKdsStatus() == ItemKdsStatus.COOKING);

        if (allReadyOrServed) {
            if (order.getStatus() != OrderStatus.COMPLETED && order.getStatus() != OrderStatus.CANCELLED) {
                order.setStatus(OrderStatus.READY);
            }
        } else if (anyCooking) {
            if (order.getStatus() == OrderStatus.PENDING || order.getStatus() == OrderStatus.CONFIRMED) {
                order.setStatus(OrderStatus.PREPARING);
            }
        }

        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse updatePayment(Long id, UpdatePaymentRequest request) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getStatus() == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể cập nhật thanh toán cho đơn hàng đã bị hủy.");
        }

        order.setPaymentStatus(request.getPaymentStatus());
        if (request.getPaymentMethod() != null) {
            order.setPaymentMethod(request.getPaymentMethod());
        }
        Order updated = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(updated);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public void cancelOrder(Long id) {
        cancelOrder(id, "Hủy theo yêu cầu của nhân viên/khách hàng");
    }

    @Override
    @Transactional
    public void cancelOrder(Long id, String reason) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));

        if (order.getPaymentStatus() == PaymentStatus.PAID) {
            throw new BusinessException("Không thể hủy đơn hàng đã thanh toán. Vui lòng sử dụng chức năng hoàn tiền.");
        }

        if (order.getStatus() == OrderStatus.COMPLETED) {
            throw new BusinessException("Không thể hủy đơn hàng đã hoàn tất và thanh toán.");
        }

        if (order.getStatus() != OrderStatus.CANCELLED) {
            releaseInventoryForItems(order.getOrderCode(), order.getItems());
        }

        order.setStatus(OrderStatus.CANCELLED);
        order.setCancelReason(reason);

        UserContext ctx = UserContextHolder.getContext();
        order.setCancelledBy(ctx != null && ctx.getUsername() != null ? ctx.getUsername() : "Staff");

        Order saved = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(saved);
        publishOrderEvent(response);
    }

    @Override
    @Transactional
    public OrderResponse transferTable(Long id, TransferTableRequest request) {
        Order order = findActiveOrderOrThrow(id, "chuyển bàn");
        String targetTable = request.getTargetTableNumber().trim();
        if (targetTable.equals(order.getTableNumber())) {
            throw new BusinessException("Bàn đích phải khác bàn hiện tại.");
        }
        ensureTableHasNoActiveOrder(targetTable);

        order.setTableNumber(targetTable);
        order.setTableId(null);

        Order saved = orderRepository.save(order);
        OrderResponse response = mapToOrderResponse(saved);
        publishOrderEvent(response);
        return response;
    }

    @Override
    @Transactional
    public OrderResponse mergeOrders(Long sourceOrderId, MergeTableRequest request) {
        Long targetOrderId = request.getTargetOrderId();
        if (sourceOrderId.equals(targetOrderId)) {
            throw new BusinessException("Không thể gộp đơn hàng vào chính nó.");
        }

        Order source = findActiveOrderOrThrow(sourceOrderId, "gộp bàn");
        Order target = findActiveOrderOrThrow(targetOrderId, "gộp bàn");

        boolean hasUnfinishedKitchenItem = false;
        List<OrderItem> itemsToMove = new ArrayList<>(source.getItems());
        source.getItems().clear();
        for (OrderItem item : itemsToMove) {
            if (item.getKdsStatus() == ItemKdsStatus.PENDING || item.getKdsStatus() == ItemKdsStatus.COOKING) {
                hasUnfinishedKitchenItem = true;
            }
            target.addItem(item);
        }

        recalculateOrderTotals(target);
        if (hasUnfinishedKitchenItem && (target.getStatus() == OrderStatus.READY || target.getStatus() == OrderStatus.SERVED)) {
            target.setStatus(OrderStatus.PREPARING);
        }

        source.setStatus(OrderStatus.CANCELLED);
        source.setCancelReason("Gộp sang bàn " + target.getTableNumber());
        UserContext ctx = UserContextHolder.getContext();
        source.setCancelledBy(ctx != null && ctx.getUsername() != null ? ctx.getUsername() : "Staff");
        source.setSubtotal(BigDecimal.ZERO);
        source.setDiscountAmount(BigDecimal.ZERO);
        source.setPointsDiscountAmount(BigDecimal.ZERO);
        source.setTotalAmount(BigDecimal.ZERO);

        Order savedSource = orderRepository.save(source);
        Order savedTarget = orderRepository.save(target);

        publishOrderEvent(mapToOrderResponse(savedSource));
        OrderResponse targetResponse = mapToOrderResponse(savedTarget);
        publishOrderEvent(targetResponse);
        return targetResponse;
    }

    @Override
    @Transactional
    public SplitOrderResponse splitOrder(Long sourceOrderId, SplitOrderRequest request) {
        Order source = findActiveOrderOrThrow(sourceOrderId, "tách bàn");
        String targetTable = request.getTargetTableNumber().trim();
        if (targetTable.equals(source.getTableNumber())) {
            throw new BusinessException("Bàn đích phải khác bàn hiện tại.");
        }
        ensureTableHasNoActiveOrder(targetTable);

        Map<Long, OrderItem> sourceItemsById = source.getItems().stream()
                .filter(item -> item.getId() != null)
                .collect(Collectors.toMap(OrderItem::getId, item -> item, (a, b) -> a));

        Map<Long, Integer> splitQuantities = new LinkedHashMap<>();
        for (SplitOrderItemRequest itemReq : request.getItems()) {
            Long itemId = itemReq.getOrderItemId();
            if (splitQuantities.containsKey(itemId)) {
                throw new BusinessException("Món ăn bị trùng lặp trong yêu cầu tách bàn (ID: " + itemId + ").");
            }
            OrderItem sourceItem = sourceItemsById.get(itemId);
            if (sourceItem == null) {
                throw new BusinessException("Không tìm thấy món ăn với ID " + itemId + " trong đơn hàng.");
            }
            int qty = itemReq.getQuantity();
            if (qty < 1 || qty > sourceItem.getQuantity()) {
                throw new BusinessException("Số lượng tách không hợp lệ cho món '" + sourceItem.getName() + "'.");
            }
            splitQuantities.put(itemId, qty);
        }

        int remainingUnits = 0;
        for (OrderItem sourceItem : source.getItems()) {
            int splitQty = sourceItem.getId() != null ? splitQuantities.getOrDefault(sourceItem.getId(), 0) : 0;
            remainingUnits += (sourceItem.getQuantity() - splitQty);
        }
        if (remainingUnits <= 0) {
            throw new BusinessException("Không thể tách toàn bộ món sang bàn mới. Vui lòng sử dụng chức năng Chuyển bàn.");
        }

        Order target = Order.builder()
                .orderCode(generateOrderCode())
                .tableNumber(targetTable)
                .staffId(resolveStaffId(source.getStaffId()))
                .orderType(OrderType.DINE_IN)
                .status(source.getStatus())
                .note(source.getNote())
                .build();

        List<OrderItem> itemsToRemoveFromSource = new ArrayList<>();
        for (OrderItem sourceItem : source.getItems()) {
            Integer splitQty = sourceItem.getId() != null ? splitQuantities.get(sourceItem.getId()) : null;
            if (splitQty == null || splitQty <= 0) {
                continue;
            }
            OrderItem splitItem = cloneOrderItemWithQuantity(sourceItem, splitQty);
            target.addItem(splitItem);

            int remainingQty = sourceItem.getQuantity() - splitQty;
            if (remainingQty == 0) {
                itemsToRemoveFromSource.add(sourceItem);
            } else {
                sourceItem.setQuantity(remainingQty);
                sourceItem.setTotalPrice(calculateOrderItemTotal(sourceItem.getUnitPrice(), sourceItem.getModifierTotal(), remainingQty));
            }
        }
        source.getItems().removeAll(itemsToRemoveFromSource);

        recalculateOrderTotals(source);
        recalculateOrderTotals(target);

        Order savedSource = orderRepository.save(source);
        Order savedTarget = orderRepository.save(target);

        OrderResponse sourceResponse = mapToOrderResponse(savedSource);
        OrderResponse targetResponse = mapToOrderResponse(savedTarget);
        publishOrderEvent(sourceResponse);
        publishOrderEvent(targetResponse);

        return SplitOrderResponse.builder()
                .sourceOrder(sourceResponse)
                .targetOrder(targetResponse)
                .build();
    }

    private Order findActiveOrderOrThrow(Long id, String actionLabel) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng với ID: " + id));
        if (order.getStatus() == OrderStatus.COMPLETED || order.getStatus() == OrderStatus.CANCELLED) {
            throw new BusinessException("Không thể " + actionLabel + " cho đơn hàng đã hoàn tất hoặc đã bị hủy.");
        }
        return order;
    }

    private void ensureTableHasNoActiveOrder(String tableNumber) {
        List<Order> activeOrders = orderRepository.findByTableNumberAndStatusNotIn(
                tableNumber, List.of(OrderStatus.COMPLETED, OrderStatus.CANCELLED));
        if (activeOrders != null && !activeOrders.isEmpty()) {
            throw new BusinessException("Bàn " + tableNumber + " hiện đang có đơn hàng hoạt động.");
        }
    }

    private OrderItem cloneOrderItemWithQuantity(OrderItem sourceItem, int quantity) {
        BigDecimal unitPrice = sourceItem.getUnitPrice() != null ? sourceItem.getUnitPrice() : BigDecimal.ZERO;
        BigDecimal modifierTotal = sourceItem.getModifierTotal() != null ? sourceItem.getModifierTotal() : BigDecimal.ZERO;
        List<Long> modIds = sourceItem.getModifierOptionIds() != null
                ? new ArrayList<>(sourceItem.getModifierOptionIds())
                : new ArrayList<>();
        return OrderItem.builder()
                .productId(sourceItem.getProductId())
                .variantId(sourceItem.getVariantId())
                .modifierOptionIds(modIds)
                .itemId(sourceItem.getItemId())
                .name(sourceItem.getName())
                .quantity(quantity)
                .unitPrice(unitPrice)
                .modifierTotal(modifierTotal)
                .totalPrice(calculateOrderItemTotal(unitPrice, modifierTotal, quantity))
                .toppings(sourceItem.getToppings())
                .sweetness(sourceItem.getSweetness())
                .note(sourceItem.getNote())
                .kdsStatus(sourceItem.getKdsStatus() != null ? sourceItem.getKdsStatus() : ItemKdsStatus.PENDING)
                .createdAt(sourceItem.getCreatedAt())
                .build();
    }

    private BigDecimal calculateOrderItemTotal(BigDecimal unitPrice, BigDecimal modifierTotal, int quantity) {
        BigDecimal safeUnit = unitPrice != null ? unitPrice : BigDecimal.ZERO;
        BigDecimal safeMod = modifierTotal != null ? modifierTotal : BigDecimal.ZERO;
        return safeUnit.add(safeMod).multiply(BigDecimal.valueOf(quantity));
    }

    private void recalculateOrderTotals(Order order) {
        BigDecimal subtotal = BigDecimal.ZERO;
        for (OrderItem item : order.getItems()) {
            BigDecimal itemTotal = item.getTotalPrice() != null
                    ? item.getTotalPrice()
                    : calculateOrderItemTotal(item.getUnitPrice(), item.getModifierTotal(), item.getQuantity());
            subtotal = subtotal.add(itemTotal);
        }
        order.setSubtotal(subtotal);

        BigDecimal discountAmount = BigDecimal.ZERO;
        if (order.getPromotion() != null) {
            Promotion promotion = order.getPromotion();
            BigDecimal calculated = subtotal.multiply(promotion.getDiscountPercent())
                    .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
            if (promotion.getMaxDiscountAmount() != null && calculated.compareTo(promotion.getMaxDiscountAmount()) > 0) {
                calculated = promotion.getMaxDiscountAmount();
            }
            discountAmount = calculated;
        }
        order.setDiscountAmount(discountAmount);

        BigDecimal pointsDiscount = order.getPointsDiscountAmount() != null ? order.getPointsDiscountAmount() : BigDecimal.ZERO;
        BigDecimal totalAmount = subtotal.subtract(discountAmount).subtract(pointsDiscount);
        if (totalAmount.compareTo(BigDecimal.ZERO) < 0) {
            totalAmount = BigDecimal.ZERO;
        }
        order.setTotalAmount(totalAmount);
    }

    @Override
    @Transactional(readOnly = true)
    public SalesStatisticsResponse getSalesStatistics(String period) {
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime start;
        LocalDateTime end = now;

        String p = period != null ? period.toLowerCase().trim() : "today";
        switch (p) {
            case "yesterday":
                start = now.minusDays(1).with(LocalTime.MIN);
                end = now.minusDays(1).with(LocalTime.MAX);
                break;
            case "week":
                start = now.minusDays(7).with(LocalTime.MIN);
                break;
            case "month":
                start = now.withDayOfMonth(1).with(LocalTime.MIN);
                break;
            case "today":
            default:
                start = now.with(LocalTime.MIN);
                break;
        }

        List<Order> completedOrders = orderRepository.findCompletedOrdersBetween(OrderStatus.COMPLETED, start, end)
                .stream()
                .filter(o -> o.getPaymentStatus() != PaymentStatus.REFUNDED)
                .collect(Collectors.toList());

        BigDecimal totalRevenue = BigDecimal.ZERO;
        long totalOrders = completedOrders.size();

        Map<String, ItemAggregator> topItemMap = new HashMap<>();
        Map<Integer, SalesStatisticsResponse.HourlyRevenueDto> hourlyMap = new HashMap<>();

        for (int h = 0; h < 24; h++) {
            hourlyMap.put(h, SalesStatisticsResponse.HourlyRevenueDto.builder()
                    .hour(h)
                    .revenue(BigDecimal.ZERO)
                    .orderCount(0)
                    .build());
        }

        for (Order order : completedOrders) {
            BigDecimal amt = order.getTotalAmount() != null ? order.getTotalAmount() : BigDecimal.ZERO;
            totalRevenue = totalRevenue.add(amt);

            int hour = order.getCreatedAt() != null ? order.getCreatedAt().getHour() : 0;
            SalesStatisticsResponse.HourlyRevenueDto hrDto = hourlyMap.get(hour);
            if (hrDto != null) {
                hrDto.setRevenue(hrDto.getRevenue().add(amt));
                hrDto.setOrderCount(hrDto.getOrderCount() + 1);
            }

            if (order.getItems() != null) {
                for (OrderItem item : order.getItems()) {
                    String name = item.getName();
                    int qty = item.getQuantity() != null ? item.getQuantity() : 1;
                    BigDecimal price = item.getTotalPrice() != null ? item.getTotalPrice() : BigDecimal.ZERO;

                    topItemMap.compute(name, (k, v) -> {
                        if (v == null) {
                            return new ItemAggregator(name, qty, price);
                        }
                        v.quantity += qty;
                        v.revenue = v.revenue.add(price);
                        return v;
                    });
                }
            }
        }

        BigDecimal averageOrderValue = totalOrders > 0
                ? totalRevenue.divide(BigDecimal.valueOf(totalOrders), 0, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        List<SalesStatisticsResponse.TopSellingItemDto> topSellingItems = topItemMap.values().stream()
                .sorted((a, b) -> Long.compare(b.quantity, a.quantity))
                .limit(10)
                .map(b -> SalesStatisticsResponse.TopSellingItemDto.builder()
                        .name(b.name)
                        .quantity(b.quantity)
                        .revenue(b.revenue)
                        .build())
                .collect(Collectors.toList());

        List<SalesStatisticsResponse.HourlyRevenueDto> hourlyRevenue = new ArrayList<>(hourlyMap.values());
        hourlyRevenue.sort(Comparator.comparingInt(SalesStatisticsResponse.HourlyRevenueDto::getHour));

        return SalesStatisticsResponse.builder()
                .totalRevenue(totalRevenue)
                .totalOrders(totalOrders)
                .averageOrderValue(averageOrderValue)
                .topSellingItems(topSellingItems)
                .hourlyRevenue(hourlyRevenue)
                .build();
    }

    private static class ItemAggregator {
        String name;
        long quantity;
        BigDecimal revenue;

        ItemAggregator(String name, long quantity, BigDecimal revenue) {
            this.name = name;
            this.quantity = quantity;
            this.revenue = revenue;
        }
    }

    /**
     * Xử lý tích điểm và tăng số lượt dùng mã khuyến mãi khi đơn hoàn tất
     */
    private void processLoyaltyAndPromotion(Order order) {
        // 1. Cập nhật lượt dùng khuyến mãi
        if (order.getPromotion() != null) {
            Promotion promo = order.getPromotion();
            promo.setUsedCount((promo.getUsedCount() != null ? promo.getUsedCount() : 0) + 1);
            promotionRepository.save(promo);
        }

        // 2. Cập nhật tích / trừ điểm khách hàng
        if (order.getCustomer() != null) {
            Customer customer = order.getCustomer();

            // Nếu đơn có trừ điểm thưởng
            if (order.getPointsDiscountAmount() != null && order.getPointsDiscountAmount().compareTo(BigDecimal.ZERO) > 0) {
                int pointsRedeemed = order.getPointsDiscountAmount()
                        .divide(BigDecimal.valueOf(1000), 0, RoundingMode.FLOOR).intValue();
                if (pointsRedeemed > 0) {
                    customer.setCurrentPoints(Math.max(0, customer.getCurrentPoints() - pointsRedeemed));
                    pointTransactionRepository.save(PointTransaction.builder()
                            .customer(customer)
                            .order(order)
                            .pointsChange(-pointsRedeemed)
                            .type("REDEEM")
                            .build());
                }
            }

            // Tích điểm thưởng cho đơn hoàn tất: 1% giá trị thanh toán thực tế (1 điểm = 1.000đ -> 100.000đ = 1 điểm)
            if (order.getTotalAmount() != null && order.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
                int earnedPoints = order.getTotalAmount()
                        .divide(BigDecimal.valueOf(100000), 0, RoundingMode.FLOOR).intValue();
                if (earnedPoints > 0) {
                    customer.setCurrentPoints((customer.getCurrentPoints() != null ? customer.getCurrentPoints() : 0) + earnedPoints);
                    pointTransactionRepository.save(PointTransaction.builder()
                            .customer(customer)
                            .order(order)
                            .pointsChange(earnedPoints)
                            .type("EARN")
                            .build());
                }

                // Cập nhật tổng chi tiêu
                BigDecimal currentSpent = customer.getTotalSpent() != null ? customer.getTotalSpent() : BigDecimal.ZERO;
                customer.setTotalSpent(currentSpent.add(order.getTotalAmount()));
            }

            customerRepository.save(customer);
        }
    }

    private Long resolveProductId(CreateOrderItemRequest itemReq) {
        if (itemReq.getProductId() != null) {
            return itemReq.getProductId();
        }
        if (itemReq.getItemId() != null) {
            try {
                return Long.parseLong(itemReq.getItemId());
            } catch (NumberFormatException ignored) {
            }
        }
        return null;
    }

    private String buildBomKey(Long productId, Long variantId, Collection<Long> modifierOptionIds) {
        String mods = (modifierOptionIds == null || modifierOptionIds.isEmpty())
                ? ""
                : modifierOptionIds.stream().sorted().map(String::valueOf).collect(Collectors.joining(","));
        return (productId != null ? productId : "null") + ":"
                + (variantId != null ? variantId : "null") + ":"
                + mods;
    }

    private List<DeductItemRequest> buildDeductItemRequests(List<OrderItem> items) {
        if (items == null || items.isEmpty()) {
            return Collections.emptyList();
        }
        return items.stream()
                .filter(item -> item.getProductId() != null)
                .map(item -> DeductItemRequest.builder()
                        .productId(item.getProductId())
                        .variantId(item.getVariantId())
                        .modifierOptionIds(item.getModifierOptionIds() != null
                                ? new HashSet<>(item.getModifierOptionIds())
                                : new HashSet<>())
                        .quantity(item.getQuantity())
                        .build())
                .collect(Collectors.toList());
    }

    private void reserveInventoryForItems(String orderCode, List<OrderItem> items) {
        List<DeductItemRequest> requests = buildDeductItemRequests(items);
        if (!requests.isEmpty()) {
            callReserveInventory(orderCode, requests);
        }
    }

    private void releaseInventoryForItems(String orderCode, List<OrderItem> items) {
        List<DeductItemRequest> requests = buildDeductItemRequests(items);
        if (!requests.isEmpty()) {
            callReleaseInventory(orderCode, requests);
        }
    }

    private void callReserveInventory(String orderCode, List<DeductItemRequest> items) {
        DeductInventoryRequest request = DeductInventoryRequest.builder()
                .orderCode(orderCode)
                .items(items)
                .build();
        try {
            ApiResponse<DeductInventoryResponse> response = inventoryClient.reserveInventory(request);
            log.info("Giữ chỗ tồn kho thành công cho đơn {}: {}", orderCode,
                    response != null ? response.getMessage() : "OK");
        } catch (FeignException e) {
            String errorMsg = extractErrorMessage(e);
            log.error("Không đủ tồn kho khi giữ chỗ cho đơn {}: {}", orderCode, errorMsg);
            throw new BusinessException("Không thể đặt món: " + errorMsg, e);
        } catch (Exception e) {
            log.error("Lỗi không mong muốn khi giữ chỗ tồn kho cho đơn {}: {}", orderCode, e.getMessage());
            throw new BusinessException("Lỗi kết nối tới Catalog & Inventory Service: " + e.getMessage(), e);
        }
    }

    private void callReleaseInventory(String orderCode, List<DeductItemRequest> items) {
        DeductInventoryRequest request = DeductInventoryRequest.builder()
                .orderCode(orderCode)
                .items(items)
                .build();
        try {
            ApiResponse<DeductInventoryResponse> response = inventoryClient.releaseInventory(request);
            log.info("Giải phóng giữ chỗ tồn kho thành công cho đơn {}: {}", orderCode,
                    response != null ? response.getMessage() : "OK");
        } catch (FeignException e) {
            String errorMsg = extractErrorMessage(e);
            log.warn("Không thể giải phóng giữ chỗ tồn kho cho đơn {}: {}", orderCode, errorMsg);
        } catch (Exception e) {
            log.warn("Lỗi kết nối khi giải phóng giữ chỗ tồn kho cho đơn {}: {}", orderCode, e.getMessage());
        }
    }

    /**
     * Thực hiện trừ kho tự động qua FeignClient gọi catalog-inventory-service
     */
    private void deductInventoryForOrder(Order order, boolean releaseReserved) {
        List<DeductItemRequest> items = buildDeductItemRequests(order.getItems());
        if (items.isEmpty()) {
            log.warn("Đơn hàng {} không có món ăn nào để trừ kho", order.getOrderCode());
            return;
        }

        DeductInventoryRequest deductRequest = DeductInventoryRequest.builder()
                .orderCode(order.getOrderCode())
                .items(items)
                .releaseReserved(releaseReserved)
                .build();

        try {
            log.info("Bắt đầu gọi API trừ kho cho đơn hàng {} với {} món ăn", order.getOrderCode(), items.size());
            ApiResponse<DeductInventoryResponse> response = inventoryClient.deductInventory(deductRequest);
            log.info("Trừ kho tự động thành công cho đơn hàng: {}. Phản hồi: {}", order.getOrderCode(),
                    response != null ? response.getMessage() : "OK");
        } catch (FeignException e) {
            String errorMsg = extractErrorMessage(e);
            log.error("Lỗi tồn kho khi trừ kho cho đơn {}: {}", order.getOrderCode(), errorMsg);
            // Xử lý Idempotency: nếu đơn hàng đã được trừ kho trước đó thì không chặn hoàn tất đơn hàng
            if (errorMsg != null && errorMsg.contains("đã được trừ kho trước đó")) {
                log.info("Đơn hàng {} đã được trừ kho trước đó (Idempotent call). Tiếp tục hoàn tất đơn hàng.", order.getOrderCode());
                return;
            }
            throw new BusinessException("Không thể hoàn tất đơn hàng: " + errorMsg, e);
        } catch (Exception e) {
            log.error("Lỗi không mong muốn khi gọi catalog-inventory-service cho đơn {}: {}", order.getOrderCode(),
                    e.getMessage());
            throw new BusinessException("Lỗi kết nối tới Catalog & Inventory Service: " + e.getMessage(), e);
        }
    }

    private String extractErrorMessage(FeignException e) {
        try {
            if (e.contentUTF8() != null && !e.contentUTF8().isBlank()) {
                JsonNode root = objectMapper.readTree(e.contentUTF8());
                // Ưu tiên đọc RFC 7807 ProblemDetail 'detail' từ catalog-inventory-service
                if (root.has("detail") && !root.get("detail").asText().isBlank()) {
                    return root.get("detail").asText();
                }
                if (root.has("message") && !root.get("message").asText().isBlank()) {
                    return root.get("message").asText();
                }
                if (root.has("title") && !root.get("title").asText().isBlank()) {
                    return root.get("title").asText();
                }
            }
        } catch (Exception ignored) {
        }
        return e.getMessage();
    }

    private String generateOrderCode() {
        String datePrefix = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        String randomSuffix = UUID.randomUUID().toString().substring(0, 5).toUpperCase();
        return "ORD-" + datePrefix + "-" + randomSuffix;
    }

    private List<OrderResponse> mapToOrderResponses(List<Order> orders) {
        if (orders == null || orders.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> orderIds = orders.stream()
                .map(Order::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
        Map<Long, List<Payment>> paymentsByOrderId = new HashMap<>();
        if (!orderIds.isEmpty()) {
            List<Payment> allPayments = paymentRepository.findByOrderIdInOrderByCreatedAtDesc(orderIds);
            if (allPayments != null) {
                for (Payment p : allPayments) {
                    if (p.getOrder() != null && p.getOrder().getId() != null) {
                        paymentsByOrderId.computeIfAbsent(p.getOrder().getId(), k -> new ArrayList<>()).add(p);
                    }
                }
            }
        }
        return orders.stream()
                .map(o -> mapToOrderResponse(o, paymentsByOrderId.getOrDefault(o.getId(), Collections.emptyList())))
                .collect(Collectors.toList());
    }

    private OrderResponse mapToOrderResponse(Order order) {
        List<Payment> payments = Collections.emptyList();
        if (order.getId() != null) {
            List<Payment> found = paymentRepository.findByOrderIdOrderByCreatedAtDesc(order.getId());
            if (found != null) {
                payments = found;
            }
        }
        return mapToOrderResponse(order, payments);
    }

    private OrderResponse mapToOrderResponse(Order order, List<Payment> payments) {
        List<OrderItemResponse> itemResponses = order.getItems().stream()
                .map(item -> {
                    BigDecimal modTotal = item.getModifierTotal() != null ? item.getModifierTotal() : BigDecimal.ZERO;
                    BigDecimal subTotal = item.getUnitPrice().add(modTotal)
                            .multiply(BigDecimal.valueOf(item.getQuantity()));
                    return OrderItemResponse.builder()
                            .id(item.getId())
                            .productId(item.getProductId())
                            .variantId(item.getVariantId())
                            .modifierOptionIds(item.getModifierOptionIds())
                            .itemId(item.getItemId())
                            .name(item.getName())
                            .quantity(item.getQuantity())
                            .unitPrice(item.getUnitPrice())
                            .modifierTotal(modTotal)
                            .toppings(item.getToppings())
                            .sweetness(item.getSweetness())
                            .note(item.getNote())
                            .subTotal(subTotal)
                            .kdsStatus(item.getKdsStatus())
                            .createdAt(item.getCreatedAt())
                            .build();
                })
                .collect(Collectors.toList());

        List<Payment> safePayments = payments != null ? payments : Collections.emptyList();
        Payment primaryPayment = safePayments.stream()
                .filter(p -> p.getStatus() == PaymentStatus.PAID)
                .findFirst()
                .orElse(safePayments.isEmpty() ? null : safePayments.get(0));

        List<PaymentRecordResponse> paymentResponses = safePayments.stream()
                .map(p -> PaymentRecordResponse.builder()
                        .id(p.getId())
                        .paymentMethod(p.getPaymentMethod())
                        .amount(p.getAmount())
                        .status(p.getStatus())
                        .transactionRef(p.getTransactionRef())
                        .paidAt(p.getPaidAt())
                        .cashReceived(p.getCashReceived())
                        .changeAmount(p.getChangeAmount())
                        .verifiedBy(p.getVerifiedBy())
                        .note(p.getNote())
                        .createdAt(p.getCreatedAt())
                        .build())
                .collect(Collectors.toList());

        return OrderResponse.builder()
                .id(order.getId())
                .orderCode(order.getOrderCode())
                .tableId(order.getTableId())
                .tableNumber(order.getTableNumber())
                .staffId(order.getStaffId())
                .orderType(order.getOrderType())
                .status(order.getStatus())
                .paymentStatus(order.getPaymentStatus())
                .paymentMethod(order.getPaymentMethod())
                .customerId(order.getCustomer() != null ? order.getCustomer().getId() : null)
                .customerName(order.getCustomer() != null ? order.getCustomer().getFullName() : null)
                .customerPhone(order.getCustomer() != null ? order.getCustomer().getPhone() : null)
                .promotionId(order.getPromotion() != null ? order.getPromotion().getId() : null)
                .promotionCode(order.getPromotion() != null ? order.getPromotion().getCode() : null)
                .promotionName(order.getPromotion() != null ? order.getPromotion().getName() : null)
                .subtotal(order.getSubtotal() != null ? order.getSubtotal() : order.getTotalAmount())
                .discountAmount(order.getDiscountAmount() != null ? order.getDiscountAmount() : BigDecimal.ZERO)
                .pointsDiscountAmount(order.getPointsDiscountAmount() != null ? order.getPointsDiscountAmount() : BigDecimal.ZERO)
                .totalAmount(order.getTotalAmount())
                .note(order.getNote())
                .cancelReason(order.getCancelReason())
                .cancelledBy(order.getCancelledBy())
                .version(order.getVersion())
                .paidAt(primaryPayment != null ? primaryPayment.getPaidAt() : null)
                .cashReceived(primaryPayment != null ? primaryPayment.getCashReceived() : null)
                .changeAmount(primaryPayment != null ? primaryPayment.getChangeAmount() : null)
                .transactionRef(primaryPayment != null ? primaryPayment.getTransactionRef() : null)
                .payments(paymentResponses)
                .items(itemResponses)
                .createdAt(order.getCreatedAt())
                .updatedAt(order.getUpdatedAt())
                .build();
    }
}
