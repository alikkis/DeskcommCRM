-- manifest: **Ucrânia: tipo de empresa e ЄДРПОУ/РНОКПП.** `companies.company_type` (`legal_entity` | `individual` | `sole_proprietor`, nulo nas linhas antigas) e `companies_normalized_cnpj_digits` passa a aceitar também 8 dígitos (ЄДРПОУ) e 10 (РНОКПП). O dígito de controle é conferido no código, pelo país da organização. Idempotente; espelho no `baseline.sql`.

-- 9800 — a empresa ucraniana cabe em `companies`.

alter table public.companies
  add column if not exists company_type text;

alter table public.companies
  drop constraint if exists companies_company_type_check;

alter table public.companies
  add constraint companies_company_type_check
  check (company_type is null or company_type in ('legal_entity', 'individual', 'sole_proprietor'));

alter table public.companies
  drop constraint if exists companies_normalized_cnpj_digits;

alter table public.companies
  add constraint companies_normalized_cnpj_digits
  check (normalized_cnpj is null or normalized_cnpj ~ '^([0-9A-Z]{14}|[0-9]{8}|[0-9]{10})$');
