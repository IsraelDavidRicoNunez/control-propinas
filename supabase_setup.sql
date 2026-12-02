-- Ejecuta este archivo en Supabase > SQL Editor.
-- Activa Anonymous Sign-Ins en Authentication > Providers > Anonymous.

create table if not exists public.tips (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount >= 0),
  photo_path text,
  created_at timestamptz not null default now()
);

alter table public.tips enable row level security;

create policy "Read own tips"
on public.tips for select
to authenticated
using (auth.uid() = owner_id);

create policy "Insert own tips"
on public.tips for insert
to authenticated
with check (auth.uid() = owner_id);

create policy "Update own tips"
on public.tips for update
to authenticated
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);

create policy "Delete own tips"
on public.tips for delete
to authenticated
using (auth.uid() = owner_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas', 'facturas', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Upload own invoice photos"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'facturas'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Read own invoice photos"
on storage.objects for select
to authenticated
using (
  bucket_id = 'facturas'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Delete own invoice photos"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'facturas'
  and (storage.foldername(name))[1] = auth.uid()::text
);
