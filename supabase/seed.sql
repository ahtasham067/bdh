-- Local development and test data (loaded by `supabase db reset`; the test harness reloads it before
-- every suite). It is the fixture set the Rails golden master in scripts/parity/golden was recorded
-- against, so ids and values must not change. `npm run db:seed` (scripts/dev/seed.ts) then gives the
-- accounts their Supabase Auth logins; the passwords are in scripts/dev/accounts.ts.
--
-- Admins: 1 superadmin (admin), 2 stockmanager (stock_manager), 3 legacyadmin (admin, JSON id from
--   original_id 77). Emails are <username>@bdh.local.
-- Customers: 1 ali, 2 sara, 3 Mixed.Case@Example.com (login matches the exact case), 4 a guest created
--   by a phone order.
-- Categories: 1 Stationery (image), 2 General Store, 3 Art Supplies (image, no products, deletable),
--   4 Legacy Category (original_id 44), 5 Shadowed Category (shadowed by 6, whose original_id is 5).
-- Products cover the pricing and lookup rules: 1 Blue Ball Pen (image, featured), 2 Red Notebook
--   (90 of 120, legacy image column, stock 5), 3 Geometry Box (100 of 150, featured), 4 Glue Stick
--   (discounted_price 0), 5 Marker Set (sizes S default / M / XL inactive, image), 6 Sketch Pad (sizes
--   A4 / A3 inactive default / A5), 7 Eraser (stock not tracked), 8 Stapler (out of stock), 9 "قلم"
--   (empty slug), 10 "Café Crème Pencil", 11 Legacy Product (original_id 1001), 12/13 Shadowed and
--   Shadowing Product (13 has original_id 12), 14 Price Match Pen (discounted_price = selling_price),
--   15 "Pen 100% Recycled".
-- Orders: 12 for ali, 3 for sara, 1 for the guest, January to March 2026 (UTC); statuses pending,
--   on-the-way and delivered; one without an address; one item of a deleted product (999) whose image
--   is an old Rails blob URL. Revenue rows are (selling - purchasing) x quantity, as orders create them.
-- Image URLs are stand-ins on a fictional Cloudinary cloud (they don't load in a browser).

--
-- PostgreSQL database dump
--

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: admin_users; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."admin_users" ("id", "original_id", "username", "email", "created_at", "updated_at", "role", "auth_user_id", "auth_email") VALUES
	(1, NULL, 'superadmin', 'superadmin@bdh.local', '2026-09-25 11:27:24.013695', '2026-09-25 11:27:24.013695', 'admin', NULL, NULL),
	(2, NULL, 'stockmanager', 'stockmanager@bdh.local', '2026-09-25 11:27:24.307689', '2026-09-25 11:27:24.307689', 'stock_manager', NULL, NULL),
	(3, 77, 'legacyadmin', 'legacyadmin@bdh.local', '2026-09-25 11:27:24.597717', '2026-09-25 11:27:24.597717', 'admin', NULL, NULL);

-- Added after the port: the super admin (deleted items and their restore). Not in the golden master.
INSERT INTO "public"."admin_users" ("id", "original_id", "username", "email", "created_at", "updated_at", "role", "auth_user_id", "auth_email") VALUES
	(4, NULL, 'owner', 'owner@bdh.local', '2026-10-01 09:00:00', '2026-10-01 09:00:00', 'super_admin', NULL, NULL);

--
-- Data for Name: categories; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."categories" ("id", "original_id", "name", "description", "created_at", "updated_at", "image_url", "image_public_id") VALUES
	(2, NULL, 'General Store', 'Everyday essentials', '2026-01-01 10:00:00', '2026-01-01 10:00:00', NULL, NULL),
	(4, 44, 'Legacy Category', 'Imported catalogue', '2026-01-01 12:00:00', '2026-01-01 12:00:00', NULL, NULL),
	(5, NULL, 'Shadowed Category', 'Looked up by original_id first', '2026-01-01 13:00:00', '2026-01-01 13:00:00', NULL, NULL),
	(6, 5, 'Shadowing Category', 'Has original_id 5', '2026-01-01 14:00:00', '2026-01-01 14:00:00', NULL, NULL),
	(1, NULL, 'Stationery', 'Pens, notebooks and more', '2026-01-01 09:00:00', '2026-09-25 11:27:25.821678', 'https://res.cloudinary.com/parity/image/upload/v1/bdh/parity/g2gesbffa4ibqxyqssvyimqtn3b4.jpg', 'bdh/parity/g2gesbffa4ibqxyqssvyimqtn3b4'),
	(3, NULL, 'Art Supplies', 'Colours and brushes', '2026-01-01 11:00:00', '2026-09-25 11:27:25.836044', 'https://res.cloudinary.com/parity/image/upload/v1/bdh/parity/p2f66dp0pbxgc1khk0k5zd2r52tt.png', 'bdh/parity/p2f66dp0pbxgc1khk0k5zd2r52tt');

--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."users" ("id", "original_id", "email", "name", "created_at", "updated_at", "phone_number", "phone_verified", "address", "auth_user_id", "auth_email") VALUES
	(1, NULL, 'ali@example.com', 'Ali Customer', '2026-09-25 11:27:24.887808', '2026-09-25 11:27:24.887808', '03001234567', false, 'House 1, Street 2, Sahiwal', NULL, NULL),
	(2, NULL, 'sara@example.com', 'Sara Customer', '2026-09-25 11:27:25.188207', '2026-09-25 11:27:25.188207', '03007654321', false, 'Flat 5, Gulberg, Lahore', NULL, NULL),
	(3, NULL, 'Mixed.Case@Example.com', 'Mixed Case', '2026-09-25 11:27:25.481422', '2026-09-25 11:27:25.481422', '03211112222', false, 'Model Town', NULL, NULL),
	(4, NULL, 'guest_1767261600@phoneorder.local', 'Walk-in Guest', '2026-09-25 11:27:25.766823', '2026-09-25 11:27:25.766823', '03110000000', false, 'Near Jamia Masjid, Sahiwal', NULL, NULL);

--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."orders" ("id", "user_id", "status", "payment_method", "delivery_slot", "subtotal", "delivery_charges", "total", "created_at", "updated_at") VALUES
	(1, 1, 'pending', 'cod', 'today-11:00-AM', 200.00, 89.00, 289.00, '2026-01-05 10:00:00', '2026-01-05 10:00:00'),
	(2, 1, 'delivered', 'cod', 'today-11:00-AM', 90.00, 89.00, 179.00, '2026-01-12 08:30:00', '2026-01-12 08:30:00'),
	(3, 1, 'on-the-way', 'cod', 'tomorrow-3:00-PM', 200.00, 89.00, 289.00, '2026-01-20 14:00:00', '2026-01-20 14:00:00'),
	(4, 1, 'delivered', 'cod', 'today-11:00-AM', 60.00, 0.00, 60.00, '2026-02-01 09:00:00', '2026-02-01 09:00:00'),
	(5, 1, 'pending', 'cod', 'today-11:00-AM', 30.00, 89.00, 119.00, '2026-02-03 11:00:00', '2026-02-03 11:00:00'),
	(6, 1, 'pending', 'cod', 'today-11:00-AM', 50.00, 89.00, 139.00, '2026-02-10 16:00:00', '2026-02-10 16:00:00'),
	(7, 1, 'delivered', 'cod', 'today-11:00-AM', 70.00, 89.00, 159.00, '2026-02-14 12:00:00', '2026-02-14 12:00:00'),
	(8, 1, 'pending', 'cod', 'today-11:00-AM', 60.00, 89.00, 149.00, '2026-02-20 07:00:00', '2026-02-20 07:00:00'),
	(9, 1, 'on-the-way', 'cod', 'today-11:00-AM', 45.00, 89.00, 134.00, '2026-02-25 18:45:00', '2026-02-25 18:45:00'),
	(10, 1, 'delivered', 'cod', 'today-11:00-AM', 110.00, 89.00, 199.00, '2026-03-01 10:10:00', '2026-03-01 10:10:00'),
	(11, 1, 'pending', 'cod', 'today-11:00-AM', 40.00, 89.00, 129.00, '2026-03-05 13:20:00', '2026-03-05 13:20:00'),
	(12, 1, 'delivered', 'cod', 'today-11:00-AM', 260.00, 89.00, 349.00, '2026-03-09 09:05:00', '2026-03-09 09:05:00'),
	(13, 2, 'on-the-way', 'cod', 'today-11:00-AM', 180.00, 89.00, 269.00, '2026-02-15 23:30:00', '2026-02-15 23:30:00'),
	(14, 2, 'pending', 'cod', 'today-11:00-AM', 100.00, 89.00, 189.00, '2026-02-16 00:15:00', '2026-02-16 00:15:00'),
	(15, 2, 'delivered', 'cod', '11:00-AM', 250.00, 89.00, 339.00, '2026-03-02 05:00:00', '2026-03-02 05:00:00'),
	(16, 4, 'pending', 'cod', '3:00-PM', 350.00, 89.00, 439.00, '2026-03-03 08:00:00', '2026-03-03 08:00:00');

--
-- Data for Name: order_items; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."order_items" ("id", "order_id", "product_id", "name", "price", "image", "quantity", "created_at", "updated_at", "product_size_id", "size_name") VALUES
	(1, 1, 1, 'Blue Ball Pen', 50.00, '/products/blue-ball-pen.jpg', 2, '2026-01-05 10:00:00', '2026-01-05 10:00:00', NULL, NULL),
	(2, 1, 3, 'Geometry Box', 100.00, NULL, 1, '2026-01-05 10:00:00', '2026-01-05 10:00:00', NULL, NULL),
	(3, 2, 2, 'Red Notebook', 90.00, NULL, 1, '2026-01-12 08:30:00', '2026-01-12 08:30:00', NULL, NULL),
	(4, 3, 5, 'Marker Set', 200.00, NULL, 1, '2026-01-20 14:00:00', '2026-01-20 14:00:00', 1, 'Small'),
	(5, 4, 7, 'Eraser', 20.00, NULL, 3, '2026-02-01 09:00:00', '2026-02-01 09:00:00', NULL, NULL),
	(6, 5, 999, 'Discontinued Pen', 30.00, 'https://backend-2kr4.onrender.com/rails/active_storage/blobs/redirect/eyJfcmFpbHMiOnsiZGF0YSI6MSwicHVyIjoiYmxvYl9pZCJ9fQ==--0000000000000000000000000000000000000000/blue-ball-pen.jpg', 1, '2026-02-03 11:00:00', '2026-02-03 11:00:00', NULL, NULL),
	(7, 6, 1, 'Blue Ball Pen', 50.00, NULL, 1, '2026-02-10 16:00:00', '2026-02-10 16:00:00', NULL, NULL),
	(8, 7, 10, 'Café Crème Pencil', 35.00, NULL, 2, '2026-02-14 12:00:00', '2026-02-14 12:00:00', NULL, NULL),
	(9, 8, 4, 'Glue Stick', 60.00, NULL, 1, '2026-02-20 07:00:00', '2026-02-20 07:00:00', NULL, NULL),
	(10, 9, 14, 'Price Match Pen', 45.00, NULL, 1, '2026-02-25 18:45:00', '2026-02-25 18:45:00', NULL, NULL),
	(11, 10, 15, 'Pen 100% Recycled', 55.00, NULL, 2, '2026-03-01 10:10:00', '2026-03-01 10:10:00', NULL, NULL),
	(12, 11, 9, 'قلم', 40.00, NULL, 1, '2026-03-05 13:20:00', '2026-03-05 13:20:00', NULL, NULL),
	(13, 12, 6, 'Sketch Pad', 260.00, NULL, 1, '2026-03-09 09:05:00', '2026-03-09 09:05:00', NULL, 'A3'),
	(14, 13, 2, 'Red Notebook', 90.00, NULL, 2, '2026-02-15 23:30:00', '2026-02-15 23:30:00', NULL, NULL),
	(15, 14, 3, 'Geometry Box', 100.00, NULL, 1, '2026-02-16 00:15:00', '2026-02-16 00:15:00', NULL, NULL),
	(16, 15, 1, 'Blue Ball Pen', 50.00, NULL, 5, '2026-03-02 05:00:00', '2026-03-02 05:00:00', NULL, NULL),
	(17, 16, 8, 'Stapler', 350.00, NULL, 1, '2026-03-03 08:00:00', '2026-03-03 08:00:00', NULL, NULL);

--
-- Data for Name: products; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."products" ("id", "original_id", "category_id", "name", "description", "image", "stock", "featured", "created_at", "updated_at", "selling_price", "purchasing_price", "track_stock_quantity", "status", "has_sizes", "default_size_id", "base_price", "discounted_price", "slug", "image_file_url", "image_file_public_id") VALUES
	(2, NULL, 1, 'Red Notebook', 'Red Notebook description', 'https://cdn.example.com/legacy/red-notebook.jpg', 5, false, '2026-01-02 10:00:00', '2026-01-02 10:00:00', 120.00, 70.00, true, 'published', false, NULL, NULL, 90.00, 'red-notebook', NULL, NULL),
	(3, NULL, 1, 'Geometry Box', 'Geometry Box description', NULL, 20, true, '2026-01-02 11:00:00', '2026-01-02 11:00:00', 150.00, 100.00, true, 'published', false, NULL, NULL, 100.00, 'geometry-box', NULL, NULL),
	(4, NULL, 2, 'Glue Stick', 'Glue Stick description', NULL, 30, false, '2026-01-02 12:00:00', '2026-01-02 12:00:00', 60.00, 40.00, true, 'published', false, NULL, NULL, 0.00, 'glue-stick', NULL, NULL),
	(6, NULL, 2, 'Sketch Pad', 'Sketch Pad description', NULL, 0, false, '2026-01-02 14:00:00', '2026-01-02 14:00:00', 180.00, 100.00, true, 'published', true, 5, NULL, NULL, 'sketch-pad', NULL, NULL),
	(7, NULL, 2, 'Eraser', 'Eraser description', NULL, 0, false, '2026-01-02 15:00:00', '2026-01-02 15:00:00', 20.00, 10.00, false, 'published', false, NULL, NULL, NULL, 'eraser', NULL, NULL),
	(8, NULL, 2, 'Stapler', 'Stapler description', NULL, 0, false, '2026-01-02 16:00:00', '2026-01-02 16:00:00', 350.00, 250.00, true, 'published', false, NULL, NULL, NULL, 'stapler', NULL, NULL),
	(9, NULL, 1, 'قلم', 'قلم description', NULL, 15, false, '2026-01-02 17:00:00', '2026-01-02 17:00:00', 40.00, 25.00, true, 'published', false, NULL, NULL, NULL, '', NULL, NULL),
	(10, NULL, 1, 'Café Crème Pencil', 'Café Crème Pencil description', NULL, 8, false, '2026-01-02 18:00:00', '2026-01-02 18:00:00', 35.00, 20.00, true, 'published', false, NULL, NULL, NULL, 'cafe-creme-pencil', NULL, NULL),
	(11, 1001, 4, 'Legacy Product', 'Legacy Product description', NULL, 12, false, '2026-01-02 19:00:00', '2026-01-02 19:00:00', 99.00, 50.00, true, 'published', false, NULL, NULL, NULL, 'legacy-product', NULL, NULL),
	(12, NULL, 5, 'Shadowed Product', 'Shadowed Product description', NULL, 9, false, '2026-01-02 20:00:00', '2026-01-02 20:00:00', 70.00, 40.00, true, 'published', false, NULL, NULL, NULL, 'shadowed-product', NULL, NULL),
	(13, 12, 6, 'Shadowing Product', 'Shadowing Product description', NULL, 9, false, '2026-01-02 21:00:00', '2026-01-02 21:00:00', 75.00, 45.00, true, 'published', false, NULL, NULL, NULL, 'shadowing-product', NULL, NULL),
	(14, NULL, 1, 'Price Match Pen', 'Price Match Pen description', NULL, 50, false, '2026-01-02 22:00:00', '2026-01-02 22:00:00', 45.00, 30.00, true, 'published', false, NULL, NULL, 45.00, 'price-match-pen', NULL, NULL),
	(15, NULL, 1, 'Pen 100% Recycled', 'Pen 100% Recycled description', NULL, 40, false, '2026-01-02 23:00:00', '2026-01-02 23:00:00', 55.00, 35.00, true, 'published', false, NULL, NULL, NULL, 'pen-100-recycled', NULL, NULL),
	(1, NULL, 1, 'Blue Ball Pen', 'Blue Ball Pen description', NULL, 100, true, '2026-01-02 09:00:00', '2026-09-25 11:27:25.864298', 50.00, 30.00, true, 'published', false, NULL, NULL, NULL, 'blue-ball-pen', 'https://res.cloudinary.com/parity/image/upload/v1/bdh/parity/wv54q89zxj24y2euuehjyz61qcqv.jpg', 'bdh/parity/wv54q89zxj24y2euuehjyz61qcqv'),
	(5, NULL, 1, 'Marker Set', 'Marker Set description', NULL, 0, false, '2026-01-02 13:00:00', '2026-09-25 11:27:25.885218', 220.00, 120.00, true, 'published', true, 1, NULL, NULL, 'marker-set', 'https://res.cloudinary.com/parity/image/upload/v1/bdh/parity/2fawv5xuearo9tua9uv7d13835ud.png', 'bdh/parity/2fawv5xuearo9tua9uv7d13835ud');

--
-- Data for Name: product_sizes; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."product_sizes" ("id", "product_id", "size_name", "size_code", "price", "selling_price", "purchasing_price", "stock", "sku", "status", "position", "created_at", "updated_at", "discounted_price") VALUES
	(1, 5, 'Small', 'S', 200.00, 200.00, 150.00, 10, 'MS-S', 'active', 1, '2026-01-02 13:01:00', '2026-01-02 13:01:00', NULL),
	(2, 5, 'Medium', 'M', 250.00, 250.00, 180.00, 0, 'MS-M', 'active', 2, '2026-01-02 13:02:00', '2026-01-02 13:02:00', NULL),
	(3, 5, 'Extra Large', 'XL', 300.00, 300.00, 200.00, 5, 'MS-XL', 'inactive', 3, '2026-01-02 13:03:00', '2026-01-02 13:03:00', NULL),
	(4, 6, 'A4', 'A4', 180.00, 180.00, 100.00, 3, 'SP-A4', 'active', 1, '2026-01-02 14:01:00', '2026-01-02 14:01:00', NULL),
	(5, 6, 'A3', 'A3', 260.00, 260.00, 150.00, 2, 'SP-A3', 'inactive', 2, '2026-01-02 14:02:00', '2026-01-02 14:02:00', NULL),
	(6, 6, 'A5', 'A5', 120.00, 120.00, 60.00, 0, '', 'active', 3, '2026-01-02 14:03:00', '2026-01-02 14:03:00', NULL);

--
-- Data for Name: revenues; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."revenues" ("id", "order_id", "product_id", "quantity", "amount", "revenue_date", "created_at", "updated_at") VALUES
	(1, 1, 1, 2, 40.00, '2026-01-05', '2026-01-05 10:00:00', '2026-01-05 10:00:00'),
	(2, 1, 3, 1, 50.00, '2026-01-05', '2026-01-05 10:00:00', '2026-01-05 10:00:00'),
	(3, 2, 2, 1, 50.00, '2026-01-12', '2026-01-12 08:30:00', '2026-01-12 08:30:00'),
	(4, 3, 5, 1, 100.00, '2026-01-20', '2026-01-20 14:00:00', '2026-01-20 14:00:00'),
	(5, 4, 7, 3, 30.00, '2026-02-01', '2026-02-01 09:00:00', '2026-02-01 09:00:00'),
	(6, 5, 999, 1, 30.00, '2026-02-03', '2026-02-03 11:00:00', '2026-02-03 11:00:00'),
	(7, 6, 1, 1, 20.00, '2026-02-10', '2026-02-10 16:00:00', '2026-02-10 16:00:00'),
	(8, 7, 10, 2, 30.00, '2026-02-14', '2026-02-14 12:00:00', '2026-02-14 12:00:00'),
	(9, 8, 4, 1, 20.00, '2026-02-20', '2026-02-20 07:00:00', '2026-02-20 07:00:00'),
	(10, 9, 14, 1, 15.00, '2026-02-25', '2026-02-25 18:45:00', '2026-02-25 18:45:00'),
	(11, 10, 15, 2, 40.00, '2026-03-01', '2026-03-01 10:10:00', '2026-03-01 10:10:00'),
	(12, 11, 9, 1, 15.00, '2026-03-05', '2026-03-05 13:20:00', '2026-03-05 13:20:00'),
	(13, 12, 6, 1, 80.00, '2026-03-09', '2026-03-09 09:05:00', '2026-03-09 09:05:00'),
	(14, 13, 2, 2, 100.00, '2026-02-15', '2026-02-15 23:30:00', '2026-02-15 23:30:00'),
	(15, 14, 3, 1, 50.00, '2026-02-16', '2026-02-16 00:15:00', '2026-02-16 00:15:00'),
	(16, 15, 1, 5, 100.00, '2026-03-02', '2026-03-02 05:00:00', '2026-03-02 05:00:00'),
	(17, 16, 8, 1, 100.00, '2026-03-03', '2026-03-03 08:00:00', '2026-03-03 08:00:00');

--
-- Data for Name: shipping_addresses; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."shipping_addresses" ("id", "order_id", "name", "email", "phone", "address", "city", "zip_code", "created_at", "updated_at") VALUES
	(1, 1, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', 'Sahiwal', '57000', '2026-01-05 10:00:00', '2026-01-05 10:00:00'),
	(2, 2, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-01-12 08:30:00', '2026-01-12 08:30:00'),
	(3, 3, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-01-20 14:00:00', '2026-01-20 14:00:00'),
	(4, 4, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-02-01 09:00:00', '2026-02-01 09:00:00'),
	(5, 5, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-02-03 11:00:00', '2026-02-03 11:00:00'),
	(6, 7, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-02-14 12:00:00', '2026-02-14 12:00:00'),
	(7, 8, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-02-20 07:00:00', '2026-02-20 07:00:00'),
	(8, 9, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-02-25 18:45:00', '2026-02-25 18:45:00'),
	(9, 10, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-03-01 10:10:00', '2026-03-01 10:10:00'),
	(10, 11, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-03-05 13:20:00', '2026-03-05 13:20:00'),
	(11, 12, 'Ali Customer', 'ali@example.com', '03001234567', 'House 1, Street 2, Sahiwal', NULL, NULL, '2026-03-09 09:05:00', '2026-03-09 09:05:00'),
	(12, 13, 'Sara Customer', 'sara@example.com', '03007654321', 'Flat 5, Gulberg, Lahore', NULL, NULL, '2026-02-15 23:30:00', '2026-02-15 23:30:00'),
	(13, 14, 'Sara Customer', 'sara@example.com', '03007654321', 'Flat 5, Gulberg, Lahore', NULL, NULL, '2026-02-16 00:15:00', '2026-02-16 00:15:00'),
	(14, 15, 'Sara Customer', 'sara@example.com', '03007654321', 'Flat 5, Gulberg, Lahore', NULL, NULL, '2026-03-02 05:00:00', '2026-03-02 05:00:00'),
	(15, 16, 'Walk-in Guest', 'guest_1767261600@phoneorder.local', '03110000000', 'Near Jamia Masjid, Sahiwal', NULL, NULL, '2026-03-03 08:00:00', '2026-03-03 08:00:00');

--
-- Name: admin_users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."admin_users_id_seq"', 4, true);

--
-- Name: categories_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."categories_id_seq"', 6, true);

--
-- Name: order_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."order_items_id_seq"', 17, true);

--
-- Name: orders_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."orders_id_seq"', 16, true);

--
-- Name: product_sizes_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."product_sizes_id_seq"', 6, true);

--
-- Name: products_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."products_id_seq"', 15, true);

--
-- Name: revenues_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."revenues_id_seq"', 17, true);

--
-- Name: shipping_addresses_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."shipping_addresses_id_seq"', 15, true);

--
-- Name: users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('"public"."users_id_seq"', 4, true);

--
-- PostgreSQL database dump complete
--

-- Added after the port: the store settings row (a reset truncates it; its values are the defaults).
INSERT INTO "public"."store_settings" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;

