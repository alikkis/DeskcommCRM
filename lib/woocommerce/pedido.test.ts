import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { assinaturaConfere, idDoAviso, ehPingDoWooCommerce } from "@/lib/woocommerce/config";
import { lerPedidoWoo, telefoneDoClienteWoo } from "@/lib/woocommerce/pedido";

const corpo = (extra: Record<string, unknown> = {}) => ({
  id: 727,
  number: "727",
  status: "processing",
  currency: "UAH",
  total: "1450.50",
  payment_method: "bacs",
  payment_method_title: "Банківський переказ",
  date_created_gmt: "2026-12-30T10:00:00",
  date_modified_gmt: "2026-12-30T10:05:00",
  date_paid_gmt: "2026-12-30T10:05:00",
  customer_id: 12,
  billing: {
    first_name: "Олена",
    last_name: "Коваль",
    phone: "067 123 45 67",
    email: "olena@example.com",
    country: "UA",
    address_1: "вул. Ярославів Вал, 1",
  },
  line_items: [{ name: "Чай", sku: "T-1", quantity: 2, total: "1450.50" }],
  meta_data: [{ key: "_billing_secret", value: "особисте" }],
  customer_note: "подзвоніть сусідам",
  ...extra,
});

describe("lerPedidoWoo", () => {
  it("traduz o pedido pago", () => {
    const p = lerPedidoWoo(corpo())!;
    expect(p.externalId).toBe("woocommerce:727");
    expect(p.status).toBe("paid");
    expect(p.pago).toBe(true);
    expect(p.totalCents).toBe(145050);
    expect(p.currency).toBe("UAH");
    expect(p.orderedAt).toBe("2026-12-30T10:00:00.000Z");
    expect(p.updatedAtRemote).toBe("2026-12-30T10:05:00.000Z");
    expect(p.customer).toMatchObject({ externalId: "12", name: "Олена Коваль", phone: "+380671234567" });
  });

  it("não grava dado pessoal no payload do pedido", () => {
    const texto = JSON.stringify(lerPedidoWoo(corpo())!.payload);
    for (const pessoal of ["Олена", "067", "example.com", "Ярославів", "особисте", "сусідам"]) {
      expect(texto).not.toContain(pessoal);
    }
    expect(texto).toContain("T-1");
  });

  it("pagamento na entrega (cod) não conta como pago até concluir", () => {
    const emAndamento = lerPedidoWoo(corpo({ payment_method: "cod" }))!;
    expect(emAndamento.status).toBe("pending");
    expect(emAndamento.pago).toBe(false);
    const concluido = lerPedidoWoo(corpo({ payment_method: "cod", status: "completed" }))!;
    expect(concluido.pago).toBe(true);
    expect(concluido.status).toBe("fulfilled");
  });

  it.each([
    ["pending", "pending", false],
    ["on-hold", "pending", false],
    ["failed", "pending", false],
    ["cancelled", "cancelled", false],
    ["trash", "cancelled", false],
    ["refunded", "refunded", false],
    ["completed", "fulfilled", true],
  ])("status %s vira %s", (woo, status, pago) => {
    const p = lerPedidoWoo(corpo({ status: woo, date_paid_gmt: null }))!;
    expect(p.status).toBe(status);
    expect(p.pago).toBe(pago);
  });

  it("status próprio da loja: enviado, entregue, ou pago pela data", () => {
    expect(lerPedidoWoo(corpo({ status: "shipped" }))!.status).toBe("shipped");
    expect(lerPedidoWoo(corpo({ status: "delivered" }))!.status).toBe("delivered");
    expect(lerPedidoWoo(corpo({ status: "packing" }))!.status).toBe("paid");
    expect(lerPedidoWoo(corpo({ status: "packing", date_paid_gmt: null }))!.status).toBe("pending");
  });

  it("rascunho do checkout e corpo sem id não são pedido", () => {
    expect(lerPedidoWoo(corpo({ status: "checkout-draft" }))).toBeNull();
    expect(lerPedidoWoo(corpo({ status: "auto-draft" }))).toBeNull();
    expect(lerPedidoWoo(corpo({ id: undefined }))).toBeNull();
  });

  it("lê o rastreio dos campos conhecidos", () => {
    expect(lerPedidoWoo(corpo())!.trackingCode).toBeNull();
    expect(
      lerPedidoWoo(corpo({ meta_data: [{ key: "_tracking_number", value: "20450000000000" }] }))!
        .trackingCode,
    ).toBe("20450000000000");
    expect(
      lerPedidoWoo(
        corpo({ meta_data: [{ key: "_wc_shipment_tracking_items", value: [{ tracking_number: "59000" }] }] }),
      )!.trackingCode,
    ).toBe("59000");
  });
});

describe("telefoneDoClienteWoo", () => {
  it.each([
    ["067 123 45 67", "UA", "+380671234567"],
    ["+38 (067) 123-45-67", "UA", "+380671234567"],
    ["380671234567", "", "+380671234567"],
    ["671234567", "UA", "+380671234567"],
    ["00380671234567", "", "+380671234567"],
    ["(11) 98765-4321", "BR", "+5511987654321"],
    ["+49 151 23456789", "DE", "+4915123456789"],
  ])("%s (%s) → %s", (bruto, pais, esperado) => {
    expect(telefoneDoClienteWoo(bruto, pais, "USD")).toBe(esperado);
  });

  it("sem país, a moeda UAH decide; sem nenhum dos dois, não chuta", () => {
    expect(telefoneDoClienteWoo("0671234567", "", "UAH")).toBe("+380671234567");
    expect(telefoneDoClienteWoo("0671234567", "", "USD")).toBeNull();
    expect(telefoneDoClienteWoo("0151 23456789", "DE", "EUR")).toBeNull();
    expect(telefoneDoClienteWoo(null, "UA", "UAH")).toBeNull();
  });
});

describe("assinatura e identidade do aviso", () => {
  const cru = JSON.stringify(corpo());
  const boa = createHmac("sha256", "segredo-de-teste").update(cru).digest("base64");

  it("aceita só o HMAC-SHA256 em base64 do corpo cru", () => {
    expect(assinaturaConfere(cru, boa, "segredo-de-teste")).toBe(true);
    expect(assinaturaConfere(cru + " ", boa, "segredo-de-teste")).toBe(false);
    expect(assinaturaConfere(cru, boa, "outro")).toBe(false);
    expect(assinaturaConfere(cru, null, "segredo-de-teste")).toBe(false);
    expect(assinaturaConfere(cru, boa, "")).toBe(false);
  });

  it("o mesmo corpo repete o id; corpo diferente não", () => {
    expect(idDoAviso("order.updated", "727", cru)).toBe(idDoAviso("order.updated", "727", cru));
    expect(idDoAviso("order.updated", "727", cru)).not.toBe(idDoAviso("order.updated", "727", cru + " "));
  });

  it("reconhece o ping do cadastro do webhook", () => {
    expect(ehPingDoWooCommerce("webhook_id=12")).toBe(true);
    expect(ehPingDoWooCommerce(cru)).toBe(false);
  });
});
