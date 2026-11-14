-- The product workbook's pictures and the category workbook (lib/server/backend/controllers/imports.ts).
--
-- apply_product_import: unchanged, except that an entry may carry `image: {url, public_id}`, a picture
-- the backend has already uploaded; the product then shows it. Entries without it leave the picture
-- as it is, so the code already deployed keeps working with this version.
--
-- apply_category_import: the categories of an imported workbook, checked in full by the backend
-- (lib/server/backend/category-sheet.ts), added or updated together or not at all. Each entry:
-- { id (null to add), name, description }. Nothing is deleted.

create or replace function public.apply_product_import(p_changes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'utc';
  v_product jsonb;
  v_size jsonb;
  v_product_id bigint;
  v_size_id bigint;
  v_created integer := 0;
  v_updated integer := 0;
  v_default bigint;
  v_index integer;
begin
  for v_product in select * from jsonb_array_elements(p_changes) loop
    if v_product->>'id' is null then
      insert into public.products (
        name, slug, category_id, description, status, featured, track_stock_quantity, colors, purchasing_price,
        selling_price, discounted_price, stock, sell_single, sell_pack, pack_size, pack_price, pack_discounted_price,
        has_sizes, created_at, updated_at
      )
      select a.name, a.slug, a.category_id, a.description, a.status, a.featured, a.track_stock_quantity, a.colors,
             a.purchasing_price, a.selling_price, a.discounted_price, a.stock, a.sell_single, a.sell_pack, a.pack_size,
             a.pack_price, a.pack_discounted_price, false, v_now, v_now
      from jsonb_to_record(v_product->'attrs') as a(
        name text, slug text, category_id bigint, description text, status text, featured boolean,
        track_stock_quantity boolean, colors jsonb, purchasing_price numeric, selling_price numeric,
        discounted_price numeric, stock integer, sell_single boolean, sell_pack boolean, pack_size integer,
        pack_price numeric, pack_discounted_price numeric)
      returning id into v_product_id;
      v_created := v_created + 1;
    else
      v_product_id := (v_product->>'id')::bigint;
      update public.products p set
        name = a.name, category_id = a.category_id, description = a.description, status = a.status,
        featured = a.featured, track_stock_quantity = a.track_stock_quantity, colors = a.colors,
        purchasing_price = a.purchasing_price, selling_price = a.selling_price, discounted_price = a.discounted_price,
        stock = a.stock, sell_single = a.sell_single, sell_pack = a.sell_pack, pack_size = a.pack_size,
        pack_price = a.pack_price, pack_discounted_price = a.pack_discounted_price, updated_at = v_now
      from jsonb_to_record(v_product->'attrs') as a(
        name text, category_id bigint, description text, status text, featured boolean,
        track_stock_quantity boolean, colors jsonb, purchasing_price numeric, selling_price numeric,
        discounted_price numeric, stock integer, sell_single boolean, sell_pack boolean, pack_size integer,
        pack_price numeric, pack_discounted_price numeric)
      where p.id = v_product_id;
      if not found then
        raise exception 'product % not found', v_product_id using errcode = 'no_data_found';
      end if;
      v_updated := v_updated + 1;
    end if;

    -- A new picture (Image Changed = Yes in the file), uploaded to Cloudinary by the backend first.
    if v_product ? 'image' then
      update public.products set
        image_file_url = v_product->'image'->>'url',
        image_file_public_id = v_product->'image'->>'public_id'
      where id = v_product_id;
    end if;

    v_index := 0;
    v_default := nullif(v_product->>'default_size_id', '')::bigint;
    for v_size in select * from jsonb_array_elements(coalesce(v_product->'sizes', '[]'::jsonb)) loop
      if v_size->>'id' is null then
        insert into public.product_sizes (
          product_id, size_name, size_code, sku, status, stock, price, selling_price, discounted_price, purchasing_price,
          sell_single, sell_pack, pack_size, pack_price, pack_discounted_price, position, created_at, updated_at
        )
        select v_product_id, a.size_name, a.size_code, a.sku, a.status, a.stock, coalesce(a.selling_price, 0), a.selling_price,
               a.discounted_price, a.purchasing_price, a.sell_single, a.sell_pack, a.pack_size, a.pack_price,
               a.pack_discounted_price,
               coalesce((select max(position) from public.product_sizes where product_id = v_product_id), 0) + 1, v_now, v_now
        from jsonb_to_record(v_size->'attrs') as a(
          size_name text, size_code text, sku text, status text, stock integer, selling_price numeric,
          discounted_price numeric, purchasing_price numeric, sell_single boolean, sell_pack boolean,
          pack_size integer, pack_price numeric, pack_discounted_price numeric)
        returning id into v_size_id;
      else
        v_size_id := (v_size->>'id')::bigint;
        update public.product_sizes s set
          size_name = a.size_name, size_code = a.size_code, sku = a.sku, status = a.status, stock = a.stock,
          price = coalesce(a.selling_price, s.price), selling_price = a.selling_price, discounted_price = a.discounted_price,
          purchasing_price = a.purchasing_price, sell_single = a.sell_single, sell_pack = a.sell_pack,
          pack_size = a.pack_size, pack_price = a.pack_price, pack_discounted_price = a.pack_discounted_price,
          updated_at = v_now
        from jsonb_to_record(v_size->'attrs') as a(
          size_name text, size_code text, sku text, status text, stock integer, selling_price numeric,
          discounted_price numeric, purchasing_price numeric, sell_single boolean, sell_pack boolean,
          pack_size integer, pack_price numeric, pack_discounted_price numeric)
        where s.id = v_size_id and s.product_id = v_product_id;
        if not found then
          raise exception 'size % not found for product %', v_size_id, v_product_id using errcode = 'no_data_found';
        end if;
      end if;
      if (v_size->>'is_default')::boolean then v_default := v_size_id; end if;
      v_index := v_index + 1;
    end loop;

    if v_index > 0 or exists (select 1 from public.product_sizes where product_id = v_product_id) then
      update public.products p set
        has_sizes = true,
        default_size_id = coalesce(
          v_default,
          (select default_size_id from public.products where id = v_product_id),
          (select id from public.product_sizes where product_id = v_product_id and status = 'active' order by position, id limit 1)
        )
      where p.id = v_product_id;
    end if;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated);
end
$$;

create function public.apply_category_import(p_changes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'utc';
  v_change jsonb;
  v_created integer := 0;
  v_updated integer := 0;
begin
  for v_change in select * from jsonb_array_elements(p_changes) loop
    if v_change->>'id' is null then
      insert into public.categories (name, description, created_at, updated_at)
      values (v_change->>'name', v_change->>'description', v_now, v_now);
      v_created := v_created + 1;
    else
      update public.categories set name = v_change->>'name', description = v_change->>'description', updated_at = v_now
      where id = (v_change->>'id')::bigint and deleted_at is null;
      if not found then
        raise exception 'category % not found', v_change->>'id' using errcode = 'no_data_found';
      end if;
      v_updated := v_updated + 1;
    end if;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated);
end
$$;

revoke all on function public.apply_product_import(jsonb), public.apply_category_import(jsonb) from public, anon, authenticated;
grant execute on function public.apply_product_import(jsonb), public.apply_category_import(jsonb) to service_role;
