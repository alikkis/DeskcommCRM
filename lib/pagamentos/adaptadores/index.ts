/**
 * O REGISTRO de gateways do recebimento do cliente final: o vocabulário de
 * `organization_payment_gateways.provider` mora aqui (o banco confere só a
 * forma). Gateway novo: um arquivo nesta pasta, uma linha aqui e um teste.
 */
import { MOEDA_PADRAO } from "@/lib/money";

import { PRAZO_MAXIMO_EM_DIAS } from "../vocabulario";
import { adaptadorAsaas } from "./asaas";
import { adaptadorMonobank } from "./monobank";
import { adaptadorPagarme } from "./pagarme";
import type { AdaptadorDeRecebimento, Instrumento } from "./porta";

export const ADAPTADORES_DE_RECEBIMENTO: Readonly<Record<string, AdaptadorDeRecebimento>> = Object.freeze({
  asaas: adaptadorAsaas,
  monobank: adaptadorMonobank,
  pagarme: adaptadorPagarme,
});

/** `null` se o gateway gravado na conta não existe neste servidor. */
export function adaptadorDeRecebimento(id: string): AdaptadorDeRecebimento | null {
  return Object.hasOwn(ADAPTADORES_DE_RECEBIMENTO, id) ? (ADAPTADORES_DE_RECEBIMENTO[id] ?? null) : null;
}

/** O instrumento com que o CRM cobra por este gateway. */
export function instrumentoPadrao(adaptador: Pick<AdaptadorDeRecebimento, "instrumentos" | "instrumentoPadrao">): { id: string; instrumento: Instrumento } | null {
  const id = adaptador.instrumentoPadrao ?? "pix_cobranca";
  const instrumento = adaptador.instrumentos[id];
  return instrumento ? { id, instrumento } : null;
}

export const aceitaMoeda = (instrumento: Pick<Instrumento, "moedas">, moeda: string): boolean => (instrumento.moedas ?? [MOEDA_PADRAO]).includes(moeda);

/** O limite de dias do prazo na conta conectada. Sem limite próprio (ou sem conta), o do CRM. */
export function prazoMaximoDoGateway(provedor: string | null | undefined): number {
  const adaptador = provedor ? adaptadorDeRecebimento(provedor) : null;
  return (adaptador && instrumentoPadrao(adaptador)?.instrumento.prazoMaximoDias) ?? PRAZO_MAXIMO_EM_DIAS;
}
