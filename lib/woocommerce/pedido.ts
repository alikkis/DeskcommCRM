/**
 * Tradução do pedido do WooCommerce (REST v3, o corpo que o webhook entrega)
 * para a linha de `orders`. Puro: sem banco e sem rede.
 */
import { normalizePhoneBR } from "@/lib/channels/phone-variants";

export type StatusDoPedido =
  | "pending"
  | "paid"
  | "cancelled"
  | "fulfilled"
  | "shipped"
  | "delivered"
  | "refunded";

export interface ClienteWoo {
  externalId: string | null;
  name: string | null;
  email: string | null;
  /** Já em E.164, ou `null` quando não dá para saber o país do número. */
  phone: string | null;
}

export interface PedidoWoo {
  externalId: string;
  orderNumber: string;
  wooStatus: string;
  status: StatusDoPedido;
  /** O dinheiro entrou, segundo a loja. */
  pago: boolean;
  totalCents: number;
  currency: string;
  paymentMethod: string | null;
  fulfillmentStatus: string | null;
  trackingCode: string | null;
  /** Link da loja para pagar o pedido (o WooCommerce manda `payment_url`). */
  paymentUrl: string | null;
  createdAtRemote: string | null;
  updatedAtRemote: string | null;
  orderedAt: string;
  customer: ClienteWoo;
  /** Só o operacional: nada que identifique o cliente. */
  payload: Record<string, unknown>;
}

/** O `external_id` é prefixado: o pedido grava como `external` (doutrina da #2442). */
export const PREFIXO_DO_PEDIDO = "woocommerce:";

const RASCUNHOS = new Set(["checkout-draft", "auto-draft", "draft"]);

function objeto(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function texto(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  return typeof v === "number" && Number.isFinite(v) ? String(v) : null;
}

/** Os campos `*_gmt` vêm sem fuso; são UTC. */
function dataGmt(v: unknown): string | null {
  const bruto = texto(v);
  if (!bruto) return null;
  const data = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(bruto) ? bruto : `${bruto}Z`);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

function centavos(v: unknown): number {
  const n = Number.parseFloat(texto(v) ?? "");
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

/**
 * Telefone do checkout → E.164. O campo é livre: a loja ucraniana recebe
 * «067…», «+38 (067)…» e «380…». Sem `+` e sem país conhecido, devolve `null`:
 * um número adivinhado manda mensagem para outra pessoa.
 */
export function telefoneDoClienteWoo(
  bruto: string | null,
  pais: string | null,
  moeda: string,
): string | null {
  if (!bruto) return null;
  const limpo = bruto.trim();
  let digitos = limpo.replace(/\D/g, "");
  const e164 = (d: string) => (d.length >= 10 && d.length <= 15 ? `+${d}` : null);

  if (limpo.startsWith("+")) return e164(digitos);
  if (digitos.startsWith("00")) return e164(digitos.slice(2));
  if (/^380\d{9}$/.test(digitos)) return e164(digitos);

  const codigo = pais?.toUpperCase() || (moeda === "UAH" ? "UA" : moeda === "BRL" ? "BR" : "");
  if (codigo === "UA") {
    digitos = digitos.replace(/^0/, "");
    return /^\d{9}$/.test(digitos) ? `+380${digitos}` : null;
  }
  if (codigo === "BR") return normalizePhoneBR(digitos);
  return null;
}

/**
 * «cod» é o pagamento na entrega: o pedido entra em `processing` (e a loja
 * preenche `date_paid`) sem o dinheiro ter chegado. Só conta como pago quando
 * concluído.
 */
function estaPago(wooStatus: string, metodo: string | null, dataDoPagamento: unknown): boolean {
  if (wooStatus === "completed") return true;
  if (["pending", "on-hold", "failed", "cancelled", "trash", "refunded"].includes(wooStatus)) {
    return false;
  }
  if (metodo === "cod") return false;
  return wooStatus === "processing" || texto(dataDoPagamento) !== null;
}

function statusDoPedido(wooStatus: string, pago: boolean): StatusDoPedido {
  if (wooStatus === "cancelled" || wooStatus === "trash") return "cancelled";
  if (wooStatus === "refunded") return "refunded";
  if (wooStatus === "completed") return "fulfilled";
  // Status próprios da loja (plugins de entrega): o nome é o único sinal.
  if (/deliver|достав|вручен/.test(wooStatus)) return "delivered";
  if (/ship|sent|відправ|отправ/.test(wooStatus)) return "shipped";
  return pago ? "paid" : "pending";
}

/**
 * O WooCommerce não tem rastreio no núcleo: lê a extensão oficial «Shipment
 * Tracking» e a chave `_tracking_number`, comum em plugins.
 */
function rastreio(meta: unknown): string | null {
  if (!Array.isArray(meta)) return null;
  for (const item of meta) {
    const chave = texto(objeto(item)?.key);
    const valor = objeto(item)?.value;
    if (chave === "_wc_shipment_tracking_items" && Array.isArray(valor)) {
      const codigo = texto(objeto(valor.at(-1))?.tracking_number);
      if (codigo) return codigo;
    }
    if (chave === "_tracking_number") {
      const codigo = texto(valor);
      if (codigo) return codigo;
    }
  }
  return null;
}

/** `null` quando não há o que gravar: corpo sem id ou rascunho do checkout. */
export function lerPedidoWoo(corpo: Record<string, unknown>): PedidoWoo | null {
  const id = texto(corpo.id);
  const wooStatus = texto(corpo.status)?.toLowerCase();
  if (!id || !wooStatus || RASCUNHOS.has(wooStatus)) return null;

  const billing = objeto(corpo.billing) ?? {};
  const moeda = texto(corpo.currency)?.toUpperCase();
  const currency = moeda?.length === 3 ? moeda : "UAH";
  const metodo = texto(corpo.payment_method);
  const pago = estaPago(wooStatus, metodo, corpo.date_paid_gmt);
  const status = statusDoPedido(wooStatus, pago);
  const trackingCode = rastreio(corpo.meta_data);
  const createdAtRemote = dataGmt(corpo.date_created_gmt);
  const clienteId = texto(corpo.customer_id);
  const nome = [texto(billing.first_name), texto(billing.last_name)].filter(Boolean).join(" ");
  const itens = Array.isArray(corpo.line_items) ? corpo.line_items : [];

  return {
    externalId: `${PREFIXO_DO_PEDIDO}${id}`,
    orderNumber: texto(corpo.number) ?? id,
    wooStatus,
    status,
    pago,
    totalCents: centavos(corpo.total),
    currency,
    paymentMethod: texto(corpo.payment_method_title) ?? metodo,
    fulfillmentStatus: status === "shipped" || status === "delivered" ? status : null,
    trackingCode,
    paymentUrl: texto(corpo.payment_url),
    createdAtRemote,
    updatedAtRemote: dataGmt(corpo.date_modified_gmt),
    orderedAt: createdAtRemote ?? new Date().toISOString(),
    customer: {
      // `0` é a compra sem cadastro: não identifica ninguém.
      externalId: clienteId && clienteId !== "0" ? clienteId : null,
      name: nome || null,
      email: texto(billing.email),
      phone: telefoneDoClienteWoo(texto(billing.phone), texto(billing.country), currency),
    },
    payload: {
      platform: "woocommerce",
      number: texto(corpo.number) ?? id,
      woo_status: wooStatus,
      payment_method_id: metodo,
      line_items: itens.map((bruto) => {
        const item = objeto(bruto) ?? {};
        return {
          name: texto(item.name),
          sku: texto(item.sku),
          quantity: Number(item.quantity) || 0,
          total_cents: centavos(item.total),
        };
      }),
    },
  };
}
