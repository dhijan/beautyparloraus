--
-- PostgreSQL database dump
--

\restrict fuepcfnrIvWC9Ra8LEgxSrecHc5m065s2F8hUGzd8YIfFt4SqxQWV6CCVZFvEt5

-- Dumped from database version 16.14
-- Dumped by pg_dump version 16.14

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: btree_gist; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;


--
-- Name: EXTENSION btree_gist; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: admin_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_users (
    id integer NOT NULL,
    username character varying(80) NOT NULL,
    display_name character varying(120) DEFAULT ''::character varying NOT NULL,
    password_hash text NOT NULL,
    role character varying(16) NOT NULL,
    studio character varying(8),
    is_active boolean DEFAULT true NOT NULL,
    token_version integer DEFAULT 0 NOT NULL,
    last_login_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT admin_users_role_check CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'manager'::character varying, 'staff'::character varying])::text[]))),
    CONSTRAINT admin_users_studio_scope CHECK ((((role)::text = 'owner'::text) OR (studio IS NOT NULL)))
);


--
-- Name: admin_users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.admin_users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: admin_users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.admin_users_id_seq OWNED BY public.admin_users.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor character varying(80) NOT NULL,
    actor_role character varying(16) DEFAULT ''::character varying NOT NULL,
    action character varying(60) NOT NULL,
    entity character varying(40) NOT NULL,
    entity_id character varying(60) DEFAULT ''::character varying NOT NULL,
    studio character varying(8),
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks (
    id integer NOT NULL,
    studio character varying(8) DEFAULT 'all'::character varying NOT NULL,
    staff_id character varying(12) DEFAULT 'all'::character varying NOT NULL,
    block_date date NOT NULL,
    from_time time without time zone NOT NULL,
    to_time time without time zone NOT NULL,
    reason character varying(160) DEFAULT 'Blocked'::character varying NOT NULL,
    created_by character varying(80) DEFAULT ''::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: blocks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.blocks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: blocks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.blocks_id_seq OWNED BY public.blocks.id;


--
-- Name: booking_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_items (
    id integer NOT NULL,
    booking_ref character varying(12) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    treatment_number character varying(4) NOT NULL,
    title character varying(160) NOT NULL,
    dur integer NOT NULL,
    price numeric(10,2) NOT NULL,
    CONSTRAINT booking_items_dur_check CHECK ((dur > 0)),
    CONSTRAINT booking_items_price_check CHECK ((price >= (0)::numeric))
);


--
-- Name: booking_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.booking_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: booking_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.booking_items_id_seq OWNED BY public.booking_items.id;


--
-- Name: bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookings (
    ref character varying(12) NOT NULL,
    studio character varying(8) NOT NULL,
    treatment_number character varying(4) NOT NULL,
    staff_id character varying(12) NOT NULL,
    booking_date date NOT NULL,
    booking_time time without time zone NOT NULL,
    dur integer NOT NULL,
    price numeric(10,2) NOT NULL,
    deposit numeric(10,2) DEFAULT 0 NOT NULL,
    client_name character varying(120) NOT NULL,
    client_phone character varying(40) NOT NULL,
    client_email character varying(160) DEFAULT ''::character varying NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    paid boolean DEFAULT false NOT NULL,
    channel character varying(16) DEFAULT 'online'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    checked_in_at timestamp without time zone,
    cancelled_at timestamp without time zone,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    deposit_paid_at timestamp without time zone,
    stripe_session_id text,
    created_by character varying(80) DEFAULT ''::character varying NOT NULL,
    CONSTRAINT bookings_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'confirmed'::character varying, 'completed'::character varying, 'cancelled'::character varying, 'declined'::character varying])::text[])))
);


--
-- Name: client_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_notes (
    id integer NOT NULL,
    client_phone character varying(40) NOT NULL,
    body text NOT NULL,
    author character varying(120) DEFAULT ''::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: client_notes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.client_notes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: client_notes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.client_notes_id_seq OWNED BY public.client_notes.id;


--
-- Name: client_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_reviews (
    id integer NOT NULL,
    client_name character varying(150) NOT NULL,
    service_name character varying(150),
    location character varying(150),
    rating integer DEFAULT 5 NOT NULL,
    review_text text NOT NULL,
    avatar_letter character varying(5),
    is_featured boolean DEFAULT false,
    is_active boolean DEFAULT true,
    display_order integer DEFAULT 0,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT client_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);


--
-- Name: client_reviews_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.client_reviews_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: client_reviews_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.client_reviews_id_seq OWNED BY public.client_reviews.id;


--
-- Name: discount_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.discount_codes (
    id integer NOT NULL,
    code character varying(40) NOT NULL,
    description character varying(160) DEFAULT ''::character varying NOT NULL,
    kind character varying(10) NOT NULL,
    amount numeric(10,2) NOT NULL,
    min_subtotal numeric(10,2) DEFAULT 0 NOT NULL,
    max_redemptions integer,
    redemptions integer DEFAULT 0 NOT NULL,
    starts_on date,
    ends_on date,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by character varying(80) DEFAULT ''::character varying NOT NULL,
    CONSTRAINT discount_codes_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT discount_codes_kind_check CHECK (((kind)::text = ANY ((ARRAY['percent'::character varying, 'fixed'::character varying])::text[]))),
    CONSTRAINT discount_codes_max_redemptions_check CHECK (((max_redemptions IS NULL) OR (max_redemptions > 0))),
    CONSTRAINT discount_percent_range CHECK ((((kind)::text <> 'percent'::text) OR (amount <= (100)::numeric)))
);


--
-- Name: discount_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.discount_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: discount_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.discount_codes_id_seq OWNED BY public.discount_codes.id;


--
-- Name: email_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_logs (
    id integer NOT NULL,
    order_id integer,
    email_type character varying(80) NOT NULL,
    to_email character varying(150) NOT NULL,
    subject text NOT NULL,
    status character varying(50) DEFAULT 'sent'::character varying NOT NULL,
    provider_message_id text,
    error_message text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    booking_ref character varying(12)
);


--
-- Name: email_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.email_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: email_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.email_logs_id_seq OWNED BY public.email_logs.id;


--
-- Name: homepage_stats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.homepage_stats (
    id integer NOT NULL,
    stat_value character varying(50) NOT NULL,
    stat_suffix character varying(10),
    stat_label character varying(150) NOT NULL,
    display_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: homepage_stats_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.homepage_stats_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: homepage_stats_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.homepage_stats_id_seq OWNED BY public.homepage_stats.id;


--
-- Name: inventory_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_items (
    id character varying(12) NOT NULL,
    name character varying(120) NOT NULL,
    cat character varying(20) NOT NULL,
    sku character varying(40) NOT NULL,
    unit character varying(60) DEFAULT ''::character varying NOT NULL,
    cost numeric(10,2) DEFAULT 0 NOT NULL,
    retail numeric(10,2) DEFAULT 0 NOT NULL,
    par integer DEFAULT 0 NOT NULL,
    supplier character varying(120) DEFAULT ''::character varying NOT NULL,
    stock jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: newsletter_signups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.newsletter_signups (
    id integer NOT NULL,
    first_name character varying(80) DEFAULT ''::character varying NOT NULL,
    email character varying(160) NOT NULL,
    source character varying(40) DEFAULT 'discount_popup'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: newsletter_signups_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.newsletter_signups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: newsletter_signups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.newsletter_signups_id_seq OWNED BY public.newsletter_signups.id;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id integer NOT NULL,
    order_id integer NOT NULL,
    product_id integer,
    product_name character varying(150) NOT NULL,
    quantity integer NOT NULL,
    price numeric(10,2) NOT NULL
);


--
-- Name: order_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.order_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: order_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.order_items_id_seq OWNED BY public.order_items.id;


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id integer NOT NULL,
    order_number character varying(50) NOT NULL,
    stripe_session_id text,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    email character varying(150) NOT NULL,
    phone character varying(50),
    address text NOT NULL,
    city character varying(100) NOT NULL,
    postcode character varying(30) NOT NULL,
    notes text,
    subtotal numeric(10,2) NOT NULL,
    total numeric(10,2) NOT NULL,
    status character varying(50) DEFAULT 'pending'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    fulfilment character varying(16) DEFAULT 'delivery'::character varying NOT NULL,
    pickup_studio character varying(8),
    delivery_fee numeric(10,2) DEFAULT 0 NOT NULL,
    currency character varying(3) DEFAULT 'aud'::character varying NOT NULL,
    paid_at timestamp without time zone,
    stripe_payment_intent text,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    discount_code character varying(40),
    discount_amount numeric(10,2) DEFAULT 0 NOT NULL,
    gst_amount numeric(10,2) DEFAULT 0 NOT NULL,
    gst_registered boolean DEFAULT false NOT NULL,
    payment_status character varying(20) DEFAULT 'unpaid'::character varying NOT NULL,
    amount_refunded numeric(10,2) DEFAULT 0 NOT NULL,
    checkout_key character varying(64),
    checkout_fingerprint character varying(64),
    checkout_url text,
    stock_deducted_at timestamp without time zone,
    stock_shortfall jsonb
);


--
-- Name: orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.orders_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.orders_id_seq OWNED BY public.orders.id;


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id integer NOT NULL,
    name character varying(150) NOT NULL,
    category character varying(50) NOT NULL,
    price numeric(10,2),
    tag character varying(80),
    description text NOT NULL,
    image_url text,
    payment_link text,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    inventory_item_id character varying(12)
);


--
-- Name: products_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.products_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: products_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.products_id_seq OWNED BY public.products.id;


--
-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_orders (
    id integer NOT NULL,
    item_id character varying(12) NOT NULL,
    studio character varying(8) NOT NULL,
    qty integer NOT NULL,
    placed date DEFAULT CURRENT_DATE NOT NULL,
    eta date,
    status character varying(16) DEFAULT 'ordered'::character varying NOT NULL,
    unit_cost numeric(10,2),
    created_by character varying(80) DEFAULT ''::character varying NOT NULL,
    received_at timestamp without time zone,
    received_by character varying(80) DEFAULT ''::character varying NOT NULL,
    note text DEFAULT ''::text NOT NULL
);


--
-- Name: purchase_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchase_orders_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchase_orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchase_orders_id_seq OWNED BY public.purchase_orders.id;


--
-- Name: shop_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_settings (
    id integer DEFAULT 1 NOT NULL,
    delivery_enabled boolean DEFAULT false NOT NULL,
    delivery_fee numeric(10,2) DEFAULT 0 NOT NULL,
    free_delivery_over numeric(10,2),
    dispatch_studio character varying(8) DEFAULT 'R'::character varying NOT NULL,
    gst_enabled boolean DEFAULT false NOT NULL,
    business_name character varying(160) DEFAULT 'Brow Beauty Hub'::character varying NOT NULL,
    abn character varying(14) DEFAULT ''::character varying NOT NULL,
    business_address text DEFAULT ''::text NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by character varying(80) DEFAULT ''::character varying NOT NULL,
    CONSTRAINT shop_settings_delivery_fee_check CHECK ((delivery_fee >= (0)::numeric)),
    CONSTRAINT shop_settings_free_delivery_over_check CHECK (((free_delivery_over IS NULL) OR (free_delivery_over >= (0)::numeric))),
    CONSTRAINT shop_settings_id_check CHECK ((id = 1))
);


--
-- Name: staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff (
    id character varying(12) NOT NULL,
    name character varying(80) NOT NULL,
    role character varying(120) NOT NULL,
    studio character varying(8) NOT NULL,
    cats jsonb DEFAULT '[]'::jsonb NOT NULL,
    hours jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: stock_moves; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_moves (
    id integer NOT NULL,
    item_id character varying(12) NOT NULL,
    studio character varying(8) NOT NULL,
    qty integer NOT NULL,
    kind character varying(16) NOT NULL,
    moved_on date DEFAULT CURRENT_DATE NOT NULL,
    who character varying(80) DEFAULT ''::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    reference character varying(60) DEFAULT ''::character varying NOT NULL,
    unit_cost numeric(10,2),
    balance_after integer
);


--
-- Name: stock_moves_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stock_moves_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stock_moves_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stock_moves_id_seq OWNED BY public.stock_moves.id;


--
-- Name: stripe_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stripe_events (
    id character varying(80) NOT NULL,
    type character varying(80) NOT NULL,
    processed_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: treatments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.treatments (
    number character varying(4) NOT NULL,
    label character varying(80) NOT NULL,
    title character varying(160) NOT NULL,
    dur integer NOT NULL,
    price numeric(10,2) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: admin_users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_users ALTER COLUMN id SET DEFAULT nextval('public.admin_users_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: blocks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks ALTER COLUMN id SET DEFAULT nextval('public.blocks_id_seq'::regclass);


--
-- Name: booking_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_items ALTER COLUMN id SET DEFAULT nextval('public.booking_items_id_seq'::regclass);


--
-- Name: client_notes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_notes ALTER COLUMN id SET DEFAULT nextval('public.client_notes_id_seq'::regclass);


--
-- Name: client_reviews id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_reviews ALTER COLUMN id SET DEFAULT nextval('public.client_reviews_id_seq'::regclass);


--
-- Name: discount_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discount_codes ALTER COLUMN id SET DEFAULT nextval('public.discount_codes_id_seq'::regclass);


--
-- Name: email_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_logs ALTER COLUMN id SET DEFAULT nextval('public.email_logs_id_seq'::regclass);


--
-- Name: homepage_stats id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.homepage_stats ALTER COLUMN id SET DEFAULT nextval('public.homepage_stats_id_seq'::regclass);


--
-- Name: newsletter_signups id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter_signups ALTER COLUMN id SET DEFAULT nextval('public.newsletter_signups_id_seq'::regclass);


--
-- Name: order_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items ALTER COLUMN id SET DEFAULT nextval('public.order_items_id_seq'::regclass);


--
-- Name: orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders ALTER COLUMN id SET DEFAULT nextval('public.orders_id_seq'::regclass);


--
-- Name: products id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products ALTER COLUMN id SET DEFAULT nextval('public.products_id_seq'::regclass);


--
-- Name: purchase_orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders ALTER COLUMN id SET DEFAULT nextval('public.purchase_orders_id_seq'::regclass);


--
-- Name: stock_moves id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_moves ALTER COLUMN id SET DEFAULT nextval('public.stock_moves_id_seq'::regclass);


--
-- Data for Name: admin_users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.admin_users VALUES (1, 'legacy.mgr', 'Legacy Manager', 'scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA==$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g=', 'manager', 'R', true, 0, NULL, '2026-11-30 07:41:38.351286');


--
-- Data for Name: audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.audit_log VALUES (1, 'owner', 'owner', 'product.update', 'product', '5', NULL, '{}', '2026-11-30 07:41:38.354813');


--
-- Data for Name: blocks; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.blocks VALUES (1, 'R', 'all', '2026-12-20', '09:00:00', '12:00:00', 'Training', '', '2026-11-30 07:41:38.34431');


--
-- Data for Name: booking_items; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.booking_items VALUES (1, 'BBH-LEGA0001', 0, '03', 'Brow Lamination', 40, 99.00);


--
-- Data for Name: bookings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.bookings VALUES ('BBH-LEGA0001', 'R', '03', 's1', '2026-12-07', '10:00:00', 40, 99.00, 20.00, 'Ruby Jones', '0411000001', 'ruby@example.com', 'First visit', 'confirmed', true, 'online', '2026-11-30 07:41:38.330241', NULL, NULL, '2026-11-30 07:41:38.330241', '2026-11-29 07:41:38.330241', 'cs_test_dep_legacy', '');
INSERT INTO public.bookings VALUES ('BBH-LEGA0002', 'H2', '08', 's3', '2026-12-03', '13:00:00', 60, 120.00, 25.00, 'Ella Smith', '0411000002', 'ella@example.com', '', 'pending', false, 'online', '2026-11-30 07:41:38.330241', NULL, NULL, '2026-11-30 07:41:38.330241', NULL, NULL, '');
INSERT INTO public.bookings VALUES ('BBH-LEGA0003', 'HB', '26', 's7', '2026-11-25', '11:00:00', 60, 180.00, 0.00, 'Chloe Wu', '0411000003', '', '', 'completed', false, 'walk-in', '2026-11-30 07:41:38.330241', NULL, NULL, '2026-11-30 07:41:38.330241', NULL, NULL, '');
INSERT INTO public.bookings VALUES ('BBH-LEGA0004', 'H3', '40', 's5', '2026-11-28', '15:00:00', 15, 25.00, 5.00, 'Isla Kaur', '0411000004', 'isla@example.com', '', 'cancelled', false, 'online', '2026-11-30 07:41:38.330241', NULL, NULL, '2026-11-30 07:41:38.330241', NULL, NULL, '');
INSERT INTO public.bookings VALUES ('BBH-OLD05', 'R', '05', 's1', '2026-10-01', '09:30:00', 15, 20.00, 10.00, 'Old Format Ref', '0411000005', '', '', 'completed', false, 'phone', '2026-11-30 07:41:38.330241', NULL, NULL, '2026-11-30 07:41:38.330241', NULL, NULL, '');


--
-- Data for Name: client_notes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.client_notes VALUES (1, '0411000001', 'Prefers a softer arch', 'simran', '2026-11-30 07:41:38.341324');


--
-- Data for Name: client_reviews; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.client_reviews VALUES (2, 'Emily Chen', 'Lash Extensions', 'Hurstville', 5, 'I had my lash extensions done at the Hurstville branch and I am obsessed. They looked so natural yet full, exactly what I asked for.', 'E', true, true, 2, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');
INSERT INTO public.client_reviews VALUES (3, 'Rachel Patel', 'Facial', 'Hornsby', 5, 'The deep cleanse facial at Brow Beauty Hub is incredible. My skin was glowing for weeks and the staff were very knowledgeable.', 'R', true, true, 3, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');
INSERT INTO public.client_reviews VALUES (1, 'Sophia Anderson', 'Brow Lamination', 'Roselands', 5, 'I have been coming to Brow Beauty Hub for over a year and the results are always flawless. My brow lamination lasts so long and the team really takes the time to shape them perfectly for my face. (edited by owner)', 'S', true, true, 1, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');


--
-- Data for Name: discount_codes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.discount_codes VALUES (1, 'WELCOME10', 'First order', 'percent', 10.00, 0.00, 500, 1, NULL, NULL, true, '2026-11-30 07:41:38.318424', '');


--
-- Data for Name: email_logs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: homepage_stats; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.homepage_stats VALUES (2, '4', '', 'Locations in Sydney', 2, true, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');
INSERT INTO public.homepage_stats VALUES (3, '10', '+', 'Specialist Therapists', 3, true, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');
INSERT INTO public.homepage_stats VALUES (4, '20', '+', 'Beauty Treatments', 4, true, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');
INSERT INTO public.homepage_stats VALUES (1, '6000', '+', 'Happy Clients', 1, true, '2026-11-30 18:40:59.785126', '2026-11-30 18:40:59.785126');


--
-- Data for Name: inventory_items; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.inventory_items VALUES ('i1', 'Eyebrow Gel', 'Retail', 'RT-BRW-01', '9ml tube', 12.00, 30.00, 8, 'Lash & Brow Wholesale', '{"R": 16, "H2": 11, "H3": 7, "HB": 4}');
INSERT INTO public.inventory_items VALUES ('i2', 'Brow Growth Serum', 'Retail', 'RT-BRW-02', '5ml bottle', 28.00, 69.00, 6, 'Lash & Brow Wholesale', '{"R": 9, "H2": 5, "H3": 3, "HB": 6}');
INSERT INTO public.inventory_items VALUES ('i3', 'Lash Growth Serum', 'Retail', 'RT-LSH-01', '5ml bottle', 36.00, 89.00, 6, 'Lash & Brow Wholesale', '{"R": 7, "H2": 2, "H3": 5, "HB": 3}');
INSERT INTO public.inventory_items VALUES ('i4', 'Lash Cleansing Foam', 'Retail', 'RT-LSH-02', '60ml pump', 14.00, 35.00, 10, 'Lash & Brow Wholesale', '{"R": 18, "H2": 12, "H3": 0, "HB": 9}');
INSERT INTO public.inventory_items VALUES ('i5', 'Vitamin C Brightening Serum', 'Retail', 'RT-SKN-01', '30ml bottle', 52.00, 129.00, 5, 'ASAP Skincare AU', '{"R": 6, "H2": 4, "H3": 4, "HB": 2}');
INSERT INTO public.inventory_items VALUES ('i6', '50+ SPF Hydrating Defence', 'Retail', 'RT-SKN-02', '75ml tube', 31.00, 75.00, 8, 'ASAP Skincare AU', '{"R": 11, "H2": 8, "H3": 6, "HB": 8}');
INSERT INTO public.inventory_items VALUES ('i7', 'Ceramide Repair Cleanser', 'Retail', 'RT-SKN-03', '150ml bottle', 24.00, 58.00, 6, 'ASAP Skincare AU', '{"R": 5, "H2": 6, "H3": 2, "HB": 4}');
INSERT INTO public.inventory_items VALUES ('i8', 'Post-Treatment Aftercare Kit', 'Retail', 'RT-KIT-01', '4-piece box', 26.00, 65.00, 6, 'In-house assembly', '{"R": 12, "H2": 7, "H3": 9, "HB": 5}');
INSERT INTO public.inventory_items VALUES ('i9', 'Henna Aftercare Balm', 'Retail', 'RT-KIT-02', '15g tin', 9.00, 28.00, 10, 'Mehendi Supply Co', '{"R": 14, "H2": 3, "H3": 11, "HB": 2}');
INSERT INTO public.inventory_items VALUES ('i10', 'Hard wax beads', 'Back bar', 'BB-WAX-01', '1kg bag', 22.00, 0.00, 4, 'Waxing Warehouse', '{"R": 6, "H2": 3, "H3": 2, "HB": 1}');
INSERT INTO public.inventory_items VALUES ('i11', 'Threading cotton spools', 'Back bar', 'BB-THR-01', 'pack of 12', 8.00, 0.00, 6, 'Waxing Warehouse', '{"R": 9, "H2": 7, "H3": 4, "HB": 0}');
INSERT INTO public.inventory_items VALUES ('i12', 'Lash adhesive 0.5s', 'Back bar', 'BB-LSH-01', '5ml bottle', 34.00, 0.00, 3, 'Lash & Brow Wholesale', '{"R": 4, "H2": 2, "H3": 3, "HB": 1}');
INSERT INTO public.inventory_items VALUES ('i13', 'Volume lash trays 0.07', 'Back bar', 'BB-LSH-02', 'mixed tray', 19.00, 0.00, 8, 'Lash & Brow Wholesale', '{"R": 14, "H2": 9, "H3": 10, "HB": 6}');
INSERT INTO public.inventory_items VALUES ('i14', 'Brow tint sachets', 'Back bar', 'BB-TNT-01', 'box of 10', 16.00, 0.00, 5, 'Lash & Brow Wholesale', '{"R": 7, "H2": 4, "H3": 1, "HB": 3}');
INSERT INTO public.inventory_items VALUES ('i15', 'Hydrafacial tips', 'Back bar', 'BB-HYD-01', 'pack of 25', 44.00, 0.00, 2, 'HydraTech AU', '{"R": 3, "H2": 0, "H3": 2, "HB": 4}');
INSERT INTO public.inventory_items VALUES ('i16', 'Vegan henna cones', 'Back bar', 'BB-HNA-01', '6 x 50g', 21.00, 0.00, 4, 'Mehendi Supply Co', '{"R": 5, "H2": 6, "H3": 8, "HB": 2}');
INSERT INTO public.inventory_items VALUES ('i17', 'Nitrile gloves S/M', 'Back bar', 'BB-GEN-01', 'box of 100', 13.00, 0.00, 6, 'Clinic Essentials', '{"R": 10, "H2": 8, "H3": 7, "HB": 5}');
INSERT INTO public.inventory_items VALUES ('i18', 'Disposable mascara wands', 'Back bar', 'BB-GEN-02', 'pack of 50', 6.00, 0.00, 6, 'Clinic Essentials', '{"R": 12, "H2": 2, "H3": 9, "HB": 7}');


--
-- Data for Name: newsletter_signups; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: order_items; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.order_items VALUES (1, 1, 2, 'Brow & Lash Serum', 2, 45.00);
INSERT INTO public.order_items VALUES (2, 2, 3, 'Firming Eye Lift - 15 mL', 1, 115.00);
INSERT INTO public.order_items VALUES (3, 3, 1, 'Daily Facial Cleanser - 200 mL', 1, 67.00);
INSERT INTO public.order_items VALUES (4, 4, 8, 'Healthy Skin Essentials', 1, 129.00);


--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.orders VALUES (1, 'BBH-SLEGACY01', 'cs_test_legacy1', 'Ava', 'Nguyen', 'ava@example.com', '0400111222', '12 King St', 'Newtown', '2042', NULL, 134.00, 143.95, 'confirmed', '2026-11-30 07:41:38.291478', 'delivery', NULL, 9.95, 'aud', '2026-11-20 07:41:38.291478', 'pi_legacy1', '2026-11-30 07:41:38.291478', NULL, 0.00, 0.00, false, 'paid', 0.00, NULL, NULL, NULL, '2026-11-20 07:41:38.291478', NULL);
INSERT INTO public.orders VALUES (2, 'BBH-SLEGACY02', 'cs_test_legacy2', 'Mia', 'Chen', 'mia@example.com', '0400333444', 'Pick-up: Roselands', '', '', NULL, 67.00, 67.00, 'ready', '2026-11-30 07:41:38.291478', 'pickup', 'R', 0.00, 'aud', '2026-11-25 07:41:38.291478', 'pi_legacy2', '2026-11-30 07:41:38.291478', 'WELCOME10', 6.70, 0.00, false, 'paid', 0.00, NULL, NULL, NULL, '2026-11-25 07:41:38.291478', NULL);
INSERT INTO public.orders VALUES (3, 'BBH-SLEGACY03', 'cs_test_legacy3', 'Zoe', 'Patel', 'zoe@example.com', '0400555666', '8 George St', 'Hornsby', '2077', NULL, 46.00, 55.95, 'completed', '2026-11-30 07:41:38.291478', 'delivery', NULL, 9.95, 'aud', '2026-10-31 07:41:38.291478', 'pi_legacy3', '2026-11-30 07:41:38.291478', NULL, 0.00, 0.00, false, 'paid', 0.00, NULL, NULL, NULL, '2026-10-31 07:41:38.291478', NULL);
INSERT INTO public.orders VALUES (4, 'BBH-SLEGACY04', 'cs_test_legacy4', 'Lily', 'Brown', 'lily@example.com', '0400777888', 'Pick-up: Hornsby', '', '', NULL, 82.00, 82.00, 'completed', '2026-11-30 07:41:38.291478', 'pickup', 'HB', 0.00, 'aud', '2026-10-21 07:41:38.291478', 'pi_legacy4', '2026-11-30 07:41:38.291478', NULL, 0.00, 0.00, false, 'paid', 0.00, NULL, NULL, NULL, '2026-10-21 07:41:38.291478', NULL);
INSERT INTO public.orders VALUES (5, 'BBH-SLEGACY05', 'cs_test_legacy5', '', '', '', NULL, '', '', '', NULL, 19.00, 19.00, 'expired', '2026-11-30 07:41:38.291478', 'pickup', 'R', 0.00, 'aud', NULL, NULL, '2026-11-30 07:41:38.291478', NULL, 0.00, 0.00, false, 'unpaid', 0.00, NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: products; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.products VALUES (1, 'Daily Facial Cleanser - 200 mL', 'skin', 67.00, NULL, 'An everyday facial cleanser that lifts away dirt, oil and makeup to leave the complexion feeling fresh, soft and balanced.', NULL, NULL, true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (2, 'Brow & Lash Serum', 'brow', 45.00, NULL, 'A conditioning serum designed to nourish the appearance of brows and lashes and support a fuller, healthier-looking finish.', NULL, 'https://buy.stripe.com/28E00dd3D2LXeob0ESd3i04', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (3, 'Firming Eye Lift - 15 mL', 'skin', 115.00, NULL, 'A targeted eye treatment that hydrates and helps improve the appearance of fine lines, puffiness and tired-looking skin around the eyes.', NULL, 'https://buy.stripe.com/cNi3cpe7H9al93R1IWd3i0u', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (4, 'Soothing Gel - 200 mL', 'skin', 65.00, NULL, 'A cooling, lightweight gel that helps comfort and hydrate skin after sun exposure, hair removal or professional treatments.', NULL, 'https://buy.stripe.com/4gM28lgfPeuFcg3bjwd3i0m', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (6, 'Super C+ Complex - 30 mL', 'skin', 125.00, NULL, 'An antioxidant vitamin C serum that helps brighten dull-looking skin and support a more even, radiant complexion.', NULL, 'https://buy.stripe.com/5kQfZb0gRbiteob87kd3i0y', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (7, 'SPF50+ Ultimate Defence - 100 mL', 'skin', 95.00, NULL, 'A lightweight, high-protection facial sunscreen designed to provide broad-spectrum UV defence for everyday use.', NULL, 'https://buy.stripe.com/dRmaER8Nn9al5RFdrEd3i0o', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (8, 'Healthy Skin Essentials', 'skin', 129.00, NULL, 'A practical collection of everyday skincare essentials selected to cleanse, hydrate and protect the skin.', NULL, 'https://buy.stripe.com/7sYcMZfbLbita7V4V8d3i09', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (9, 'Post Treatment Kit', 'skin', 99.00, NULL, 'A gentle aftercare collection created to cleanse, soothe, hydrate and protect skin following suitable professional treatments.', NULL, 'https://buy.stripe.com/7sYfZb1kV5Y9a7VdrEd3i06', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (10, 'Radiance Routine', 'skin', 249.00, NULL, 'A complete brightening routine designed to improve the look of dullness, uneven tone and overall skin radiance.', NULL, 'https://buy.stripe.com/14A6oB2oZfyJa7VcnAd3i07', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (11, 'Revitalising Bodyscrub - 200 mL', 'skin', 60.00, NULL, 'A body exfoliant that helps remove dry surface cells and smooth rough areas, leaving skin feeling polished and refreshed.', NULL, 'https://buy.stripe.com/3cI00dd3D0DP6VJdrEd3i0k', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (12, 'Gentle Eye Makeup Remover - 130 mL', 'skin', 46.00, NULL, 'A gentle eye-area cleanser designed to remove makeup and everyday impurities without leaving the delicate skin feeling stripped.', NULL, NULL, true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (13, 'Soothing Gel - 50 mL', 'skin', 37.50, NULL, 'A travel-size cooling gel that helps hydrate and comfort skin after sun exposure, hair removal or professional treatments.', NULL, 'https://buy.stripe.com/fZueV7aVvdqBbbZafsd3i0b', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (14, 'Daily Exfoliating Facial Scrub - 200 mL', 'skin', 67.00, NULL, 'A facial exfoliant that helps polish away dead surface cells and smooth rough texture for a fresher, more refined-looking complexion.', NULL, NULL, true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (15, 'Clear Complexion Gel - 50 mL', 'skin', 68.00, NULL, 'A lightweight treatment gel for blemish-prone skin that helps reduce the look of congestion, excess oil and visible breakouts.', NULL, 'https://buy.stripe.com/00w14hfbLbitgwjdrEd3i0x', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (16, 'C2O Cream to Oil Cleanser - 50 mL', 'skin', 37.50, NULL, 'A travel-size nourishing cream-to-oil cleanser that dissolves makeup, sunscreen and impurities without a tight after-feel.', NULL, 'https://buy.stripe.com/00w5kx2oZ3Q1cg33R4d3i0f', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (17, 'Clearskin Bodygel - 120 mL', 'skin', 80.00, NULL, 'A lightweight body treatment gel for areas prone to congestion and breakouts, helping improve the look of blemishes and uneven texture.', NULL, 'https://buy.stripe.com/28E00d8NndqBbbZbjwd3i0i', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (18, 'Hydrating Night Repair+ - 50 mL', 'skin', 104.00, NULL, 'A nourishing overnight moisturiser that supports skin recovery while helping improve hydration, smoothness and softness by morning.', NULL, 'https://buy.stripe.com/9B6bIV0gRbitdk7drEd3i0q', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (19, 'Deluxe Facial Cloth', 'skin', 19.00, NULL, 'A soft, reusable facial cloth designed to assist with thorough cleanser removal and gentle daily cleansing.', NULL, 'https://buy.stripe.com/aFa00d6Ffbit0xldrEd3i0D', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (20, 'Ultimate Hydration - 50 mL', 'skin', 114.00, NULL, 'A rich hydrating treatment for dry or dehydrated skin that helps restore moisture and improve softness and comfort.', NULL, 'https://buy.stripe.com/4gM5kx7Jj1HTeob5Zcd3i0r', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (21, 'Revitalising Bodymoist - 200 mL', 'skin', 60.00, NULL, 'A daily body moisturiser that replenishes hydration and leaves the skin feeling soft, smooth and nourished.', NULL, 'https://buy.stripe.com/4gMaER1kVdqB2FtevId3i0j', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (22, 'Brow Gel', 'brow', 35.00, NULL, 'A styling gel that shapes, defines and holds brow hairs in place for a neat, polished finish.', NULL, 'https://buy.stripe.com/00w6oBfbL3Q1gwjevId3i03', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (23, 'Clear Complexion', 'skin', 149.00, NULL, 'A targeted routine for oily, congested or blemish-prone skin, designed to support a clearer and more balanced-looking complexion.', NULL, 'https://buy.stripe.com/9B67sFd3Dbit1Bp5Zcd3i08', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (24, 'Advanced Hydrating Moisturiser - 50 mL', 'skin', 114.00, NULL, 'A daily moisturiser that provides lasting hydration and helps leave the skin feeling soft, supple and comfortably nourished.', NULL, 'https://buy.stripe.com/7sYcMZaVv0DP93RfzMd3i0t', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (25, 'Super B Complex - 30 mL', 'skin', 125.00, NULL, 'A hydrating vitamin B serum that helps support the skin barrier, improve moisture retention and calm the look of stressed skin.', NULL, 'https://buy.stripe.com/aFa14he7HgCN1Bp9bod3i0z', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (26, 'Discovery Set', 'skin', 145.00, NULL, 'A curated introductory skincare set featuring complementary essentials for customers beginning a new routine or trying the range.', NULL, 'https://buy.stripe.com/3cI6oB6Ff72d1Bp0ESd3i0a', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (27, 'Daily Exfoliating Facial Scrub - 50 mL', 'skin', 37.50, NULL, 'A travel-size facial exfoliant that helps smooth rough texture and remove dull surface cells for fresher-looking skin.', NULL, 'https://buy.stripe.com/8x28wJ2oZ1HT1Bp73gd3i0e', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (28, 'Liquid Platinum - 130 mL', 'skin', 82.00, NULL, 'An overnight resurfacing treatment that helps refine the appearance of skin texture and promote a smoother, brighter-looking complexion.', NULL, 'https://buy.stripe.com/aFa28le7H9algwjafsd3i0C', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (29, 'Daily Facial Cleanser - 50 mL', 'skin', 37.50, NULL, 'A travel-size everyday cleanser that lifts away dirt, oil and makeup to leave skin feeling fresh and balanced.', NULL, 'https://buy.stripe.com/bJe9AN1kVeuFfsfbjwd3i0g', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (30, 'Eyebrow Powder', 'brow', 25.00, NULL, 'A blendable brow powder that fills sparse areas and adds soft, natural-looking definition with buildable colour.', NULL, 'https://buy.stripe.com/5kQeV77Jjcmx2FtcnAd3i02', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (31, 'CC Correcting Cream SPF15 - 75 mL', 'skin', 72.00, NULL, 'A colour-correcting complexion cream that helps even the look of skin tone, soften visible redness and provide light daily coverage.', NULL, 'https://buy.stripe.com/14A7sF3t39alcg34V8d3i0n', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (32, 'DNA Renewal Treatment - 30 mL', 'skin', 170.00, NULL, 'An advanced anti-ageing treatment formulated to support smoother, firmer-looking skin and improve the appearance of visible ageing.', NULL, 'https://buy.stripe.com/8x23cpe7Hcmx93R2N0d3i0v', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (33, 'Radiance Serum - 30 mL', 'skin', 125.00, NULL, 'A brightening serum designed to improve the appearance of dullness, uneven tone and discolouration for a more luminous look.', NULL, 'https://buy.stripe.com/fZu6oBbZzcmx4NBevId3i0w', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (34, 'C2O Cream to Oil Cleanser - 200 mL', 'skin', 67.00, NULL, 'A nourishing cream cleanser that transforms into an oil-like texture to dissolve makeup, sunscreen and impurities while supporting a soft skin feel.', NULL, NULL, true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (35, 'N20 Peptide Complex - 30 mL', 'skin', 190.00, NULL, 'A concentrated peptide serum formulated to support firmer-looking, smoother and more resilient skin.', NULL, 'https://buy.stripe.com/6oU4gt7Jjaep93R73gd3i0B', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (36, 'Signature Serum Collection', 'skin', 315.00, NULL, 'A premium serum collection combining complementary formulas to address hydration, brightness and visible signs of ageing.', NULL, 'https://buy.stripe.com/fZuaER8Nn2LX3Jx9bod3i05', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (37, 'ASAP Hand Sanitiser - 110 mL', 'general', 12.50, NULL, 'A convenient hand sanitiser for quick cleansing when soap and water are unavailable, ideal for handbags, workspaces and travel.', NULL, 'https://buy.stripe.com/00w28lgfP0DP2FtdrEd3i0E', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (38, 'Gentle Cleansing Gel - 50 mL', 'skin', 37.50, NULL, 'A travel-size refreshing gel cleanser that removes makeup, excess oil and impurities while leaving skin feeling clean and comfortable.', NULL, 'https://buy.stripe.com/7sY28lbZzcmx7ZNdrEd3i0h', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (39, 'Super A+ Serum - 30 mL', 'skin', 125.00, NULL, 'A vitamin A-focused night serum that helps improve the look of uneven texture, fine lines and overall skin clarity.', NULL, 'https://buy.stripe.com/bJebIVgfP4U53Jx2N0d3i0A', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (40, 'Eyelash Growth Mascara', 'lash', 50.00, NULL, 'A defining mascara with conditioning benefits that enhances the appearance of lash length, volume and fullness.', NULL, 'https://buy.stripe.com/14A8wJ0gR4U54NBfzMd3i00', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (41, 'SPF50+ Ultimate Defence - 50 mL', 'skin', 58.00, NULL, 'A compact lightweight facial sunscreen that provides high broad-spectrum UV protection for everyday wear.', NULL, 'https://buy.stripe.com/aFaaERfbL9alcg3afsd3i0c', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (42, 'Eyebrow Brush', 'brow', 10.00, NULL, 'A precision brow brush designed for shaping, blending and applying brow powder or other brow products.', NULL, 'https://buy.stripe.com/9B67sF9RreuFeobfzMd3i01', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (43, 'SPF50+ Moisturising Defence+ - 50 mL', 'skin', 58.00, NULL, 'A compact high-protection facial sunscreen with moisturising benefits, ideal for daily use and travel.', NULL, 'https://buy.stripe.com/6oU8wJgfP1HTeobcnAd3i0d', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (44, 'SPF50+ Moisturising Defence+ - 100 mL', 'skin', 95.00, NULL, 'A high-protection facial sunscreen with moisturising benefits, designed for comfortable daily wear and broad-spectrum UV protection.', NULL, 'https://buy.stripe.com/5kQaER2oZ1HTfsfgDQd3i0p', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (45, 'Hydra Plump Lip Balm - 10 mL', 'skin', 26.00, NULL, 'A conditioning lip balm that helps hydrate, soften and smooth dry lips while giving them a naturally plumped appearance.', NULL, 'https://buy.stripe.com/dRm28l2oZeuFdk7cnAd3i0l', true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', NULL);
INSERT INTO public.products VALUES (5, 'Gentle Cleansing Gel - 200 mL', 'skin', 61.50, NULL, 'A refreshing gel cleanser for daily use that helps remove makeup, excess oil and surface impurities while leaving skin feeling clean and comfortable.', NULL, NULL, true, '2026-11-30 18:40:59.796873', '2026-11-30 18:40:59.796873', 'i1');


--
-- Data for Name: purchase_orders; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: shop_settings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.shop_settings VALUES (1, true, 9.95, 150.00, 'R', false, 'Brow Beauty Hub', '', '', '2026-11-30 18:40:59.32158', '');


--
-- Data for Name: staff; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.staff VALUES ('s1', 'Simran', 'Founder · Brow artist', 'R', '["BROW TATTOO", "BROW LAMINATION", "BROW HENNA (VEGAN)", "TINT", "WAXING"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s2', 'Nadia', 'Lash & skin therapist', 'R', '["EYELASH EXTENSION", "LASH LIFT", "TINT", "ASAP FACIALS (AUSTRALIAN KIT)", "OIL HEAD MASSAGE", "MAKEUP"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s3', 'Aleena', 'Lead lash technician', 'H2', '["EYELASH EXTENSION", "LASH LIFT", "TINT", "BROW LAMINATION"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s4', 'Tara', 'Brow & waxing specialist', 'H2', '["WAXING", "BROW HENNA (VEGAN)", "TINT", "HENNA MEHENDI", "MAKEUP", "OIL HEAD MASSAGE"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s5', 'Ravneet', 'Henna & makeup artist', 'H3', '["HENNA MEHENDI", "BROW HENNA (VEGAN)", "MAKEUP", "BROW TATTOO", "BROW LAMINATION"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s6', 'Yasmin', 'Skin therapist', 'H3', '["ASAP FACIALS (AUSTRALIAN KIT)", "HYDRA FACIAL", "HERBAL FACIALS (INDIAN KIT)", "WAXING", "TINT", "EYELASH EXTENSION", "LASH LIFT"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s7', 'Mei', 'Senior skin therapist', 'HB', '["HYDRA FACIAL", "ASAP FACIALS (AUSTRALIAN KIT)", "HERBAL FACIALS (INDIAN KIT)", "OIL HEAD MASSAGE", "EYELASH EXTENSION", "LASH LIFT"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);
INSERT INTO public.staff VALUES ('s8', 'Hana', 'Brow artist', 'HB', '["BROW TATTOO", "BROW LAMINATION", "TINT", "BROW HENNA (VEGAN)", "MAKEUP", "WAXING", "HENNA MEHENDI"]', '{"0": ["10:00", "17:00"], "1": ["9:30", "17:30"], "2": ["9:30", "17:30"], "3": ["9:30", "17:30"], "4": ["9:30", "21:00"], "5": ["9:30", "17:30"], "6": ["9:00", "17:00"]}', true);


--
-- Data for Name: stock_moves; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.stock_moves VALUES (1, 'i1', 'R', -2, 'sale', '2026-11-30', 'online shop', '2026-11-30 07:41:38.347648', 'Online order BBH-SLEGACY01', 'ORDER-BBH-SLEGACY01', NULL, 14);
INSERT INTO public.stock_moves VALUES (2, 'i2', 'H2', 6, 'receive', '2026-11-30', 'nadia', '2026-11-30 07:41:38.347648', 'Supplier delivery', 'PO-1', NULL, 11);


--
-- Data for Name: stripe_events; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: treatments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.treatments VALUES ('01', 'BROW TATTOO', 'Nano Brow Tattoo', 120, 600.00, 'Ultra-fine digital hairstrokes that mimic real brow hairs — gentler than microblading, lasting two to three years.', true);
INSERT INTO public.treatments VALUES ('02', 'BROW TATTOO', 'Ombre Brow Tattoo', 120, 550.00, 'Soft powdery shading, light at the front through to a defined tail. Two to three years with touch-ups.', true);
INSERT INTO public.treatments VALUES ('04', 'BROW HENNA (VEGAN)', 'Brow Henna', 20, 35.00, 'Vegan plant pigment that stains skin and hair for a fuller brow.', true);
INSERT INTO public.treatments VALUES ('05', 'TINT', 'Eyebrow Tint', 15, 20.00, '', true);
INSERT INTO public.treatments VALUES ('06', 'TINT', 'Eyelash Tint', 15, 20.00, '', true);
INSERT INTO public.treatments VALUES ('07', 'TINT', 'Brow and Lash Tint Combo', 30, 35.00, '', true);
INSERT INTO public.treatments VALUES ('08', 'EYELASH EXTENSION', 'Classic Lash Extension', 60, 120.00, '', true);
INSERT INTO public.treatments VALUES ('09', 'EYELASH EXTENSION', 'Lash Extension Volume 3D', 60, 150.00, '', true);
INSERT INTO public.treatments VALUES ('10', 'EYELASH EXTENSION', 'Lash Extension Mega Volume 3D/5D', 60, 180.00, '', true);
INSERT INTO public.treatments VALUES ('11', 'EYELASH EXTENSION', 'In-fills Eyelash Extension', 30, 70.00, '', true);
INSERT INTO public.treatments VALUES ('12', 'LASH LIFT', 'Lash Lift', 30, 80.00, '', true);
INSERT INTO public.treatments VALUES ('13', 'LASH LIFT', 'Lash Lift and Lash Tint', 40, 90.00, '', true);
INSERT INTO public.treatments VALUES ('14', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Express Facial', 30, 75.00, 'Double cleanse, exfoliation, brush-on mask, hydrators and SPF for all skin types.', true);
INSERT INTO public.treatments VALUES ('15', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap DNA Regeneration Treatment', 45, 130.00, 'Telomere technology and active complexes to help repair cellular DNA damage.', true);
INSERT INTO public.treatments VALUES ('16', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Boost and Brighten Facial', 45, 130.00, 'Actives and antioxidants promote cell turnover, stimulate collagen and reduce pigmentation.', true);
INSERT INTO public.treatments VALUES ('17', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Ultimate Hydration Facial', 60, 130.00, 'Deeply hydrating facial that plumps dull, dehydrated skin.', true);
INSERT INTO public.treatments VALUES ('18', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Relaxing Deluxe Facial', 60, 130.00, 'Steamer, double cleanse, extractions, massage, firming eye lift, hydrators and SPF.', true);
INSERT INTO public.treatments VALUES ('19', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Anti-ageing Treatment Facial', 60, 130.00, 'Massage with asap super A, B and C serums to soften fine lines and even tone.', true);
INSERT INTO public.treatments VALUES ('20', 'ASAP FACIALS (AUSTRALIAN KIT)', 'asap Antioxidant Facial', 60, 130.00, 'Combats pollution and free radicals — suited to sensitive and dry skin.', true);
INSERT INTO public.treatments VALUES ('21', 'ASAP FACIALS (AUSTRALIAN KIT)', 'Corrective Advanced Facial with Frimator Resurfacing', 60, 130.00, 'Double cleanse, Frimator exfoliation, extraction, massage, mask, hydrators and SPF.', true);
INSERT INTO public.treatments VALUES ('22', 'ASAP FACIALS (AUSTRALIAN KIT)', 'Corrective Advanced Facial with Ultrasonic Scrubber', 60, 130.00, 'Ultrasonic cleansing lifts dead skin and boosts circulation and cell metabolism.', true);
INSERT INTO public.treatments VALUES ('23', 'ASAP FACIALS (AUSTRALIAN KIT)', 'Microdermabrasion with Deluxe Facial', 60, 130.00, 'Diamond-tip microdermabrasion and vacuum suction to stimulate collagen.', true);
INSERT INTO public.treatments VALUES ('24', 'ASAP FACIALS (AUSTRALIAN KIT)', 'Non-surgical Anti-ageing Lifting Facial (Sonophoresis)', 60, 130.00, 'Coenzyme Q10 lifting with ultrasonic technology to support collagen and elastin.', true);
INSERT INTO public.treatments VALUES ('25', 'ASAP FACIALS (AUSTRALIAN KIT)', 'Microdermabrasion & Sonophoresis Infusion', 60, 180.00, 'Vitamin infusion driven deeper with warmth, motion and ultrasonic energy.', true);
INSERT INTO public.treatments VALUES ('26', 'HYDRA FACIAL', 'Hydra Facial', 60, 180.00, 'Contact the studio to choose the correct type for your skin.', true);
INSERT INTO public.treatments VALUES ('27', 'HERBAL FACIALS (INDIAN KIT)', '24K Gold Facial Treatment', 60, 110.00, 'Antioxidant and mineral rich — slows collagen depletion and softens fine lines.', true);
INSERT INTO public.treatments VALUES ('28', 'HERBAL FACIALS (INDIAN KIT)', 'Exfoliating & Anti-ageing Diamond Facial', 60, 110.00, 'Deep exfoliation for youthful radiance and cellular regeneration.', true);
INSERT INTO public.treatments VALUES ('29', 'WAXING', 'Forehead', 10, 10.00, '', true);
INSERT INTO public.treatments VALUES ('30', 'WAXING', 'Neck', 10, 15.00, '', true);
INSERT INTO public.treatments VALUES ('31', 'WAXING', 'Chin', 5, 15.00, '', true);
INSERT INTO public.treatments VALUES ('32', 'WAXING', 'Under Arm', 15, 18.00, '', true);
INSERT INTO public.treatments VALUES ('33', 'WAXING', 'Half Arm', 15, 20.00, '', true);
INSERT INTO public.treatments VALUES ('34', 'WAXING', 'Lower Half Leg', 20, 30.00, '', true);
INSERT INTO public.treatments VALUES ('35', 'WAXING', 'Top Half Leg', 20, 35.00, '', true);
INSERT INTO public.treatments VALUES ('36', 'WAXING', 'Full Arm', 20, 35.00, '', true);
INSERT INTO public.treatments VALUES ('37', 'WAXING', 'Full Leg', 30, 50.00, '', true);
INSERT INTO public.treatments VALUES ('38', 'WAXING', 'Full Face (No Forehead)', 30, 55.00, '', true);
INSERT INTO public.treatments VALUES ('39', 'WAXING', 'Full Face', 30, 65.00, '', true);
INSERT INTO public.treatments VALUES ('40', 'HENNA MEHENDI', 'Small Design (One Hand)', 15, 25.00, '', true);
INSERT INTO public.treatments VALUES ('41', 'HENNA MEHENDI', 'Medium Design (One Hand)', 20, 40.00, '', true);
INSERT INTO public.treatments VALUES ('42', 'HENNA MEHENDI', 'Large Design (One Hand)', 30, 60.00, '', true);
INSERT INTO public.treatments VALUES ('43', 'MAKEUP', 'Formal Makeup', 45, 80.00, '', true);
INSERT INTO public.treatments VALUES ('44', 'MAKEUP', 'Party Makeup', 60, 120.00, 'Price confirmed on booking.', true);
INSERT INTO public.treatments VALUES ('45', 'MAKEUP', 'Bridal Makeup', 120, 200.00, '', true);
INSERT INTO public.treatments VALUES ('46', 'OIL HEAD MASSAGE', 'Oil Head Massage with Steam', 30, 75.00, '', true);
INSERT INTO public.treatments VALUES ('03', 'BROW LAMINATION', 'Brow Lamination', 40, 105.00, 'Includes complimentary brow shaping and tint.', true);


--
-- Name: admin_users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.admin_users_id_seq', 1, true);


--
-- Name: audit_log_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.audit_log_id_seq', 1, true);


--
-- Name: blocks_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.blocks_id_seq', 1, true);


--
-- Name: booking_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.booking_items_id_seq', 1, true);


--
-- Name: client_notes_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.client_notes_id_seq', 1, true);


--
-- Name: client_reviews_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.client_reviews_id_seq', 3, true);


--
-- Name: discount_codes_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.discount_codes_id_seq', 1, true);


--
-- Name: email_logs_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.email_logs_id_seq', 1, false);


--
-- Name: homepage_stats_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.homepage_stats_id_seq', 4, true);


--
-- Name: newsletter_signups_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.newsletter_signups_id_seq', 1, false);


--
-- Name: order_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.order_items_id_seq', 4, true);


--
-- Name: orders_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.orders_id_seq', 5, true);


--
-- Name: products_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.products_id_seq', 45, true);


--
-- Name: purchase_orders_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.purchase_orders_id_seq', 1, false);


--
-- Name: stock_moves_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.stock_moves_id_seq', 2, true);


--
-- Name: admin_users admin_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_users
    ADD CONSTRAINT admin_users_pkey PRIMARY KEY (id);


--
-- Name: admin_users admin_users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_users
    ADD CONSTRAINT admin_users_username_key UNIQUE (username);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: blocks blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (id);


--
-- Name: blocks blocks_span_valid; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.blocks
    ADD CONSTRAINT blocks_span_valid CHECK ((from_time < to_time)) NOT VALID;


--
-- Name: booking_items booking_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_items
    ADD CONSTRAINT booking_items_pkey PRIMARY KEY (id);


--
-- Name: bookings bookings_dur_positive; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.bookings
    ADD CONSTRAINT bookings_dur_positive CHECK ((dur > 0)) NOT VALID;


--
-- Name: bookings bookings_no_overlap; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (staff_id WITH =, tsrange((booking_date + booking_time), ((booking_date + booking_time) + ((dur)::double precision * '00:01:00'::interval))) WITH &&) WHERE (((status)::text = ANY ((ARRAY['pending'::character varying, 'confirmed'::character varying])::text[])));


--
-- Name: bookings bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (ref);


--
-- Name: bookings bookings_price_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.bookings
    ADD CONSTRAINT bookings_price_non_negative CHECK (((price >= (0)::numeric) AND (deposit >= (0)::numeric))) NOT VALID;


--
-- Name: client_notes client_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_notes
    ADD CONSTRAINT client_notes_pkey PRIMARY KEY (id);


--
-- Name: client_reviews client_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_reviews
    ADD CONSTRAINT client_reviews_pkey PRIMARY KEY (id);


--
-- Name: discount_codes discount_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discount_codes
    ADD CONSTRAINT discount_codes_code_key UNIQUE (code);


--
-- Name: discount_codes discount_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discount_codes
    ADD CONSTRAINT discount_codes_pkey PRIMARY KEY (id);


--
-- Name: email_logs email_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_logs
    ADD CONSTRAINT email_logs_pkey PRIMARY KEY (id);


--
-- Name: homepage_stats homepage_stats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.homepage_stats
    ADD CONSTRAINT homepage_stats_pkey PRIMARY KEY (id);


--
-- Name: inventory_items inventory_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_items
    ADD CONSTRAINT inventory_items_pkey PRIMARY KEY (id);


--
-- Name: inventory_items inventory_items_values_valid; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.inventory_items
    ADD CONSTRAINT inventory_items_values_valid CHECK (((cost >= (0)::numeric) AND (retail >= (0)::numeric) AND (par >= 0))) NOT VALID;


--
-- Name: newsletter_signups newsletter_signups_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter_signups
    ADD CONSTRAINT newsletter_signups_email_key UNIQUE (email);


--
-- Name: newsletter_signups newsletter_signups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter_signups
    ADD CONSTRAINT newsletter_signups_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_price_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.order_items
    ADD CONSTRAINT order_items_price_non_negative CHECK ((price >= (0)::numeric)) NOT VALID;


--
-- Name: order_items order_items_quantity_positive; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.order_items
    ADD CONSTRAINT order_items_quantity_positive CHECK ((quantity > 0)) NOT VALID;


--
-- Name: orders orders_order_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: orders orders_stripe_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_stripe_session_id_key UNIQUE (stripe_session_id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: products products_price_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.products
    ADD CONSTRAINT products_price_non_negative CHECK (((price IS NULL) OR (price >= (0)::numeric))) NOT VALID;


--
-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);


--
-- Name: purchase_orders purchase_orders_qty_positive; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.purchase_orders
    ADD CONSTRAINT purchase_orders_qty_positive CHECK ((qty > 0)) NOT VALID;


--
-- Name: shop_settings shop_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settings
    ADD CONSTRAINT shop_settings_pkey PRIMARY KEY (id);


--
-- Name: staff staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);


--
-- Name: stock_moves stock_moves_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_moves
    ADD CONSTRAINT stock_moves_pkey PRIMARY KEY (id);


--
-- Name: stripe_events stripe_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stripe_events
    ADD CONSTRAINT stripe_events_pkey PRIMARY KEY (id);


--
-- Name: treatments treatments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.treatments
    ADD CONSTRAINT treatments_pkey PRIMARY KEY (number);


--
-- Name: treatments treatments_values_valid; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.treatments
    ADD CONSTRAINT treatments_values_valid CHECK (((dur > 0) AND (price >= (0)::numeric))) NOT VALID;


--
-- Name: audit_log_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_entity_idx ON public.audit_log USING btree (entity, entity_id);


--
-- Name: audit_log_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_recent_idx ON public.audit_log USING btree (created_at DESC);


--
-- Name: blocks_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_date_idx ON public.blocks USING btree (block_date);


--
-- Name: booking_items_ref_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_items_ref_idx ON public.booking_items USING btree (booking_ref);


--
-- Name: bookings_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_date_idx ON public.bookings USING btree (booking_date);


--
-- Name: bookings_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_phone_idx ON public.bookings USING btree (client_phone);


--
-- Name: bookings_staff_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_staff_date_idx ON public.bookings USING btree (staff_id, booking_date);


--
-- Name: bookings_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_status_idx ON public.bookings USING btree (status);


--
-- Name: bookings_studio_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_studio_date_idx ON public.bookings USING btree (studio, booking_date);


--
-- Name: client_notes_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX client_notes_phone_idx ON public.client_notes USING btree (client_phone);


--
-- Name: order_items_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_items_order_idx ON public.order_items USING btree (order_id);


--
-- Name: orders_checkout_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_checkout_key_idx ON public.orders USING btree (checkout_key);


--
-- Name: orders_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_created_idx ON public.orders USING btree (created_at DESC);


--
-- Name: orders_payment_intent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_payment_intent_idx ON public.orders USING btree (stripe_payment_intent);


--
-- Name: orders_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_status_idx ON public.orders USING btree (status);


--
-- Name: stock_moves_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_moves_item_idx ON public.stock_moves USING btree (item_id, created_at DESC);


--
-- Name: stock_moves_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_moves_recent_idx ON public.stock_moves USING btree (created_at DESC);


--
-- Name: booking_items booking_items_booking_ref_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_items
    ADD CONSTRAINT booking_items_booking_ref_fkey FOREIGN KEY (booking_ref) REFERENCES public.bookings(ref) ON DELETE CASCADE;


--
-- Name: booking_items booking_items_treatment_number_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_items
    ADD CONSTRAINT booking_items_treatment_number_fkey FOREIGN KEY (treatment_number) REFERENCES public.treatments(number);


--
-- Name: bookings bookings_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(id);


--
-- Name: bookings bookings_treatment_number_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_treatment_number_fkey FOREIGN KEY (treatment_number) REFERENCES public.treatments(number);


--
-- Name: email_logs email_logs_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_logs
    ADD CONSTRAINT email_logs_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_items order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;


--
-- Name: products products_inventory_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_inventory_item_id_fkey FOREIGN KEY (inventory_item_id) REFERENCES public.inventory_items(id) ON DELETE SET NULL;


--
-- Name: purchase_orders purchase_orders_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.inventory_items(id) ON DELETE CASCADE;


--
-- Name: stock_moves stock_moves_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_moves
    ADD CONSTRAINT stock_moves_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.inventory_items(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict fuepcfnrIvWC9Ra8LEgxSrecHc5m065s2F8hUGzd8YIfFt4SqxQWV6CCVZFvEt5

