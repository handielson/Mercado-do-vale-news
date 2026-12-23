-- v1.2.1291-pedido-pago (23/12/2026): "Data truncated for column 'status'" ao marcar o pedido como Pago.
-- A API e o site já gravavam awaiting_payment, payment_failed, paid e completed, mas a coluna não aceitava.
-- Só acrescenta valores no fim da lista: nenhum pedido existente muda.
ALTER TABLE `orders` MODIFY COLUMN `status`
  enum('pending','confirmed','preparing','shipped','delivered','cancelled','awaiting_payment','payment_failed','paid','completed')
  COLLATE utf8mb4_unicode_ci DEFAULT 'pending', ALGORITHM=INSTANT;
