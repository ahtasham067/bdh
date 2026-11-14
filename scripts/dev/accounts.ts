// Passwords of the accounts in supabase/seed.sql, by table and id. Supabase Auth holds the
// credentials, so scripts/dev/seed.ts gives each seeded row an Auth identity with its password.
// The admins are the two that Rails' db/seeds.rb created, one with a legacy original_id, and the
// super admin added after the port.
export const SEED_PASSWORDS: Record<'users' | 'admin_users', Record<number, string>> = {
  users: {
    1: 'password123', // ali@example.com / 03001234567
    2: 'password456', // sara@example.com / 03007654321
    3: 'password789', // Mixed.Case@Example.com / 03211112222 (login is exact-case)
    4: 'guestpassword1', // guest_1767261600@phoneorder.local (a phone-order guest)
  },
  admin_users: {
    1: 'superadmin123', // superadmin (admin)
    2: 'stockmanager123', // stockmanager (stock_manager)
    3: 'legacyadmin123', // legacyadmin (admin, original_id 77)
    4: 'owner12345', // owner (super_admin, added after the port)
  },
};
