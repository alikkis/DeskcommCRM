import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: h.get, post: h.post } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { ReceberPagamentos } from "./_client";

it("escolher o monobank pede o token dele e o manda como provedor", async () => {
  h.get.mockImplementation(async (url: string) =>
    url.endsWith("/conta")
      ? { data: { conta: null, provedores: [{ id: "asaas", nome: "Asaas", pede_modo: false }, { id: "monobank", nome: "monobank", pede_modo: true }], endereco_publico: true } }
      : { data: { pix: null } },
  );
  h.post.mockReturnValue(new Promise(() => {}));
  render(<QueryClientProvider client={new QueryClient()}><ReceberPagamentos /></QueryClientProvider>);
  fireEvent.change(await screen.findByLabelText("Meio de pagamento"), { target: { value: "monobank" } });
  expect(screen.getByRole("heading", { name: "Conectar o monobank" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Token do monobank"), { target: { value: "tokenDeMentira0000" } });
  expect((screen.getByRole("button", { name: "Conectar" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/^De teste:/));
  fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
  await waitFor(() => expect(h.post).toHaveBeenCalledWith("/api/v1/pagamentos/conta", { provedor: "monobank", chave: "tokenDeMentira0000", modo: "teste" }));
});
