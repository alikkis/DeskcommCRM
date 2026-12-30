"use client";

import * as React from "react";
import { useTransition } from "react";
import { toast } from "sonner";

import {
  connectWooCommerce,
  disconnectWooCommerce,
  refreshWooCommerceStore,
  rotateWooCommerceSecret,
  saveWooCommerceSettings,
  type WooCommerceActionError,
  type WooCommerceActionResult,
} from "@/app/actions/integrations/woocommerce";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxField } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/hooks/i18n/useT";
import { copyToClipboard } from "@/lib/clipboard";
import {
  RASCUNHOS,
  semMapa,
  STATUS_PADRAO,
  type ConfiguracaoDaLoja,
  type StatusDoPedido,
} from "@/lib/woocommerce/loja";

type T = ReturnType<typeof useT>;

export interface ConexaoWooCommerce {
  status: string;
  motivo: string | null;
  ultimoAviso: string | null;
  webhookUrl: string | null;
  loja: ConfiguracaoDaLoja;
}

interface Props {
  isAdmin: boolean;
  conexao: ConexaoWooCommerce | null;
  membros: Array<{ id: string; nome: string }>;
}

function textoDoErro(t: T, erro: WooCommerceActionError): string {
  switch (erro) {
    case "endereco_invalido":
    case "endereco_recusado":
      return t("Confira o endereço da loja: precisa ser público e começar com https://.");
    case "endereco_redireciona":
      return t("A loja redireciona para outro endereço. Use o endereço final, com ou sem www.");
    case "loja_inalcancavel":
      return t(
        "O CRM não conseguiu falar com a loja. Confira o endereço e se o site bloqueia acessos de fora.",
      );
    case "chave_recusada":
      return t(
        "A loja recusou a chave. Confira a chave e o segredo, e se o usuário dela administra a loja.",
      );
    case "api_nao_encontrada":
      return t(
        "Não há API do WooCommerce neste endereço. Confira a pasta da loja e os links permanentes do WordPress.",
      );
    case "loja_com_erro":
    case "resposta_invalida":
      return t("A loja respondeu com erro. Tente de novo em alguns minutos.");
    case "chave_obrigatoria":
      return t("Cole a chave e o segredo da API da loja.");
    case "responsavel_invalido":
      return t("Essa pessoa não pode mais ser responsável. Escolha outra.");
    case "mfa_required":
      return t("Confirme o segundo fator para salvar a conexão.");
    case "forbidden":
      return t("Somente administradores podem configurar integrações.");
    default:
      return t("Não foi possível salvar a conexão.");
  }
}

function nomeDoStatus(t: T, status: StatusDoPedido): string {
  switch (status) {
    case "pending":
      return t("Pendente");
    case "paid":
      return t("Pago");
    case "fulfilled":
      return t("Concluído");
    case "shipped":
      return t("Enviado");
    case "delivered":
      return t("Entregue");
    case "cancelled":
      return t("Cancelado");
    case "refunded":
      return t("Reembolsado");
  }
}

const ORDEM: readonly StatusDoPedido[] = [
  "pending",
  "paid",
  "fulfilled",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];

export function WooCommerceForm({ isAdmin, conexao, membros }: Props) {
  const t = useT();
  const [segredoNovo, setSegredoNovo] = React.useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function executar(acao: () => Promise<WooCommerceActionResult>, sucesso: string) {
    startTransition(async () => {
      const res = await acao();
      if (!res.ok) {
        toast.error(textoDoErro(t, res.error));
        return;
      }
      if (res.segredo) setSegredoNovo(res.segredo);
      toast.success(sucesso);
    });
  }

  const comum = { t, pending, isAdmin, executar };
  return (
    <div className="space-y-6">
      {conexao ? <Situacao t={t} conexao={conexao} /> : null}
      <Conexao {...comum} conexao={conexao} aoDesconectar={() => setSegredoNovo(null)} />
      {conexao?.webhookUrl ? (
        <Webhooks {...comum} conexao={conexao} url={conexao.webhookUrl} segredo={segredoNovo} />
      ) : null}
      {conexao && isAdmin ? (
        // Outra loja ou releitura: o formulário recomeça do que está gravado.
        <Ajustes
          key={JSON.stringify(conexao.loja)}
          {...comum}
          loja={conexao.loja}
          membros={membros}
        />
      ) : null}
      {!isAdmin ? (
        <p className="text-xs text-muted-foreground">
          {t("Somente administradores podem configurar integrações.")}
        </p>
      ) : null}
    </div>
  );
}

interface Comum {
  t: T;
  pending: boolean;
  isAdmin: boolean;
  executar: (acao: () => Promise<WooCommerceActionResult>, sucesso: string) => void;
}

function Situacao({ t, conexao }: { t: T; conexao: ConexaoWooCommerce }) {
  const faltam = semMapa(conexao.loja).length;
  const quando = conexao.ultimoAviso
    ? new Date(conexao.ultimoAviso).toLocaleString(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      })
    : null;
  let aviso: string | null = null;
  if (conexao.motivo === "assinatura_invalida") {
    aviso = t(
      "A loja está mandando avisos com outro segredo. Troque o segredo e cole o novo nos dois webhooks.",
    );
  } else if (conexao.motivo === "outra_loja") {
    aviso = t(
      "Chegou aviso de outro site com o segredo desta loja, provavelmente uma cópia de teste. Ele foi ignorado.",
    );
  }
  return (
    <div className="space-y-2 rounded-md border border-border bg-surface p-4 text-sm" role="status">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={
            conexao.status === "error"
              ? "destructive"
              : conexao.status === "healthy"
                ? "secondary"
                : "outline"
          }
        >
          {conexao.status === "error"
            ? t("Com problema")
            : conexao.status === "healthy"
              ? t("Recebendo pedidos")
              : t("Aguardando o primeiro pedido")}
        </Badge>
        {quando ? (
          <span className="text-muted-foreground" suppressHydrationWarning>
            {t("Último aviso da loja:")} {quando}
          </span>
        ) : null}
      </div>
      {aviso ? <p className="text-error-fg">{aviso}</p> : null}
      {faltam > 0 ? (
        <p>
          {t("Status da loja sem significado definido:")} {faltam}.{" "}
          {t("Pedidos nesses status entram sem mudar de status e sem mandar mensagem.")}
        </p>
      ) : null}
    </div>
  );
}

function Conexao({
  t,
  pending,
  isAdmin,
  executar,
  conexao,
  aoDesconectar,
}: Comum & { conexao: ConexaoWooCommerce | null; aoDesconectar: () => void }) {
  const [storeUrl, setStoreUrl] = React.useState(conexao?.loja.storeUrl ?? "");
  const [chave, setChave] = React.useState("");
  const [segredo, setSegredo] = React.useState("");
  const travado = !isAdmin || pending;

  function conectar(e: React.FormEvent) {
    e.preventDefault();
    executar(async () => {
      const res = await connectWooCommerce({ storeUrl, chave, segredo });
      if (res.ok) {
        setChave("");
        setSegredo("");
      }
      return res;
    }, t("A loja respondeu e a conexão foi salva."));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Loja")}</CardTitle>
        <CardDescription>
          {t(
            "Na loja, abra WooCommerce › Configurações › Avançado › API REST e crie uma chave com permissão de Leitura. O CRM só lê: não altera nada na loja.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={conectar} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="woo-loja">{t("Endereço da loja")}</Label>
            <Input
              id="woo-loja"
              value={storeUrl}
              onChange={(e) => setStoreUrl(e.target.value)}
              placeholder="https://"
              inputMode="url"
              required
              disabled={travado}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="woo-chave">{t("Chave do consumidor")}</Label>
              <Input
                id="woo-chave"
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder="ck_"
                autoComplete="off"
                className="font-mono text-xs"
                required={!conexao}
                disabled={travado}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="woo-segredo">{t("Segredo do consumidor")}</Label>
              <Input
                id="woo-segredo"
                type="password"
                value={segredo}
                onChange={(e) => setSegredo(e.target.value)}
                placeholder="cs_"
                autoComplete="new-password"
                className="font-mono text-xs"
                required={!conexao}
                disabled={travado}
              />
            </div>
          </div>
          {conexao ? (
            <p className="text-xs text-muted-foreground">
              {t(
                "Deixe a chave em branco para manter a atual. Trocar de loja pede chave nova e webhooks novos.",
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={travado}>
              {pending ? t("Verificando…") : conexao ? t("Verificar e salvar") : t("Conectar loja")}
            </Button>
            {conexao ? (
              <Button
                type="button"
                variant="outline"
                disabled={travado}
                onClick={() => {
                  aoDesconectar();
                  executar(disconnectWooCommerce, t("Loja desconectada."));
                }}
              >
                {t("Desconectar")}
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Webhooks({
  t,
  pending,
  executar,
  conexao,
  url,
  segredo,
}: Comum & { conexao: ConexaoWooCommerce; url: string; segredo: string | null }) {
  const { webhooks } = conexao.loja;
  async function copiar(valor: string) {
    if (await copyToClipboard(valor)) toast.success(t("Copiado."));
    else toast.error(t("Não foi possível copiar."));
  }
  const situacao = (topico: string) =>
    webhooks?.[topico] === "active"
      ? t("ativo")
      : webhooks?.[topico] === "ausente"
        ? t("não encontrado na loja")
        : t("parado na loja");

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Configuração do Webhook")}</CardTitle>
        <CardDescription>
          {t(
            "Na loja, abra WooCommerce › Configurações › Avançado › Webhooks e crie dois webhooks ativos, com esta URL e o mesmo segredo: tópico «Pedido criado» e tópico «Pedido atualizado», versão da API v3.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <CampoParaCopiar
          id="woo-url"
          rotulo={t("URL de entrega do webhook")}
          valor={url}
          copiar={copiar}
          t={t}
        />
        {segredo ? (
          <div className="space-y-2">
            <CampoParaCopiar
              id="woo-secret"
              rotulo={t("Segredo do webhook")}
              valor={segredo}
              copiar={copiar}
              t={t}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "Cole agora nos dois webhooks da loja. Depois de sair desta tela ele não aparece de novo.",
              )}
            </p>
          </div>
        ) : null}
        {webhooks ? (
          <ul className="space-y-1 text-sm">
            <li>
              {t("Pedido criado")}: {situacao("order.created")}
            </li>
            <li>
              {t("Pedido atualizado")}: {situacao("order.updated")}
            </li>
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => executar(refreshWooCommerceStore, t("Dados da loja atualizados."))}
          >
            {t("Atualizar dados da loja")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              executar(
                rotateWooCommerceSecret,
                t("Segredo trocado. Cole o novo nos dois webhooks."),
              )
            }
          >
            {t("Trocar segredo")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CampoParaCopiar(p: {
  id: string;
  rotulo: string;
  valor: string;
  copiar: (valor: string) => void;
  t: T;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={p.id}>{p.rotulo}</Label>
      <div className="flex items-center gap-2">
        <Input id={p.id} readOnly value={p.valor} className="font-mono text-xs" />
        <Button type="button" variant="outline" size="sm" onClick={() => p.copiar(p.valor)}>
          {p.t("Copiar")}
        </Button>
      </div>
    </div>
  );
}

function Ajustes({
  t,
  pending,
  executar,
  loja,
  membros,
}: Comum & { loja: ConfiguracaoDaLoja; membros: Props["membros"] }) {
  const [mapa, setMapa] = React.useState<Record<string, StatusDoPedido>>(loja.mapaDeStatus);
  const [naEntrega, setNaEntrega] = React.useState<string[]>(loja.pagamentoNaEntrega);
  const [responsavel, setResponsavel] = React.useState(loja.responsavelId ?? "");

  function mudarStatus(slug: string, valor: string) {
    setMapa((atual) => {
      const { [slug]: _, ...resto } = atual;
      // Igual ao padrão não precisa de linha própria.
      return !valor || STATUS_PADRAO[slug] === valor
        ? resto
        : { ...resto, [slug]: valor as StatusDoPedido };
    });
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    executar(
      () =>
        saveWooCommerceSettings({
          mapaDeStatus: mapa,
          pagamentoNaEntrega: naEntrega,
          responsavelId: responsavel || null,
        }),
      t("Salvo."),
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Como ler os pedidos")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={salvar} className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">
              {t("O que cada status da loja significa no CRM")}
            </legend>
            {loja.statuses
              .filter(({ slug }) => !RASCUNHOS.has(slug))
              .map(({ slug, nome }) => (
                <div key={slug} className="grid items-center gap-2 sm:grid-cols-2">
                  <Label htmlFor={`woo-status-${slug}`}>
                    {nome} <code className="text-xs text-muted-foreground">{slug}</code>
                  </Label>
                  <NativeSelect
                    id={`woo-status-${slug}`}
                    value={mapa[slug] ?? STATUS_PADRAO[slug] ?? ""}
                    onChange={(e) => mudarStatus(slug, e.target.value)}
                    disabled={pending}
                  >
                    {STATUS_PADRAO[slug] ? null : <option value="">{t("Não definido")}</option>}
                    {ORDEM.map((s) => (
                      <option key={s} value={s}>
                        {nomeDoStatus(t, s)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ))}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t("Formas de pagamento na entrega")}</legend>
            <p className="text-xs text-muted-foreground">
              {t(
                "Marque as que o cliente paga ao receber. O pedido só conta como pago quando a loja o conclui.",
              )}
            </p>
            {loja.gateways.map(({ id, titulo, ativo }) => (
              <CheckboxField
                key={id}
                label={titulo}
                description={ativo ? id : `${id} · ${t("desativada na loja")}`}
                // `cod` é na entrega por definição do WooCommerce.
                checked={id === "cod" || naEntrega.includes(id)}
                disabled={pending || id === "cod"}
                onChange={(e) =>
                  setNaEntrega((atual) =>
                    e.target.checked ? [...atual, id] : atual.filter((x) => x !== id),
                  )
                }
              />
            ))}
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="woo-responsavel">{t("Responsável pelos clientes novos")}</Label>
            <NativeSelect
              id="woo-responsavel"
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
              disabled={pending}
            >
              <option value="">{t("Sem responsável")}</option>
              {membros.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              {t(
                "Só vale para contato criado por um pedido. Quem já está no CRM não muda de responsável.",
              )}
            </p>
          </div>

          <Button type="submit" disabled={pending}>
            {pending ? t("Salvando…") : t("Salvar")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
