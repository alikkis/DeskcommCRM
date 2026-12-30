"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { podeAdministrarEmpresa } from "@/lib/auth/pode-administrar-empresa";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { supportWriteError } from "@/lib/impersonate/support";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";
import { WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";

export type WooCommerceActionError =
  | "auth_required"
  | "no_active_org"
  | "forbidden"
  | "mfa_required"
  | "invalid_secret"
  | "encryption_unavailable"
  | "not_connected"
  | "db_error";

export type WooCommerceActionResult = { ok: true } | { ok: false; error: WooCommerceActionError };

const segredoSchema = z.string().trim().min(16).max(200);

async function contexto() {
  const user = await loadAuthUser();
  if (!user) return { erro: "auth_required" as const };
  if (supportWriteError(user.support)) return { erro: "forbidden" as const };
  const org = await resolveActiveOrg(user);
  if (!org) return { erro: "no_active_org" as const };
  if (!podeAdministrarEmpresa(user, org)) return { erro: "forbidden" as const };
  if (await mfaEmDivida()) return { erro: "mfa_required" as const };
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "woocommerce", org.orgId))) return { erro: "forbidden" as const };
  const { data, error } = await admin
    .from("tenant_integrations")
    .select("id")
    .eq("organization_id", org.orgId)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .maybeSingle();
  if (error) return { erro: "db_error" as const };
  return { admin, userId: user.id, orgId: org.orgId, existenteId: data?.id ?? null };
}

export async function saveWooCommerceIntegration(input: {
  webhookSecret: string;
}): Promise<WooCommerceActionResult> {
  const segredo = segredoSchema.safeParse(input.webhookSecret);
  if (!segredo.success) return { ok: false, error: "invalid_secret" };
  const c = await contexto();
  if ("erro" in c) return { ok: false, error: c.erro! };

  const cifrado = await encryptWebhookSecret(c.admin, segredo.data);
  if (!cifrado) return { ok: false, error: "encryption_unavailable" };

  const comum = {
    status: "healthy",
    status_reason: null,
    webhook_secret_encrypted: cifrado,
    // A tabela exige a coluna; não há token de acesso e ela nunca é lida.
    oauth_access_token_encrypted: cifrado,
    updated_at: new Date().toISOString(),
  };
  const { data: gravado, error } = c.existenteId
    ? await c.admin
        .from("tenant_integrations")
        .update(comum)
        .eq("organization_id", c.orgId)
        .eq("id", c.existenteId)
        .select("id")
        .single()
    : await c.admin
        .from("tenant_integrations")
        .insert({
          ...comum,
          organization_id: c.orgId,
          provider: WOOCOMMERCE_PROVIDER,
          webhook_path_token: randomBytes(24).toString("hex"),
          scopes: [],
          store_metadata: {},
        })
        .select("id")
        .single();
  if (error || !gravado) return { ok: false, error: "db_error" };

  await audit({
    action: "woocommerce.connected",
    organizationId: c.orgId,
    actorUserId: c.userId,
    resourceType: "tenant_integration",
    resourceId: gravado.id,
    metadata: { segredo_trocado: true },
  });
  revalidatePath("/app/integrations/woocommerce");
  return { ok: true };
}

export async function disconnectWooCommerce(): Promise<WooCommerceActionResult> {
  const c = await contexto();
  if ("erro" in c) return { ok: false, error: c.erro! };
  if (!c.existenteId) return { ok: false, error: "not_connected" };
  const { error } = await c.admin
    .from("tenant_integrations")
    .update({ status: "disconnected", status_reason: "user_disconnected" })
    .eq("organization_id", c.orgId)
    .eq("id", c.existenteId);
  if (error) return { ok: false, error: "db_error" };
  await audit({
    action: "woocommerce.disconnected",
    organizationId: c.orgId,
    actorUserId: c.userId,
    resourceType: "tenant_integration",
    resourceId: c.existenteId,
  });
  revalidatePath("/app/integrations/woocommerce");
  return { ok: true };
}
