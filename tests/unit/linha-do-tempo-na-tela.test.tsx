// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { TimelineView } from "@/components/contacts/TimelineView";
import { LeadTimeline } from "@/components/kanban/LeadTimeline";
import { carregarCatalogo } from "@/lib/i18n/catalogos";
import { traduzir } from "@/lib/i18n/dicionario";
import type { TimelineItemView } from "@/lib/types/contacts";

/**
 * As duas telas da linha do tempo, em ucraniano, com o que já está no banco.
 * O motivo com dado no meio só fica traduzido se a tela chamar `razaoLegivel`:
 * voltar a `t(item.reason)` em qualquer uma delas reprova aqui.
 */
const base = {
  organization_id: "o",
  lead_id: "l",
  contact_id: "c",
  source_module: "crm",
  source_id: null,
  metadata: {},
  performed_at: "2026-12-29T14:00:00.000Z",
  performed_by_user_id: null,
  actor_kind: "user",
};
const ITENS = [
  { ...base, id: "1", type: "contact_marked_personal", payload: {}, reason: "Contato marcado como pessoal pela equipe" },
  { ...base, id: "2", type: "demand_classified", payload: {}, reason: "Classificado como não comercial: контакт" },
] as unknown as TimelineItemView[];

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (x: string) => traduzir(x, "uk") }));
vi.mock("@/hooks/contacts/useTimeline", () => ({
  useTimeline: () => ({ isLoading: false, isError: false, hasNextPage: false, data: { pages: [{ data: ITENS }] } }),
}));

beforeAll(() => carregarCatalogo("uk"));

describe("linha do tempo em ucraniano", () => {
  it.each([
    ["ficha do contato", () => <TimelineView contactId="c" />],
    ["negócio", () => <LeadTimeline itens={ITENS} chegouAoVivo={new Set(["1", "2"])} isLoading={false} isError={false} />],
  ])("%s", (_, tela) => {
    const { container, unmount } = render(tela());
    for (const texto of [
      "Позначено як особистий",
      "Команда позначила контакт як особистий",
      "Угоду класифіковано (некомерційна / комерційна)",
      "Позначено некомерційною: контакт",
    ])
      expect(screen.getByText(texto)).toBeTruthy();
    expect(container.textContent).not.toMatch(/Marcado|Classificado|Negócio/);
    unmount();
  });
});
