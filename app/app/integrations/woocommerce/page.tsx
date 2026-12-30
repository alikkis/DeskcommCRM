import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { Storefront } from "@/lib/ui/icons";
import { nomesDosAtendentesCom } from "@/lib/users/nome-do-atendente";
import { urlDeEntrega, WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";
import { configuracaoDaLoja } from "@/lib/woocommerce/loja";
import { WooCommerceForm } from "./_components/WooCommerceForm";

export default async function WooCommerceIntegrationPage() {
  const user = await loadAuthUser();
  const activeOrg = user ? await resolveActiveOrg(user) : null;
  const admin = createAdminClient();
  if (!activeOrg || !(await moduloLigado(admin, "woocommerce", activeOrg.orgId))) notFound();

  const idioma = normalizarIdioma(user?.locale ?? null);
  const isAdmin = activeOrg.role === "admin" || (user?.is_platform_admin === true && !user.support);
  const { data: integracao } = await admin
    .from("tenant_integrations")
    .select("status, status_reason, webhook_path_token, last_sync_at, store_metadata")
    .eq("organization_id", activeOrg.orgId)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .maybeSingle();
  const conectada = Boolean(integracao && integracao.status !== "disconnected");

  let membros: Array<{ id: string; nome: string }> = [];
  if (conectada && isAdmin) {
    const { data } = await admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", activeOrg.orgId)
      .is("revoked_at", null)
      .not("accepted_at", "is", null)
      .neq("role", "viewer")
      .order("created_at", { ascending: true });
    const ids = (data ?? []).map((m) => m.user_id as string);
    const nomes = await nomesDosAtendentesCom(admin, activeOrg.orgId, ids);
    membros = ids.map((id) => ({ id, nome: nomes.get(id) ?? id.slice(0, 8) }));
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="flex items-start gap-4">
        <div className="rounded-md border border-border bg-surface p-3">
          <Storefront size={28} weight="duotone" className="text-muted-foreground" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">WooCommerce</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {traduzir(
              "Os pedidos da loja WooCommerce entram no CRM, ligados ao contato pelo telefone ou e-mail, e podem disparar mensagens em",
              idioma,
            )}{" "}
            <Link className="underline" href="/app/webhooks">
              {traduzir("Automações", idioma)}
            </Link>
            .
          </p>
        </div>
      </header>

      <WooCommerceForm
        isAdmin={isAdmin}
        conexao={
          conectada && integracao
            ? {
                status: integracao.status,
                motivo: integracao.status_reason,
                ultimoAviso: integracao.last_sync_at,
                // O token do caminho faz parte da credencial: só quem administra o vê.
                webhookUrl: isAdmin
                  ? urlDeEntrega(await headers(), integracao.webhook_path_token)
                  : null,
                loja: configuracaoDaLoja(integracao.store_metadata),
              }
            : null
        }
        membros={membros}
      />
    </div>
  );
}
