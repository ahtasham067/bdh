-- Permanently deleting an archived product (Deleted items → Delete permanently, super admin only).
--
-- Only a product already archived (deleted_at set) is removed; anything else is left alone and false
-- returned, so a live product can never be deleted this way. Its sizes go with it. Orders keep their
-- items (name, price, image URL, quantity) and their revenue rows: the items lose the link to the
-- removed sizes, as when a size is removed from a product, and keep the product id like any item of
-- a product that no longer exists. The backend removes the product's image from Cloudinary first
-- (lib/server/backend/archive-actions.ts).

create function public.purge_archived_product(p_product_id bigint)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.products where id = p_product_id and deleted_at is not null for update;
  if not found then
    return false;
  end if;

  update public.order_items set product_size_id = null
  where product_size_id in (select id from public.product_sizes where product_id = p_product_id);
  update public.products set default_size_id = null where id = p_product_id;
  delete from public.product_sizes where product_id = p_product_id;
  delete from public.products where id = p_product_id;
  return true;
end
$$;

revoke all on function public.purge_archived_product(bigint) from public, anon, authenticated;
grant execute on function public.purge_archived_product(bigint) to service_role;
