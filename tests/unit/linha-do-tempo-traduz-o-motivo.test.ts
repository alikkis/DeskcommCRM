import { beforeAll, describe, expect, it } from "vitest";

import { carregarCatalogo } from "@/lib/i18n/catalogos";
import { DICIONARIO, traduzir } from "@/lib/i18n/dicionario";
import { TEXTOS_LINHA_DO_TEMPO } from "@/lib/i18n/linha-do-tempo";
import { stageChangeReason } from "@/lib/leads/activity-emitter";
import { ACTIVITY_LABELS, listaLegivel } from "@/lib/leads/activity-vocabulary";
import { motivoDaVolta } from "@/lib/leads/cliente-pela-venda";
import { razaoDaPerdaNaTimeline } from "@/lib/leads/motivo-da-perda";
import { FRASES_DOS_CODIGOS, MOLDES_DA_RAZAO, razaoLegivel } from "@/lib/leads/razao-legivel";
import { vetoReason } from "@/lib/leads/veto-activity";

/**
 * A LINHA DO TEMPO FALA O IDIOMA DE QUEM LÊ, INCLUSIVE COM DADO NO MEIO.
 *
 * `t(reason)` só acha a frase fixa. Quem usa em ucraniano via «Classificado como
 * não comercial: контакт без комерційної мети»: metade em português. As frases
 * vêm aqui dos próprios emissores sempre que eles são funções puras, para o molde
 * e a gravação não se separarem sem ninguém notar.
 */
const IDIOMAS = ["es", "en", "fr", "uk"] as const;
const uk = (x: string) => traduzir(x, "uk");
const pt = (x: string) => x;

beforeAll(async () => {
  for (const idioma of IDIOMAS) await carregarCatalogo(idioma);
});

describe("cobertura", () => {
  it.each(IDIOMAS)("%s: todo rótulo, molde e frase de código tem tradução", (idioma) => {
    const semPar = [
      ...Object.values(ACTIVITY_LABELS),
      ...MOLDES_DA_RAZAO,
      ...FRASES_DOS_CODIGOS,
      ...Object.keys(TEXTOS_LINHA_DO_TEMPO),
    ].filter((x) => traduzir(x, idioma) === x && !DICIONARIO[x]?.[idioma]);
    expect(semPar).toEqual([]);
  });
});

describe("em ucraniano", () => {
  it.each([
    ["demand_classified", "Classificado como não comercial: контакт без комерційної мети", "Позначено некомерційною: контакт без комерційної мети"],
    ["contact_marked_personal", "Contato marcado como pessoal pela equipe", "Команда позначила контакт як особистий"],
    ["stage_changed", stageChangeReason("Novo lead", "Proposta"), "Переміщено з «Novo lead» до «Proposta»"],
    ["stage_changed", `${stageChangeReason("A", "B")} (a etapa «A» foi arquivada)`, "Переміщено з «A» до «B» (етап «A» архівовано)"],
    ["lead_edited", `Alterou ${listaLegivel(["title", "value_cents", "tags"])}`, "Змінено: назва, сума та мітки"],
    ["lead_edited", `Alterou ${listaLegivel(["contact_id"])}`, "Змінено: контакт"],
    ["demand_closed", razaoDaPerdaNaTimeline("price"), "Втрачено — Ціна"],
    ["demand_closed", razaoDaPerdaNaTimeline("дорого"), "Втрачено — дорого"],
    ["handoff_triggered", "requested_human", uk("O cliente pediu para falar com uma pessoa")],
    [
      "lead_created",
      motivoDaVolta({ leadId: "x", pipelineNome: "Продажі", valorCents: null, moeda: "UAH", fechadaEm: null } as never, 12),
      "Клієнт знову написав · останній продаж: 12 дн. тому (Продажі)",
    ],
    ["payment_confirmed", "[Teste] Pagamento conferido no Asaas — ₴ 10,00 · negócio marcado como ganho", "[Тест] Оплату перевірено в Asaas — ₴ 10,00 · угоду позначено виграною"],
    ["conversation_transferred", "Transferiu a conversa: відпустка · Continua pelo número de outro atendente", "Передав розмову: відпустка · Далі з номера: інший оператор"],
    ["followup_discarded", "O retorno combinado para 12/11 às 15:00 não será enviado: o atendimento mudou antes do disparo.", "Повторний контакт, домовлений на 12/11 о 15:00, не буде надіслано: розмова змінилася до відправлення."],
    ["cold_call_result", "Não atendeu: передзвонити", `${uk("Não atendeu")}: передзвонити`],
    ["appointment_scheduled", "Консультація — appointment_scheduled", "Консультація"],
    ["send_vetoed", vetoReason("nova", "x"), "Не надіслано: заблоковано правилом «nova» (x)"],
    [
      "task_plan_applied",
      "Plano «Старт» aplicado (3 tarefas); 1 passo(s) sem prazo: «prazo» vazio",
      "План «Старт» застосовано (завдань: 3); кроків без терміну: 1 — «prazo» порожньо",
    ],
  ])("%s: %s", (tipo, gravado, lido) => {
    expect(razaoLegivel(tipo, gravado, uk)).toBe(lido);
  });
});

describe("o que não muda", () => {
  it("em português a frase sai como foi gravada", () => {
    for (const r of [
      "Classificado como não comercial: golpe",
      stageChangeReason("A", "B"),
      `Alterou ${listaLegivel(["title", "value_cents", "tags"])}`,
      "[Teste] Pagamento conferido no Asaas — R$ 10,00 · negócio marcado como ganho",
    ])
      expect(razaoLegivel("x", r, pt)).toBe(r);
  });

  it("anotação e título de tarefa são de quem escreveu", () => {
    const texto = "Movido para outra sala\nligar depois";
    expect(razaoLegivel("note", texto, uk)).toBe(texto);
    expect(razaoLegivel("task_created", "Perdido — ver com Ana", uk)).toBe("Perdido — ver com Ana");
  });

  it("marcador escrito dentro do dado não é preenchido", () => {
    expect(razaoLegivel("stage_changed", "Movido de {para} para B", uk)).toBe("Переміщено з «{para}» до «B»");
  });

  it("frase sem molde aparece como veio", () => {
    expect(razaoLegivel("x", "algo novo", uk)).toBe("algo novo");
  });
});
