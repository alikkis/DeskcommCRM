/**
 * Contrato do webhook do WooCommerce.
 *
 * Cada empresa cadastra na loja dela uma URL com token próprio e um segredo. O
 * WooCommerce assina o corpo cru: `X-WC-Webhook-Signature` é o HMAC-SHA256 do
 * corpo, em base64.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Valor de `tenant_integrations.provider` e de `webhook_events_log.provider`. */
export const WOOCOMMERCE_PROVIDER = "woocommerce" as const;

export const CABECALHO_DA_ASSINATURA = "x-wc-webhook-signature";
export const CABECALHO_DO_TOPICO = "x-wc-webhook-topic";
export const CABECALHO_DA_ORIGEM = "x-wc-webhook-source";

/** Tópicos gravados. `order.deleted` traz só o id e não é consumido. */
const TOPICOS = {
  "order.created": "woocommerce.order_created",
  "order.updated": "woocommerce.order_updated",
  "order.restored": "woocommerce.order_updated",
} as const;

export function eventoDoTopico(topico: string | null | undefined): string | null {
  return (TOPICOS as Readonly<Record<string, string>>)[topico ?? ""] ?? null;
}

export function assinaturaConfere(
  corpoCru: string,
  assinatura: string | null | undefined,
  segredo: string,
): boolean {
  if (!assinatura?.trim() || !segredo) return false;
  const esperado = createHmac("sha256", segredo).update(corpoCru, "utf8").digest();
  const recebido = Buffer.from(assinatura.trim(), "base64");
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

/**
 * Ao salvar o webhook, o WooCommerce manda `webhook_id=N` sem assinatura e sem
 * tópico, e recusa o cadastro se a resposta não for 2xx.
 */
export function ehPingDoWooCommerce(corpoCru: string): boolean {
  return /^webhook_id=\d+$/.test(corpoCru.trim());
}

/**
 * Id do aviso em `webhook_events_log`. Leva o resumo do corpo: o mesmo pedido
 * muda várias vezes no mesmo segundo, e só a cópia idêntica é repetição.
 */
export function idDoAviso(topico: string, idDoPedido: string, corpoCru: string): string {
  const resumo = createHash("sha256").update(corpoCru, "utf8").digest("hex").slice(0, 16);
  return `${topico}:${idDoPedido}:${resumo}`;
}

/** Sem o cabeçalho (um proxy pode tirá-lo) vale a assinatura; com ele, o domínio tem de ser o da loja. */
export function origemConfere(origem: string | null | undefined, storeUrl: string): boolean {
  if (!origem?.trim()) return true;
  const dominio = (u: string) => new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  try {
    return dominio(origem) === dominio(storeUrl);
  } catch {
    return false;
  }
}

/** A URL que a loja chama, no endereço por onde a pessoa abriu o CRM. */
export function urlDeEntrega(cabecalhos: Headers, pathToken: string): string {
  const host = cabecalhos.get("x-forwarded-host") ?? cabecalhos.get("host") ?? "";
  const proto = cabecalhos.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}/api/v1/webhooks/woocommerce/${pathToken}`;
}
