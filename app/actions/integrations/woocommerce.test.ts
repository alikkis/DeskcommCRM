import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  connectWooCommerce,
  disconnectWooCommerce,
  rotateWooCommerceSecret,
  saveWooCommerceSettings,
} from "@/app/actions/integrations/woocommerce";
import { consultarLoja } from "@/lib/woocommerce/cliente";

type Linha = Record<string, unknown>;
let linha: Linha | null = null;
let membro: Linha | null = null;
let podeAdministrar = true;

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.ua" }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => ({ id: "u1", support: null }),
  resolveActiveOrg: async () => ({ orgId: "org-1", role: "admin" }),
  mfaEmDivida: async () => false,
}));
vi.mock("@/lib/auth/pode-administrar-empresa", () => ({
  podeAdministrarEmpresa: () => podeAdministrar,
}));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: () => null }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => true }));
vi.mock("@/lib/webhooks/secrets", () => ({
  encryptWebhookSecret: async (_: unknown, s: string) => `cifra(${s})`,
  decryptWebhookSecret: async (_: unknown, s: string) => /^cifra\((.*)\)$/.exec(s)?.[1] ?? null,
}));
vi.mock("@/lib/woocommerce/cliente", () => ({ consultarLoja: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        not: () => q,
        neq: () => q,
        update: (campos: Linha) => {
          linha = { ...linha, ...campos };
          return q;
        },
        insert: async (nova: Linha) => {
          linha = { id: "i1", ...nova };
          return { error: null };
        },
        maybeSingle: async () => ({
          data: tabela === "tenant_integrations" ? linha : membro,
          error: null,
        }),
      };
      return q;
    },
  }),
}));

const RETRATO = {
  ok: true as const,
  statuses: [{ slug: "vidpravleno", nome: "Відправлено" }],
  gateways: [
    { id: "np", titulo: "Накладений платіж", ativo: true },
    { id: "liqpay", titulo: "LiqPay", ativo: true },
  ],
  webhooks: null,
};
const CHAVE = { chave: "ck_1", segredo: "cs_1" };
const meta = () => linha!.store_metadata as Linha;

beforeEach(() => {
  linha = null;
  membro = null;
  podeAdministrar = true;
  vi.mocked(consultarLoja).mockReset().mockResolvedValue(RETRATO);
});

describe("conectar", () => {
  it("testa a loja, cifra a chave, sugere a forma na entrega e devolve o segredo uma vez", async () => {
    const r = await connectWooCommerce({ storeUrl: "loja.ua/", ...CHAVE });
    expect(r).toEqual({ ok: true, segredo: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(linha).toMatchObject({
      status: "connecting",
      oauth_access_token_encrypted: "cifra(ck_1:cs_1)",
    });
    expect(meta()).toMatchObject({ store_url: "https://loja.ua", pagamento_na_entrega: ["np"] });
    expect(JSON.stringify(meta())).not.toContain("ck_1");
  });

  it("chave recusada não grava nada", async () => {
    vi.mocked(consultarLoja).mockResolvedValue({ ok: false, erro: "chave_recusada" });
    expect(await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE })).toEqual({
      ok: false,
      error: "chave_recusada",
    });
    expect(linha).toBeNull();
  });

  it("a mesma loja sem chave mantém chave, webhook e ajustes", async () => {
    await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE });
    await saveWooCommerceSettings({
      mapaDeStatus: { vidpravleno: "shipped" },
      pagamentoNaEntrega: [],
      responsavelId: null,
    });
    const antes = { ...linha };
    expect(await connectWooCommerce({ storeUrl: "https://www.loja.ua", chave: "", segredo: "" })).toEqual({
      ok: true,
    });
    expect(linha!.webhook_path_token).toBe(antes.webhook_path_token);
    expect(linha!.webhook_secret_encrypted).toBe(antes.webhook_secret_encrypted);
    expect(meta()).toMatchObject({
      mapa_de_status: { vidpravleno: "shipped" },
      pagamento_na_entrega: [],
    });
  });

  it("outra loja exige chave e troca URL e segredo do webhook", async () => {
    await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE });
    const antes = { ...linha };
    expect(await connectWooCommerce({ storeUrl: "outra.ua", chave: "", segredo: "" })).toEqual({
      ok: false,
      error: "chave_obrigatoria",
    });
    const r = await connectWooCommerce({ storeUrl: "outra.ua", ...CHAVE });
    expect(r).toMatchObject({ ok: true, segredo: expect.any(String) });
    expect(linha!.webhook_path_token).not.toBe(antes.webhook_path_token);
    expect(linha!.webhook_secret_encrypted).not.toBe(antes.webhook_secret_encrypted);
  });

  it("quem não administra não conecta", async () => {
    podeAdministrar = false;
    expect(await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE })).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(consultarLoja).not.toHaveBeenCalled();
  });
});

it("responsável de fora da empresa é recusado", async () => {
  await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE });
  const ajustes = {
    mapaDeStatus: {},
    pagamentoNaEntrega: [],
    responsavelId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  };
  expect(await saveWooCommerceSettings(ajustes)).toEqual({ ok: false, error: "responsavel_invalido" });
  membro = { user_id: ajustes.responsavelId };
  expect(await saveWooCommerceSettings(ajustes)).toEqual({ ok: true });
});

it("trocar o segredo volta a esperar o primeiro aviso; desconectar apaga as credenciais", async () => {
  await connectWooCommerce({ storeUrl: "loja.ua", ...CHAVE });
  linha!.status = "healthy";
  expect(await rotateWooCommerceSecret()).toMatchObject({ ok: true, segredo: expect.any(String) });
  expect(linha!.status).toBe("connecting");
  expect(await disconnectWooCommerce()).toEqual({ ok: true });
  expect(linha).toMatchObject({
    status: "disconnected",
    oauth_access_token_encrypted: "\\x",
    webhook_secret_encrypted: "\\x",
  });
  expect(await rotateWooCommerceSecret()).toEqual({ ok: false, error: "not_connected" });
});
