"use client";

import * as React from "react";
import { useTransition } from "react";
import { toast } from "sonner";

import { disconnectWooCommerce, saveWooCommerceIntegration } from "@/app/actions/integrations/woocommerce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { copyToClipboard } from "@/lib/clipboard";

interface Props {
  isAdmin: boolean;
  isConnected: boolean;
  webhookUrl: string | null;
}

/** 32 bytes em hexadecimal: sem caractere que o WordPress reescreva. */
function gerarSegredo(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export function WooCommerceForm({ isAdmin, isConnected, webhookUrl }: Props) {
  const t = useT();
  const [segredo, setSegredo] = React.useState("");
  const [pending, startTransition] = useTransition();

  async function copiar(valor: string) {
    if (await copyToClipboard(valor)) toast.success(t("Copiado."));
    else toast.error(t("Não foi possível copiar."));
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveWooCommerceIntegration({ webhookSecret: segredo });
      if (!res.ok) {
        toast.error(`${t("Não foi possível salvar a conexão.")} (${res.error})`);
        return;
      }
      // O segredo fica no campo até a pessoa colá-lo na loja: ele não volta do servidor.
      toast.success(t("Conexão salva."));
    });
  }

  function desconectar() {
    startTransition(async () => {
      const res = await disconnectWooCommerce();
      if (!res.ok) toast.error(`${t("Não foi possível desconectar.")} (${res.error})`);
      else toast.success(t("Loja desconectada."));
    });
  }

  return (
    <div className="space-y-6">
      {webhookUrl ? (
        <div className="space-y-2 rounded-md border border-border bg-muted/40 p-4">
          <Label htmlFor="woo-url">{t("URL de entrega do webhook")}</Label>
          <div className="flex items-center gap-2">
            <Input id="woo-url" readOnly value={webhookUrl} className="font-mono text-xs" />
            <Button type="button" variant="outline" size="sm" onClick={() => copiar(webhookUrl)}>
              {t("Copiar")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Na loja, abra WooCommerce › Configurações › Avançado › Webhooks e crie dois webhooks ativos, com esta URL e o mesmo segredo: tópico «Pedido criado» e tópico «Pedido atualizado», versão da API v3.")}
          </p>
        </div>
      ) : null}

      <form onSubmit={salvar} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="woo-secret">{t("Segredo do webhook")}</Label>
          <Input
            id="woo-secret"
            value={segredo}
            onChange={(e) => setSegredo(e.target.value)}
            autoComplete="off"
            className="font-mono text-xs"
            required
            minLength={16}
            disabled={!isAdmin || pending}
          />
          <p className="text-xs text-muted-foreground">
            {t("Gere um segredo, salve e cole o mesmo valor no campo «Segredo» dos webhooks da loja. Depois de sair desta tela ele não aparece de novo.")}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!isAdmin || pending}
              onClick={() => setSegredo(gerarSegredo())}
            >
              {t("Gerar segredo")}
            </Button>
            {segredo ? (
              <Button type="button" variant="outline" size="sm" onClick={() => copiar(segredo)}>
                {t("Copiar")}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!isAdmin || pending}>
            {pending ? t("Salvando…") : isConnected ? t("Salvar conexão") : t("Conectar loja")}
          </Button>
          {isConnected && isAdmin ? (
            <Button type="button" variant="outline" disabled={pending} onClick={desconectar}>
              {t("Desconectar")}
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
