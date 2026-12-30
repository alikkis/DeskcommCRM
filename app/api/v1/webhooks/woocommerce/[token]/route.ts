/**
 * POST /api/v1/webhooks/woocommerce/[token]
 *
 * Receptor dos webhooks do WooCommerce, no molde do da Yampi: o token do
 * caminho acha a empresa, a assinatura HMAC autentica o corpo, o corpo fica em
 * `webhook_events_log` (que tem retenção) e o `event_log` só recebe o ponteiro.
 *
 * O WooCommerce não reenvia entrega que falhou e desativa o webhook depois de
 * cinco falhas seguidas: o que não é erro nosso responde 2xx.
 */
import type { NextRequest, NextResponse } from "next/server";

import { lerCorpoComTeto, TETO_DO_AVISO } from "@/lib/api/corpo-com-teto";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";
import {
  assinaturaConfere,
  CABECALHO_DA_ASSINATURA,
  CABECALHO_DO_TOPICO,
  ehPingDoWooCommerce,
  eventoDoTopico,
  idDoAviso,
  WOOCOMMERCE_PROVIDER,
} from "@/lib/woocommerce/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteCtx {
  params: Promise<{ token: string }>;
}

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<NextResponse> {
  const { token } = await ctx.params;
  if (!token || token.length < 16) return fail("not_found", "Not found", 404);

  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "woocommerce"))) return fail("not_found", "Not found", 404);

  const lido = await lerCorpoComTeto(req, TETO_DO_AVISO, {});
  if (!lido.ok) return lido.response;
  const corpoCru = await lido.corpo.text();

  if (ehPingDoWooCommerce(corpoCru)) return ok({ accepted: true, ping: true });

  const { data: integracao, error: erroDaBusca } = await admin
    .from("tenant_integrations")
    .select("organization_id, status, webhook_secret_encrypted")
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .eq("webhook_path_token", token)
    .maybeSingle();
  if (erroDaBusca) {
    logger.error("[woocommerce.webhook] lookup failed", { detalhe: erroDaBusca.message });
    return fail("internal_error", "Não foi possível registrar o aviso.", 500);
  }
  if (!integracao || integracao.status === "disconnected") {
    return ok({ accepted: false, reason: "tenant_not_found" });
  }
  const org = integracao.organization_id;
  if (!(await moduloLigado(admin, "woocommerce", org))) return fail("not_found", "Not found", 404);

  const segredo = await decryptWebhookSecret(admin, integracao.webhook_secret_encrypted as string);
  if (!segredo) {
    await audit({ action: "woocommerce.webhook_segredo_ilegivel", organizationId: org });
    return fail("internal_error", "decrypt_failed", 500);
  }

  const assinatura = req.headers.get(CABECALHO_DA_ASSINATURA);
  const topico = req.headers.get(CABECALHO_DO_TOPICO);
  if (!assinaturaConfere(corpoCru, assinatura, segredo)) {
    await audit({
      action: "woocommerce.webhook_invalid_signature",
      organizationId: org,
      metadata: { topico },
    });
    return fail("unauthenticated", "invalid_signature", 401);
  }

  const evento = eventoDoTopico(topico);
  if (!evento) return ok({ accepted: true, ignored: true });

  let corpo: Record<string, unknown>;
  try {
    const lidoJson = JSON.parse(corpoCru) as unknown;
    if (!lidoJson || typeof lidoJson !== "object" || Array.isArray(lidoJson)) throw new Error();
    corpo = lidoJson as Record<string, unknown>;
  } catch {
    // Assinado, mas não é JSON: o webhook foi criado no formato antigo da API.
    return fail("invalid_request", "invalid_json", 400);
  }

  const externalId = idDoAviso(topico as string, String(corpo.id ?? "sem-id"), corpoCru);
  const headers: Record<string, string> = {};
  req.headers.forEach((valor, chave) => {
    if (chave !== "authorization" && chave !== "cookie") headers[chave] = valor;
  });

  const { data: aviso, error: erroDoLog } = await admin
    .from("webhook_events_log")
    .insert({
      organization_id: org,
      provider: WOOCOMMERCE_PROVIDER,
      http_method: "POST",
      headers,
      raw_body: corpoCru,
      payload_parsed: corpo,
      signature_header: assinatura,
      valid_signature: true,
      event_type: topico,
      external_id: externalId,
      status: "received",
      attempts: 0,
    })
    .select("id")
    .single();
  if (erroDoLog?.code === "23505") return ok({ accepted: true, idempotent: true });
  if (erroDoLog || !aviso) {
    logger.error("[woocommerce.webhook] log insert failed", {
      organization_id: org,
      detalhe: erroDoLog?.message ?? "insert sem id",
    });
    return fail("internal_error", "Não foi possível registrar o aviso.", 500);
  }

  const { error: erroDaEmissao } = await admin.rpc("emit_event", {
    p_event_type: evento,
    p_entity_kind: "woocommerce_webhook",
    p_entity_id: aviso.id,
    p_payload: { webhook_event_id: aviso.id },
    p_metadata: { external_id: externalId },
    p_organization_id: org,
  });
  if (erroDaEmissao) {
    logger.error("[woocommerce.webhook] emit_event failed", {
      organization_id: org,
      detalhe: erroDaEmissao.message,
    });
    // Sem o evento o pedido não entra. A linha sai para um reenvio manual do
    // mesmo corpo não ser descartado como repetido.
    await admin.from("webhook_events_log").delete().eq("organization_id", org).eq("id", aviso.id);
    return fail("internal_error", "Não foi possível registrar o aviso.", 500);
  }

  await audit({
    action: "woocommerce.webhook_received",
    organizationId: org,
    resourceType: "woocommerce_webhook",
    resourceId: null,
    metadata: { topico, external_id: externalId },
  });
  return ok({ accepted: true });
}
