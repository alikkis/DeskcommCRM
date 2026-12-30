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
let db: ReturnType<typeof meetPgSupabase>;

async function aviso(corpo: Record<string, unknown>): Promise<EventRow> {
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
    payload: { webhook_event_id: rows[0]!.id },
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: new Date().toISOString(),
  };
}

const agora = () => new Date().toISOString().slice(0, 19);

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

async function gatilhos(): Promise<string[]> {
  const { rows } = await pool.query<{ event_type: string }>(
    "select event_type from event_log where organization_id = $1 and event_type like 'order.%' order by event_type",
    [ORG],
  );
  return rows.map((r) => r.event_type);
}

beforeAll(async () => {
  await pool.query(
    "insert into organizations (id, slug, legal_name, display_name) values ($1, $2, 'Woo', 'Woo')",
    [ORG, `woo-${ORG.slice(0, 8)}`],
  );
  db = meetPgSupabase(pool);
  vi.mocked(createAdminClient).mockReturnValue(db.client as never);
});

it("pedido com pagamento na entrega vira contato e pedido, sem contar como pago", async () => {
  const res = await processWooCommerceEvent(await aviso(pedido(101)));
  expect(res).toMatchObject({ status: "ok", detail: "pedido_gravado" });
  expect(db.errors).toEqual([]);

  const { rows: contatos } = await pool.query(
    "select id, phone_number, source from contacts where organization_id = $1",
    [ORG],
  );
  expect(contatos).toHaveLength(1);
  expect(contatos[0]).toMatchObject({ phone_number: "+380671234567", source: "woocommerce" });

  const { rows } = await pool.query(
    "select contact_id, external_provider, external_id, status, total_cents::int as total, currency, payload from orders where organization_id = $1",
    [ORG],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    contact_id: contatos[0].id,
    external_provider: "external",
    external_id: "woocommerce:101",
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

it("a função do banco recusa gravar por cima de versão mais nova", async () => {
  const { rows } = await pool.query(
    `select fn_woocommerce_gravar_pedido($1, 'woocommerce:101', null, null, null, null,
       '{"status":"pending","total_cents":1,"currency":"UAH","updated_at_remote":"2020-01-01T00:00:00Z","payload":{}}'::jsonb,
       null) as r`,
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
