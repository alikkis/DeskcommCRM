import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";
import { createAdminClient } from "@/lib/supabase/admin";
import { processWooCommerceEvent } from "@/workers/woocommerce-order-worker";
import { meetPgSupabase } from "../support/meet-pg-supabase";

/**
 * O worker do WooCommerce contra o `baseline.sql` aplicado: do arquivo do
 * webhook até `orders`, `contacts` e `event_log`.
 */

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: vi.fn(async () => true) }));

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

const ORG = randomUUID();
const VENDEDOR = randomUUID();
let db: ReturnType<typeof meetPgSupabase>;

async function aviso(corpo: Record<string, unknown>, loja?: string): Promise<EventRow> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into webhook_events_log (organization_id, provider, raw_body, payload_parsed, event_type, external_id, valid_signature)
     values ($1, 'woocommerce', $2, $3, 'order.updated', $4, true) returning id`,
    [ORG, JSON.stringify(corpo), JSON.stringify(corpo), randomUUID()],
  );
  return {
    id: randomUUID(),
    organization_id: ORG,
    event_type: "woocommerce.order_updated",
    entity_kind: "woocommerce_webhook",
    entity_id: rows[0]!.id,
    payload: { webhook_event_id: rows[0]!.id, ...(loja ? { loja } : {}) },
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: new Date().toISOString(),
  };
}

const emSegundos = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 19);
const agora = () => emSegundos(0);

function pedido(id: number, extra: Record<string, unknown> = {}) {
  const criado = agora();
  return {
    id,
    number: String(id),
    status: "processing",
    currency: "UAH",
    total: "1250.50",
    payment_method: "cod",
    date_created_gmt: criado,
    date_modified_gmt: criado,
    billing: {
      first_name: "Олена",
      last_name: "Тест",
      phone: "067 123 45 67",
      email: "olena@example.com",
      country: "UA",
    },
    line_items: [{ name: "Товар", quantity: 1, total: "1250.50" }],
    ...extra,
  };
}

async function gatilhos(pedidoId?: number): Promise<string[]> {
  const { rows } = await pool.query<{ event_type: string }>(
    `select event_type from event_log where organization_id = $1 and event_type like 'order.%'
       and ($2::text is null or payload->>'order_number' = $2) order by event_type`,
    [ORG, pedidoId === undefined ? null : String(pedidoId)],
  );
  return rows.map((r) => r.event_type);
}

const statusDe = async (id: number) =>
  (
    await pool.query(
      "select status, payload->>'woo_status' as woo from orders where external_id = $1",
      [`woocommerce:loja.ua:${id}`],
    )
  ).rows[0];

beforeAll(async () => {
  await pool.query(
    "insert into organizations (id, slug, legal_name, display_name) values ($1, $2, 'Woo', 'Woo')",
    [ORG, `woo-${ORG.slice(0, 8)}`],
  );
  await pool.query("insert into auth.users (id, email) values ($1, $2)", [
    VENDEDOR,
    `${VENDEDOR}@x.test`,
  ]);
  await pool.query(
    "insert into user_organizations (user_id, organization_id, role, accepted_at) values ($1, $2, 'agent', now())",
    [VENDEDOR, ORG],
  );
  await pool.query(
    `insert into tenant_integrations (organization_id, provider, status, webhook_path_token,
       oauth_access_token_encrypted, webhook_secret_encrypted, scopes, store_metadata)
     values ($1, 'woocommerce', 'healthy', $2, '\\x', '\\x', '{}', $3)`,
    [
      ORG,
      randomUUID(),
      JSON.stringify({
        store_url: "https://loja.ua",
        conectada_em: new Date(Date.now() - 3_600_000).toISOString(),
        mapa_de_status: { vidpravleno: "shipped" },
        pagamento_na_entrega: ["np_cod"],
        responsavel_id: VENDEDOR,
      }),
    ],
  );
  db = meetPgSupabase(pool);
  vi.mocked(createAdminClient).mockReturnValue(db.client as never);
});

it("pedido com pagamento na entrega vira contato e pedido, sem contar como pago", async () => {
  const res = await processWooCommerceEvent(await aviso(pedido(101)));
  expect(res).toMatchObject({ status: "ok", detail: "pedido_gravado" });
  expect(db.errors).toEqual([]);

  const { rows: contatos } = await pool.query(
    "select id, phone_number, source, carteira_user_id from contacts where organization_id = $1",
    [ORG],
  );
  expect(contatos).toHaveLength(1);
  expect(contatos[0]).toMatchObject({
    phone_number: "+380671234567",
    source: "woocommerce",
    carteira_user_id: VENDEDOR,
  });

  const { rows } = await pool.query(
    "select contact_id, external_provider, external_id, status, total_cents::int as total, currency, payload from orders where organization_id = $1",
    [ORG],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    contact_id: contatos[0].id,
    external_provider: "external",
    external_id: "woocommerce:loja.ua:101",
    total: 125050,
    currency: "UAH",
  });
  expect(JSON.stringify(rows[0].payload)).not.toContain("olena@");
  expect(await gatilhos()).toEqual(["order.created"]);
});

it("concluído dispara pago uma vez; aviso antigo não volta o status; repetido não duplica", async () => {
  const depois = new Date(Date.now() + 60_000).toISOString().slice(0, 19);
  const concluido = pedido(101, { status: "completed", date_modified_gmt: depois });
  await processWooCommerceEvent(await aviso(concluido));
  await processWooCommerceEvent(await aviso(concluido));
  const antigo = await processWooCommerceEvent(
    await aviso(pedido(101, { date_modified_gmt: "2020-01-01T00:00:00" })),
  );
  expect(antigo).toMatchObject({ status: "skipped", detail: "pedido_desatualizado" });

  const { rows } = await pool.query(
    "select status, fulfillment_status from orders where organization_id = $1",
    [ORG],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("fulfilled");
  expect((await gatilhos()).filter((t) => t === "order.paid")).toHaveLength(1);
  expect(db.errors).toEqual([]);
});

it("pedido antigo de loja recém-conectada entra sem disparar mensagem", async () => {
  const antes = (await gatilhos()).length;
  const res = await processWooCommerceEvent(
    await aviso(
      pedido(55, {
        date_created_gmt: "2025-01-01T10:00:00",
        status: "completed",
      }),
    ),
  );
  expect(res).toMatchObject({ status: "ok", detail: "pedido_gravado" });
  expect((await gatilhos()).length).toBe(antes);
});

it("pedido de antes da conexão entra calado, mesmo recente", async () => {
  await processWooCommerceEvent(
    await aviso(pedido(56, { date_created_gmt: emSegundos(-7_200_000) })),
  );
  expect(await statusDe(56)).toBeDefined();
  expect(await gatilhos(56)).toEqual([]);
});

it("no mesmo segundo, fora de ordem, «pago» sai uma vez só", async () => {
  const pago = pedido(201, { payment_method: "liqpay" });
  await processWooCommerceEvent(await aviso(pago));
  await processWooCommerceEvent(await aviso({ ...pago, status: "pending" }));
  await processWooCommerceEvent(
    await aviso({ ...pago, status: "completed", date_modified_gmt: emSegundos(60_000) }),
  );
  expect(await gatilhos(201)).toEqual(["order.created", "order.paid"]);
});

it("dois avisos do mesmo pedido ao mesmo tempo não perdem nem repetem gatilho", async () => {
  const novo = pedido(202, { payment_method: "liqpay", status: "pending" });
  await Promise.all([
    processWooCommerceEvent(await aviso(novo)),
    processWooCommerceEvent(
      await aviso({ ...novo, status: "processing", date_modified_gmt: emSegundos(2_000) }),
    ),
  ]);
  expect(await gatilhos(202)).toEqual(["order.created", "order.paid"]);
  expect((await statusDe(202)).status).toBe("paid");
});

it("forma marcada como na entrega não dispara «pago»; enviado pelo mapa dispara rastreio", async () => {
  const np = pedido(203, { payment_method: "np_cod" });
  await processWooCommerceEvent(await aviso(np));
  await processWooCommerceEvent(
    await aviso({ ...np, status: "vidpravleno", date_modified_gmt: emSegundos(60_000) }),
  );
  expect((await statusDe(203)).status).toBe("shipped");
  expect(await gatilhos(203)).toEqual(["order.created", "order.tracking_updated"]);
});

it("status que a empresa não definiu guarda o nome, não muda o status e não avisa", async () => {
  const p = pedido(204, { payment_method: "liqpay" });
  await processWooCommerceEvent(await aviso(p));
  const antes = await gatilhos(204);
  await processWooCommerceEvent(
    await aviso({ ...p, status: "undelivered", date_modified_gmt: emSegundos(60_000) }),
  );
  expect(await statusDe(204)).toEqual({ status: "paid", woo: "undelivered" });
  expect(await gatilhos(204)).toEqual(antes);
});

it("o mesmo número em outra loja não encosta no pedido da primeira", async () => {
  await processWooCommerceEvent(await aviso(pedido(101, { total: "999" }), "outra.ua"));
  const { rows } = await pool.query(
    "select external_id, total_cents::int as total from orders where organization_id = $1 and external_id like '%:101' order by external_id",
    [ORG],
  );
  expect(rows).toEqual([
    { external_id: "woocommerce:loja.ua:101", total: 125050 },
    { external_id: "woocommerce:outra.ua:101", total: 99900 },
  ]);
});

it("a função do banco recusa gravar por cima de versão mais nova", async () => {
  const { rows } = await pool.query(
    `select fn_woocommerce_gravar_pedido($1, 'woocommerce:loja.ua:101', null, null, null, null,
       '{"status":"pending","total_cents":1,"currency":"UAH","updated_at_remote":"2020-01-01T00:00:00Z","payload":{}}'::jsonb,
       null, null) as r`,
    [ORG],
  );
  expect(rows[0].r).toMatchObject({ desatualizado: true });
});

it("a função não é executável por anon nem authenticated", async () => {
  const { rows } = await pool.query(
    `select has_function_privilege('anon', oid, 'execute') as anon,
            has_function_privilege('authenticated', oid, 'execute') as auth
       from pg_proc where proname = 'fn_woocommerce_gravar_pedido'`,
  );
  expect(rows).toEqual([{ anon: false, auth: false }]);
});
