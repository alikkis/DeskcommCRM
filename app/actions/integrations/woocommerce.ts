"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { podeAdministrarEmpresa } from "@/lib/auth/pode-administrar-empresa";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { supportWriteError } from "@/lib/impersonate/support";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptWebhookSecret, encryptWebhookSecret } from "@/lib/webhooks/secrets";
import { consultarLoja, type CredencialDaLoja, type ErroDaLoja } from "@/lib/woocommerce/cliente";
import { urlDeEntrega, WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";
import {
  chaveDaLoja,
  configuracaoDaLoja,
  enderecoDaLoja,
  metadataDaLoja,
  pareceNaEntrega,
  STATUS_DO_PEDIDO,
} from "@/lib/woocommerce/loja";

export type WooCommerceActionError =
  | ErroDaLoja
  | "auth_required"
  | "no_active_org"
  | "forbidden"
  | "mfa_required"
  | "endereco_invalido"
  | "chave_obrigatoria"
  | "dados_invalidos"
  | "responsavel_invalido"
  | "encryption_unavailable"
  | "not_connected"
  | "db_error";

/** `segredo` só vem quando acabou de nascer: é a única vez em que ele sai do servidor. */
export type WooCommerceActionResult =
  { ok: true; segredo?: string } | { ok: false; error: WooCommerceActionError };

const TELA = "/app/integrations/woocommerce";
/** bytea vazio: a coluna é obrigatória e a credencial foi apagada. */
const APAGADO = "\\x";

const novoSegredo = () => randomBytes(32).toString("hex");
const falha = (error: WooCommerceActionError) => ({ ok: false, error }) as const;

async function contexto() {
  const user = await loadAuthUser();
  if (!user) return falha("auth_required");
  if (supportWriteError(user.support)) return falha("forbidden");
  const org = await resolveActiveOrg(user);
  if (!org) return falha("no_active_org");
  if (!podeAdministrarEmpresa(user, org)) return falha("forbidden");
  if (await mfaEmDivida()) return falha("mfa_required");
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "woocommerce", org.orgId))) return falha("forbidden");
  const { data, error } = await admin
    .from("tenant_integrations")
    .select("id, status, webhook_path_token, oauth_access_token_encrypted, store_metadata")
    .eq("organization_id", org.orgId)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .maybeSingle();
  if (error) return falha("db_error");
  return { ok: true, admin, userId: user.id, orgId: org.orgId, atual: data ?? null } as const;
}
type Contexto = Extract<Awaited<ReturnType<typeof contexto>>, { ok: true }>;

/** A chave da API mora cifrada em `oauth_access_token_encrypted`, como `ck:cs`. */
async function credencialGravada(c: Contexto): Promise<CredencialDaLoja | null> {
  const { storeUrl } = configuracaoDaLoja(c.atual?.store_metadata);
  if (!storeUrl || !c.atual || c.atual.status === "disconnected") return null;
  const cifrada = c.atual.oauth_access_token_encrypted;
  if (!cifrada || cifrada === APAGADO) return null;
  const [chave, segredo] = ((await decryptWebhookSecret(c.admin, cifrada)) ?? "").split(":");
  return chave && segredo ? { storeUrl, chave, segredo } : null;
}

async function gravar(c: Contexto, campos: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await c.admin
    .from("tenant_integrations")
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq("organization_id", c.orgId)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .select("id")
    .maybeSingle();
  return !error && data !== null;
}

async function registrar(
  c: Contexto,
  action: "woocommerce.connected" | "woocommerce.disconnected" | "woocommerce.settings_updated",
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await audit({
    action,
    organizationId: c.orgId,
    actorUserId: c.userId,
    resourceType: "tenant_integration",
    resourceId: c.atual?.id ?? null,
    metadata,
  });
  revalidatePath(TELA);
}

const conexaoSchema = z.object({
  storeUrl: z.string().max(300),
  // Os dois pontos separam o par no texto cifrado; o WooCommerce não os usa.
  chave: z
    .string()
    .trim()
    .max(200)
    .regex(/^[^:\s]*$/),
  segredo: z
    .string()
    .trim()
    .max(200)
    .regex(/^[^:\s]*$/),
});

/**
 * Testa a chave na loja e só então grava. Outra loja (ou religar depois de
 * desconectar) troca URL e segredo do webhook: os da anterior deixam de valer.
 */
export async function connectWooCommerce(input: {
  storeUrl: string;
  chave: string;
  segredo: string;
}): Promise<WooCommerceActionResult> {
  const dados = conexaoSchema.safeParse(input);
  if (!dados.success) return falha("dados_invalidos");
  const storeUrl = enderecoDaLoja(dados.data.storeUrl);
  if (!storeUrl) return falha("endereco_invalido");
  const c = await contexto();
  if (!c.ok) return c;

  const antes = configuracaoDaLoja(c.atual?.store_metadata);
  const mesmaLoja =
    c.atual !== null &&
    c.atual.status !== "disconnected" &&
    antes.storeUrl !== null &&
    chaveDaLoja(antes.storeUrl) === chaveDaLoja(storeUrl);

  let credencial: CredencialDaLoja | null = null;
  if (dados.data.chave && dados.data.segredo) {
    credencial = { storeUrl, chave: dados.data.chave, segredo: dados.data.segredo };
  } else if (mesmaLoja && !dados.data.chave && !dados.data.segredo) {
    const gravada = await credencialGravada(c);
    credencial = gravada && { ...gravada, storeUrl };
  }
  if (!credencial) return falha("chave_obrigatoria");

  const pathToken = mesmaLoja ? c.atual!.webhook_path_token : randomBytes(24).toString("hex");
  const retrato = await consultarLoja(credencial, urlDeEntrega(await headers(), pathToken));
  if (!retrato.ok) return falha(retrato.erro);

  const chaveCifrada = await encryptWebhookSecret(
    c.admin,
    `${credencial.chave}:${credencial.segredo}`,
  );
  if (!chaveCifrada) return falha("encryption_unavailable");
  const segredo = mesmaLoja ? undefined : novoSegredo();
  const segredoCifrado = segredo ? await encryptWebhookSecret(c.admin, segredo) : null;
  if (segredo && !segredoCifrado) return falha("encryption_unavailable");

  const agora = new Date().toISOString();
  const { statuses, gateways, webhooks } = retrato;
  const campos = {
    oauth_access_token_encrypted: chaveCifrada,
    last_health_check_at: agora,
    store_metadata: metadataDaLoja(
      mesmaLoja
        ? { ...antes, storeUrl, statuses, gateways, webhooks }
        : {
            storeUrl,
            conectadaEm: agora,
            statuses,
            gateways,
            webhooks,
            mapaDeStatus: {},
            pagamentoNaEntrega: gateways.filter(pareceNaEntrega).map((g) => g.id),
            responsavelId: null,
          },
    ),
    ...(segredoCifrado
      ? {
          webhook_secret_encrypted: segredoCifrado,
          webhook_path_token: pathToken,
          // Só o primeiro aviso com assinatura certa prova que a loja fala com o CRM.
          status: "connecting",
          status_reason: null,
          last_sync_at: null,
        }
      : {}),
  };
  if (c.atual) {
    if (!(await gravar(c, campos))) return falha("db_error");
  } else {
    const { error } = await c.admin.from("tenant_integrations").insert({
      ...campos,
      organization_id: c.orgId,
      provider: WOOCOMMERCE_PROVIDER,
      webhook_secret_encrypted: segredoCifrado!,
      webhook_path_token: pathToken,
      scopes: [],
    });
    if (error) return falha("db_error");
  }
  await registrar(c, "woocommerce.connected", {
    loja: chaveDaLoja(storeUrl),
    loja_nova: !mesmaLoja,
  });
  return segredo ? { ok: true, segredo } : { ok: true };
}

/** Relê status, formas de pagamento e webhooks da loja com a chave gravada. */
export async function refreshWooCommerceStore(): Promise<WooCommerceActionResult> {
  const c = await contexto();
  if (!c.ok) return c;
  const credencial = await credencialGravada(c);
  if (!credencial) return falha("not_connected");
  const retrato = await consultarLoja(
    credencial,
    urlDeEntrega(await headers(), c.atual!.webhook_path_token),
  );
  if (!retrato.ok) return falha(retrato.erro);
  const { statuses, gateways, webhooks } = retrato;
  const store_metadata = metadataDaLoja({
    ...configuracaoDaLoja(c.atual!.store_metadata),
    statuses,
    gateways,
    webhooks,
  });
  if (!(await gravar(c, { store_metadata, last_health_check_at: new Date().toISOString() }))) {
    return falha("db_error");
  }
  await registrar(c, "woocommerce.settings_updated", { releitura: true });
  return { ok: true };
}

export async function rotateWooCommerceSecret(): Promise<WooCommerceActionResult> {
  const c = await contexto();
  if (!c.ok) return c;
  if (!c.atual || c.atual.status === "disconnected") return falha("not_connected");
  const segredo = novoSegredo();
  const cifrado = await encryptWebhookSecret(c.admin, segredo);
  if (!cifrado) return falha("encryption_unavailable");
  const gravou = await gravar(c, {
    webhook_secret_encrypted: cifrado,
    status: "connecting",
    status_reason: null,
  });
  if (!gravou) return falha("db_error");
  await registrar(c, "woocommerce.settings_updated", { segredo_trocado: true });
  return { ok: true, segredo };
}

const ajustesSchema = z.object({
  mapaDeStatus: z.record(z.string().min(1).max(60), z.enum(STATUS_DO_PEDIDO)),
  pagamentoNaEntrega: z.array(z.string().min(1).max(200)).max(200),
  responsavelId: z.string().uuid().nullable(),
});

export async function saveWooCommerceSettings(
  input: z.infer<typeof ajustesSchema>,
): Promise<WooCommerceActionResult> {
  const dados = ajustesSchema.safeParse(input);
  if (!dados.success) return falha("dados_invalidos");
  const c = await contexto();
  if (!c.ok) return c;
  if (!c.atual || c.atual.status === "disconnected") return falha("not_connected");

  if (dados.data.responsavelId) {
    const { data: membro, error } = await c.admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", c.orgId)
      .eq("user_id", dados.data.responsavelId)
      .is("revoked_at", null)
      .not("accepted_at", "is", null)
      .neq("role", "viewer")
      .maybeSingle();
    if (error) return falha("db_error");
    if (!membro) return falha("responsavel_invalido");
  }

  const store_metadata = metadataDaLoja({
    ...configuracaoDaLoja(c.atual.store_metadata),
    ...dados.data,
  });
  if (!(await gravar(c, { store_metadata }))) return falha("db_error");
  await registrar(c, "woocommerce.settings_updated", {
    status_mapeados: Object.keys(dados.data.mapaDeStatus).length,
    pagamento_na_entrega: dados.data.pagamentoNaEntrega,
    com_responsavel: dados.data.responsavelId !== null,
  });
  return { ok: true };
}

/** Os pedidos ficam; a chave da loja e o segredo do webhook são apagados. */
export async function disconnectWooCommerce(): Promise<WooCommerceActionResult> {
  const c = await contexto();
  if (!c.ok) return c;
  if (!c.atual) return falha("not_connected");
  const gravou = await gravar(c, {
    status: "disconnected",
    status_reason: "user_disconnected",
    oauth_access_token_encrypted: APAGADO,
    webhook_secret_encrypted: APAGADO,
  });
  if (!gravou) return falha("db_error");
  await registrar(c, "woocommerce.disconnected");
  return { ok: true };
}
