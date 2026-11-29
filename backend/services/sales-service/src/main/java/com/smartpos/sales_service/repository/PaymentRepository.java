package com.smartpos.sales_service.repository;

import com.smartpos.sales_service.entity.Payment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface PaymentRepository extends JpaRepository<Payment, Long> {
    List<Payment> findByOrderIdOrderByCreatedAtDesc(Long orderId);

    List<Payment> findByOrderIdInOrderByCreatedAtDesc(Collection<Long> orderIds);

    Optional<Payment> findByTransactionRef(String transactionRef);
}
