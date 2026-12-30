import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/v1/webhooks/woocommerce/[token]/route";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: vi.fn(async () => true) }));
vi.mock("@/lib/webhooks/secrets", () => ({
  decryptWebhookSecret: vi.fn(async () => "segredo-de-teste-123456"),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

const TOKEN = "a".repeat(48);
const emit = vi.fn(async (_nome: string, _args: unknown) => ({
  error: null as { message: string } | null,
}));
const inseridos: unknown[] = [];
const apagados: string[] = [];
const estados: Array<Record<string, unknown>> = [];
let erroDoInsert: { code: string; message: string } | null = null;

function cliente() {
  return {
    rpc: emit,
    from(tabela: string) {
      const q = {
        select: () => q,
        eq: (coluna: string, valor: string) => {
          if (tabela === "webhook_events_log" && coluna === "id") apagados.push(valor);
          return q;
        },
        delete: () => q,
        update: (campos: Record<string, unknown>) => {
          estados.push(campos);
          return q;
        },
        then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
        insert: (linha: unknown) => {
          inseridos.push(linha);
          return q;
        },
        maybeSingle: async () => ({
          data: {
            organization_id: "org-1",
            status: "connecting",
            status_reason: null,
            webhook_secret_encrypted: "x",
            store_metadata: { store_url: "https://www.loja.ua" },
          },
          error: null,
        }),
        single: async () => ({
          data: erroDoInsert ? null : { id: "aviso-1" },
          error: erroDoInsert,
        }),
      };
      return q;
    },
  };
}

function chamar(corpo: string, assinatura?: string, topico = "order.created", origem?: string) {
  const headers: Record<string, string> = { "x-wc-webhook-topic": topico };
  if (assinatura) headers["x-wc-webhook-signature"] = assinatura;
  if (origem) headers["x-wc-webhook-source"] = origem;
  return POST(
    new NextRequest(`http://localhost/api/v1/webhooks/woocommerce/${TOKEN}`, {
      method: "POST",
      body: corpo,
      headers,
    }),
    { params: Promise.resolve({ token: TOKEN }) },
  );
}

const assinar = (corpo: string) =>
  createHmac("sha256", "segredo-de-teste-123456").update(corpo).digest("base64");

beforeEach(() => {
  emit.mockClear();
  emit.mockResolvedValue({ error: null });
  inseridos.length = 0;
  apagados.length = 0;
  estados.length = 0;
  erroDoInsert = null;
  vi.mocked(createAdminClient).mockReturnValue(cliente() as never);
});

describe("receptor do WooCommerce", () => {
  const corpo = JSON.stringify({ id: 10, status: "processing" });

  it("responde 200 ao ping de cadastro sem gravar nada", async () => {
    expect((await chamar("webhook_id=5")).status).toBe(200);
    expect(inseridos).toHaveLength(0);
  });

  it("recusa assinatura errada sem gravar", async () => {
    expect((await chamar(corpo, "errada")).status).toBe(401);
    expect(inseridos).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();
    expect(estados).toEqual([{ status: "error", status_reason: "assinatura_invalida" }]);
  });

  it("cópia da loja com o mesmo segredo não grava pedido, e a tela fica sabendo", async () => {
    const res = await chamar(corpo, assinar(corpo), "order.created", "https://teste.loja.ua/");
    expect(res.status).toBe(200);
    expect(inseridos).toHaveLength(0);
    expect(estados).toEqual([{ status: "error", status_reason: "outra_loja" }]);
  });

  it("aviso bom marca a conexão como viva", async () => {
    await chamar(corpo, assinar(corpo), "order.created", "http://loja.ua/");
    expect(estados).toEqual([
      expect.objectContaining({
        status: "healthy",
        status_reason: null,
        last_sync_at: expect.any(String),
      }),
    ]);
  });

  it("grava o corpo e emite só o ponteiro", async () => {
    expect((await chamar(corpo, assinar(corpo))).status).toBe(200);
    expect(inseridos).toHaveLength(1);
    expect(emit).toHaveBeenCalledWith(
      "emit_event",
      expect.objectContaining({
        p_event_type: "woocommerce.order_created",
        p_payload: { webhook_event_id: "aviso-1", loja: "loja.ua" },
      }),
    );
  });

  it("aviso repetido não emite de novo", async () => {
    erroDoInsert = { code: "23505", message: "duplicate" };
    expect((await chamar(corpo, assinar(corpo))).status).toBe(200);
    expect(emit).not.toHaveBeenCalled();
  });

  it("se o evento não sai, apaga o arquivo e responde 500", async () => {
    emit.mockResolvedValue({ error: { message: "caiu" } });
    expect((await chamar(corpo, assinar(corpo))).status).toBe(500);
    expect(apagados).toContain("aviso-1");
  });

  it("ignora tópico que não usa", async () => {
    expect((await chamar(corpo, assinar(corpo), "order.deleted")).status).toBe(200);
    expect(inseridos).toHaveLength(0);
  });
});
