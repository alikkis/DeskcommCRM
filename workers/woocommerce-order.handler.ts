/** Adapter do consumidor do WooCommerce para o dispatcher do `event_log`. */
import type { EventHandler } from "@/lib/event-log/dispatcher";
import {
  EVENTOS_WOOCOMMERCE,
  processWooCommerceEvent,
  WOOCOMMERCE_ORDER_CONSUMER_KEY,
} from "@/workers/woocommerce-order-worker";

export const woocommerceOrderHandler: EventHandler = {
  key: WOOCOMMERCE_ORDER_CONSUMER_KEY,
  // Entrada de webhook materializada no banco: a loja não reenvia o aviso.
  naOrgParada: "roda",
  events: [...EVENTOS_WOOCOMMERCE],
  handle: processWooCommerceEvent,
};
