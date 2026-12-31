import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";

import { tabelasEmMemoria } from "@/tests/helpers/tabelas-em-memoria";

/** De ponta a ponta com o cifrador de verdade: o segredo guardado e o endereço vai ao gateway. */
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com", AI_CRED_AES_KEY: Buffer.alloc(32, 7).toString("base64") } }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import type { AdaptadorDeRecebimento } from "./adaptadores/porta";
import { abrirConta, conectarConta, segredoDoAviso } from "./conta";

let gerado: string;
const adaptador = () =>
  ({
    id: "asaas",
    instrumentos: {},
    modoDaChave: () => null,
    testarConexao: async () => ({ ok: true, modo: "producao", conta: { id: "m1", nome: "Ворона" }, prontidao: { conta_aprovada: "nao_lido", chave_pix: "nao_lido", limite_diario: "nao_lido" } }),
    prepararAviso: async (_: unknown, a: { segredo: string }) => ((gerado = a.segredo), { avisoId: "em_cada_cobranca" }),
  }) as unknown as AdaptadorDeRecebimento;

let admin: SupabaseClient;
beforeEach(() => {
  const banco = tabelasEmMemoria({ organization_payment_gateways: [] }, {});
  const from = banco.cliente.from;
  banco.cliente.from = (nome) => {
    const q = from(nome);
    const inserir = q.insert;
    q.insert = (v) => inserir({ webhook_id: null, webhook_secret_encrypted: null, ultimo_aviso_em: null, ...v });
    return q;
  };
  admin = banco.cliente as unknown as SupabaseClient;
});
const conectar = async () => {
  const r = await conectarConta(admin, { organizationId: "org-1", ator: { id: "u1", email: "a@b.c" }, adaptador: adaptador(), chave: "tokenDeMentira0000", confirmacao: null });
  if (!r.ok) throw new Error("não conectou");
  return r.conta;
};

it("a conta aberta traz o endereço do aviso com o segredo guardado, que não fica em claro", async () => {
  const conta = await conectar();
  expect(conta).toMatchObject({ webhook_id: "em_cada_cobranca", is_active: true, prontidao: { aviso: "ok" } });
  expect(segredoDoAviso(conta)).toBe(gerado);
  expect(JSON.stringify(conta)).not.toContain(gerado);
  expect(abrirConta(conta)!.avisoUrl).toBe(`https://crm.exemplo.com/api/v1/webhooks/pagamento/asaas?l=${conta.webhook_locator}&t=${gerado}`);
});
