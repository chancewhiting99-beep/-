-- SavvyCart order records. Service role only: RLS is enabled and no policies are
-- created, so anonymous and signed-in users cannot read or write this table.
create table if not exists public.savvycart_orders (
  transaction_id text primary key check (transaction_id ~ '^txn_[a-z0-9]{26}$'),
  price_id text not null check (price_id ~ '^pri_[a-z0-9]{26}$'),
  product_path text not null,
  quantity integer not null default 1,
  amount_total text,
  currency text,
  customer_id text,
  status text not null default 'completed' check (status in ('completed', 'refunded')),
  completed_at timestamptz not null default now(),
  refunded_at timestamptz,
  last_event_id text,
  created_at timestamptz not null default now()
);

alter table public.savvycart_orders enable row level security;
revoke all on public.savvycart_orders from anon, authenticated;

-- Private bucket for the product files. Never make this bucket public.
insert into storage.buckets (id, name, public)
values ('savvycart-products', 'savvycart-products', false)
on conflict (id) do update set public = false;
