import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { Storefront } from "@/lib/ui/icons";
import { WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";
import { WooCommerceForm } from "./_components/WooCommerceForm";

export default async function WooCommerceIntegrationPage() {
  const user = await loadAuthUser();
  const activeOrg = user ? await resolveActiveOrg(user) : null;
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "woocommerce", activeOrg?.orgId))) notFound();

  const idioma = normalizarIdioma(user?.locale ?? null);
  const { data: integracao } = activeOrg
    ? await admin
        .from("tenant_integrations")
        .select("status, webhook_path_token")
        .eq("organization_id", activeOrg.orgId)
        .eq("provider", WOOCOMMERCE_PROVIDER)
        .maybeSingle()
    : { data: null };

  const isAdmin =
    activeOrg?.role === "admin" || (user?.is_platform_admin === true && !user.support);
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "";
  const proto = hdrs.get("x-forwarded-proto") ?? "https";
  const conectada = Boolean(integracao && integracao.status !== "disconnected");
  // O token do caminho faz parte da credencial: só quem administra o vê.
  const webhookUrl =
    conectada && isAdmin && host
      ? `${proto}://${host}/api/v1/webhooks/woocommerce/${integracao!.webhook_path_token}`
      : null;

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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {traduzir("Configuração do Webhook", idioma)}
            {integracao ? (
              <Badge variant={conectada ? "secondary" : "outline"}>{integracao.status}</Badge>
            ) : null}
          </CardTitle>
          <CardDescription>
            {traduzir("Assinatura validada com HMAC-SHA256 via cabeçalho", idioma)}{" "}
            <code>X-WC-Webhook-Signature</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WooCommerceForm isAdmin={isAdmin} isConnected={conectada} webhookUrl={webhookUrl} />
          {!isAdmin ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {traduzir("Somente administradores podem configurar integrações.", idioma)}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
