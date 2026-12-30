// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { saveWooCommerceSettings } from "@/app/actions/integrations/woocommerce";
import { configuracaoDaLoja } from "@/lib/woocommerce/loja";
import { WooCommerceForm } from "./WooCommerceForm";

vi.mock("@/app/actions/integrations/woocommerce", () => ({
  connectWooCommerce: vi.fn(),
  disconnectWooCommerce: vi.fn(),
  refreshWooCommerceStore: vi.fn(),
  rotateWooCommerceSecret: vi.fn(),
  saveWooCommerceSettings: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
afterEach(cleanup);

const conexao = {
  status: "connecting",
  motivo: null,
  ultimoAviso: null,
  webhookUrl: "https://crm.ua/api/v1/webhooks/woocommerce/t",
  loja: configuracaoDaLoja({
    store_url: "https://loja.ua",
    statuses: [
      { slug: "processing", nome: "В обробці" },
      { slug: "vidpravleno", nome: "Відправлено" },
    ],
    gateways: [
      { id: "cod", titulo: "Накладений платіж", ativo: true },
      { id: "np", titulo: "Післяплата НП", ativo: true },
    ],
    webhooks: { "order.created": "active", "order.updated": "ausente" },
  }),
};

it("sem conexão, só pede o endereço e a chave", () => {
  render(<WooCommerceForm isAdmin conexao={null} membros={[]} />);
  expect(screen.getByLabelText("Endereço da loja")).toBeTruthy();
  expect(screen.queryByText("Como ler os pedidos")).toBeNull();
});

it("mostra que falta pedido, webhook e status, e grava só o que a pessoa decidiu", async () => {
  render(<WooCommerceForm isAdmin conexao={conexao} membros={[{ id: "m1", nome: "Ірина" }]} />);
  expect(screen.getByText("Aguardando o primeiro pedido")).toBeTruthy();
  expect(screen.getByText(/Pedido atualizado: não encontrado na loja/)).toBeTruthy();
  expect(screen.getByText(/Status da loja sem significado definido: 1/)).toBeTruthy();

  fireEvent.change(screen.getByLabelText(/Відправлено/), { target: { value: "shipped" } });
  fireEvent.click(screen.getByLabelText(/Післяплата НП/));
  fireEvent.change(screen.getByLabelText("Responsável pelos clientes novos"), { target: { value: "m1" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(saveWooCommerceSettings).toHaveBeenCalledWith({
      mapaDeStatus: { vidpravleno: "shipped" },
      pagamentoNaEntrega: ["np"],
      responsavelId: "m1",
    }),
  );
});

it("quem não administra não vê URL, ajustes nem consegue salvar", () => {
  render(<WooCommerceForm isAdmin={false} conexao={{ ...conexao, webhookUrl: null }} membros={[]} />);
  expect(screen.queryByText("Como ler os pedidos")).toBeNull();
  expect(screen.queryByLabelText("URL de entrega do webhook")).toBeNull();
  expect(screen.getByRole("button", { name: "Verificar e salvar" })).toHaveProperty("disabled", true);
});
