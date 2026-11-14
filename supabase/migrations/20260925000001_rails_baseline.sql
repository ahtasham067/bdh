-- Rails schema as of db/schema.rb version 2026_03_08_080001 (pg_dump --schema-only), so the Rails app
-- runs unchanged on Supabase during the migration (plan section 6). Includes Active Storage and
-- Rails bookkeeping tables; later migrations only add to it until Rails is removed.

CREATE TABLE public.active_storage_attachments (
    id bigint NOT NULL,
    name character varying NOT NULL,
    record_type character varying NOT NULL,
    record_id bigint NOT NULL,
    blob_id bigint NOT NULL,
    created_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.active_storage_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.active_storage_attachments_id_seq OWNED BY public.active_storage_attachments.id;

CREATE TABLE public.active_storage_blobs (
    id bigint NOT NULL,
    key character varying NOT NULL,
    filename character varying NOT NULL,
    content_type character varying,
    metadata text,
    service_name character varying NOT NULL,
    byte_size bigint NOT NULL,
    checksum character varying,
    created_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.active_storage_blobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.active_storage_blobs_id_seq OWNED BY public.active_storage_blobs.id;

CREATE TABLE public.active_storage_variant_records (
    id bigint NOT NULL,
    blob_id bigint NOT NULL,
    variation_digest character varying NOT NULL
);

CREATE SEQUENCE public.active_storage_variant_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.active_storage_variant_records_id_seq OWNED BY public.active_storage_variant_records.id;

CREATE TABLE public.admin_users (
    id bigint NOT NULL,
    original_id integer,
    username character varying NOT NULL,
    email character varying NOT NULL,
    password_digest character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    role character varying DEFAULT 'admin'::character varying NOT NULL
);

CREATE SEQUENCE public.admin_users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.admin_users_id_seq OWNED BY public.admin_users.id;

CREATE TABLE public.ar_internal_metadata (
    key character varying NOT NULL,
    value character varying,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);

CREATE TABLE public.categories (
    id bigint NOT NULL,
    original_id integer,
    name character varying NOT NULL,
    description text,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.categories_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.categories_id_seq OWNED BY public.categories.id;

CREATE TABLE public.order_items (
    id bigint NOT NULL,
    order_id bigint NOT NULL,
    product_id integer,
    name character varying NOT NULL,
    price numeric(10,2) NOT NULL,
    image character varying,
    quantity integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    product_size_id integer,
    size_name character varying
);

CREATE SEQUENCE public.order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.order_items_id_seq OWNED BY public.order_items.id;

CREATE TABLE public.orders (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    status character varying DEFAULT 'pending'::character varying NOT NULL,
    payment_method character varying NOT NULL,
    delivery_slot character varying NOT NULL,
    subtotal numeric(10,2) NOT NULL,
    delivery_charges numeric(10,2) NOT NULL,
    total numeric(10,2) NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.orders_id_seq OWNED BY public.orders.id;

CREATE TABLE public.product_sizes (
    id bigint NOT NULL,
    product_id bigint NOT NULL,
    size_name character varying NOT NULL,
    size_code character varying NOT NULL,
    price numeric(10,2) NOT NULL,
    selling_price numeric(10,2),
    purchasing_price numeric(10,2),
    stock integer DEFAULT 0 NOT NULL,
    sku character varying,
    status character varying DEFAULT 'active'::character varying NOT NULL,
    "position" integer DEFAULT 0,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    discounted_price numeric(10,2)
);

CREATE SEQUENCE public.product_sizes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.product_sizes_id_seq OWNED BY public.product_sizes.id;

CREATE TABLE public.products (
    id bigint NOT NULL,
    original_id integer,
    category_id bigint NOT NULL,
    name character varying NOT NULL,
    description text,
    image character varying,
    stock integer DEFAULT 0 NOT NULL,
    featured boolean DEFAULT false NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    selling_price numeric(10,2) NOT NULL,
    purchasing_price numeric(10,2) NOT NULL,
    track_stock_quantity boolean DEFAULT true NOT NULL,
    status character varying DEFAULT 'published'::character varying NOT NULL,
    has_sizes boolean DEFAULT false NOT NULL,
    default_size_id integer,
    base_price numeric(10,2),
    discounted_price numeric(10,2),
    slug character varying
);

CREATE SEQUENCE public.products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.products_id_seq OWNED BY public.products.id;

CREATE TABLE public.revenues (
    id bigint NOT NULL,
    order_id bigint NOT NULL,
    product_id integer NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    amount numeric(12,2) NOT NULL,
    revenue_date date NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.revenues_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.revenues_id_seq OWNED BY public.revenues.id;

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);

CREATE TABLE public.shipping_addresses (
    id bigint NOT NULL,
    order_id bigint NOT NULL,
    name character varying NOT NULL,
    email character varying NOT NULL,
    phone character varying NOT NULL,
    address text NOT NULL,
    city character varying,
    zip_code character varying,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL
);

CREATE SEQUENCE public.shipping_addresses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.shipping_addresses_id_seq OWNED BY public.shipping_addresses.id;

CREATE TABLE public.users (
    id bigint NOT NULL,
    original_id integer,
    email character varying NOT NULL,
    name character varying NOT NULL,
    password_digest character varying NOT NULL,
    created_at timestamp(6) without time zone NOT NULL,
    updated_at timestamp(6) without time zone NOT NULL,
    phone_number character varying,
    phone_verified boolean DEFAULT false NOT NULL,
    address text,
    reset_password_token character varying,
    reset_password_sent_at timestamp(6) without time zone
);

CREATE SEQUENCE public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;

ALTER TABLE ONLY public.active_storage_attachments ALTER COLUMN id SET DEFAULT nextval('public.active_storage_attachments_id_seq'::regclass);

ALTER TABLE ONLY public.active_storage_blobs ALTER COLUMN id SET DEFAULT nextval('public.active_storage_blobs_id_seq'::regclass);

ALTER TABLE ONLY public.active_storage_variant_records ALTER COLUMN id SET DEFAULT nextval('public.active_storage_variant_records_id_seq'::regclass);

ALTER TABLE ONLY public.admin_users ALTER COLUMN id SET DEFAULT nextval('public.admin_users_id_seq'::regclass);

ALTER TABLE ONLY public.categories ALTER COLUMN id SET DEFAULT nextval('public.categories_id_seq'::regclass);

ALTER TABLE ONLY public.order_items ALTER COLUMN id SET DEFAULT nextval('public.order_items_id_seq'::regclass);

ALTER TABLE ONLY public.orders ALTER COLUMN id SET DEFAULT nextval('public.orders_id_seq'::regclass);

ALTER TABLE ONLY public.product_sizes ALTER COLUMN id SET DEFAULT nextval('public.product_sizes_id_seq'::regclass);

ALTER TABLE ONLY public.products ALTER COLUMN id SET DEFAULT nextval('public.products_id_seq'::regclass);

ALTER TABLE ONLY public.revenues ALTER COLUMN id SET DEFAULT nextval('public.revenues_id_seq'::regclass);

ALTER TABLE ONLY public.shipping_addresses ALTER COLUMN id SET DEFAULT nextval('public.shipping_addresses_id_seq'::regclass);

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);

ALTER TABLE ONLY public.active_storage_attachments
    ADD CONSTRAINT active_storage_attachments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.active_storage_blobs
    ADD CONSTRAINT active_storage_blobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.active_storage_variant_records
    ADD CONSTRAINT active_storage_variant_records_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.admin_users
    ADD CONSTRAINT admin_users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ar_internal_metadata
    ADD CONSTRAINT ar_internal_metadata_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_sizes
    ADD CONSTRAINT product_sizes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.revenues
    ADD CONSTRAINT revenues_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);

ALTER TABLE ONLY public.shipping_addresses
    ADD CONSTRAINT shipping_addresses_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX index_active_storage_attachments_on_blob_id ON public.active_storage_attachments USING btree (blob_id);

CREATE UNIQUE INDEX index_active_storage_attachments_uniqueness ON public.active_storage_attachments USING btree (record_type, record_id, name, blob_id);

CREATE UNIQUE INDEX index_active_storage_blobs_on_key ON public.active_storage_blobs USING btree (key);

CREATE UNIQUE INDEX index_active_storage_variant_records_uniqueness ON public.active_storage_variant_records USING btree (blob_id, variation_digest);

CREATE UNIQUE INDEX index_admin_users_on_email ON public.admin_users USING btree (email);

CREATE UNIQUE INDEX index_admin_users_on_original_id ON public.admin_users USING btree (original_id);

CREATE INDEX index_admin_users_on_role ON public.admin_users USING btree (role);

CREATE UNIQUE INDEX index_admin_users_on_username ON public.admin_users USING btree (username);

CREATE UNIQUE INDEX index_categories_on_name ON public.categories USING btree (name);

CREATE UNIQUE INDEX index_categories_on_original_id ON public.categories USING btree (original_id);

CREATE INDEX index_order_items_on_order_id ON public.order_items USING btree (order_id);

CREATE INDEX index_order_items_on_product_size_id ON public.order_items USING btree (product_size_id);

CREATE INDEX index_orders_on_created_at ON public.orders USING btree (created_at);

CREATE INDEX index_orders_on_status ON public.orders USING btree (status);

CREATE INDEX index_orders_on_user_id ON public.orders USING btree (user_id);

CREATE INDEX index_product_sizes_on_position ON public.product_sizes USING btree ("position");

CREATE INDEX index_product_sizes_on_product_id ON public.product_sizes USING btree (product_id);

CREATE INDEX index_product_sizes_on_size_code ON public.product_sizes USING btree (size_code);

CREATE INDEX index_product_sizes_on_status ON public.product_sizes USING btree (status);

CREATE INDEX index_products_on_category_id ON public.products USING btree (category_id);

CREATE INDEX index_products_on_default_size_id ON public.products USING btree (default_size_id);

CREATE INDEX index_products_on_featured ON public.products USING btree (featured);

CREATE INDEX index_products_on_has_sizes ON public.products USING btree (has_sizes);

CREATE UNIQUE INDEX index_products_on_original_id ON public.products USING btree (original_id);

CREATE INDEX index_products_on_slug ON public.products USING btree (slug);

CREATE INDEX index_products_on_status ON public.products USING btree (status);

CREATE INDEX index_revenues_on_order_id ON public.revenues USING btree (order_id);

CREATE INDEX index_revenues_on_revenue_date ON public.revenues USING btree (revenue_date);

CREATE INDEX index_shipping_addresses_on_order_id ON public.shipping_addresses USING btree (order_id);

CREATE UNIQUE INDEX index_users_on_email ON public.users USING btree (email);

CREATE UNIQUE INDEX index_users_on_original_id ON public.users USING btree (original_id);

CREATE UNIQUE INDEX index_users_on_phone_number ON public.users USING btree (phone_number);

CREATE UNIQUE INDEX index_users_on_reset_password_token ON public.users USING btree (reset_password_token);

ALTER TABLE ONLY public.revenues
    ADD CONSTRAINT fk_rails_89968f28d4 FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.active_storage_variant_records
    ADD CONSTRAINT fk_rails_993965df05 FOREIGN KEY (blob_id) REFERENCES public.active_storage_blobs(id);

ALTER TABLE ONLY public.active_storage_attachments
    ADD CONSTRAINT fk_rails_c3b3935057 FOREIGN KEY (blob_id) REFERENCES public.active_storage_blobs(id);

ALTER TABLE ONLY public.shipping_addresses
    ADD CONSTRAINT fk_rails_ddc68242b9 FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_rails_e3cb28f071 FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.product_sizes
    ADD CONSTRAINT fk_rails_f477a9dc4a FOREIGN KEY (product_id) REFERENCES public.products(id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_rails_f868b47f6a FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_rails_fb915499a4 FOREIGN KEY (category_id) REFERENCES public.categories(id);

-- Rails treats these migrations as already applied.
insert into public.schema_migrations (version) values
  ('20260128150637'),
  ('20260128150700'),
  ('20260128150707'),
  ('20260128150714'),
  ('20260128150755'),
  ('20260128150805'),
  ('20260128150823'),
  ('20260201192153'),
  ('20260201201356'),
  ('20260201205201'),
  ('20260202140803'),
  ('20260202141236'),
  ('20260204120000'),
  ('20260205150000'),
  ('20260205150100'),
  ('20260205150200'),
  ('20260205150300'),
  ('20260205163300'),
  ('20260205165600'),
  ('20260217151929'),
  ('20260222124055'),
  ('20260222124150'),
  ('20260222124220'),
  ('20260302060400'),
  ('20260304102042'),
  ('20260308000001'),
  ('20260308080001')
;
