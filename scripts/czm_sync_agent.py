#!/usr/bin/env python3
"""
czm_sync_agent.py - Automated CZMakers Product Catalog & Stock Co-Worker Agent for Sorèva

CRITICAL ISOLATION RULES:
1. EXCLUSIVE TO PRODUCTS & INVENTORY:
   This co-worker agent strictly operates on 'products' and 'inventory' tables, and 'data/store-data.json'.
2. NEVER SYNC OR TOUCH ORDERS OR CUSTOMERS:
   The 'orders' and 'customers' tables in SQLite/PocketBase belong exclusively to Sorèva.
   Under NO circumstances are customer records or orders imported, updated, wiped, or modified.
3. PRODUCT AVAILABILITY & PRICING:
   - Authenticates using stored credentials (sonal.belchada@gmail.com).
   - Scans every stock across all categories and pagination on czmakers.com.
   - Live availability and wholesale cost is extracted directly from CZMakers product listing cards.
   - Retail price is calculated using the configured profit markup (default 2.2x), minimum retail ₹1,499.
   - Missing/unavailable pieces are cleanly updated to 'Out of Stock' (or deleted if --remove-missing is enabled).
   - Historical orders and customer accounts remain 100% intact and untouched.
"""

import sqlite3
import json
import urllib.request
import urllib.error
import ssl
import time
import os
import sys
import re
import argparse
import http.cookiejar
import urllib.parse
import threading
import subprocess
import tempfile
import colorsys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

# ─── Paths ────────────────────────────────────────────────────────────
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.join(SCRIPT_DIR, '..')
DB_PATH = os.path.join(PROJECT_DIR, 'pb', 'pb_data', 'data.db')
STORE_DATA_PATH = os.path.join(PROJECT_DIR, 'data', 'store-data.json')
CZM_COOKIE_PATH = os.path.join(PROJECT_DIR, 'data', 'czm-cookie.json')
CZM_CRED_PATH = os.path.join(PROJECT_DIR, 'data', 'czm-credentials.json')
STATUS_PATH = os.path.join(PROJECT_DIR, 'data', 'czm-sync-status.json')
STOP_FLAG_PATH = os.path.join(PROJECT_DIR, 'data', 'czm-sync-stop.flag')

BASE_URL = "https://czmakers.com"
PAGE_DELAY = 0.75
AVAIL_CHECK_WORKERS = 3
_AUTH_LOCK = threading.Lock()

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Sec-Ch-Ua': '"Chromium";v="122", "Not(A:Brand";v="24", "Google Chrome";v="122"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"macOS"',
    'Upgrade-Insecure-Requests': '1',
}

# ─── Active CZMakers Category Catalog (18 Authoritative Subcategories, Excluding Silver & Accessories) ──
ALL_CZM_CATEGORIES = [
    ('bridal-necklaces',              'necklace',    'Bridal Necklaces'),
    ('collar-necklace',               'necklace',    'Collar Necklaces'),
    ('classic-necklace',              'necklace',    'Classic Necklaces'),
    ('traditional-necklaces',         'necklace',    'Traditional Necklaces'),
    ('aurous-collection',             'necklace',    'Aurous Collection'),
    ('big-size-earrings',             'earrings',    'Big Size Earrings'),
    ('tops-&-studs',                  'earrings',    'Tops & Studs'),
    ('medium-earrings',               'earrings',    'Medium Earrings'),
    ('small-earrings',                'earrings',    'Small Earrings'),
    ('jhumka-earrings',               'earrings',    'Jhumka Earrings'),
    ('cz-finger-rings',               'rings',       'CZ Finger Rings'),
    ('cz-pendant-set',                'pendants',    'CZ Pendant Sets'),
    ('pendant-with-medium-chain',     'pendants',    'Pendants with Medium Chain'),
    ('pendant-with-broad-chain',      'pendants',    'Pendants with Broad Chain'),
    ('mangalsutra',                   'pendants',    'CZ Mangalsutra'),
    ('cz-braclets',                   'wristwear',   'CZ Bracelets'),
    ('cz-bangles',                    'wristwear',   'CZ Bangles'),
    ('bracelets-rings-combo',         'wristwear',   'Bracelets & Rings Combo'),
]

# Exact (catId, subCatId) mapping for CZMakers /filter JSON endpoint
CZM_SLUG_FILTER_IDS = {
    'bridal-necklaces':          (1, 2),
    'collar-necklace':           (1, 11),
    'classic-necklace':          (1, 12),
    'traditional-necklaces':     (1, 18),
    'aurous-collection':         (1, 53),
    'big-size-earrings':         (3, 4),
    'tops-&-studs':              (3, 8),
    'medium-earrings':           (3, 16),
    'small-earrings':            (3, 19),
    'jhumka-earrings':           (3, 20),
    'cz-finger-rings':           (5, 15),
    'cz-pendant-set':            (9, 13),
    'pendant-with-medium-chain': (9, 59),
    'pendant-with-broad-chain':  (9, 60),
    'mangalsutra':               (9, 75),
    'cz-braclets':               (10, 14),
    'cz-bangles':                (10, 17),
    'bracelets-rings-combo':     (10, 67),
}

# Authoritative mapping from CZMakers categoryId / data-cat to Sorèva (category, subCategory)
DATA_CAT_MAP = {
    '2':  ('necklace',  'Bridal Necklaces'),
    '11': ('necklace',  'Collar Necklaces'),
    '12': ('necklace',  'Classic Necklaces'),
    '18': ('necklace',  'Traditional Necklaces'),
    '53': ('necklace',  'Aurous Collection'),
    '74': ('necklace',  'Necklaces'),
    '4':  ('earrings',  'Big Size Earrings'),
    '8':  ('earrings',  'Tops & Studs'),
    '16': ('earrings',  'Medium Earrings'),
    '19': ('earrings',  'Small Earrings'),
    '20': ('earrings',  'Jhumka Earrings'),
    '63': ('earrings',  'Earrings'),
    '64': ('earrings',  'Earrings'),
    '15': ('rings',     'CZ Finger Rings'),
    '13': ('pendants',  'CZ Pendant Sets'),
    '59': ('pendants',  'Pendants with Medium Chain'),
    '60': ('pendants',  'Pendants with Broad Chain'),
    '75': ('pendants',  'CZ Mangalsutra'),
    '14': ('wristwear', 'CZ Bracelets'),
    '17': ('wristwear', 'CZ Bangles'),
    '67': ('wristwear', 'Bracelets & Rings Combo'),
}

# Strict bypass data-cat IDs on CZMakers (Silver Jewellery catId=22 & CZ Accessories catId=24)
BYPASS_DATA_CATS = {'23', '33', '54', '61', '62', '65', '66'}

# Strict bypass categories: never crawled, never inserted, purged from DB/inventory
BYPASS_CATEGORIES = {
    'silver', 'accessories', 'silver-jewellery', 'cz-accessories', 
    'cz-brooch', 'mangtika', '925-sterling-silver-earrings', 
    '925-sterling-finger-rings', '925-sterling-silver-pendants'
}


# ─── Global State Logger ──────────────────────────────────────────────
class AgentStatusTracker:
    def __init__(self, mode="full_discovery", user_email="sonal.belchada@gmail.com"):
        self.lock = threading.Lock()
        self.mode = mode
        self.status = "running"
        self.step = "Initializing agent..."
        self.current_category = ""
        self.current_page = 0
        self.total_categories = len(ALL_CZM_CATEGORIES)
        self.user_email = user_email
        self.stats = {
            "authenticatedUser": user_email,
            "scanned": 0,
            "updated": 0,
            "added": 0,
            "inStock": 0,
            "outOfStock": 0,
            "preservedOrders": 0,
            "preservedCustomers": 0,
        }
        self.started_at = datetime.utcnow().isoformat() + "Z"
        self.updated_at = self.started_at
        self.completed_at = None
        self.start_time = time.time()
        self.logs = []
        self._write_status()

    def log(self, message):
        with self.lock:
            timestamp = datetime.now().strftime("%H:%M:%S")
            entry = f"[{timestamp}] {message}"
            print(entry, flush=True)
            self.logs.append(entry)
            if len(self.logs) > 60:
                self.logs = self.logs[-60:]
            self.step = message
            self._write_status()

    def update_progress(self, cat="", page=0, **kwargs):
        with self.lock:
            if cat:
                self.current_category = cat
            if page:
                self.current_page = page
            for k, v in kwargs.items():
                if k in self.stats:
                    self.stats[k] = v
            self._write_status()

    def finish(self, status="completed", message=""):
        with self.lock:
            self.status = status
            self.completed_at = datetime.utcnow().isoformat() + "Z"
            if message:
                timestamp = datetime.now().strftime("%H:%M:%S")
                entry = f"[{timestamp}] {message}"
                print(entry, flush=True)
                self.logs.append(entry)
                if len(self.logs) > 60:
                    self.logs = self.logs[-60:]
                self.step = message
            self._write_status()

    def _write_status(self):
        self.updated_at = datetime.utcnow().isoformat() + "Z"
        data = {
            "status": self.status,
            "mode": self.mode,
            "step": self.step,
            "currentCategory": self.current_category,
            "currentPage": self.current_page,
            "totalCategories": self.total_categories,
            "authenticatedUser": self.user_email,
            "stats": self.stats,
            "startedAt": self.started_at,
            "updatedAt": self.updated_at,
            "completedAt": self.completed_at,
            "durationSeconds": round(time.time() - self.start_time, 1),
            "recentLogs": self.logs[-40:],
        }
        try:
            tmp_path = STATUS_PATH + ".tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
            os.replace(tmp_path, STATUS_PATH)
        except Exception:
            pass


def check_stop_requested():
    """Check if the admin requested the co-worker agent to stop."""
    if os.path.exists(STOP_FLAG_PATH):
        try:
            os.remove(STOP_FLAG_PATH)
        except Exception:
            pass
        return True
    return False


# ─── Profit & Pricing Configuration ──────────────────────────────────
DEFAULT_PRICING_EXPENSES = {
    "boxEarringsRingsINR": 100,
    "boxBanglesPendantsINR": 120,
    "boxNecklaceINR": 150,
    "boxDefaultINR": 120,
    "shippingINR": 200,
    "razorpayPct": 2.5,
    "gstPct": 3.0,
    "mrpAnchorMultiplier": 1.25,
    "monthlyMarketingINR": 15000,
    "monthlyHostingINR": 2000,
    "monthlyAiINR": 2000,
    "roundToBoutique": True,
}

DEFAULT_PRICING_TIERS = [
    {"id": "t1", "label": "Under ₹250 (Studs, Rings)",        "minCost": 0,    "maxCost": 250,    "baseFactor": 1.25, "minPureProfit": 100, "adsTechShare": 50,  "shippingShare": 50},
    {"id": "t2", "label": "₹250 – ₹499 (Small Earrings)",     "minCost": 250,  "maxCost": 500,    "baseFactor": 1.25, "minPureProfit": 130, "adsTechShare": 70,  "shippingShare": 50},
    {"id": "t3", "label": "₹500 – ₹999 (Jhumkas, Bangles)",   "minCost": 500,  "maxCost": 1000,   "baseFactor": 1.25, "minPureProfit": 180, "adsTechShare": 100, "shippingShare": 200},
    {"id": "t4", "label": "₹1,000 – ₹1,999 (Classic Sets)",   "minCost": 1000, "maxCost": 2000,   "baseFactor": 1.24, "minPureProfit": 280, "adsTechShare": 140, "shippingShare": 200},
    {"id": "t5", "label": "₹2,000 – ₹3,999 (Collar/Festive)", "minCost": 2000, "maxCost": 4000,   "baseFactor": 1.22, "minPureProfit": 500, "adsTechShare": 200, "shippingShare": 200},
    {"id": "t6", "label": "₹4,000+ (Bridal Necklaces)",       "minCost": 4000, "maxCost": 999999, "baseFactor": 1.20, "minPureProfit": 850, "adsTechShare": 250, "shippingShare": 200},
]

_PRICING_SETTINGS_CACHE = {"mtime": 0, "settings": None}


def get_pricing_settings():
    """Retrieve full pricing settings (mode, markup, expenses, tiers) from store-metadata.json or store-data.json."""
    meta_path = os.path.join(os.path.dirname(STORE_DATA_PATH), 'store-metadata.json')
    target_path = meta_path if os.path.exists(meta_path) else STORE_DATA_PATH
    try:
        if os.path.exists(target_path):
            mtime = os.path.getmtime(target_path)
            if _PRICING_SETTINGS_CACHE["settings"] is not None and _PRICING_SETTINGS_CACHE["mtime"] == mtime:
                return _PRICING_SETTINGS_CACHE["settings"]
            with open(target_path, 'r', encoding='utf-8') as f:
                doc = json.load(f)
                settings = doc.get('settings', {}) if isinstance(doc, dict) else {}
                _PRICING_SETTINGS_CACHE["mtime"] = mtime
                _PRICING_SETTINGS_CACHE["settings"] = settings
                return settings
    except Exception:
        pass
    return {}


def get_profit_config():
    """Retrieve pricing markup & flat fee from store settings."""
    settings = get_pricing_settings()
    try:
        return float(settings.get('profitMarkup', 2.2)), int(settings.get('profitFlat', 0))
    except Exception:
        return 2.2, 0


def normalize_czm_plating(raw_str):
    """Normalize raw plating string or text to canonical Sorèva finishes."""
    if not raw_str:
        return 'gold'
    s = str(raw_str).strip().lower()
    if any(k in s for k in ['rose gold', 'rosegold', 'pink gold']):
        return 'rosegold'
    if any(k in s for k in ['two tone', 'two-tone', 'dual tone', 'two_tone', 'dual-tone']):
        return 'two-tone'
    if any(k in s for k in ['full silver', 'rhodium', 'silver', '925', 'sterling', 'white gold']):
        return 'silver'
    if any(k in s for k in ['oxidised', 'oxidized', 'black', 'dark silver']):
        return 'oxidised'
    if any(k in s for k in ['antique', 'mehndi', 'mehendi', 'matte gold']):
        return 'antique'
    if any(k in s for k in ['golden', 'yellow gold', 'gold', '24k', '22k', '18k']):
        return 'gold'
    return 'gold'


def convert_czm_usd_to_inr(raw_usd_price):
    """
    Convert CZMakers USD price (returned when session is non-India / via proxy)
    back to the exact CZMakers INR wholesale price.
    CZMakers computes INR = round(M / 1.11, 2) and USD = round(M / (1.11 * 62), 2) = round(M / 68.82, 2)
    where M is an integer and 1 USD = 62 INR (0.01612903225-USD).
    """
    try:
        val = float(raw_usd_price or 0.0)
    except (ValueError, TypeError):
        return 0.0
    if val <= 0:
        return 0.0
    return round(round(val * 68.82) / 1.11, 2)


def get_category_box_cost_inr(category, expenses=None):
    """Return category-specific luxury packaging box cost in INR."""
    exp = dict(DEFAULT_PRICING_EXPENSES)
    if isinstance(expenses, dict):
        exp.update(expenses)
    cat = str(category or '').strip().lower()
    if cat in ('earrings', 'earring', 'rings', 'ring'):
        return float(exp.get('boxEarringsRingsINR', 60))
    if cat in ('wristwear', 'bangles', 'bracelets', 'pendants', 'pendant', 'mangalsutra'):
        return float(exp.get('boxBanglesPendantsINR', 80))
    if cat in ('necklace', 'necklaces'):
        return float(exp.get('boxNecklaceINR', 150))
    return float(exp.get('boxDefaultINR', 100))


def calculate_retail_pricing(wholesale_inr, profit_markup=2.2, profit_flat=0, category="", pricing_settings=None):
    """
    Compute retail price and original strikethrough price from CZM wholesale INR.
    Supports both:
      - 'tiered': 6-Tier Expense-Backed Pricing (Wholesale factor/floor + Category Box + Shipping + Ads/Tech Share + Razorpay gross-up, rounded to ₹X49/₹X99)
      - 'flat':   Classic round(wholesale * profit_markup + profit_flat)
    """
    wholesale = float(wholesale_inr or 0.0)
    if wholesale <= 0:
        return 0, 0

    settings = pricing_settings if isinstance(pricing_settings, dict) else get_pricing_settings()
    mode = str((settings or {}).get('pricingMode', 'flat') or 'flat').strip().lower()

    if mode == 'tiered':
        exp = dict(DEFAULT_PRICING_EXPENSES)
        if isinstance(settings.get('pricingExpenses'), dict):
            exp.update(settings['pricingExpenses'])
        tiers = settings.get('pricingTiers')
        if not isinstance(tiers, list) or len(tiers) == 0:
            tiers = DEFAULT_PRICING_TIERS

        matched_tier = tiers[-1]
        for t in tiers:
            try:
                lo = float(t.get('minCost', 0))
                hi = float(t.get('maxCost', 9999999))
                if lo <= wholesale < hi:
                    matched_tier = t
                    break
            except Exception:
                continue

        base_factor = float(matched_tier.get('baseFactor', 1.65))
        min_pure_profit = float(matched_tier.get('minPureProfit', 300))
        ads_tech_share = float(matched_tier.get('adsTechShare', 300))

        box_inr = get_category_box_cost_inr(category, exp)
        shipping_inr = float(matched_tier.get('shippingShare', exp.get('shippingINR', 200)))
        rzp_pct = float(exp.get('razorpayPct', 2.5))
        gst_pct = float(exp.get('gstPct', 3.0))
        net_keep = max(0.5, 1.0 - (rzp_pct / 100.0) * (1.0 + gst_pct / 100.0))

        raw_p = (max(wholesale * base_factor, wholesale + min_pure_profit) + box_inr + shipping_inr + ads_tech_share) / net_keep
        if bool(exp.get('roundToBoutique', True)):
            import math
            base_100 = int(math.floor(raw_p / 100.0)) * 100
            cands = [base_100 - 1, base_100 + 49, base_100 + 99, base_100 + 149]
            retail = min(cands, key=lambda x: abs(x - raw_p) if x >= raw_p - 15 else 999999999)
            retail = max(int(retail), 399)
        else:
            retail = max(int(round(raw_p)), 1)
    else:
        retail = int(round(wholesale * float(profit_markup) + float(profit_flat)))

    mrp_mult = float(((settings or {}).get('pricingExpenses') or {}).get('mrpAnchorMultiplier', 1.25))
    orig = int(round(retail * mrp_mult))
    return retail, orig


# ─── Latest-First Design Sorting & Image Resizing Helpers ────────────
def normalize_design_date(raw_date):
    """
    Return canonical YYYY-MM-DD design date if valid and not in the future (filters out manual typo dates like 2029-03-26).
    """
    if not raw_date:
        return ""
    s = str(raw_date).strip()
    m = re.match(r'^(\d{4}-\d{2}-\d{2})', s)
    if not m:
        return ""
    d_str = m.group(1)
    today_str = datetime.utcnow().strftime('%Y-%m-%d')
    if "1995-01-01" <= d_str <= today_str:
        return d_str
    return ""


def extract_valid_design_date(item):
    """Extract normalized YYYY-MM-DD design date from top-level czmAddedDate or more_details.czmAddedDate."""
    if not isinstance(item, dict):
        return ""
    top_d = normalize_design_date(item.get('czmAddedDate'))
    if top_d:
        return top_d
    md = item.get('more_details')
    if isinstance(md, str) and md.strip().startswith('{'):
        try:
            md = json.loads(md)
        except Exception:
            md = None
    if isinstance(md, dict):
        md_d = normalize_design_date(md.get('czmAddedDate'))
        if md_d:
            return md_d
    return ""


def extract_numeric_czm_id(item):
    """Extract numeric CZMakers product ID (e.g. czm_52882 -> 52882) for monotonic tie-breaking."""
    if not isinstance(item, dict):
        return 0
    for raw_val in (item.get('id'), item.get('pid')):
        if raw_val:
            s = str(raw_val).strip()
            if s.startswith('czm_'):
                s = s[4:]
            if s.isdigit():
                return int(s)
    md = item.get('more_details')
    if isinstance(md, dict) and str(md.get('czmId') or '').isdigit():
        return int(md['czmId'])
    return 0


def latest_design_sort_key(item):
    """
    Sort key for descending order (reverse=True):
    1. In-Stock active items first (1 > 0), Out-of-Stock / disabled below
    2. Valid CZMakers design date (YYYY-MM-DD, fallback to dateAdded for manual non-CZM items)
    3. Monotonic numeric CZMakers ID (higher ID = newer design)
    4. Normalized dateAdded
    """
    if not isinstance(item, dict):
        return (0, "", 0, "")
    is_disabled = bool(item.get('disabled')) or (item.get('active') in (0, False))
    status_str = str(item.get('stockStatus') or 'In Stock').strip().lower()
    qty = item.get('stockQty', 15)
    try:
        qty_num = int(qty) if qty is not None else 15
    except (ValueError, TypeError):
        qty_num = 15
    in_stock_rank = 0 if (is_disabled or status_str in ('out of stock', 'disabled') or qty_num <= 0) else 1

    czm_num = extract_numeric_czm_id(item)
    design_date = extract_valid_design_date(item)
    date_added_norm = normalize_design_date(item.get('dateAdded'))
    if not design_date and czm_num == 0 and date_added_norm:
        design_date = date_added_norm

    return (in_stock_rank, design_date, czm_num, date_added_norm)


def sync_and_resize_product_images(sd_products, ssl_ctx=None, tracker=None):
    """
    Pulls any missing active product images from indian-jewellery.com and encodes dual-tier WebP variants:
    - {stem}_sm.webp : max 360x480, quality=76 (~8-12 KB) for fast storefront grid cards & carousels
    - {stem}.webp    : max 720x960, quality=80 (~22-30 KB) for Quick View & Product Detail zoom
    Preserves existing {stem}.webp files unless missing or > 68 KB.
    """
    try:
        from PIL import Image
    except ImportError:
        if tracker:
            tracker.log("⚠ Pillow (PIL) not installed; skipping local WebP image resize.")
        return

    img_cache_dir = os.path.join(PROJECT_DIR, 'data', 'img_cache')
    os.makedirs(img_cache_dir, exist_ok=True)

    # Collect unique image filenames for active in-stock products (primaryImg, hoverImg, gallery)
    needed_filenames = []
    seen_fn = set()

    def _extract_czm_fn(url_str):
        if not url_str or not isinstance(url_str, str):
            return ""
        u = url_str.strip()
        if 'indian-jewellery.com' not in u and not u.startswith('/api/img/'):
            return ""
        fn = u.split('/')[-1].split('?')[0].strip()
        if not fn or '.' not in fn:
            return ""
        if fn.endswith('_sm.webp'):
            fn = fn[:-8] + '.jpg'
        elif fn.endswith('.webp'):
            fn = fn[:-5] + '.jpg'
        return fn

    for p in sd_products:
        if not isinstance(p, dict):
            continue
        if p.get('disabled') or p.get('active') in (0, False) or str(p.get('stockStatus') or '').lower() == 'out of stock':
            continue
        for raw_u in (p.get('primaryImg'), p.get('hoverImg')):
            fn = _extract_czm_fn(raw_u)
            if fn and fn not in seen_fn:
                seen_fn.add(fn)
                needed_filenames.append(fn)
        gal = p.get('gallery')
        if isinstance(gal, list):
            for gu in gal:
                fn = _extract_czm_fn(gu)
                if fn and fn not in seen_fn:
                    seen_fn.add(fn)
                    needed_filenames.append(fn)

    if not needed_filenames:
        return

    try:
        existing_files = set(os.listdir(img_cache_dir))
    except Exception:
        existing_files = set()

    to_download = []
    to_resize_local = []

    for fn in needed_filenames:
        stem, _ = os.path.splitext(fn)
        webp_name = f"{stem}.webp"
        sm_webp_name = f"{stem}_sm.webp"
        has_orig = fn in existing_files
        has_webp = webp_name in existing_files
        has_sm = sm_webp_name in existing_files

        if not has_orig and not has_webp:
            to_download.append(fn)
        else:
            needs_detail = not has_webp
            if has_webp and not needs_detail:
                try:
                    if os.path.getsize(os.path.join(img_cache_dir, webp_name)) > 68000:
                        needs_detail = True
                except Exception:
                    pass
            if needs_detail or not has_sm:
                to_resize_local.append((fn, needs_detail, not has_sm))

    if not to_download and not to_resize_local:
        if tracker:
            tracker.log(f"🖼 All {len(needed_filenames)} active product images & thumbnails are already cached and resized.")
        return

    if tracker:
        tracker.log(
            f"🖼 Optimizing product images for fast customer loading: "
            f"{len(to_download)} new images to pull, {len(to_resize_local)} cached images to resize..."
        )

    resample_filter = Image.Resampling.LANCZOS if hasattr(Image, 'Resampling') else Image.LANCZOS

    def _encode_tiers(src_path, stem, build_detail=True, build_sm=True):
        made_detail = False
        made_sm = False
        pid_tid = f"{os.getpid()}_{threading.get_ident()}"
        try:
            with Image.open(src_path) as im:
                rgb = im.convert('RGB')
                if build_detail:
                    det_im = rgb.copy()
                    if det_im.width > 720 or det_im.height > 960:
                        det_im.thumbnail((720, 960), resample_filter)
                    det_out = os.path.join(img_cache_dir, f"{stem}.webp")
                    det_tmp = f"{det_out}.tmp.{pid_tid}"
                    det_im.save(det_tmp, 'WEBP', quality=80, method=4)
                    os.replace(det_tmp, det_out)
                    made_detail = True
                if build_sm:
                    sm_im = rgb.copy()
                    if sm_im.width > 360 or sm_im.height > 480:
                        sm_im.thumbnail((360, 480), resample_filter)
                    sm_out = os.path.join(img_cache_dir, f"{stem}_sm.webp")
                    sm_tmp = f"{sm_out}.tmp.{pid_tid}"
                    sm_im.save(sm_tmp, 'WEBP', quality=76, method=4)
                    os.replace(sm_tmp, sm_out)
                    made_sm = True
        except Exception:
            for suffix in (f"{stem}.webp.tmp.{pid_tid}", f"{stem}_sm.webp.tmp.{pid_tid}"):
                p_tmp = os.path.join(img_cache_dir, suffix)
                if os.path.exists(p_tmp):
                    try:
                        os.remove(p_tmp)
                    except Exception:
                        pass
        return made_detail, made_sm

    pulled_count = 0
    detail_encoded = 0
    sm_encoded = 0

    # 1. Pull missing images from indian-jewellery.com and immediately encode both WebP tiers
    if to_download:
        req_headers = {
            'User-Agent': HEADERS['User-Agent'],
            'Referer': 'https://czmakers.com/',
            'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
        }
        sess = None
        try:
            import requests
            from requests.adapters import HTTPAdapter
            sess = requests.Session()
            adapter = HTTPAdapter(pool_connections=16, pool_maxsize=32, max_retries=1)
            sess.mount('https://', adapter)
            sess.mount('http://', adapter)
            sess.verify = False
            proxies = get_czm_proxies()
            if proxies:
                sess.proxies.update(proxies)
        except Exception:
            sess = None

        opener = get_czm_opener(ssl_ctx) if sess is None else None

        def _pull_and_encode(fn):
            if check_stop_requested():
                return (False, False, False)
            stem, _ = os.path.splitext(fn)
            urls = [
                f"https://indian-jewellery.com/core/thumb_images/product_medium_images/{fn}",
                f"https://indian-jewellery.com/core/thumb_images/product_images/{fn}",
            ]
            data_bytes = None
            for u in urls:
                try:
                    if sess is not None:
                        r = sess.get(u, headers=req_headers, timeout=8)
                        if r.status_code == 200 and len(r.content) > 200:
                            data_bytes = r.content
                            break
                    else:
                        req = urllib.request.Request(u, headers=req_headers)
                        with opener.open(req, timeout=8) as resp:
                            if resp.status == 200:
                                b = resp.read()
                                if len(b) > 200:
                                    data_bytes = b
                                    break
                except Exception:
                    continue

            if not data_bytes:
                return (False, False, False)

            orig_out = os.path.join(img_cache_dir, fn)
            tmp_orig = f"{orig_out}.tmp.{os.getpid()}_{threading.get_ident()}"
            try:
                with open(tmp_orig, 'wb') as f:
                    f.write(data_bytes)
                os.replace(tmp_orig, orig_out)
                md, ms = _encode_tiers(orig_out, stem, build_detail=True, build_sm=True)
                return (True, md, ms)
            except Exception:
                try:
                    if os.path.exists(tmp_orig):
                        os.remove(tmp_orig)
                except Exception:
                    pass
                return (False, False, False)

        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = [pool.submit(_pull_and_encode, fn) for fn in to_download]
            for fut in as_completed(futs):
                try:
                    ok_p, ok_d, ok_s = fut.result()
                    if ok_p:
                        pulled_count += 1
                    if ok_d:
                        detail_encoded += 1
                    if ok_s:
                        sm_encoded += 1
                except Exception:
                    pass

    # 2. Resize/encode local cached images missing _sm.webp or needing 720x960 compression
    if to_resize_local and not check_stop_requested():
        def _local_worker(task):
            fn, need_det, need_sm = task
            if check_stop_requested():
                return (False, False)
            stem, _ = os.path.splitext(fn)
            orig_p = os.path.join(img_cache_dir, fn)
            webp_p = os.path.join(img_cache_dir, f"{stem}.webp")
            src_p = orig_p if (need_det and os.path.exists(orig_p)) else (webp_p if os.path.exists(webp_p) else orig_p)
            if not os.path.exists(src_p):
                return (False, False)
            return _encode_tiers(src_p, stem, build_detail=need_det, build_sm=need_sm)

        with ThreadPoolExecutor(max_workers=4) as pool:
            for ok_d, ok_s in pool.map(_local_worker, to_resize_local, chunksize=64):
                if ok_d:
                    detail_encoded += 1
                if ok_s:
                    sm_encoded += 1

    if tracker:
        tracker.log(
            f"✓ Image resize & optimization complete: {pulled_count} newly pulled, "
            f"{sm_encoded} fast card thumbnails (360×480 WebP) & {detail_encoded} detail images (720×960 WebP) generated."
        )


# ─── CZMakers Authentication ─────────────────────────────────────────
def get_stored_credentials():
    """Load credentials from czm-credentials.json or store-data.json."""
    email = "sonal.belchada@gmail.com"
    password = ""

    if os.path.exists(CZM_CRED_PATH):
        try:
            with open(CZM_CRED_PATH, 'r', encoding='utf-8') as f:
                creds = json.load(f)
                email = creds.get('email', email)
                password = creds.get('password', password)
        except Exception:
            pass

    if not password and os.path.exists(STORE_DATA_PATH):
        try:
            with open(STORE_DATA_PATH, 'r', encoding='utf-8') as f:
                sd = json.load(f)
                creds = sd.get('settings', {}).get('czmCredentials', {})
                email = creds.get('email', email)
                password = creds.get('password', password)
        except Exception:
            pass

    return email, password


_GLOBAL_OPENER = None
_GLOBAL_CJ = http.cookiejar.CookieJar()


def get_czm_proxies():
    """Detect if local Privoxy/Tor proxy is available on port 8118, or from environment."""
    env_proxy = os.environ.get('CZM_PROXY') or os.environ.get('HTTP_PROXY') or os.environ.get('http_proxy')
    if env_proxy:
        return {'http': env_proxy, 'https': env_proxy}
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.5)
        if s.connect_ex(('127.0.0.1', 8118)) == 0:
            s.close()
            return {'http': 'http://127.0.0.1:8118', 'https': 'http://127.0.0.1:8118'}
        s.close()
    except Exception:
        pass
    return {}


def get_czm_opener(ssl_ctx=None):
    """Returns a unified urllib opener configured with proxy, cookie jar, and SSL context."""
    global _GLOBAL_OPENER, _GLOBAL_CJ
    if _GLOBAL_OPENER is None:
        if ssl_ctx is None:
            ssl_ctx = ssl.create_default_context()
            ssl_ctx.check_hostname = False
            ssl_ctx.verify_mode = ssl.CERT_NONE
        proxies = get_czm_proxies()
        handlers = [
            urllib.request.ProxyHandler(proxies),
            urllib.request.HTTPCookieProcessor(_GLOBAL_CJ),
            urllib.request.HTTPSHandler(context=ssl_ctx)
        ]
        _GLOBAL_OPENER = urllib.request.build_opener(*handlers)
    return _GLOBAL_OPENER


def solve_czm_antibot_challenge(html, opener, headers):
    """
    Solves the cPanel / Bluehost anti-bot JavaScript challenge.
    Executes the challenge script in Node.js with the necessary browser globals,
    then submits the verification request to get clearance cookie (wssplashchk).
    Returns the HTML content after verification (which contains the real login form or page).
    """
    if "One moment, please" not in html and "wsidchk" not in html and "a0v" not in html and "Please wait while your request is being verified" not in html:
        return html

    solver_js = """
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf-8');
const scripts = html.match(/<script[^>]*>([\\s\\S]*?)<\\/script>/gi) || [];
let challengeCode = '';
for (const s of scripts) {
  const code = s.replace(/<\\/?script[^>]*>/gi, '');
  if (code.includes('wsidchk') || code.includes('a0v') || code.includes('pdata') || code.includes('failedChecks') || code.length > 500) {
    challengeCode = code;
    break;
  }
}
let formAction = '', formFields = {}, formMethod = 'GET';
const mockForm = {
  set action(val) { formAction = val; },
  set method(val) { formMethod = val; },
  set id(val) {},
  appendChild(child) { if (child && child.name) formFields[child.name] = child.value || ''; },
  submit() {}
};
const mockDoc = {
  getElementById(id) { return { appendChild() {} }; },
  createElement(tag) { if (tag === 'form') return mockForm; return { name: '', value: '', id: '', appendChild() {} }; },
  addEventListener(evt, fn) { try { fn(); } catch(e){} }
};
const mockWin = {
  document: mockDoc,
  navigator: {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    appVersion: '5.0 (Macintosh)',
    language: 'en-US',
    languages: ['en-US', 'en'],
    plugins: { length: 5, 0: { __proto__: Object.prototype } },
    mimeTypes: { length: 5, 0: { __proto__: Object.prototype } }
  },
  addEventListener(evt, fn) { try { fn(); } catch(e){} },
  location: { reload() {} },
  outerHeight: 1080, outerWidth: 1920
};
mockWin.navigator.plugins[0].__proto__ = Object.prototype;
mockWin.navigator.mimeTypes[0].__proto__ = Object.prototype;
global.window = mockWin;
global.document = mockDoc;
global.navigator = mockWin.navigator;
global.PluginArray = { prototype: mockWin.navigator.plugins[0].__proto__ };
global.Plugin = { prototype: mockWin.navigator.plugins[0].__proto__ };
global.MimeTypeArray = { prototype: mockWin.navigator.mimeTypes[0].__proto__ };
global.MimeType = { prototype: mockWin.navigator.mimeTypes[0].__proto__ };
global.setTimeout = function(fn) { try { fn(); } catch(e){} };
global.URLSearchParams = function() {
  this.append = function(k, v) { formFields[k] = v; };
  this.toString = function() { return ''; };
};
global.XMLHttpRequest = function() {
  this.open = function(method, url) { formAction = url; };
  this.send = function() {};
};
try { eval(challengeCode); } catch(e) { console.error('Eval error:', e.message); }
console.log(JSON.stringify({ method: formMethod, action: formAction, fields: formFields }));
"""
    tmp_html = None
    tmp_js = None
    try:
        with tempfile.NamedTemporaryFile('w', suffix='.html', delete=False, encoding='utf-8') as f_html:
            f_html.write(html)
            tmp_html = f_html.name
        with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f_js:
            f_js.write(solver_js)
            tmp_js = f_js.name

        res = subprocess.run(["node", tmp_js, tmp_html], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=10)
        solution = json.loads(res.stdout)
        action = solution.get("action", "")
        fields = solution.get("fields", {})
        if action and fields:
            query_str = urllib.parse.urlencode(fields)
            verify_url = f"{BASE_URL}{action}?{query_str}"
            clean_headers = {k: v for k, v in headers.items() if k.lower() != 'cookie'}
            vreq = urllib.request.Request(verify_url, headers=clean_headers)
            vresp = opener.open(vreq, timeout=25)
            verified_html = vresp.read().decode("utf-8", errors="ignore")
            return verified_html
    except Exception as e:
        print(f"[Anti-Bot Challenge Solver] Error: {e}", flush=True)
    finally:
        for p in (tmp_html, tmp_js):
            if p and os.path.exists(p):
                try: os.remove(p)
                except Exception: pass
    return html


def perform_czm_login(ssl_ctx, retries=2, tracker=None):
    """Login to CZMakers and return (cookie_str, email). Uses clean headers to prevent 419 CSRF mismatch."""
    email, password = get_stored_credentials()
    if not email or not password:
        return None, email

    clean_headers = {k: v for k, v in HEADERS.items() if k.lower() != 'cookie'}
    opener = get_czm_opener(ssl_ctx)

    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(f'{BASE_URL}/login', headers=clean_headers)
            resp = opener.open(req, timeout=25)
            html = resp.read().decode('utf-8', errors='ignore')

            if "One moment, please" in html or "wsidchk" in html or "Please wait while your request is being verified" in html:
                if tracker:
                    tracker.log("⚡ Anti-bot challenge detected on CZMakers login. Solving verification...")
                html = solve_czm_antibot_challenge(html, opener, clean_headers)
                if 'name="_token"' not in html:
                    req2 = urllib.request.Request(f'{BASE_URL}/login', headers=clean_headers)
                    resp2 = opener.open(req2, timeout=25)
                    html = resp2.read().decode('utf-8', errors='ignore')

            m = re.search(r'name="_token"\s+value="([^"]+)"', html)
            if not m:
                if attempt < retries:
                    time.sleep(1.0)
                    continue
                return None, email
            token = m.group(1)

            post_headers = dict(clean_headers)
            post_headers['Referer'] = f'{BASE_URL}/login'
            post_headers['Origin'] = BASE_URL
            post_headers['Content-Type'] = 'application/x-www-form-urlencoded'
            data = urllib.parse.urlencode({'_token': token, 'email': email, 'password': password}).encode('utf-8')
            post_req = urllib.request.Request(f'{BASE_URL}/login', data=data, headers=post_headers)
            post_resp = opener.open(post_req, timeout=25)
            post_html = post_resp.read().decode('utf-8', errors='ignore')

            if "One moment, please" in post_html or "wsidchk" in post_html:
                post_html = solve_czm_antibot_challenge(post_html, opener, clean_headers)

            if "/login" in post_resp.geturl() and "dashboard" not in post_resp.geturl() and "logout" not in post_html.lower():
                if attempt < retries:
                    time.sleep(1.0)
                    continue
                return None, email

            # Try to switch session currency to INR
            try:
                curr_req = urllib.request.Request(f'{BASE_URL}/set-session-currency/1/INR', headers=clean_headers)
                opener.open(curr_req, timeout=10)
            except Exception:
                pass

            cookie_dict = {c.name: c.value for c in _GLOBAL_CJ}
            if cookie_dict and any('session' in k.lower() or 'xsrf' in k.lower() or 'splash' in k.lower() for k in cookie_dict.keys()):
                with open(CZM_COOKIE_PATH, 'w', encoding='utf-8') as f:
                    json.dump(cookie_dict, f)
                cookie_str = "; ".join([f"{k}={v}" for k, v in cookie_dict.items()])
                HEADERS['Cookie'] = cookie_str
                return cookie_str, email
        except Exception as e:
            if attempt < retries:
                time.sleep(1.5)
            else:
                print(f"[CZM Login Warning] Authentication attempt failed: {e}", flush=True)

    return None, email


def setup_auth_headers(ssl_ctx, tracker=None):
    """Ensure HEADERS has an active CZMakers session cookie."""
    fresh_cookie, email = perform_czm_login(ssl_ctx, tracker=tracker)
    if fresh_cookie:
        HEADERS['Cookie'] = fresh_cookie
        return True, email

    # Only if fresh login failed, try cached cookie as emergency fallback, but test it first!
    if os.path.exists(CZM_COOKIE_PATH):
        try:
            with open(CZM_COOKIE_PATH, 'r', encoding='utf-8') as f:
                cookie_dict = json.load(f)
            cookie_str = "; ".join([f"{k}={v}" for k, v in cookie_dict.items()])
            if cookie_str:
                opener = get_czm_opener(ssl_ctx)
                test_req = urllib.request.Request(f'{BASE_URL}/category/necklaces?page=1', headers={
                    'User-Agent': HEADERS.get('User-Agent', ''),
                    'Cookie': cookie_str
                })
                with opener.open(test_req, timeout=15) as test_resp:
                    if "/login" not in test_resp.geturl() and test_resp.status == 200:
                        HEADERS['Cookie'] = cookie_str
                        return True, email
        except Exception:
            pass

    return False, email


# ─── Safety Check: Orders & Customers Isolation ──────────────────────
def verify_customer_order_isolation(conn):
    """
    Hard safety checkpoint: counts customer records and orders.
    Must never change during any product sync operation.
    """
    c = conn.cursor()
    ord_count = c.execute("SELECT COUNT(*) FROM orders").fetchone()[0]
    cust_count = c.execute("SELECT COUNT(*) FROM customers").fetchone()[0]
    return ord_count, cust_count


# ─── Indo-Italian Portmanteau Luxury Naming Engine ───────────────────
INDO_ITALIAN_PORTMANTEAUS = [
    "Millenia", "Constella", "Mesmera", "Sublima", "Hyperbola",
    "Lucent", "Idyllia", "Imber", "Dextera", "Harmonia",
    "Stilla", "Vittore", "Florere", "Meteora", "Louison",
    "Somnia", "Orbita", "Aurelia", "Celestia", "Luminosa",
    "Mirabella", "Fiorella", "Sorella", "Aviana", "Oriana",
    "Clarissa", "Rosalia", "Viviana", "Calista", "Selenia",
    "Astraea", "Seraphina", "Valentina", "Bellagio", "Venezia",
    "Firenze", "Verona", "Sorrento", "Portofino", "Riviera",
    "Amalfi", "Solara", "Lumina", "Estella", "Carina",
    "Lavinia", "Camilla", "Arianna", "Eleonora", "Beatrice",
    "Ginevra", "Vittoria", "Angelica", "Marcella", "Flaminia",
    "Cordelia", "Ophelia", "Evangeline", "Genevieve", "Madeleine",
    "Juliette", "Delphine", "Celeste", "Aurore", "Marguerite",
    "Elodie", "Solange", "Amelie", "Nadine", "Sabine",
    "Simone", "Colette", "Giselle", "Corinne", "Fleurette",
    "Rosalind", "Lysandra", "Cassiopeia", "Andromeda", "Lyra",
    "Vega", "Nova", "Aria", "Sienna", "Paloma",
    "Marisol", "Luciana", "Adriana", "Natalia", "Valeria",
    "Gabriella", "Isabella", "Sofia", "Elena", "Clara",
    "Stella", "Luna", "Aurora", "Flora", "Bella",
    "Capri", "Milano", "Siena", "Cortina", "Murano",
    "Trevi", "Scala", "Duomo", "Como", "Lustro",
    "Navette", "Briolette", "Rondelle", "Trilliant", "Marquise",
    "Radiant", "Starburst", "Millefiori", "Velia", "Chiara"
]

SWAROVSKI_CUT_STYLES = [
    "Octagon-Cut Pavé", "Marquise Solitaire", "Pear-Cut Halo", "Baguette Cascade",
    "Cushion-Cut Imperial", "Brilliant Constellation", "Emerald-Cut Regal", "Micro-Pavé Luminaire",
    "Princess-Cut Atelier", "Trilliant Crystal", "Rondelle Pavé", "Oval-Cut Celestial",
    "Asscher-Cut Diadem", "Floreale Crystal", "Briolette Solitaire", "Navette Brilliance",
    "Radiant-Cut Palazzo", "Starburst Pavé", "Millefiori Crystal", "Lustro Solitaire",
    "Venezia Brilliant", "Milano Facet", "Firenze Pavé", "Verona Halo",
    "Capri Constellation", "Bellagio Cascade", "Sorrento Crystal", "Trevi Luminaire",
    "Murano Facet", "Duomo Imperial", "Riviera Solitaire", "Scala Brilliance",
    "Cortina Pavé", "Portofino Halo", "Como Celestial", "Siena Marquise"
]

SUBCAT_NOUN_VARIANTS = {
    "collar necklaces": ["Collar Necklace", "Pavé Collar Necklace", "Halo Collar Necklace", "Crystal Collar Necklace"],
    "classic necklaces": ["Classic Necklace", "Pavé Necklace", "Solitaire Necklace", "Halo Necklace"],
    "bridal necklaces": ["Bridal Necklace", "Bridal Necklace Set", "Imperial Bridal Necklace", "Regal Bridal Necklace"],
    "traditional necklaces": ["Traditional Necklace", "Heritage Necklace", "Royal Necklace", "Palazzo Necklace"],
    "aurous collection": ["Aurous Gold Necklace", "Sculpted Gold Necklace", "Aurous Collar Necklace", "Aurous Statement Necklace"],
    "big size earrings": ["Chandelier Earrings", "Statement Drop Earrings", "Cascade Drop Earrings", "Grand Drop Earrings"],
    "tops & studs": ["Stud Earrings", "Solitaire Stud Earrings", "Pavé Stud Earrings", "Crystal Stud Earrings"],
    "medium earrings": ["Drop Earrings", "Crystal Drop Earrings", "Pavé Drop Earrings", "Halo Drop Earrings"],
    "small earrings": ["Petite Drop Earrings", "Dainty Drop Earrings", "Mini Stud Earrings", "Minimal Drop Earrings"],
    "jhumka earrings": ["Jhumka Earrings", "Royal Jhumka Earrings", "Crystal Jhumka Earrings", "Heritage Jhumka Earrings"],
    "cz finger rings": ["Solitaire Ring", "Cocktail Ring", "Pavé Finger Ring", "Halo Finger Ring"],
    "cz pendant sets": ["Pendant Set", "Halo Pendant Set", "Solitaire Pendant Set", "Crystal Pendant Set"],
    "pendants with medium chain": ["Chain Pendant", "Solitaire Chain Pendant", "Halo Chain Pendant", "Lariat Chain Pendant"],
    "pendants with broad chain": ["Broad Chain Pendant", "Statement Chain Pendant", "Royal Chain Pendant", "Pavé Chain Pendant"],
    "cz mangalsutra": ["Crystal Mangalsutra", "Solitaire Mangalsutra", "Pavé Mangalsutra", "Diamond-Cut Mangalsutra"],
    "cz bracelets": ["Tennis Bracelet", "Cuff Bracelet", "Pavé Bracelet", "Link Bracelet"],
    "cz bangles": ["Pavé Bangle", "Kada Bangle", "Hinged Bangle", "Crystal Bangle"],
    "bracelets & rings combo": ["Bracelet & Ring Combo", "Bracelet & Ring Set", "Crystal Bracelet & Ring"],
}


try:
    from scripts.luxury_naming import (
        allocate_unique_luxury_name,
        ensure_catalog_unique_names,
        is_code_or_placeholder_name,
        load_existing_catalog_name_registry,
    )
except ImportError:
    from luxury_naming import (
        allocate_unique_luxury_name,
        ensure_catalog_unique_names,
        is_code_or_placeholder_name,
        load_existing_catalog_name_registry,
    )


def generate_indo_italian_name(prod_id, category="", sub_category="", plating="gold", stone_color="Full White", used_names_lower=None):
    """
    Deterministically allocates a 3-to-4 word collision-free Sorèva Haute Joaillerie name
    from 165,000+ combinations per subcategory.
    """
    return allocate_unique_luxury_name(
        seed_id=prod_id,
        category=category,
        sub_category=sub_category,
        used_names_lower=used_names_lower,
    )


# ─── Unified Product Record Builder & Category Parsers ───────────────
def build_product_record(
    pid,
    model_sku,
    title,
    wholesale_inr,
    primary_img,
    hover_img,
    video_url,
    cat_slug,
    cat_default,
    subcat_default,
    raw_cat_id="",
    profit_markup=2.2,
    profit_flat=0,
    is_card_oos=False,
    czm_qty=15,
    added_date="",
):
    """
    Constructs a standardized Sorèva product dictionary with authoritative
    CZMakers data-cat / categoryId resolution, strict Silver & Accessories bypass,
    high-res imagery, verified video mapping, and retail pricing.
    """
    pid_str = str(pid or '').strip()
    model_sku = str(model_sku or '').strip()
    if not pid_str or not model_sku:
        return None

    data_cat = str(raw_cat_id or '').strip()
    if data_cat in BYPASS_DATA_CATS:
        return None

    if data_cat in DATA_CAT_MAP:
        cat_resolved, subcat_resolved = DATA_CAT_MAP[data_cat]
    else:
        cat_resolved, subcat_resolved = cat_default, subcat_default

    if (
        cat_resolved.lower() in BYPASS_CATEGORIES
        or subcat_resolved.lower() in BYPASS_CATEGORIES
        or cat_slug.lower() in BYPASS_CATEGORIES
    ):
        return None

    title = str(title or '').replace('&amp;', '&').replace('&quot;', '"').replace('&#039;', "'")
    title = re.sub(r'[\s_]+', ' ', title).strip()
    if not title:
        title = f"{subcat_resolved} - Model {model_sku}"

    title_lower = title.lower()

    # Strict title-level safety check against Silver / Brooch items
    if any(b in title_lower for b in ['925 sterling', 'sterling silver', 'silver temple', 'brooch']):
        return None

    if wholesale_inr <= 0:
        is_card_oos = True

    gallery = (
        [primary_img, hover_img]
        if (hover_img and hover_img != primary_img)
        else ([primary_img] if primary_img else [])
    )

    retail_inr, orig_inr = calculate_retail_pricing(wholesale_inr, profit_markup, profit_flat, category=cat_resolved)

    if any(w in title_lower for w in ['rose gold', 'rosegold', 'pink gold']):
        plating = 'rosegold'
    elif any(w in title_lower for w in ['two tone', 'two-tone', 'dual tone']):
        plating = 'two-tone'
    elif any(w in title_lower for w in ['oxidise', 'oxidize']):
        plating = 'oxidised'
    elif any(w in title_lower for w in ['antique', 'mehndi', 'mehendi']):
        plating = 'antique'
    elif any(w in title_lower for w in ['silver', 'rhodium']):
        plating = 'silver'
    else:
        plating = 'gold'

    # Stone Colour detection (with authoritative CZMakers filter mapping override)
    if any(w in title_lower for w in ['ruby', 'garnet', 'maroon']):
        stone_color, variant_hex = 'Ruby Crimson', '#be123c'
    elif 'red' in title_lower:
        stone_color, variant_hex = 'Crimson Red', '#dc2626'
    elif 'emerald' in title_lower:
        stone_color, variant_hex = 'Emerald Green', '#047857'
    elif 'green' in title_lower:
        stone_color, variant_hex = 'Green', '#16a34a'
    elif any(w in title_lower for w in ['sapphire', 'blue']):
        stone_color, variant_hex = 'Royal Sapphire', '#1d4ed8'
    elif 'aqua' in title_lower:
        stone_color, variant_hex = 'Aqua Blue', '#0284c7'
    elif any(w in title_lower for w in ['mint', 'mint green', 'pista']):
        stone_color, variant_hex = 'Mint Green', '#14b8a6'
    elif 'pink' in title_lower:
        stone_color, variant_hex = 'Rose Pink', '#ec4899'
    elif 'purple' in title_lower:
        stone_color, variant_hex = 'Amethyst Purple', '#7e22ce'
    elif 'yellow' in title_lower:
        stone_color, variant_hex = 'Citrine Yellow', '#eab308'
    elif 'champagne' in title_lower:
        stone_color, variant_hex = 'Champagne Gold', '#d4af37'
    elif 'black' in title_lower:
        stone_color, variant_hex = 'Onyx Black', '#1f2937'
    elif any(w in title_lower for w in ['multi', 'rainbow', 'navratna']):
        stone_color, variant_hex = 'Multi Color', '#db2777'
    else:
        stone_color, variant_hex = 'Diamond Clear', '#e5e7eb'

    # Authoritative lookup from data/czm-stone-colors.json if available
    try:
        if not hasattr(build_product_record, '_czm_color_cache'):
            color_map_path = os.path.join(PROJECT_DIR, 'data', 'czm-stone-colors.json')
            if os.path.exists(color_map_path):
                with open(color_map_path, 'r', encoding='utf-8') as cf:
                    build_product_record._czm_color_cache = json.load(cf)
            else:
                build_product_record._czm_color_cache = {}
        cmap = build_product_record._czm_color_cache
        czm_stone = (cmap.get('by_pid', {}).get(str(pid_str)) or cmap.get('by_model', {}).get(str(model_sku)))
        if isinstance(czm_stone, list):
            czm_stone = czm_stone[0] if czm_stone else None
        czm_plat = (cmap.get('plating_by_pid', {}).get(str(pid_str)) or cmap.get('plating_by_model', {}).get(str(model_sku)))
        if isinstance(czm_plat, list):
            czm_plat = czm_plat[0] if czm_plat else None
        _stone_map = {
            'Pink': ('Rose Pink', '#ec4899'),
            'Ruby': ('Ruby Crimson', '#be123c'),
            'Red': ('Crimson Red', '#dc2626'),
            'Blue': ('Royal Sapphire', '#1d4ed8'),
            'Aqua': ('Aqua Blue', '#0284c7'),
            'Mint': ('Mint Green', '#14b8a6'),
            'Emerald': ('Emerald Green', '#047857'),
            'Green': ('Green', '#16a34a'),
            'Purple': ('Amethyst Purple', '#7e22ce'),
            'Yellow': ('Citrine Yellow', '#eab308'),
            'Champagne': ('Champagne Gold', '#d4af37'),
            'Full White': ('Diamond Clear', '#e5e7eb'),
            'Multi Color': ('Multi Color', '#db2777'),
            'Black': ('Onyx Black', '#1f2937'),
            'Rare Colors': ('Coral Peach', '#f97316'),
        }
        _plat_map = {
            'Golden': 'gold',
            'Full Silver': 'silver',
            'Two Tone': 'two-tone',
            'Rose Gold': 'rosegold',
            'Oxidised': 'oxidised',
            'Antique (Mehndi)': 'antique',
        }
        if czm_stone and czm_stone in _stone_map:
            stone_color, variant_hex = _stone_map[czm_stone]
            has_auth_stone = True
        else:
            has_auth_stone = False
        if czm_plat and czm_plat in _plat_map:
            plating = _plat_map[czm_plat]
            has_auth_plating = True
        else:
            has_auth_plating = False
    except Exception:
        has_auth_stone = False
        has_auth_plating = False

    # Stone Size detection
    if 'big' in subcat_resolved.lower() or 'big' in title_lower:
        stone_size = 'All Big'
    elif 'small' in subcat_resolved.lower() or 'small' in title_lower:
        stone_size = 'All Small'
    else:
        stone_size = 'Mix'

    # Set Contents detection
    if 'mangtika' in title_lower:
        set_contents = 'With Mangtika'
    elif any(w in title_lower for w in ['choker', 'round neck', 'collar']):
        set_contents = 'Full Round Neck'
    elif cat_resolved == 'necklace' or 'set' in title_lower or 'combo' in title_lower:
        set_contents = 'Necklace & Earrings Only'
    elif cat_resolved == 'pendants' or 'pendant set' in subcat_resolved.lower():
        set_contents = 'Pendant Set'
    else:
        set_contents = 'Solo Piece'

    # Generate deterministic Indo-Italian portmanteau luxury name
    soreva_name = generate_indo_italian_name(
        f"czm_{pid_str}", cat_resolved, subcat_resolved, plating, stone_color
    )

    desc = (
        f"Exquisitely crafted from the Sorèva Haute Joaillerie collection, the {soreva_name} features "
        f"hand-selected diamond-grade Austrian cubic zirconia crystals micro-set in enduring 24K gold plating with "
        f"anti-tarnish protective sealing. Authenticity Reference: SRV-{model_sku}."
    )

    bangle_size = ""
    if "bangle" in subcat_resolved.lower() or "bangle" in cat_resolved.lower():
        for cand_str in (str(model_sku or "").strip(), str(title or "").strip(), str(primary_img or "").strip()):
            if not cand_str:
                continue
            m_hyph = re.search(r'-(\d+\.\d+)\s*$', cand_str)
            if m_hyph:
                bangle_size = m_hyph.group(1)
                break
            m_bsz = re.search(r'(?:[-_/\s]|^)(2\.(?:2|4|6|8|10|12|14))(?:\b|$)', cand_str)
            if m_bsz:
                bangle_size = m_bsz.group(1)
                break

    more_details = {
        "sku": f"SRV-{model_sku}",
        "modelNo": model_sku,
        "czmId": pid_str,
        "czmCategoryId": data_cat,
        "czmQuantity": int(czm_qty) if czm_qty is not None else 15,
        "czmCostINR": wholesale_inr,
        "category": cat_resolved,
        "subCategory": subcat_resolved,
        "plating": plating,
        "stoneColor": stone_color,
        "stoneSize": stone_size,
        "setContents": set_contents,
        "material": "AAA+ Austrian Cubic Zirconia",
        "coating": "Micro-Plated Anti-Tarnish Protective Shield",
        "dispatch": "1-3 Business Days",
        "origin": "Crafted in India",
    }
    if bangle_size:
        more_details["size"] = bangle_size
        more_details["bangleSize"] = bangle_size
    valid_czm_date = normalize_design_date(added_date)
    if added_date:
        more_details["czmAddedDate"] = valid_czm_date or str(added_date)

    res_prod = {
        'pid': pid_str,
        'id': f"czm_{pid_str}",
        'sku': f"SRV-{model_sku}",
        'modelSku': model_sku,
        'name': soreva_name,
        'category': cat_resolved,
        'subCategory': subcat_resolved,
        'wholesaleINR': wholesale_inr,
        'priceINR': retail_inr,
        'originalPriceINR': orig_inr,
        'plating': plating,
        'primaryImg': primary_img,
        'hoverImg': hover_img,
        'videoUrl': video_url,
        'gallery': gallery,
        'stoneColor': stone_color,
        'variantColor': stone_color,
        'variantHex': variant_hex,
        'hasAuthoritativeStone': has_auth_stone,
        'hasAuthoritativePlating': has_auth_plating,
        'stoneSize': stone_size,
        'setContents': set_contents,
        'czmAddedDate': valid_czm_date,
        'more_details': more_details,
        'description': desc,
        'badge': '',
        'isOutOfStock': is_card_oos,
    }
    if bangle_size:
        res_prod['bangleSize'] = bangle_size
    return res_prod


def parse_filter_json_products(raw_products, cat_slug, cat_default, subcat_default, default_subcat_id="", profit_markup=2.2, profit_flat=0):
    """
    Parses the `result.products` array from CZMakers' `/filter` JSON endpoint.
    """
    if not raw_products or cat_default.lower() in BYPASS_CATEGORIES or cat_slug.lower() in BYPASS_CATEGORIES:
        return []

    # Batch-level currency detection safeguard:
    # CZMakers India accounts return INR prices (typical median ₹800–₹4,000) even when
    # `loginCountry` is omitted/non-'india' in the JSON payload. Real USD prices have a
    # median of ~$10–$60. Using the batch median prevents a catastrophic 62x double-conversion!
    sample_prices = []
    for raw in raw_products:
        if not isinstance(raw, dict):
            continue
        try:
            rp = float(raw.get('afterPrice') or raw.get('productBasePrice') or raw.get('productPrice') or 0.0)
            if rp > 0:
                sample_prices.append(rp)
        except (ValueError, TypeError):
            pass
    sample_prices.sort()
    batch_median_price = sample_prices[len(sample_prices) // 2] if sample_prices else 0.0
    batch_looks_inr = batch_median_price >= 250.0

    products = []
    for raw in raw_products:
        if not isinstance(raw, dict):
            continue
        pid = str(raw.get('productId') or '').strip()
        model_sku = str(raw.get('productModel') or '').strip()
        if not pid or not model_sku:
            continue

        raw_cat_id = str(raw.get('categoryId') or default_subcat_id or '').strip()
        if raw_cat_id in BYPASS_DATA_CATS:
            continue

        try:
            raw_price = float(raw.get('afterPrice') or raw.get('productBasePrice') or raw.get('productPrice') or 0.0)
        except (ValueError, TypeError):
            raw_price = 0.0

        login_country = str(raw.get('loginCountry') or '').strip().lower()
        curr_hint = str(raw.get('currency') or raw.get('currencyCode') or raw.get('currencySymbol') or '').strip().lower()
        if raw_price > 0:
            if (
                login_country in ('india', 'in')
                or any(tok in curr_hint for tok in ('inr', '₹', 'rs'))
                or batch_looks_inr
                or raw_price >= 450.0
            ):
                wholesale_inr = round(raw_price, 2)
            else:
                # Genuine non-India USD session; convert to exact CZMakers INR wholesale price
                wholesale_inr = convert_czm_usd_to_inr(raw_price)
        else:
            wholesale_inr = 0.0

        try:
            czm_qty = int(float(raw.get('productQuantity') or 0))
        except (ValueError, TypeError):
            czm_qty = 0

        is_card_oos = (wholesale_inr <= 0) or (str(raw.get('productQuantity', '')).strip() == '0' and czm_qty <= 0)

        img_thumb = str(raw.get('productImage') or '').strip()
        primary_img = (
            img_thumb.replace('/product_medium_images/', '/product_images/')
                     .replace('/product_small_images/', '/product_images/')
        ) if img_thumb else ''
        hover_img = primary_img.replace('.jpg', 'A.jpg') if primary_img else ''

        video_status = str(raw.get('videoFoundStatus') or '0').strip()
        raw_video = str(raw.get('productVideo') or '').strip()
        if video_status == '1' and raw_video and raw_video.endswith('.mp4'):
            video_url = raw_video.replace('/product_images/', '/product_videos/')
        else:
            video_url = ''

        title = str(raw.get('productName') or '').strip()
        added_date = str(raw.get('addedDate') or '').strip()

        rec = build_product_record(
            pid=pid,
            model_sku=model_sku,
            title=title,
            wholesale_inr=wholesale_inr,
            primary_img=primary_img,
            hover_img=hover_img,
            video_url=video_url,
            cat_slug=cat_slug,
            cat_default=cat_default,
            subcat_default=subcat_default,
            raw_cat_id=raw_cat_id,
            profit_markup=profit_markup,
            profit_flat=profit_flat,
            is_card_oos=is_card_oos,
            czm_qty=czm_qty if czm_qty > 0 else 15,
            added_date=added_date,
        )
        if rec:
            products.append(rec)

    return products


def parse_category_cards(html, cat_slug, cat_default, subcat_default, profit_markup=2.2, profit_flat=0):
    """
    Parses CZMakers category listing HTML.
    Accurately splits cards by the `product_list` container so that
    data-model, data-price, data-cat, PID, title, images, and video are paired 1:1.
    """
    if not html or cat_default.lower() in BYPASS_CATEGORIES or cat_slug.lower() in BYPASS_CATEGORIES:
        return []

    # Check page-level currency declaration (e.g. var currencyName = "USD" or "INR")
    curr_m = re.search(r'var\s+currencyName\s*=\s*[\"\']([A-Z]+)[\"\']', html)
    page_currency = curr_m.group(1).upper() if curr_m else "USD"

    parts = re.split(r'(?=<div[^>]+class=[\"\'][^\"\']*product_list)', html)
    products = []

    for part in parts:
        if 'data-model=' not in part or 'data-price=' not in part:
            continue

        dm = re.search(r'data-model=[\"\']([^\"\']+)[\"\']', part)
        if not dm:
            continue
        model_sku = dm.group(1).strip()

        dcat_m = re.search(r'data-cat=[\"\'](\d+)[\"\']', part)
        raw_cat_id = dcat_m.group(1).strip() if dcat_m else ""
        if raw_cat_id in BYPASS_DATA_CATS:
            continue

        dp = re.search(r'data-price=[\"\']([0-9.]+)[\"\']', part)
        try:
            raw_price = float(dp.group(1)) if dp else 0.0
        except ValueError:
            raw_price = 0.0

        inr_m = re.search(r'(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)', part, re.I)
        if inr_m:
            try:
                wholesale_inr = float(inr_m.group(1).replace(',', ''))
            except ValueError:
                wholesale_inr = 0.0
        elif raw_price > 0:
            if page_currency == "INR" or raw_price >= 450.0:
                wholesale_inr = round(raw_price, 2)
            else:
                wholesale_inr = convert_czm_usd_to_inr(raw_price)
        else:
            wholesale_inr = 0.0

        part_lower = part.lower()
        is_card_oos = bool(re.search(r'\b(out\s*of\s*stock|sold\s*out|unavailable|not\s*in\s*stock|not\s*available|stock\s*:\s*0|qty\s*:\s*0)\b', part_lower))
        if wholesale_inr <= 0:
            is_card_oos = True

        pid_m = re.search(r'product/(\d+)(?:/([^\"\'>\s]+))?', part)
        if not pid_m:
            continue
        pid = pid_m.group(1)
        slug = pid_m.group(2) or ''

        title_m = re.search(r'class=[\"\']product_titles[\"\'][^>]*>[\s\S]*?<a[^>]*>([^<]+)</a>', part)
        if title_m:
            title = title_m.group(1).strip()
        elif slug:
            title = slug.replace('___', ' | ').replace('_', ' ').strip()
        else:
            title = f"{subcat_default} - Model {model_sku}"

        img_m = re.search(r'<img[^>]+(?:src|data-src)=[\"\']([^\"\']+)[\"\']', part)
        img_thumb = img_m.group(1) if img_m else ''
        primary_img = (
            img_thumb.replace('/product_medium_images/', '/product_images/')
                     .replace('/product_small_images/', '/product_images/')
        ) if img_thumb else ''

        hover_m = re.search(r'<img[^>]+(?:data-hover|data-secondary-image|data-hover-src)=[\"\']([^\"\']+)[\"\']', part)
        if hover_m:
            hover_img = (
                hover_m.group(1).replace('/product_medium_images/', '/product_images/')
                                .replace('/product_small_images/', '/product_images/')
            )
        else:
            hover_img = primary_img.replace('.jpg', 'A.jpg') if primary_img else ''

        # Extract verified video URL only if present on the card (data-path, data-video, href, or src)
        video_m = re.search(r'(?:data-path|href|src|data-video)=[\"\']([^\"\']+\.mp4)[\"\']', part)
        video_url = video_m.group(1).replace('/product_images/', '/product_videos/') if video_m else ''

        rec = build_product_record(
            pid=pid,
            model_sku=model_sku,
            title=title,
            wholesale_inr=wholesale_inr,
            primary_img=primary_img,
            hover_img=hover_img,
            video_url=video_url,
            cat_slug=cat_slug,
            cat_default=cat_default,
            subcat_default=subcat_default,
            raw_cat_id=raw_cat_id,
            profit_markup=profit_markup,
            profit_flat=profit_flat,
            is_card_oos=is_card_oos,
        )
        if rec:
            products.append(rec)

    return products


def fetch_category_filter_json(cat_id, subcat_id, page, ssl_ctx, retries=2, tracker=None):
    """
    Fetch products for a (catId, subCatId) subcategory page via CZMakers' native `/filter` JSON endpoint.
    Returns (total_result, raw_products_list) or None if fallback to HTML is needed.
    """
    url = f"{BASE_URL}/filter?page={page}&catId%5B%5D={cat_id}&subCatId={subcat_id}"
    opener = get_czm_opener(ssl_ctx)
    for attempt in range(retries + 1):
        try:
            req_headers = dict(HEADERS)
            req_headers['Accept'] = 'application/json, text/javascript, */*; q=0.01'
            req_headers['X-Requested-With'] = 'XMLHttpRequest'
            req = urllib.request.Request(url, headers=req_headers)
            with opener.open(req, timeout=35) as resp:
                final_url = resp.geturl()
                if "/login" in final_url:
                    if tracker:
                        tracker.log(f"⚠ CZMakers session redirected to login on /filter. Re-authenticating...")
                    with _AUTH_LOCK:
                        setup_auth_headers(ssl_ctx, tracker=tracker)
                    continue
                if resp.status == 200:
                    raw_text = resp.read().decode('utf-8', errors='ignore')
                    if "One moment, please" in raw_text or "wsidchk" in raw_text:
                        if tracker:
                            tracker.log(f"⚡ Anti-bot challenge on /filter page={page}. Solving...")
                        solve_czm_antibot_challenge(raw_text, opener, HEADERS)
                        continue
                    data = json.loads(raw_text)
                    res = data.get('result') or {}
                    total_result = int(res.get('totalResult') or 0)
                    raw_products = res.get('products') or []
                    return total_result, raw_products
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                with _AUTH_LOCK:
                    setup_auth_headers(ssl_ctx, tracker=tracker)
                time.sleep(1.0)
            elif attempt < retries:
                time.sleep(1.0)
        except Exception:
            if attempt < retries:
                time.sleep(1.0)
    return None


def fetch_category_page(url, ssl_ctx, retries=2, tracker=None):
    """Fetch a category URL with headers, timeout, retry, and auto-reauth."""
    opener = get_czm_opener(ssl_ctx)
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with opener.open(req, timeout=35) as resp:
                final_url = resp.geturl()
                if "/login" in final_url and "category" not in final_url:
                    if tracker:
                        tracker.log(f"⚠ CZMakers session redirected to login on {url}. Re-authenticating...")
                    with _AUTH_LOCK:
                        setup_auth_headers(ssl_ctx, tracker=tracker)
                    continue
                if resp.status == 200:
                    html = resp.read().decode('utf-8', errors='ignore')
                    if "One moment, please" in html or "wsidchk" in html:
                        if tracker:
                            tracker.log(f"⚡ Anti-bot challenge on category page {url}. Solving...")
                        solve_czm_antibot_challenge(html, opener, HEADERS)
                        retry_resp = opener.open(req, timeout=35)
                        return retry_resp.read().decode('utf-8', errors='ignore')
                    return html
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                if tracker:
                    tracker.log(f"⚠ HTTP {e.code} on {url}. Session expired or restricted. Re-authenticating...")
                with _AUTH_LOCK:
                    setup_auth_headers(ssl_ctx, tracker=tracker)
                time.sleep(1.0)
            else:
                if tracker and attempt == retries:
                    tracker.log(f"⚠ HTTP {e.code} on {url}: {e.reason}")
                if attempt < retries:
                    time.sleep(1.0)
        except urllib.error.URLError as e:
            if tracker and attempt == retries:
                tracker.log(f"⚠ Network error fetching {url}: {e.reason}")
            if attempt < retries:
                time.sleep(1.0)
        except Exception as e:
            if tracker and attempt == retries:
                tracker.log(f"⚠ Request error on {url}: {e}")
            if attempt < retries:
                time.sleep(1.0)
    return ""


# ─── FIFO New Launch Policy Enforcement ──────────────────────────────

DEFAULT_DISABLED_CATEGORIES = []
DEFAULT_DISABLED_SUBCATEGORIES = ["Aurous Collection", "Traditional Necklaces"]
_CZM_SUB_ALIASES = {
    "traditional sets": "traditional necklaces",
    "traditional necklace": "traditional necklaces",
    "traditional-necklaces": "traditional necklaces",
    "aurous-collection": "aurous collection",
    "aurous": "aurous collection",
}
_CZM_CAT_ALIASES = {
    "necklaces": "necklace",
    "earring": "earrings",
    "ring": "rings",
    "finger rings": "rings",
    "pendant": "pendants",
}

def enforce_disabled_categories_on_refresh(conn, sd, sd_products, tracker):
    """Ensure all products belonging to admin-disabled categories/collections stay disabled during every refresh."""
    settings = sd.setdefault('settings', {}) if isinstance(sd, dict) else {}
    if settings.get('disabledCategories') is None:
        settings['disabledCategories'] = list(DEFAULT_DISABLED_CATEGORIES)
    if settings.get('disabledSubCategories') is None:
        settings['disabledSubCategories'] = list(DEFAULT_DISABLED_SUBCATEGORIES)

    dis_cats = {_CZM_CAT_ALIASES.get(str(c).strip().lower(), str(c).strip().lower()) for c in (settings.get('disabledCategories') or []) if str(c).strip()}
    for cobj in (sd.get('categories') or [] if isinstance(sd, dict) else []):
        if isinstance(cobj, dict) and cobj.get('disabled'):
            sl = str(cobj.get('slug') or cobj.get('name') or '').strip().lower()
            if sl:
                dis_cats.add(_CZM_CAT_ALIASES.get(sl, sl))
    dis_subs = {_CZM_SUB_ALIASES.get(str(s).strip().lower(), str(s).strip().lower()) for s in (settings.get('disabledSubCategories') or []) if str(s).strip()}

    if not dis_cats and not dis_subs:
        return 0

    disabled_ids = []
    for item in (sd_products or []):
        if not isinstance(item, dict):
            continue
        ck = _CZM_CAT_ALIASES.get(str(item.get('category') or '').strip().lower(), str(item.get('category') or '').strip().lower())
        sk = _CZM_SUB_ALIASES.get(str(item.get('subCategory') or '').strip().lower(), str(item.get('subCategory') or '').strip().lower())
        if ck in dis_cats or sk in dis_subs:
            item['disabled'] = 1
            item['active'] = 0
            item['stockStatus'] = 'Disabled'
            item['disabledByCategory'] = True
            if item.get('badge') == 'New Launch':
                item['badge'] = ''
            pid = str(item.get('id') or '').strip()
            if pid:
                disabled_ids.append(pid)

    if conn and disabled_ids:
        cur = conn.cursor()
        for i in range(0, len(disabled_ids), 400):
            batch = disabled_ids[i:i+400]
            ph = ",".join(["?"] * len(batch))
            cur.execute(f"UPDATE products SET disabled = 1, active = 0, badge = '' WHERE id IN ({ph})", batch)
            cur.execute(f"UPDATE inventory SET status = 'Disabled' WHERE id IN ({ph})", batch)
        conn.commit()

    labels = list(settings.get('disabledCategories') or []) + list(settings.get('disabledSubCategories') or [])
    tracker.log(f"🚫 Disabled-category refresh rule applied: {len(disabled_ids)} products kept disabled ({', '.join(labels)}).")
    return len(disabled_ids)


def _product_design_group_key(item):
    """Return canonical design-group key so homepage curations showcase distinct designs across color variants."""
    if not isinstance(item, dict):
        return ""
    dg = str(item.get('designGroup') or '').strip()
    if dg:
        return dg
    code, _, stem = _parse_design_code_and_serial(item)
    cat = str(item.get('category') or 'jewellery').strip().lower()
    if code:
        return f"{cat}_{code}"
    return str(item.get('sku') or item.get('id') or stem).strip()


def enforce_new_launch_fifo(conn, sd_products, new_launch_capacity=30, newly_added_ids=None):
    """
    Enforce First-In-First-Out (FIFO) policy for 'New Launch' collection across ALL active categories:
    1. Ranks all active, in-stock products across enabled categories by newest arrival first
       (prioritizing newly discovered arrivals in this sync + latest CZM design date + highest numeric CZM ID + video/photo availability).
    2. Selects the top `new_launch_capacity` distinct design groups (tagging active variants in those groups)
       so the homepage New Launch Bento Grid & New Launch page always showcase fresh arrivals across categories.
    3. Demotes older, Out of Stock, or disabled pieces cleanly.
    """
    c = conn.cursor()
    sync_time_iso = datetime.utcnow().isoformat() + "Z"

    # 1. Clear New Launch badge from any Out of Stock or disabled products
    c.execute("""
        UPDATE products 
        SET badge = '' 
        WHERE (LOWER(badge) LIKE '%new%' OR LOWER(badge) LIKE '%launch%') 
          AND (disabled = 1 OR active = 0)
    """)

    newly_added_set = set(str(nid).strip() for nid in (newly_added_ids or []))
    selected_groups = []
    selected_group_set = set()
    retained_ids = []
    retained_set = set()

    def _nl_rank_key(it):
        pid_s = str(it.get('id', '')).strip()
        is_new_today = 1 if pid_s in newly_added_set else 0
        has_img = 1 if str(it.get('primaryImg') or '').strip() else 0
        has_vid = 1 if str(it.get('videoUrl') or '').strip() else 0
        # Sort by: (has_img, is_new_today, latest_design_sort_key=(in_stock, design_date, czm_num, date_added), has_vid)
        base_k = latest_design_sort_key(it)
        return (has_img, is_new_today, base_k[0], base_k[1], has_vid, base_k[2], base_k[3])

    active_candidates = []
    if sd_products:
        for item in sd_products:
            if not isinstance(item, dict):
                continue
            if str(item.get('category') or '').strip().lower() in BYPASS_CATEGORIES:
                continue
            if item.get('disabled') or item.get('active') in (0, False):
                continue
            if str(item.get('stockStatus') or 'In Stock').strip().lower() in ('out of stock', 'disabled'):
                continue
            if int(item.get('stockQty', 15) if item.get('stockQty') is not None else 15) <= 0:
                continue
            active_candidates.append(item)

    if active_candidates:
        active_candidates.sort(key=_nl_rank_key, reverse=True)
        for item in active_candidates:
            gk = _product_design_group_key(item)
            if gk and gk not in selected_group_set:
                if len(selected_groups) >= new_launch_capacity:
                    continue
                selected_group_set.add(gk)
                selected_groups.append(gk)

        # Retain all active in-stock variants belonging to the selected top design groups so color swatches work
        for item in active_candidates:
            pid = str(item.get('id', '')).strip()
            gk = _product_design_group_key(item)
            if pid and gk in selected_group_set and pid not in retained_set:
                retained_set.add(pid)
                retained_ids.append(pid)

    # Fallback from SQLite if sd_products was empty
    if not retained_ids:
        backfill_rows = c.execute("""
            SELECT id, category, subCategory, primaryImg, videoUrl, more_details, dateAdded
            FROM products
            WHERE disabled = 0 AND active = 1
        """).fetchall()
        bf_items = [
            {
                'id': r[0], 'category': r[1], 'subCategory': r[2],
                'primaryImg': r[3], 'videoUrl': r[4], 'more_details': r[5], 'dateAdded': r[6],
                'active': 1, 'disabled': 0, 'stockStatus': 'In Stock'
            }
            for r in backfill_rows
            if str(r[1] or '').strip().lower() not in BYPASS_CATEGORIES
        ]
        bf_items.sort(key=_nl_rank_key, reverse=True)
        for it in bf_items:
            gk = _product_design_group_key(it)
            bf_id = str(it['id']).strip()
            if gk not in selected_group_set:
                if len(selected_groups) >= new_launch_capacity:
                    continue
                selected_group_set.add(gk)
                selected_groups.append(gk)
            if bf_id and gk in selected_group_set and bf_id not in retained_set:
                retained_set.add(bf_id)
                retained_ids.append(bf_id)

    # Identify demoted IDs
    all_prev_nl_rows = c.execute("""
        SELECT id FROM products 
        WHERE (LOWER(badge) LIKE '%new%' OR LOWER(badge) LIKE '%launch%')
    """).fetchall()
    demoted_ids = [r[0] for r in all_prev_nl_rows if r[0] not in retained_set]

    # Update SQLite database
    if retained_ids:
        for i in range(0, len(retained_ids), 400):
            batch = retained_ids[i:i + 400]
            placeholders_ret = ','.join('?' for _ in batch)
            c.execute(f"""
                UPDATE products 
                SET badge = 'New Launch',
                    dateAdded = CASE WHEN dateAdded IS NULL OR dateAdded = '' THEN ? ELSE dateAdded END
                WHERE id IN ({placeholders_ret})
            """, [sync_time_iso] + batch)

    if demoted_ids:
        for i in range(0, len(demoted_ids), 400):
            batch = demoted_ids[i:i + 400]
            placeholders_dem = ','.join('?' for _ in batch)
            c.execute(f"UPDATE products SET badge = '' WHERE id IN ({placeholders_dem})", batch)

    conn.commit()

    # Synchronize in-memory/store-data products list
    if sd_products:
        demoted_set = set(demoted_ids)
        for item in sd_products:
            if not isinstance(item, dict):
                continue
            pid = str(item.get('id', '')).strip()
            b_low = str(item.get('badge') or '').lower()
            if pid in retained_set:
                item['badge'] = 'New Launch'
            elif pid in demoted_set or ('new' in b_low or 'launch' in b_low):
                item['badge'] = ''

    return len(selected_groups), len(demoted_ids)


def refresh_homepage_curations(conn, sd_products, trending_capacity=24, per_cat_bestsellers=6, tracker=None):
    """
    Refresh 'Trending' and 'Bestseller' homepage badges during every stock sync so:
      - 'Trending' rotates to the newest active video/photo-rich designs not already in 'New Launch'.
      - 'Bestseller' stays fully stocked across all 5 jewellery categories (replacing any Out of Stock items).
    """
    if not sd_products:
        return
    c = conn.cursor()

    active_items = []
    nl_groups = set()
    existing_bs_ids = set()

    for item in sd_products:
        if not isinstance(item, dict):
            continue
        b_low = str(item.get('badge') or '').strip().lower()
        is_live = (
            not item.get('disabled')
            and item.get('active') not in (0, False)
            and str(item.get('stockStatus') or 'In Stock').strip().lower() not in ('out of stock', 'disabled')
            and int(item.get('stockQty', 15) if item.get('stockQty') is not None else 15) > 0
            and str(item.get('category') or '').strip().lower() not in BYPASS_CATEGORIES
        )
        if not is_live:
            if 'trend' in b_low or 'best' in b_low or 'seller' in b_low:
                item['badge'] = ''
            continue
        active_items.append(item)
        gk = _product_design_group_key(item)
        if 'new' in b_low or 'launch' in b_low:
            nl_groups.add(gk)
        elif 'best' in b_low or 'seller' in b_low:
            existing_bs_ids.add(str(item.get('id') or '').strip())

    # 1. Refresh 'Trending' across newest active designs not in New Launch (favoring video-ready pieces)
    tr_candidates = [it for it in active_items if _product_design_group_key(it) not in nl_groups]
    tr_candidates.sort(
        key=lambda it: (
            1 if str(it.get('primaryImg') or '').strip() else 0,
            1 if str(it.get('videoUrl') or '').strip() else 0,
        ) + latest_design_sort_key(it),
        reverse=True
    )
    tr_groups = set()
    for it in tr_candidates:
        gk = _product_design_group_key(it)
        if gk and gk not in tr_groups:
            tr_groups.add(gk)
            if len(tr_groups) >= trending_capacity:
                break

    tr_ids = set()
    for it in tr_candidates:
        if _product_design_group_key(it) in tr_groups:
            tr_ids.add(str(it.get('id') or '').strip())

    # 2. Ensure 'Bestseller' has healthy in-stock representation across all 5 categories (excluding New Launch & Trending)
    bs_by_cat = {}
    for it in active_items:
        pid = str(it.get('id') or '').strip()
        gk = _product_design_group_key(it)
        if gk in nl_groups or gk in tr_groups:
            continue
        if pid in existing_bs_ids:
            cat = str(it.get('category') or '').strip().lower()
            grp_set = bs_by_cat.setdefault(cat, set())
            if len(grp_set) < per_cat_bestsellers:
                grp_set.add(gk)

    for cat in ('necklace', 'earrings', 'rings', 'wristwear', 'pendants'):
        grp_set = bs_by_cat.setdefault(cat, set())
        if len(grp_set) < per_cat_bestsellers:
            cat_pool = [
                it for it in active_items
                if str(it.get('category') or '').strip().lower() == cat
                and _product_design_group_key(it) not in nl_groups
                and _product_design_group_key(it) not in tr_groups
                and _product_design_group_key(it) not in grp_set
            ]
            cat_pool.sort(
                key=lambda it: (
                    1 if str(it.get('videoUrl') or '').strip() else 0,
                    1 if str(it.get('primaryImg') or '').strip() else 0,
                ) + latest_design_sort_key(it),
                reverse=True
            )
            for it in cat_pool:
                gk = _product_design_group_key(it)
                if gk and gk not in grp_set:
                    grp_set.add(gk)
                    if len(grp_set) >= per_cat_bestsellers:
                        break

    all_bs_groups = set()
    for gs in bs_by_cat.values():
        all_bs_groups.update(gs)

    bs_ids = set()
    for it in active_items:
        gk = _product_design_group_key(it)
        if gk in all_bs_groups and gk not in nl_groups and gk not in tr_groups:
            bs_ids.add(str(it.get('id') or '').strip())

    # Apply Trending & Bestseller updates to sd_products and SQLite
    c.execute("UPDATE products SET badge = '' WHERE LOWER(badge) LIKE '%trend%' OR LOWER(badge) LIKE '%best%' OR LOWER(badge) LIKE '%seller%'")
    tr_list = sorted(tr_ids)
    for i in range(0, len(tr_list), 400):
        batch = tr_list[i:i + 400]
        ph = ','.join('?' for _ in batch)
        c.execute(f"UPDATE products SET badge = 'Trending' WHERE id IN ({ph})", batch)
    bs_list = sorted(bs_ids)
    for i in range(0, len(bs_list), 400):
        batch = bs_list[i:i + 400]
        ph = ','.join('?' for _ in batch)
        c.execute(f"UPDATE products SET badge = 'Bestseller' WHERE id IN ({ph})", batch)
    conn.commit()

    for it in sd_products:
        if not isinstance(it, dict):
            continue
        pid = str(it.get('id') or '').strip()
        b_low = str(it.get('badge') or '').strip().lower()
        if 'new' in b_low or 'launch' in b_low:
            continue
        if pid in tr_ids:
            it['badge'] = 'Trending'
        elif pid in bs_ids:
            it['badge'] = 'Bestseller'
        elif 'trend' in b_low or 'best' in b_low or 'seller' in b_low:
            it['badge'] = ''

    if tracker:
        tracker.log(
            f"🏠 Homepage curations refreshed: {len(tr_groups)} Trending designs & {len(all_bs_groups)} Best Seller designs synced."
        )


def sync_homepage_product_videos(conn, sd_products, ssl_ctx=None, tracker=None):
    """
    Pre-caches product MP4 videos and validates secondary hover photos for all Homepage Curated pieces
    ('New Launch', 'Trending', 'Bestseller') so homepage photos and videos render instantaneously after 12:00 AM sync.
    """
    if not sd_products:
        return
    img_cache_dir = os.path.join(PROJECT_DIR, 'data', 'img_cache')
    video_cache_dir = os.path.join(PROJECT_DIR, 'data', 'video_cache')
    os.makedirs(video_cache_dir, exist_ok=True)

    try:
        existing_imgs = set(os.listdir(img_cache_dir)) if os.path.exists(img_cache_dir) else set()
    except Exception:
        existing_imgs = set()

    try:
        existing_vids = {
            fn for fn in os.listdir(video_cache_dir)
            if os.path.getsize(os.path.join(video_cache_dir, fn)) > 1000
        }
    except Exception:
        existing_vids = set()

    videos_to_pull = []
    seen_vids = set()
    cleaned_hover_ids = []
    nl_vid_groups, tr_vid_groups, bs_vid_groups = set(), set(), set()

    for p in sd_products:
        if not isinstance(p, dict):
            continue
        if p.get('disabled') or p.get('active') in (0, False):
            continue
        badge_l = str(p.get('badge') or '').strip().lower()
        if not badge_l:
            continue

        # 1. Verify secondary hoverImg exists in local cache; if upstream A.jpg 404'd, clear it cleanly
        h_raw = str(p.get('hoverImg') or '').strip()
        if h_raw and ('indian-jewellery.com' in h_raw or h_raw.startswith('/api/img/')):
            h_fn = h_raw.split('/')[-1].split('?')[0].strip()
            h_stem = re.sub(r'(_sm)?\.(jpg|jpeg|png|webp)$', '', h_fn, flags=re.I)
            if h_stem and not any(f"{h_stem}{ext}" in existing_imgs for ext in ('_sm.webp', '.webp', '.jpg', '.jpeg', '.png')):
                p['hoverImg'] = ''
                if isinstance(p.get('gallery'), list) and p.get('primaryImg'):
                    p['gallery'] = [g for g in p['gallery'] if str(g).split('/')[-1].split('?')[0] != h_fn] or [p['primaryImg']]
                cleaned_hover_ids.append((str(p.get('id') or ''), json.dumps(p.get('gallery') or [])))

        # 2. Pre-cache MP4 videos for visible top Homepage cards (Top 8 New Launch + Top 6 Trending + Top 6 Best Sellers)
        gk = _product_design_group_key(p)
        want_precache = False
        if ('new' in badge_l or 'launch' in badge_l) and len(nl_vid_groups) < 8 and gk not in nl_vid_groups:
            nl_vid_groups.add(gk)
            want_precache = True
        elif 'trend' in badge_l and len(tr_vid_groups) < 6 and gk not in tr_vid_groups:
            tr_vid_groups.add(gk)
            want_precache = True
        elif ('best' in badge_l or 'seller' in badge_l) and len(bs_vid_groups) < 6 and gk not in bs_vid_groups:
            bs_vid_groups.add(gk)
            want_precache = True

        if want_precache:
            v_url = str(p.get('videoUrl') or '').strip()
            if v_url and 'indian-jewellery.com' in v_url and v_url.lower().endswith('.mp4'):
                v_fn = v_url.split('/')[-1].split('?')[0].strip()
                if v_fn and v_fn not in existing_vids and v_fn not in seen_vids:
                    seen_vids.add(v_fn)
                    videos_to_pull.append((v_fn, v_url))

    if cleaned_hover_ids and conn is not None:
        try:
            cur = conn.cursor()
            for pid_c, gal_json in cleaned_hover_ids:
                if pid_c:
                    cur.execute("UPDATE products SET hoverImg = '', gallery = ? WHERE id = ?", (gal_json, pid_c))
            conn.commit()
        except Exception:
            pass

    if not videos_to_pull:
        if tracker:
            tracker.log("🎬 All homepage arrival & showcase videos are cached and ready.")
        return

    if tracker:
        tracker.log(f"🎬 Pre-caching {len(videos_to_pull)} homepage product videos for instant playback...")

    req_headers = {
        'User-Agent': HEADERS['User-Agent'],
        'Referer': 'https://czmakers.com/',
        'Accept': 'video/mp4,video/*;q=0.9,*/*;q=0.8',
    }
    sess = None
    proxy_sess = None
    try:
        import requests
        from requests.adapters import HTTPAdapter
        # Direct CDN session first (trust_env=False avoids slow local tunnel for static CDN MP4s)
        sess = requests.Session()
        sess.trust_env = False
        adapter = HTTPAdapter(pool_connections=8, pool_maxsize=12, max_retries=0)
        sess.mount('https://', adapter)
        sess.mount('http://', adapter)
        sess.verify = False
        proxies = get_czm_proxies()
        if proxies:
            proxy_sess = requests.Session()
            p_adapter = HTTPAdapter(pool_connections=4, pool_maxsize=8, max_retries=0)
            proxy_sess.mount('https://', p_adapter)
            proxy_sess.mount('http://', p_adapter)
            proxy_sess.verify = False
            proxy_sess.proxies.update(proxies)
    except Exception:
        sess = None
        proxy_sess = None

    opener = get_czm_opener(ssl_ctx) if sess is None else None

    def _pull_video(task):
        v_fn, v_url = task
        if check_stop_requested():
            return False
        out_path = os.path.join(video_cache_dir, v_fn)
        tmp_path = f"{out_path}.tmp.{os.getpid()}_{threading.get_ident()}"
        for active_s in ([s for s in (sess, proxy_sess) if s is not None]):
            try:
                with active_s.get(v_url, headers=req_headers, stream=True, timeout=(4, 12)) as r:
                    if r.status_code == 200:
                        written = 0
                        with open(tmp_path, 'wb') as vf:
                            for chunk in r.iter_content(chunk_size=65536):
                                if chunk:
                                    vf.write(chunk)
                                    written += len(chunk)
                        if written > 1000:
                            os.replace(tmp_path, out_path)
                            return True
            except Exception:
                pass
            finally:
                if os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except Exception:
                        pass
        if sess is None and opener is not None:
            try:
                req = urllib.request.Request(v_url, headers=req_headers)
                with opener.open(req, timeout=20) as resp:
                    if resp.status == 200:
                        b = resp.read()
                        if len(b) > 1000:
                            with open(tmp_path, 'wb') as vf:
                                vf.write(b)
                            os.replace(tmp_path, out_path)
                            return True
            except Exception:
                pass
            finally:
                if os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except Exception:
                        pass
        return False

    pulled_vids = 0
    with ThreadPoolExecutor(max_workers=6) as vpool:
        vfuts = [vpool.submit(_pull_video, t) for t in videos_to_pull]
        for vf in as_completed(vfuts):
            try:
                if vf.result():
                    pulled_vids += 1
            except Exception:
                pass

    if tracker:
        tracker.log(f"🎬 Homepage video pre-cache complete: {pulled_vids}/{len(videos_to_pull)} new MP4 videos cached on disk.")


# ─── Authoritative CZMakers Stone/Plating Facet Sync & Variant Clubbing Engine ──
CZM_STONE_FACET_MAP = {
    'Pink':        ('Rose Pink',       '#ec4899'),
    'Ruby':        ('Ruby Crimson',    '#be123c'),
    'Red':         ('Crimson Red',     '#dc2626'),
    'Blue':        ('Royal Sapphire',  '#1d4ed8'),
    'Aqua':        ('Aqua Blue',       '#0284c7'),
    'Mint':        ('Mint Green',      '#14b8a6'),
    'Emerald':     ('Emerald Green',   '#047857'),
    'Green':       ('Green',           '#16a34a'),
    'Purple':      ('Amethyst Purple', '#7e22ce'),
    'Yellow':      ('Citrine Yellow',  '#eab308'),
    'Champagne':   ('Champagne Gold',  '#d4af37'),
    'Full White':  ('Diamond Clear',   '#e5e7eb'),
    'Multi Color': ('Multi Color',     '#db2777'),
    'Black':       ('Onyx Black',      '#1f2937'),
    'Rare Colors': ('Coral Peach',     '#f97316'),
}

CZM_PLATING_FACET_MAP = {
    'Golden':           'gold',
    'Full Silver':      'silver',
    'Two Tone':         'two-tone',
    'Rose Gold':        'rosegold',
    'Oxidised':         'oxidised',
    'Antique (Mehndi)': 'antique',
}

PLATING_DISPLAY_META = {
    'gold':     ('Gold',      '#f5d77f'),
    'silver':   ('Silver',    '#cbd5e1'),
    'rosegold': ('Rose Gold', '#f3cfc6'),
    'two-tone': ('Two Tone',  '#e2d6b5'),
    'antique':  ('Antique',   '#c2a878'),
    'oxidised': ('Oxidised',  '#64748b'),
}

HSV_GEMSTONE_PALETTE = [
    ('Ruby Crimson',    '#be123c', (340, 11)),
    ('Crimson Red',     '#dc2626', (11, 20)),
    ('Coral Peach',     '#f97316', (20, 35)),
    ('Champagne Gold',  '#d4af37', (35, 53)),
    ('Citrine Yellow',  '#eab308', (53, 76)),
    ('Emerald Green',   '#047857', (76, 155)),
    ('Mint Green',      '#14b8a6', (155, 185)),
    ('Aqua Blue',       '#0284c7', (185, 214)),
    ('Royal Sapphire',  '#1d4ed8', (214, 256)),
    ('Amethyst Purple', '#7e22ce', (256, 300)),
    ('Rose Pink',       '#ec4899', (300, 340)),
]

CANONICAL_COLOR_HEX = {n: hx for n, hx, _ in HSV_GEMSTONE_PALETTE}
CANONICAL_COLOR_HEX.update({
    'Diamond Clear': '#e5e7eb',
    'Onyx Black':    '#1f2937',
    'Green':         '#16a34a',
    'Multi Color':   '#db2777',
    'Mint Aqua':     '#14b8a6',
    'Turquoise Blue':'#0284c7',
    'Antique Pearl': '#e7e5e4',
})


def sync_czm_stone_and_plating_facets(ssl_ctx, tracker=None):
    """
    Incrementally syncs CZMakers' `/filter?stone=...` and `/filter?platingColor=...` facets
    into `data/czm-stone-colors.json` so newly added products receive authoritative stone & finish tags.
    """
    color_path = os.path.join(PROJECT_DIR, 'data', 'czm-stone-colors.json')
    cmap = {}
    if os.path.exists(color_path):
        try:
            with open(color_path, 'r', encoding='utf-8') as f:
                cmap = json.load(f)
        except Exception:
            cmap = {}

    by_pid = cmap.setdefault('by_pid', {})
    by_model = cmap.setdefault('by_model', {})
    plat_by_pid = cmap.setdefault('plating_by_pid', {})
    plat_by_model = cmap.setdefault('plating_by_model', {})

    opener = get_czm_opener(ssl_ctx)

    def _fetch_facet_incremental(param_name, param_val, existing_dict):
        if check_stop_requested():
            return param_name, param_val, []
        q_val = urllib.parse.quote(param_val)
        pairs = []
        for p in (1, 2, 4):
            url = f"{BASE_URL}/filter?page={p}&{param_name}={q_val}"
            hdrs = dict(HEADERS)
            hdrs['Accept'] = 'application/json, text/javascript, */*; q=0.01'
            hdrs['X-Requested-With'] = 'XMLHttpRequest'
            hdrs['Referer'] = f"{BASE_URL}/category/collar-bone-necklace"
            req = urllib.request.Request(url, headers=hdrs)
            try:
                with opener.open(req, timeout=22) as resp:
                    txt = resp.read().decode('utf-8', errors='ignore')
                    if 'wsidchk' in txt or 'One moment, please' in txt:
                        solve_czm_antibot_challenge(txt, opener, HEADERS)
                        with opener.open(req, timeout=22) as r2:
                            txt = r2.read().decode('utf-8', errors='ignore')
                    data = json.loads(txt)
                    res = data.get('result') or {}
                    prods = res.get('products') or []
                    tot = int(res.get('totalResult') or 0)
            except Exception:
                break
            if not prods:
                break
            for x in prods:
                pid = str(x.get('productId') or '').strip()
                mdl = str(x.get('productModel') or '').strip()
                if pid or mdl:
                    pairs.append((pid, mdl))
            tail_pids = [str(x.get('productId') or '').strip() for x in prods[-10:] if x.get('productId')]
            if tail_pids and all(param_val in existing_dict.get(tp, []) for tp in tail_pids):
                break
            if (p * 2 - 1) * 80 >= tot:
                break
        return param_name, param_val, pairs

    tasks = [('stone', sc, by_pid) for sc in CZM_STONE_FACET_MAP.keys()] + [
        ('platingColor', pl, plat_by_pid) for pl in CZM_PLATING_FACET_MAP.keys()
    ]

    new_stone_tags = 0
    new_plat_tags = 0
    try:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(_fetch_facet_incremental, pn, pv, ed) for pn, pv, ed in tasks]
            for fut in as_completed(futs):
                try:
                    pn, pv, pairs = fut.result()
                except Exception:
                    continue
                if pn == 'stone':
                    for pid, mdl in pairs:
                        if pid:
                            lst = by_pid.setdefault(pid, [])
                            if pv not in lst:
                                lst.append(pv)
                                new_stone_tags += 1
                        if mdl:
                            mlst = by_model.setdefault(mdl, [])
                            if pv not in mlst:
                                mlst.append(pv)
                else:
                    for pid, mdl in pairs:
                        if pid:
                            lst = plat_by_pid.setdefault(pid, [])
                            if pv not in lst:
                                lst.append(pv)
                                new_plat_tags += 1
                        if mdl:
                            mlst = plat_by_model.setdefault(mdl, [])
                            if pv not in mlst:
                                mlst.append(pv)

        cmap['updatedAt'] = int(time.time())
        os.makedirs(os.path.dirname(color_path), exist_ok=True)
        tmp_path = f"{color_path}.tmp.{os.getpid()}"
        with open(tmp_path, 'w', encoding='utf-8') as f:
            json.dump(cmap, f, indent=2)
        os.replace(tmp_path, color_path)
        build_product_record._czm_color_cache = cmap
        if tracker:
            tracker.log(
                f"🎨 Synced CZMakers stone & plating facets ({new_stone_tags} new stone tags, {new_plat_tags} new plating tags)."
            )
    except Exception as e:
        if tracker:
            tracker.log(f"⚠ Stone/plating facet sync notice: {e}")


def _parse_design_code_and_serial(item):
    """Extract (design_code, serial_num, img_stem) from a product's primaryImg filename."""
    img = str(item.get('primaryImg') or '').split('/')[-1].split('?')[0].strip()
    stem = re.sub(r'(_sm)?\.(jpg|jpeg|png|webp)$', '', img, flags=re.I).strip()
    clean_base = re.sub(r'-\d+(?:\.\d+)?$', '', stem)
    m = re.match(r'^([0-9]+[A-Za-z]{2}[0-9]{2}[A-Za-z]{2,3})([0-9]+)$', clean_base)
    if m:
        return m.group(1).upper(), int(m.group(2)), stem
    return clean_base.upper(), 0, stem


def _profile_cached_gemstone_image(img_stem, img_cache_dir):
    """Score gemstone hue bins on cached product image, discounting skin tones and neutral frames."""
    scores = {n: 0.0 for n, _, _ in HSV_GEMSTONE_PALETTE}
    clear_sc = 0.0
    black_sc = 0.0
    if not img_stem:
        return scores, clear_sc, black_sc
    img_path = None
    for ext in ('_sm.webp', '.webp', '.jpg', '.jpeg', '.png'):
        cand = os.path.join(img_cache_dir, f"{img_stem}{ext}")
        if os.path.exists(cand):
            img_path = cand
            break
    if not img_path:
        return scores, clear_sc, black_sc
    try:
        from PIL import Image
        with Image.open(img_path) as raw_im:
            im = raw_im.convert('RGB').resize((112, 144))
        w, h = im.size
        im = im.crop((int(w * 0.14), int(h * 0.12), int(w * 0.86), int(h * 0.86)))
        for r, g, b in im.getdata():
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            hv, sv, vv = colorsys.rgb_to_hsv(rf, gf, bf)
            deg = (hv * 360.0) % 360.0
            if vv > 0.72 and sv < 0.16:
                clear_sc += 1.0
                continue
            if 0.05 <= vv <= 0.22 and sv < 0.24:
                black_sc += 1.0
                continue
            if vv < 0.07 or vv > 0.97:
                continue
            if sv < 0.25 or (vv < 0.18 and sv < 0.34):
                continue
            if 10.0 <= deg <= 46.0 and sv < 0.66 and r > g > b:
                continue
            w_px = sv * (0.55 + 0.45 * min(vv * 1.6, 1.0))
            for cname, _, (hs, he) in HSV_GEMSTONE_PALETTE:
                if (deg >= hs or deg < he) if hs > he else (hs <= deg < he):
                    scores[cname] += w_px
                    break
    except Exception:
        pass
    return scores, clear_sc, black_sc


def reconcile_variant_groups_and_colors(conn, sd_products, tracker=None):
    """
    Ensures every product in SQLite `products` and `sd_products` has:
    - Authoritative stoneColor & plating from `data/czm-stone-colors.json` where available
    - Accurate `designGroup` clustering (joining existing sibling groups or forming serial-contiguous clusters)
    - Distinct, accurate `variantColor` & `variantHex` across every multi-variant design group
      (combining CZMakers stone facets, cluster-minimum HSV gemstone image analysis, and plating differentiation).
    """
    if not sd_products:
        return 0

    c = conn.cursor()
    existing_cols = {r[1] for r in c.execute("PRAGMA table_info(products)").fetchall()}
    for col_name, col_type in (
        ('designGroup', 'TEXT'),
        ('baseName', 'TEXT'),
        ('variantColor', 'TEXT'),
        ('variantHex', 'TEXT'),
        ('variantCount', 'INTEGER'),
        ('isPrimaryVariant', 'INTEGER'),
    ):
        if col_name not in existing_cols:
            c.execute(f"ALTER TABLE products ADD COLUMN {col_name} {col_type}")

    color_path = os.path.join(PROJECT_DIR, 'data', 'czm-stone-colors.json')
    cmap = {}
    if os.path.exists(color_path):
        try:
            with open(color_path, 'r', encoding='utf-8') as f:
                cmap = json.load(f)
        except Exception:
            cmap = {}

    by_pid = cmap.get('by_pid', {})
    by_model = cmap.get('by_model', {})
    plat_by_pid = cmap.get('plating_by_pid', {})
    plat_by_model = cmap.get('plating_by_model', {})
    img_cache_dir = os.path.join(PROJECT_DIR, 'data', 'img_cache')

    def _lookup_auth_tags(item):
        raw_id = str(item.get('id') or '').strip()
        pid = raw_id[4:] if raw_id.startswith('czm_') else raw_id
        sku = str(item.get('sku') or '').strip()
        mdl = sku[4:] if sku.upper().startswith('SRV-') else sku
        md = item.get('more_details')
        if isinstance(md, dict):
            if not pid and md.get('czmId'):
                pid = str(md['czmId']).strip()
            if not mdl and md.get('modelNo'):
                mdl = str(md['modelNo']).strip()

        st_list = by_pid.get(pid) or by_model.get(mdl) or []
        if isinstance(st_list, str):
            st_list = [st_list]
        chosen_st = None
        if st_list:
            chosen_st = next((s for s in st_list if s != 'Full White' and s in CZM_STONE_FACET_MAP), None)
            if not chosen_st and st_list[0] in CZM_STONE_FACET_MAP:
                chosen_st = st_list[0]

        pl_list = plat_by_pid.get(pid) or plat_by_model.get(mdl) or []
        if isinstance(pl_list, str):
            pl_list = [pl_list]
        chosen_pl = pl_list[0] if (pl_list and pl_list[0] in CZM_PLATING_FACET_MAP) else None
        return (
            CZM_STONE_FACET_MAP[chosen_st] if chosen_st else None,
            CZM_PLATING_FACET_MAP[chosen_pl] if chosen_pl else None,
        )

    dirty_groups = set()
    dirty_item_ids = set()
    max_seq = 5000

    # 1. Index existing designGroups and apply newly discovered authoritative CZM tags
    existing_groups_meta = {}
    for item in sd_products:
        if not isinstance(item, dict):
            continue
        dg = str(item.get('designGroup') or '').strip()
        if dg:
            m_seq = re.search(r'_(\d+)$', dg)
            if m_seq:
                max_seq = max(max_seq, int(m_seq.group(1)))
            dc, ser, _ = _parse_design_code_and_serial(item)
            cat_k = str(item.get('category') or '').strip().lower()
            sub_k = str(item.get('subCategory') or '').strip().lower()
            price_v = float(item.get('priceINR') or 0.0)
            gmeta = existing_groups_meta.get(dg)
            if not gmeta:
                existing_groups_meta[dg] = {
                    'cat': cat_k, 'sub': sub_k, 'dc': dc,
                    'min_ser': ser if ser > 0 else 999999999,
                    'max_ser': ser,
                    'price': price_v,
                    'count': 1,
                }
            else:
                if ser > 0:
                    gmeta['min_ser'] = min(gmeta['min_ser'], ser)
                    gmeta['max_ser'] = max(gmeta['max_ser'], ser)
                gmeta['count'] += 1

        auth_st, auth_pl = _lookup_auth_tags(item)
        if auth_pl and item.get('plating') != auth_pl:
            item['plating'] = auth_pl
            if isinstance(item.get('more_details'), dict):
                item['more_details']['plating'] = auth_pl
            dirty_item_ids.add(item.get('id'))
            if dg:
                dirty_groups.add(dg)
        if auth_st:
            st_name, st_hex = auth_st
            if item.get('stoneColor') != st_name:
                item['stoneColor'] = st_name
                if isinstance(item.get('more_details'), dict):
                    item['more_details']['stoneColor'] = st_name
                dirty_item_ids.add(item.get('id'))
                if dg:
                    dirty_groups.add(dg)

    # 2. Assign designGroup to any un-grouped items (attaching to existing sibling group or forming new clusters)
    by_dc_key = defaultdict(list)
    for idx_g, gmeta in existing_groups_meta.items():
        by_dc_key[(gmeta['cat'], gmeta['sub'], gmeta['dc'])].append((idx_g, gmeta))

    still_ungrouped = defaultdict(list)
    for item in sd_products:
        if not isinstance(item, dict) or str(item.get('designGroup') or '').strip():
            continue
        dc, ser, _ = _parse_design_code_and_serial(item)
        cat_k = str(item.get('category') or 'jewellery').strip().lower()
        sub_k = str(item.get('subCategory') or '').strip().lower()
        price_v = float(item.get('priceINR') or 0.0)

        attached_dg = None
        if ser > 0:
            for cand_dg, gmeta in by_dc_key.get((cat_k, sub_k, dc), []):
                if gmeta['count'] >= 10 or gmeta['max_ser'] <= 0:
                    continue
                if (gmeta['min_ser'] - 5) <= ser <= (gmeta['max_ser'] + 5):
                    ref_p = gmeta['price']
                    if ref_p <= 0 or price_v <= 0 or abs(price_v - ref_p) / max(ref_p, price_v) <= 0.15:
                        attached_dg = cand_dg
                        gmeta['min_ser'] = min(gmeta['min_ser'], ser)
                        gmeta['max_ser'] = max(gmeta['max_ser'], ser)
                        gmeta['count'] += 1
                        break

        if attached_dg:
            item['designGroup'] = attached_dg
            dirty_groups.add(attached_dg)
            dirty_item_ids.add(item.get('id'))
        else:
            still_ungrouped[(cat_k, sub_k, dc)].append((ser, price_v, item))

    for (cat_k, sub_k, dc), entries in still_ungrouped.items():
        entries.sort(key=lambda x: (x[0], str(x[2].get('id') or '')))
        clusters = []
        cur = [entries[0][2]]
        prev_ser = entries[0][0]
        prev_price = entries[0][1]
        for ser, prc, it in entries[1:]:
            price_ok = (prev_price <= 0 or prc <= 0 or abs(prc - prev_price) / max(prev_price, prc) <= 0.15)
            if prev_ser > 0 and ser > 0 and (ser - prev_ser) <= 5 and len(cur) < 10 and price_ok:
                cur.append(it)
            else:
                clusters.append(cur)
                cur = [it]
            prev_ser = ser
            if prc > 0:
                prev_price = prc
        clusters.append(cur)

        for cl in clusters:
            max_seq += 1
            new_dg = f"{cat_k}_{dc}_{max_seq}"
            for it in cl:
                it['designGroup'] = new_dg
                dirty_item_ids.add(it.get('id'))
            dirty_groups.add(new_dg)

    # 3. Also flag any existing multi-variant group that has >=2 indistinguishable white or duplicate swatches
    groups_map = defaultdict(list)
    for item in sd_products:
        if isinstance(item, dict) and item.get('designGroup'):
            groups_map[str(item['designGroup'])].append(item)

    for dg, members in groups_map.items():
        if dg in dirty_groups or len(members) <= 1:
            continue
        active_m = [m for m in members if not m.get('disabled') and m.get('active') not in (0, False)]
        check_m = active_m if len(active_m) > 1 else members
        seen_pairs = set()
        white_plain = 0
        has_dup = False
        for m in check_m:
            vc = str(m.get('variantColor') or '').strip()
            vh = str(m.get('variantHex') or '').strip().lower()
            if not vc or not vh:
                has_dup = True
                break
            if vh in ('#e5e7eb', '#f3f4f6'):
                white_plain += 1
            pair = (vc.lower(), vh)
            if pair in seen_pairs:
                has_dup = True
                break
            seen_pairs.add(pair)
        if has_dup or white_plain >= 2:
            dirty_groups.add(dg)

    # 4. Reconcile colors, baseName, variantHex, variantCount, and isPrimaryVariant for all dirty groups
    for dg in dirty_groups:
        c_items = groups_map.get(dg, [])
        if not c_items:
            continue
        c_items.sort(key=latest_design_sort_key, reverse=True)

        existing_bn = next((str(x.get('baseName') or '').strip() for x in c_items if x.get('baseName')), '')
        base_name = existing_bn or str(c_items[0].get('name') or 'Sorèva Jewellery Piece').split(' — ')[0].strip()
        is_multi = len(c_items) > 1

        if not is_multi:
            it = c_items[0]
            auth_st, _ = _lookup_auth_tags(it)
            if auth_st:
                v_col, v_hex = auth_st
            else:
                cur_sc = str(it.get('stoneColor') or it.get('variantColor') or '').split('(')[0].strip()
                if cur_sc and cur_sc not in ('Diamond Clear', 'Full White'):
                    v_col = cur_sc
                    v_hex = CANONICAL_COLOR_HEX.get(v_col, str(it.get('variantHex') or '#e5e7eb'))
                else:
                    _, _, stem = _parse_design_code_and_serial(it)
                    sc_map, _, _ = _profile_cached_gemstone_image(stem, img_cache_dir)
                    non_skin = [(k, v) for k, v in sc_map.items() if k not in ('Coral Peach', 'Champagne Gold')]
                    best_k, best_v = max(non_skin, key=lambda x: x[1]) if non_skin else ('Diamond Clear', 0.0)
                    if best_v > 165.0:
                        v_col, v_hex = best_k, CANONICAL_COLOR_HEX[best_k]
                    else:
                        v_col, v_hex = 'Diamond Clear', '#e5e7eb'

            it['baseName'] = base_name
            it['name'] = base_name
            it['stoneColor'] = v_col
            it['variantColor'] = v_col
            it['variantHex'] = v_hex
            it['variantCount'] = 1
            it['isPrimaryVariant'] = True
            if isinstance(it.get('more_details'), dict):
                it['more_details']['stoneColor'] = v_col
            dirty_item_ids.add(it.get('id'))
            continue

        # Multi-variant cluster resolution
        assigned_base = [None] * len(c_items)
        used_colors = set()
        need_hsv = False

        for idx, it in enumerate(c_items):
            auth_st, _ = _lookup_auth_tags(it)
            if auth_st:
                assigned_base[idx] = auth_st
                used_colors.add(auth_st[0])
            else:
                prev_vc = str(it.get('variantColor') or '').split('(')[0].split('—')[0].strip()
                if prev_vc and prev_vc not in ('Diamond Clear', 'Full White') and it.get('variantHex') not in (None, '', '#e5e7eb', '#f3f4f6'):
                    assigned_base[idx] = (prev_vc, CANONICAL_COLOR_HEX.get(prev_vc, str(it.get('variantHex'))))
                    used_colors.add(prev_vc)
                else:
                    need_hsv = True

        profiles = []
        for it in c_items:
            _, _, stem = _parse_design_code_and_serial(it)
            profiles.append(_profile_cached_gemstone_image(stem, img_cache_dir))

        min_sc = {n: min(pr[0][n] for pr in profiles) for n, _, _ in HSV_GEMSTONE_PALETTE}
        min_cl = min(pr[1] for pr in profiles)
        min_bk = min(pr[2] for pr in profiles)

        if need_hsv:
            cands = []
            for idx, (sc_map, cl_sc, bk_sc) in enumerate(profiles):
                if assigned_base[idx] is not None:
                    continue
                chroma_delta_sum = 0.0
                for cname, _, _ in HSV_GEMSTONE_PALETTE:
                    d = sc_map[cname] - min_sc[cname]
                    wt = 0.45 if cname in ('Coral Peach', 'Champagne Gold') else 1.0
                    # Ignore small noise on hues with high background baseline (e.g. navy velvet stand)
                    if min_sc[cname] > 45.0 and d < 22.0:
                        continue
                    chroma_delta_sum += max(0.0, d * wt)
                    cands.append((d * wt, idx, cname))
                cl_d = (cl_sc - min_cl) * 0.4
                bk_d = (bk_sc - min_bk) * 0.12
                if chroma_delta_sum < 16.0:
                    cands.append((22.0 + cl_d, idx, 'Diamond Clear'))
                    if bk_d > 35.0:
                        cands.append((20.0 + bk_d, idx, 'Onyx Black'))
                elif bk_d > 90.0 and chroma_delta_sum < 45.0:
                    cands.append((35.0 + bk_d * 0.2, idx, 'Onyx Black'))

            cands.sort(reverse=True, key=lambda x: x[0])
            for score_val, idx, cname in cands:
                if assigned_base[idx] is not None or cname in used_colors:
                    continue
                if score_val >= 4.5:
                    assigned_base[idx] = (cname, CANONICAL_COLOR_HEX[cname])
                    used_colors.add(cname)

            fb_order = [
                'Diamond Clear', 'Champagne Gold', 'Rose Pink', 'Ruby Crimson',
                'Emerald Green', 'Royal Sapphire', 'Aqua Blue', 'Amethyst Purple',
                'Mint Green', 'Coral Peach', 'Citrine Yellow', 'Onyx Black',
            ]
            for idx in range(len(c_items)):
                if assigned_base[idx] is None:
                    for fb in fb_order:
                        if fb not in used_colors:
                            assigned_base[idx] = (fb, CANONICAL_COLOR_HEX[fb])
                            used_colors.add(fb)
                            break
                    if assigned_base[idx] is None:
                        assigned_base[idx] = ('Diamond Clear', '#e5e7eb')

        # Disambiguate siblings that share the same stone color (via plating first, then secondary HSV hue)
        by_base_color = defaultdict(list)
        for idx, (sc_name, _) in enumerate(assigned_base):
            by_base_color[sc_name].append(idx)

        final_vc = [None] * len(c_items)
        for idx, (sc_name, sc_hex) in enumerate(assigned_base):
            final_vc[idx] = (sc_name, sc_name, sc_hex)

        for sc_name, idxs in by_base_color.items():
            if len(idxs) <= 1:
                continue
            plat_counts = defaultdict(list)
            for i in idxs:
                pl_norm = normalize_czm_plating(c_items[i].get('plating') or 'gold')
                plat_counts[pl_norm].append(i)

            for pl_norm, pl_idxs in plat_counts.items():
                pl_label, pl_hex = PLATING_DISPLAY_META.get(pl_norm, ('Gold', '#f5d77f'))
                if len(plat_counts) > 1 or sc_name == 'Diamond Clear':
                    v_label = f"{sc_name} ({pl_label})"
                    v_hx = pl_hex if sc_name == 'Diamond Clear' else CANONICAL_COLOR_HEX.get(sc_name, '#d4af37')
                    for i in pl_idxs:
                        final_vc[i] = (sc_name, v_label, v_hx)

            # If >=2 items STILL collide on exact (variantColor, variantHex), differentiate by secondary HSV hue
            sub_coll = defaultdict(list)
            for i in idxs:
                sub_coll[(final_vc[i][1], final_vc[i][2])].append(i)
            for (_, _), c_idxs in sub_coll.items():
                if len(c_idxs) <= 1:
                    continue
                taken_accents = {final_vc[j][2] for j in range(len(c_items)) if j not in c_idxs}
                for rank_k, i in enumerate(c_idxs):
                    sc_map = profiles[i][0]
                    ranked_hues = sorted(
                        [(cname, sc_map[cname] - min_sc[cname]) for cname, _, _ in HSV_GEMSTONE_PALETTE],
                        key=lambda x: x[1],
                        reverse=True,
                    )
                    chosen_acc = None
                    for h_name, _ in ranked_hues:
                        hx = CANONICAL_COLOR_HEX[h_name]
                        if hx not in taken_accents:
                            chosen_acc = (h_name, hx)
                            break
                    if not chosen_acc:
                        for fb_pl, (_, fb_hx) in PLATING_DISPLAY_META.items():
                            if fb_hx not in taken_accents:
                                chosen_acc = (PLATING_DISPLAY_META[fb_pl][0], fb_hx)
                                break
                    if chosen_acc:
                        acc_name, acc_hex = chosen_acc
                        taken_accents.add(acc_hex)
                        if sc_name == 'Multi Color':
                            final_vc[i] = (sc_name, f"Multi Color ({acc_name})", acc_hex)
                        elif rank_k > 0 or sc_name == 'Diamond Clear':
                            final_vc[i] = (acc_name if sc_name == 'Diamond Clear' else sc_name, acc_name if sc_name == 'Diamond Clear' else f"{sc_name} ({acc_name})", acc_hex)

        for idx, it in enumerate(c_items):
            st_col, var_col, var_hex = final_vc[idx]
            it['baseName'] = base_name
            it['stoneColor'] = st_col
            it['variantColor'] = var_col
            it['variantHex'] = var_hex
            it['variantCount'] = len(c_items)
            it['isPrimaryVariant'] = (idx == 0)
            it['name'] = f"{base_name} — {var_col}"
            if isinstance(it.get('more_details'), dict):
                it['more_details']['stoneColor'] = st_col
            plat_str = PLATING_DISPLAY_META.get(normalize_czm_plating(it.get('plating') or 'gold'), ('24K Gold', '#f5d77f'))[0]
            sku_ref = str(it.get('sku') or it.get('id') or '')
            it['description'] = (
                f"Handcrafted {it['name']} featuring {var_col} AAA+ Austrian cubic zirconia stones "
                f"set in hypoallergenic {plat_str} plating with anti-tarnish protective sealing. "
                f"Authenticity Reference: {sku_ref}."
            )
            dirty_item_ids.add(it.get('id'))

    # 5. Persist all reconciled variant metadata to SQLite `products` and `inventory`
    updated_rows = 0
    for item in sd_products:
        if not isinstance(item, dict) or item.get('id') not in dirty_item_ids:
            continue
        md_val = item.get('more_details')
        md_json = json.dumps(md_val) if isinstance(md_val, dict) else (md_val or '{}')
        c.execute("""
            UPDATE products
               SET name = ?,
                   description = ?,
                   plating = ?,
                   stoneColor = ?,
                   designGroup = ?,
                   baseName = ?,
                   variantColor = ?,
                   variantHex = ?,
                   variantCount = ?,
                   isPrimaryVariant = ?,
                   more_details = ?
             WHERE id = ?
        """, (
            item.get('name', ''),
            item.get('description', ''),
            item.get('plating', 'gold'),
            item.get('stoneColor', 'Diamond Clear'),
            item.get('designGroup', ''),
            item.get('baseName', ''),
            item.get('variantColor', 'Diamond Clear'),
            item.get('variantHex', '#e5e7eb'),
            int(item.get('variantCount') or 1),
            1 if item.get('isPrimaryVariant') else 0,
            md_json,
            item['id'],
        ))
        c.execute("UPDATE inventory SET productName = ? WHERE id = ?", (item.get('name', ''), item['id']))
        updated_rows += 1

    conn.commit()
    if tracker and updated_rows:
        tracker.log(
            f"🎨 Variant color & design-group reconciliation complete: {len(dirty_groups)} design groups, {updated_rows} pieces updated."
        )
    return updated_rows



# ─── Main Co-Worker Agent Execution ──────────────────────────────────
def run_czm_coworker_agent(mode="full_discovery", max_pages=0, remove_missing=False, verify_unseen=False, wipe_products=False, mark_unmatched_oos=True, category="all"):
    """
    Main entry point for the CZMakers Co-Worker Agent.
    - Matches existing stock by ID and SKU, updating prices and marking In Stock while preserving inventory.
    - If mode is 'complete_refresh' or wipe_products is True, deletes all products & inventory and performs a fresh reload.
    - If category is provided, refreshes only the specified category without touching others.
    - Categorizes, sub-categorizes, and applies pricing markup across CZMakers categories.
    - Marks items whose data is not matching as per CZMakers website as Out of Stock (inventory preserved, never deleted).
    """
    email, _ = get_stored_credentials()
    tracker = AgentStatusTracker(mode=mode, user_email=email)
    tracker.log("🤖 CZMakers Stock & Price Refresh Co-Worker Agent initializing...")
    tracker.log("🔒 CRITICAL SAFEGUARD: Customer records and orders are strictly isolated & preserved.")

    target_cat = str(category or 'all').strip().lower()
    cat_aliases = {
        'bracelets': 'wristwear', 'bracelet': 'wristwear', 'bangles': 'wristwear', 'bangle': 'wristwear',
        'wristwear': 'wristwear', 'necklaces': 'necklace', 'necklace': 'necklace', 'earrings': 'earrings',
        'earring': 'earrings', 'rings': 'rings', 'ring': 'rings', 'finger-rings': 'rings',
        'pendants': 'pendants', 'pendant': 'pendants',
    }
    canonical_cat = cat_aliases.get(target_cat, target_cat)
    if target_cat in BYPASS_CATEGORIES or canonical_cat in BYPASS_CATEGORIES:
        tracker.log(f"🚫 Category '{category}' is BYPASSED (removed from Sorèva store & inventory). No sync performed.")
        tracker.finish(status="completed", message=f"Category '{category}' is removed and bypassed from Sorèva store & inventory.")
        return

    ssl_ctx = ssl.create_default_context()
    auth_ok, logged_in_email = setup_auth_headers(ssl_ctx, tracker=tracker)
    if auth_ok:
        tracker.log(f"🔑 Successfully authenticated as: {logged_in_email} on czmakers.com")
        tracker.stats["authenticatedUser"] = logged_in_email
        sync_czm_stone_and_plating_facets(ssl_ctx=ssl_ctx, tracker=tracker)
    else:
        tracker.finish(
            status="failed",
            message=f"❌ Authentication Failed: Could not log in to czmakers.com as {email}. Existing store catalog and orders are 100% preserved."
        )
        return

    # Pricing setup
    profit_markup, profit_flat = get_profit_config()
    _active_ps = get_pricing_settings()
    if str(_active_ps.get('pricingMode', 'flat')).lower() == 'tiered':
        tracker.log("📊 Pricing Formula: 6-Tier Expense-Backed Pricing (Category Box + ₹200 Ship + Ads/Tech Share + 2.5% Razorpay)")
    else:
        tracker.log(f"📊 Pricing Formula: Wholesale INR × {profit_markup} Markup + ₹{profit_flat} Flat")

    # Connect DB
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()

    # Pre-run safety check
    init_ord_count, init_cust_count = verify_customer_order_isolation(conn)
    tracker.stats["preservedOrders"] = init_ord_count
    tracker.stats["preservedCustomers"] = init_cust_count
    tracker.log(f"🔒 Checkpoint verified: {init_ord_count} Orders and {init_cust_count} Customers locked & protected.")

    # ── Hard purge & safeguard: Silver & Accessories removed from store & inventory ──
    c.execute("DELETE FROM products WHERE LOWER(category) IN ('silver', 'accessories')")
    c.execute("DELETE FROM inventory WHERE LOWER(category) IN ('silver', 'accessories')")
    conn.commit()

    # Backup files
    ts = int(time.time())
    if os.path.exists(STORE_DATA_PATH):
        try:
            with open(STORE_DATA_PATH, 'r', encoding='utf-8') as f:
                sd_backup = json.load(f)
            backup_file = STORE_DATA_PATH.replace('.json', f'.backup.{ts}.json')
            with open(backup_file, 'w', encoding='utf-8') as f:
                json.dump(sd_backup, f)
            tracker.log(f"💾 Backed up store-data.json → {os.path.basename(backup_file)}")
        except Exception as e:
            tracker.log(f"⚠ Backup notice: {e}")

    # Ensure persistent manuallyDisabled column exists and backfill existing admin-disabled items
    try:
        prod_cols = [r[1] for r in c.execute("PRAGMA table_info(products)").fetchall()]
        if "manuallyDisabled" not in prod_cols:
            c.execute("ALTER TABLE products ADD COLUMN manuallyDisabled INTEGER DEFAULT 0")
            c.execute("""
                UPDATE products
                SET manuallyDisabled = 1
                WHERE (disabled = 1 OR active = 0)
                  AND id IN (SELECT id FROM inventory WHERE LOWER(COALESCE(status, '')) = 'disabled')
            """)
            conn.commit()
    except Exception as e:
        tracker.log(f"⚠ manuallyDisabled schema check notice: {e}")

    # Load existing products from DB (index by ID, raw PID, and SKU from more_details)
    existing_db_products = {}
    existing_by_sku = {}
    for r in c.execute("SELECT id, name, category, subCategory, priceINR, originalPriceINR, usdWholesale, disabled, active, COALESCE(manuallyDisabled, 0) as manuallyDisabled, more_details FROM products WHERE LOWER(category) NOT IN ('silver', 'accessories')").fetchall():
        r_dict = dict(r)
        db_id = str(r['id'])
        existing_db_products[db_id] = r_dict
        if db_id.startswith('czm_'):
            existing_db_products[db_id[4:]] = r_dict
        md_raw = r_dict.get('more_details')
        if md_raw:
            try:
                md = json.loads(md_raw) if isinstance(md_raw, str) else md_raw
                if isinstance(md, dict):
                    m_sku = str(md.get('sku') or '').strip().upper()
                    m_no = str(md.get('modelNo') or '').strip().upper()
                    m_czm = str(md.get('czmId') or '').strip()
                    if m_sku:
                        existing_by_sku[m_sku] = db_id
                        if m_sku.startswith('SRV-'): existing_by_sku[m_sku[4:]] = db_id
                        if m_sku.startswith('CZM-'): existing_by_sku[m_sku[4:]] = db_id
                    if m_no:
                        existing_by_sku[m_no] = db_id
                        existing_by_sku[f"SRV-{m_no}"] = db_id
                    if m_czm:
                        existing_db_products[m_czm] = r_dict
                        existing_db_products[f"czm_{m_czm}"] = r_dict
            except Exception:
                pass

    # Index by SKU and ID from inventory table
    inventory_by_id = {}
    for r in c.execute("SELECT id, sku, productName, category, status, stockQty, usdWholesale FROM inventory WHERE LOWER(category) NOT IN ('silver', 'accessories')").fetchall():
        r_dict = dict(r)
        db_id = str(r['id'])
        inventory_by_id[db_id] = r_dict
        if db_id.startswith('czm_'):
            inventory_by_id[db_id[4:]] = r_dict
        raw_sku = str(r['sku'] or '').strip().upper()
        if raw_sku:
            existing_by_sku[raw_sku] = db_id
            if raw_sku.startswith('SRV-'):
                existing_by_sku[raw_sku[4:]] = db_id
            if raw_sku.startswith('CZM-'):
                existing_by_sku[raw_sku[4:]] = db_id

    # Load store-data.json for synchronized storefront matching
    sd = {}
    sd_products = []
    sd_by_id = {}
    sd_by_sku = {}
    if os.path.exists(STORE_DATA_PATH):
        try:
            with open(STORE_DATA_PATH, 'r', encoding='utf-8') as f:
                sd = json.load(f)
            sd_products = [p for p in sd.get('products', []) if str(p.get('category', '')).lower() not in BYPASS_CATEGORIES]
            for item in sd_products:
                item_id = str(item.get('id', '')).strip()
                if item_id:
                    sd_by_id[item_id] = item
                    if item_id.startswith('czm_'):
                        sd_by_id[item_id[4:]] = item
                item_sku = str(item.get('sku', '')).strip().upper()
                if item_sku:
                    sd_by_sku[item_sku] = item
                    if item_sku.startswith('SRV-'):
                        sd_by_sku[item_sku[4:]] = item
                    if item_sku.startswith('CZM-'):
                        sd_by_sku[item_sku[4:]] = item
        except Exception as e:
            tracker.log(f"⚠ store-data.json load notice: {e}")

    unique_db_ids = {str(v.get('id')) for v in existing_db_products.values() if v.get('id')}
    initial_catalog_size = len(unique_db_ids)
    tracker.log(f"📦 Current catalog size in Sorèva store: {initial_catalog_size} pieces.")

    # Snapshot ALL admin-manually-disabled products (canonical IDs + aliases + SKUs)
    # so nightly/manual stock refreshes NEVER reactivate them.
    manually_disabled_ids = set()
    manually_disabled_canonical = set()
    def _record_manual_disable(raw_id, raw_sku=""):
        rid = str(raw_id or "").strip()
        if rid:
            manually_disabled_canonical.add(rid)
            manually_disabled_ids.add(rid)
            clean = rid[4:] if rid.startswith("czm_") else rid
            manually_disabled_ids.add(clean)
            manually_disabled_ids.add(f"czm_{clean}")
        rsku = str(raw_sku or "").strip().upper()
        if rsku:
            manually_disabled_ids.add(rsku)
            if rsku.startswith("SRV-"):
                manually_disabled_ids.add(rsku[4:])
            if rsku.startswith("CZM-"):
                manually_disabled_ids.add(rsku[4:])

    # 1) From SQLite products.manuallyDisabled = 1
    for _db_id, _rec in existing_db_products.items():
        if int(_rec.get('manuallyDisabled') or 0) == 1:
            _inv_r = inventory_by_id.get(str(_rec.get('id') or _db_id)) or {}
            _record_manual_disable(_rec.get('id') or _db_id, _inv_r.get('sku', ''))
    # 2) From SQLite inventory.status == 'Disabled' (unless marked disabledByCategory only)
    for _inv_id, _inv_r in inventory_by_id.items():
        if str(_inv_r.get('status') or '').strip().lower() == 'disabled':
            _sd_ref = sd_by_id.get(str(_inv_r.get('id') or _inv_id))
            if not (isinstance(_sd_ref, dict) and _sd_ref.get('disabledByCategory') and not _sd_ref.get('manuallyDisabled')):
                _record_manual_disable(_inv_r.get('id') or _inv_id, _inv_r.get('sku', ''))
    # 3) From store-data.json manuallyDisabled == True or stockStatus == 'Disabled' (not category-only)
    for _sd_p in sd_products:
        if not isinstance(_sd_p, dict):
            continue
        if _sd_p.get('manuallyDisabled') or (
            str(_sd_p.get('stockStatus') or '').strip().lower() == 'disabled'
            and not _sd_p.get('disabledByCategory')
        ):
            _record_manual_disable(_sd_p.get('id'), _sd_p.get('sku', ''))

    if manually_disabled_canonical:
        # Backfill manuallyDisabled=1 in SQLite so future runs preserve them even if CZM temporarily marks them OOS
        try:
            _md_list = list(manually_disabled_canonical)
            for _i in range(0, len(_md_list), 400):
                _b = _md_list[_i:_i+400]
                _ph = ','.join('?' for _ in _b)
                c.execute(f"UPDATE products SET manuallyDisabled = 1 WHERE id IN ({_ph})", _b)
            conn.commit()
        except Exception:
            pass
        tracker.log(f"🔒 Preserving {len(manually_disabled_canonical)} admin-disabled product(s) across this refresh (will stay disabled).")

    if mode == "complete_refresh" or wipe_products:
        tracker.log("⚠️ Complete Stock Refresh Mode: Discovering all fresh stock from CZMakers first; catalog will be replaced only after successful verification.")

    # Resolve target category filter (Supports main category families and individual subcategory slugs)
    target_cat = str(category or 'all').strip().lower()
    cat_aliases = {
        'bracelets': 'wristwear',
        'bracelet': 'wristwear',
        'bangles': 'wristwear',
        'bangle': 'wristwear',
        'wristwear': 'wristwear',
        'necklaces': 'necklace',
        'necklace': 'necklace',
        'earrings': 'earrings',
        'earring': 'earrings',
        'rings': 'rings',
        'ring': 'rings',
        'finger-rings': 'rings',
        'pendants': 'pendants',
        'pendant': 'pendants',
    }
    slug_aliases = {
        'cz-bracelets': 'cz-braclets',
        'cz-bangles & bracelets': 'cz-braclets',
    }
    effective_target_slug = slug_aliases.get(target_cat, target_cat)
    canonical_cat = cat_aliases.get(target_cat, effective_target_slug)

    if target_cat in BYPASS_CATEGORIES or canonical_cat in BYPASS_CATEGORIES:
        tracker.log(f"🚫 Category '{category}' is BYPASSED (removed from Sorèva store & inventory). No sync performed.")
        tracker.finish(status="completed", message=f"Category '{category}' is removed and bypassed from Sorèva store.")
        return

    is_main_family_target = canonical_cat in ('necklace', 'earrings', 'rings', 'wristwear', 'pendants')

    if canonical_cat and canonical_cat not in ('all', ''):
        # 1. Match entire category family (e.g. necklace, earrings, rings, wristwear, pendants)
        cat_matches = [c for c in ALL_CZM_CATEGORIES if c[1].lower() == canonical_cat]
        # 2. If not a main family, match specific CZMakers subcategory slug or title
        if not cat_matches:
            cat_matches = [
                c for c in ALL_CZM_CATEGORIES
                if c[0].lower() == effective_target_slug
                or effective_target_slug in c[0].lower()
                or c[2].lower() == effective_target_slug
                or effective_target_slug in c[2].lower()
            ]

        if cat_matches:
            category_list = cat_matches
            cat_display_name = category_list[0][2] if len(category_list) == 1 else canonical_cat.title()
            tracker.log(f"🎯 Category-Specific Refresh: Targeting {len(category_list)} CZMakers subcategories for '{cat_display_name}'.")
        else:
            tracker.log(f"⚠ Category '{category}' not found in catalog mapping; scanning all categories.")
            category_list = ALL_CZM_CATEGORIES
    elif mode == "refresh_stock" and max_pages > 0 and max_pages <= 3:
        # Quick refresh of all 18 subcategories (1st page each)
        category_list = ALL_CZM_CATEGORIES
    else:
        # Full scan: all 18 authoritative subcategories
        category_list = ALL_CZM_CATEGORIES

    effective_max_pages = max_pages if max_pages > 0 else 25

    tracker.total_categories = len(category_list)
    tracker.log(f"🚀 Scanning each and every stock across {len(category_list)} CZMakers subcategories...")

    seen_czm_pids = set()
    discovered_products = {}  # key = czm_id
    total_scanned_count = 0
    categories_done = 0
    crawl_lock = threading.Lock()
    fully_exhausted_categories = set()
    fully_exhausted_subcategories = set()
    failed_subcategories = set()
    subcategory_scan_counts = {}
    family_subcategories_map = {}
    for _c_slug, _c_def, _c_name in category_list:
        family_subcategories_map.setdefault(_c_def.lower(), set()).add(_c_name.lower())

    def crawl_category_worker(cat_info, cat_idx):
        nonlocal categories_done, total_scanned_count
        cat_slug, cat_default, cat_name = cat_info

        if check_stop_requested():
            return

        tracker.update_progress(cat=cat_name, page=1)
        tracker.log(f"[{cat_idx}/{len(category_list)}] 📂 Scanning subcategory: {cat_name} ({cat_slug})...")

        cat_seen_pids = set()
        cat_exhausted = False
        cat_had_error = False
        cat_items = []
        filter_ids = CZM_SLUG_FILTER_IDS.get(cat_slug)

        # Primary Strategy: Native CZMakers /filter JSON endpoint with power-of-2 pagination
        # On CZMakers, page=p executes skip((p-1)*80)->take(p*80), returning range [(p-1)*80, (2p-1)*80).
        # Stepping p = 1, 2, 4, 8, 16, 32, 64 fetches contiguous non-overlapping blocks with 0 gaps!
        used_json_api = False
        if filter_ids:
            cat_id_num, subcat_id_num = filter_ids
            page_steps = [1, 2, 4, 8, 16, 32, 64]
            if max_pages > 0:
                page_steps = page_steps[:max_pages]

            total_expected = None
            for step_idx, p_val in enumerate(page_steps, 1):
                if check_stop_requested():
                    break
                tracker.update_progress(cat=cat_name, page=step_idx)
                res_tuple = fetch_category_filter_json(cat_id_num, subcat_id_num, p_val, ssl_ctx, tracker=tracker)
                if res_tuple is None:
                    if step_idx == 1:
                        # Fallback to HTML if /filter JSON unavailable on first request
                        used_json_api = False
                    else:
                        cat_had_error = True
                    break

                used_json_api = True
                total_result, raw_products = res_tuple
                if total_expected is None:
                    total_expected = total_result

                if not raw_products:
                    cat_exhausted = True
                    break

                items = parse_filter_json_products(
                    raw_products=raw_products,
                    cat_slug=cat_slug,
                    cat_default=cat_default,
                    subcat_default=cat_name,
                    default_subcat_id=str(subcat_id_num),
                    profit_markup=profit_markup,
                    profit_flat=profit_flat,
                )

                new_in_page = 0
                for item in items:
                    pid = item['pid']
                    if pid not in cat_seen_pids:
                        cat_seen_pids.add(pid)
                        new_in_page += 1
                        cat_items.append(item)

                # Check if we have covered the entire totalResult for this subcategory
                upper_bound_fetched = (2 * p_val - 1) * 80
                if total_expected is not None and upper_bound_fetched >= total_expected:
                    cat_exhausted = True
                    break
                if new_in_page == 0:
                    cat_exhausted = True
                    break

                time.sleep(PAGE_DELAY * 0.5)

        # Fallback Strategy: HTML Category Page Parsing (also uses power-of-2 pagination)
        if not used_json_api:
            empty_page_count = 0
            page_steps = [1, 2, 4, 8, 16, 32] if max_pages == 0 else [2 ** i for i in range(max_pages)]
            for step_idx, p_val in enumerate(page_steps, 1):
                if check_stop_requested():
                    break

                tracker.update_progress(cat=cat_name, page=step_idx)
                url = f"{BASE_URL}/category/{cat_slug}?page={p_val}"
                html = fetch_category_page(url, ssl_ctx, tracker=tracker)

                if not html:
                    # Network timeout / error — NEVER treat as exhausted!
                    cat_had_error = True
                    empty_page_count += 1
                    if empty_page_count >= 2:
                        break
                    continue

                items = parse_category_cards(html, cat_slug, cat_default, cat_name, profit_markup, profit_flat)
                if not items:
                    if not cat_had_error:
                        cat_exhausted = True
                    break

                new_in_page = 0
                for item in items:
                    pid = item['pid']
                    if pid not in cat_seen_pids:
                        cat_seen_pids.add(pid)
                        new_in_page += 1
                        cat_items.append(item)

                if new_in_page == 0:
                    if not cat_had_error:
                        cat_exhausted = True
                    break

                time.sleep(PAGE_DELAY)

        with crawl_lock:
            categories_done += 1
            for item in cat_items:
                seen_czm_pids.add(item['pid'])
                discovered_products[item['id']] = item
            total_scanned_count = len(discovered_products)
            tracker.stats["scanned"] = total_scanned_count
            sub_key = cat_name.lower()
            subcategory_scan_counts[sub_key] = len(cat_seen_pids)
            if cat_had_error or len(cat_seen_pids) == 0:
                failed_subcategories.add(sub_key)
                tracker.log(f"  🛡️ {cat_name}: Scan incomplete/timeout ({len(cat_seen_pids)} pieces, error={cat_had_error}) — existing catalog items in this subcategory will be PRESERVED! ({categories_done}/{len(category_list)} done)")
            else:
                if cat_exhausted:
                    fully_exhausted_subcategories.add(sub_key)
                tracker.log(f"  ✓ {cat_name}: Found {len(cat_seen_pids)} pieces with verified wholesale pricing & category mapping. ({categories_done}/{len(category_list)} subcategories done)")

    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = [executor.submit(crawl_category_worker, cat, idx) for idx, cat in enumerate(category_list, 1)]
        for f in as_completed(futures):
            if check_stop_requested():
                executor.shutdown(wait=False, cancel_futures=True)
                tracker.finish(status="stopped", message="🛑 Agent stopped by user request.")
                conn.close()
                return
            try:
                f.result()
            except Exception as e:
                tracker.log(f"⚠ Category worker error: {e}")

    # Only mark a parent category as fully exhausted if EVERY subcategory in that family succeeded with 0 errors!
    for fam_key, fam_subs in family_subcategories_map.items():
        if fam_subs and fam_subs.issubset(fully_exhausted_subcategories) and not (fam_subs & failed_subcategories):
            fully_exhausted_categories.add(fam_key)
        else:
            missing_subs = sorted((fam_subs - fully_exhausted_subcategories) | (fam_subs & failed_subcategories))
            tracker.log(f"🛡️ Category Family Guard: '{fam_key}' had incomplete subcategories {missing_subs} — excluding parent family from OOS sweep.")

    tracker.log(f"\n✨ Total live CZMakers pieces discovered across all categories: {len(discovered_products)}")

    # ─── CRITICAL ZERO-DATA-LOSS SAFETY CHECK ──────────────────────────
    if len(discovered_products) == 0:
        tracker.finish(
            status="failed",
            message=f"❌ Sync Aborted: 0 products could be pulled from czmakers.com (website unreachable, blocked, or credentials expired). Existing catalog ({initial_catalog_size} pieces) protected and 100% preserved."
        )
        conn.close()
        return

    # Guard complete_refresh / wipe_products against partial/timed-out discovery runs
    if (mode == "complete_refresh" or wipe_products) and failed_subcategories:
        tracker.log(
            f"🚨 WIPE GUARD: {len(failed_subcategories)} subcategory scan(s) timed out or returned 0 ({sorted(failed_subcategories)}). "
            f"Downgrading from wipe to safe incremental merge so NO live products are wiped!"
        )
        wipe_products = False
        if mode == "complete_refresh":
            mode = "full_discovery"

    # Snapshot prior catalog names BEFORE any wipe/category-replace so refreshed stock never reuses prior titles
    prior_wipe_names = set()
    prior_wipe_base_names = set()
    if mode == "complete_refresh" or wipe_products:
        prior_wipe_names, prior_wipe_base_names, _ = load_existing_catalog_name_registry(
            conn=conn, sd_products=sd_products
        )

    # ─── ATOMIC WIPE & FRESH RELOAD (ONLY AFTER SUCCESSFUL DISCOVERY) ──
    if mode == "complete_refresh" or wipe_products:
        if target_cat and target_cat not in ('all', ''):
            if is_main_family_target:
                scanned_cat_names = {canonical_cat.lower()}
                tracker.log(f"⚠️ CATEGORY REFRESH: Replacing catalog pieces for category '{canonical_cat}' with {len(discovered_products)} freshly discovered pieces...")
                placeholders_cat = ','.join('?' for _ in scanned_cat_names)
                c.execute(f"DELETE FROM products WHERE LOWER(category) IN ({placeholders_cat})", list(scanned_cat_names))
                c.execute(f"DELETE FROM inventory WHERE LOWER(category) IN ({placeholders_cat})", list(scanned_cat_names))
                conn.commit()
                existing_db_products = {k: v for k, v in existing_db_products.items() if str(v.get('category', '')).lower() not in scanned_cat_names}
                inventory_by_id = {k: v for k, v in inventory_by_id.items() if str(v.get('category', '')).lower() not in scanned_cat_names}
                sd_products = [p for p in sd_products if str(p.get('category', '')).lower() not in scanned_cat_names]
                sd_by_id = {k: v for k, v in sd_by_id.items() if str(v.get('category', '')).lower() not in scanned_cat_names}
                sd_by_sku = {k: v for k, v in sd_by_sku.items() if str(v.get('category', '')).lower() not in scanned_cat_names}
            else:
                scanned_subcat_names = {c[2].lower() for c in category_list}
                tracker.log(f"⚠️ SUBCATEGORY REFRESH: Replacing catalog pieces for {scanned_subcat_names} with {len(discovered_products)} freshly discovered pieces...")
                placeholders_sub = ','.join('?' for _ in scanned_subcat_names)
                c.execute(f"DELETE FROM products WHERE LOWER(subCategory) IN ({placeholders_sub})", list(scanned_subcat_names))
                c.execute(f"DELETE FROM inventory WHERE LOWER(subCategory) IN ({placeholders_sub})", list(scanned_subcat_names))
                conn.commit()
                existing_db_products = {k: v for k, v in existing_db_products.items() if str(v.get('subCategory', '')).lower() not in scanned_subcat_names}
                inventory_by_id = {k: v for k, v in inventory_by_id.items() if str(v.get('subCategory', '')).lower() not in scanned_subcat_names}
                sd_products = [p for p in sd_products if str(p.get('subCategory', '')).lower() not in scanned_subcat_names]
                sd_by_id = {k: v for k, v in sd_by_id.items() if str(v.get('subCategory', '')).lower() not in scanned_subcat_names}
                sd_by_sku = {k: v for k, v in sd_by_sku.items() if str(v.get('subCategory', '')).lower() not in scanned_subcat_names}
        else:
            tracker.log(f"⚠️ COMPLETE STOCK REFRESH: Replacing catalog with {len(discovered_products)} freshly discovered pieces from CZMakers...")
            c.execute("DELETE FROM products")
            c.execute("DELETE FROM inventory")
            conn.commit()
            existing_db_products.clear()
            existing_by_sku.clear()
            inventory_by_id.clear()
            sd_products = []
            sd_by_id.clear()
            sd_by_sku.clear()
            if 'products' in sd:
                sd['products'] = []
            initial_catalog_size = 0

    # ─── STEP 1.9: 3-Layer Pricing Sanity & Anomaly Validation Gate ────
    # Prevents currency conversion bugs (e.g. 62x/85x spikes or ÷62 drops) from ever corrupting live prices.
    PRICE_MIN_WHOLESALE_INR = 30.0
    PRICE_MAX_WHOLESALE_INR = 40000.0
    PRICE_MIN_RETAIL_INR = 399
    PRICE_MAX_RETAIL_INR = 75000
    PRICE_MAX_RATIO_JUMP = 3.0
    PRICE_MIN_RATIO_DROP = 0.30
    BATCH_ANOMALY_ABORT_PCT = 0.20

    def _validate_pricing_batch(disc_prods, exist_db):
        ratios = []
        ratio_anomalies = 0
        abs_anomalies = 0
        total_priced = 0
        for cid, item in disc_prods.items():
            nw = float(item.get('wholesaleINR') or 0.0)
            np_inr = int(item.get('priceINR') or 0)
            if nw <= 0:
                continue
            total_priced += 1
            if nw > PRICE_MAX_WHOLESALE_INR or nw < PRICE_MIN_WHOLESALE_INR or np_inr > PRICE_MAX_RETAIL_INR:
                abs_anomalies += 1
            rpid = str(item.get('pid') or '').strip()
            old_rec = exist_db.get(cid) or exist_db.get(rpid)
            if old_rec:
                ow = float(old_rec.get('usdWholesale') or 0.0)
                if ow >= PRICE_MIN_WHOLESALE_INR and ow <= PRICE_MAX_WHOLESALE_INR:
                    ratio = nw / ow
                    ratios.append(ratio)
                    if ratio > PRICE_MAX_RATIO_JUMP or ratio < PRICE_MIN_RATIO_DROP:
                        ratio_anomalies += 1
        ratios.sort()
        med_ratio = ratios[len(ratios) // 2] if ratios else 1.0
        freeze = False
        reason = ""
        if len(ratios) >= 10:
            anom_pct = ratio_anomalies / float(len(ratios))
            if med_ratio > 2.50 or med_ratio < 0.40 or anom_pct > BATCH_ANOMALY_ABORT_PCT:
                freeze = True
                reason = (
                    f"median ratio={med_ratio:.2f}x, {ratio_anomalies}/{len(ratios)} "
                    f"({anom_pct*100:.1f}%) matched items outside [{PRICE_MIN_RATIO_DROP}x, {PRICE_MAX_RATIO_JUMP}x]"
                )
        if not freeze and total_priced >= 10:
            abs_pct = abs_anomalies / float(total_priced)
            if abs_pct > BATCH_ANOMALY_ABORT_PCT:
                freeze = True
                reason = (
                    f"{abs_anomalies}/{total_priced} ({abs_pct*100:.1f}%) items outside "
                    f"wholesale bounds [₹{PRICE_MIN_WHOLESALE_INR:.0f}, ₹{PRICE_MAX_WHOLESALE_INR:,.0f}]"
                )
        return freeze, reason, med_ratio

    batch_price_freeze, batch_freeze_reason, batch_median_ratio = _validate_pricing_batch(
        discovered_products, existing_db_products
    )
    price_anomaly_blocked_count = 0
    if batch_price_freeze:
        tracker.log(
            f"🚨 PRICING CIRCUIT BREAKER TRIGGERED ({batch_freeze_reason})! "
            f"Freezing ALL price updates for this run — existing verified catalog prices will be preserved."
        )
        try:
            c.execute("""
                INSERT INTO audit_log (id, employeeName, action, targetType, targetId, details)
                VALUES (?, 'Stock Co-Worker Agent', 'Pricing Anomaly Blocked', 'Catalog & Inventory', 'czmakers.com', ?)
            """, (f"log_price_guard_{int(time.time())}", f"Circuit breaker froze price updates during sync: {batch_freeze_reason}"))
            conn.commit()
        except Exception:
            pass
    else:
        tracker.log(f"🛡️ Pricing validation passed (batch median ratio: {batch_median_ratio:.2f}x vs existing catalog).")

    # ─── STEP 2: Match Existing Stock & Add New Stock ─────────────────
    tracker.log("⚙️ Synchronizing inventory: updating matched stock, adding new arrivals...")

    matched_existing_ids = set()
    sync_time_iso = datetime.utcnow().isoformat() + "Z"
    updated_price_count = 0
    new_added_count = 0
    out_of_stock_count = 0
    new_added_ids = []

    # Load all existing product names & baseNames so newly discovered stock NEVER collides with any existing title
    used_names_reg, used_base_names_reg, existing_id_to_name = load_existing_catalog_name_registry(
        conn=conn, sd_products=sd_products
    )
    if prior_wipe_names:
        used_names_reg.update(prior_wipe_names)
    if prior_wipe_base_names:
        used_base_names_reg.update(prior_wipe_base_names)

    for czm_id, p in discovered_products.items():
        if p.get('category', '').lower() in BYPASS_CATEGORIES or p.get('subCategory', '').lower() in BYPASS_CATEGORIES:
            continue
        raw_pid = str(p['pid']).strip()
        model_sku = str(p.get('modelSku') or '').strip().upper()
        srv_sku = str(p.get('sku') or '').strip().upper()

        # Find match by ID first, and only fall back to SKU for legacy non-czm_ IDs
        matched_id = None
        if czm_id in existing_db_products:
            matched_id = str(existing_db_products[czm_id].get('id') or czm_id)
        elif raw_pid in existing_db_products:
            matched_id = str(existing_db_products[raw_pid].get('id') or raw_pid)
        elif czm_id in inventory_by_id:
            matched_id = str(inventory_by_id[czm_id].get('id') or czm_id)
        elif raw_pid in inventory_by_id:
            matched_id = str(inventory_by_id[raw_pid].get('id') or raw_pid)
        elif czm_id in sd_by_id:
            matched_id = str(sd_by_id[czm_id].get('id') or czm_id)
        elif srv_sku and srv_sku in existing_by_sku and not str(existing_by_sku[srv_sku]).startswith('czm_'):
            matched_id = existing_by_sku[srv_sku]
        elif model_sku and model_sku in existing_by_sku and not str(existing_by_sku[model_sku]).startswith('czm_'):
            matched_id = existing_by_sku[model_sku]
        elif srv_sku and srv_sku in sd_by_sku and not str(sd_by_sku[srv_sku].get('id', '')).startswith('czm_'):
            matched_id = str(sd_by_sku[srv_sku].get('id'))
        elif model_sku and model_sku in sd_by_sku and not str(sd_by_sku[model_sku].get('id', '')).startswith('czm_'):
            matched_id = str(sd_by_sku[model_sku].get('id'))

        if matched_id:
            # Preserve existing unique product title (or allocate a collision-free one if empty/code-like)
            old_gen_nm = str(p.get('name') or '')
            preserved_nm = (
                existing_id_to_name.get(matched_id)
                or existing_id_to_name.get(czm_id)
                or str((sd_by_id.get(matched_id) or {}).get('name') or '').strip()
            )
            if preserved_nm and not is_code_or_placeholder_name(preserved_nm):
                p['name'] = preserved_nm
            else:
                p['name'] = allocate_unique_luxury_name(
                    seed_id=matched_id,
                    category=p.get('category', ''),
                    sub_category=p.get('subCategory', ''),
                    used_names_lower=used_names_reg,
                    used_base_names_lower=used_base_names_reg,
                )
                existing_id_to_name[matched_id] = p['name']
            if old_gen_nm and old_gen_nm in str(p.get('description') or '') and old_gen_nm != p['name']:
                p['description'] = p['description'].replace(old_gen_nm, p['name'])
        else:
            # Brand-new incoming stock item: allocate a fresh luxury title guaranteed NOT in any existing product name
            old_gen_nm = str(p.get('name') or '')
            p['name'] = allocate_unique_luxury_name(
                seed_id=f"new_stock::{p['id']}::{sync_time_iso}",
                category=p.get('category', ''),
                sub_category=p.get('subCategory', ''),
                used_names_lower=used_names_reg,
                used_base_names_lower=used_base_names_reg,
            )
            existing_id_to_name[str(p['id'])] = p['name']
            if old_gen_nm and old_gen_nm in str(p.get('description') or '') and old_gen_nm != p['name']:
                p['description'] = p['description'].replace(old_gen_nm, p['name'])

        # Per-item & new-arrival pricing validation guardrail
        new_w = float(p.get('wholesaleINR') or 0.0)
        new_ret = int(p.get('priceINR') or 0)
        abs_price_invalid = (
            (new_w > 0 and (new_w < PRICE_MIN_WHOLESALE_INR or new_w > PRICE_MAX_WHOLESALE_INR))
            or (new_ret > 0 and (new_ret < PRICE_MIN_RETAIL_INR or new_ret > PRICE_MAX_RETAIL_INR))
        )
        if matched_id:
            old_rec = existing_db_products.get(matched_id) or existing_db_products.get(czm_id) or sd_by_id.get(matched_id) or {}
            old_w = float(old_rec.get('usdWholesale') or 0.0)
            old_ret = int(old_rec.get('priceINR') or 0)
            old_orig = int(old_rec.get('originalPriceINR') or 0)
            ratio_invalid = (
                old_w >= PRICE_MIN_WHOLESALE_INR and old_w <= PRICE_MAX_WHOLESALE_INR and new_w > 0
                and ((new_w / old_w) > PRICE_MAX_RATIO_JUMP or (new_w / old_w) < PRICE_MIN_RATIO_DROP)
            )
            if (batch_price_freeze or abs_price_invalid or ratio_invalid) and old_ret >= PRICE_MIN_RETAIL_INR and old_ret <= PRICE_MAX_RETAIL_INR:
                p['wholesaleINR'] = old_w
                p['priceINR'] = old_ret
                p['originalPriceINR'] = old_orig or int(round(old_ret * 1.1))
                price_anomaly_blocked_count += 1
        else:
            if batch_price_freeze or abs_price_invalid:
                price_anomaly_blocked_count += 1
                continue

        if matched_id:
            # Record all alias forms of the matched ID so Step 3 never marks matched products as Out of Stock
            matched_existing_ids.add(matched_id)
            matched_existing_ids.add(czm_id)
            matched_existing_ids.add(raw_pid)
            if matched_id.startswith('czm_'):
                matched_existing_ids.add(matched_id[4:])
            else:
                matched_existing_ids.add(f"czm_{matched_id}")

            if p.get('isOutOfStock'):
                # CZMakers card explicitly marked Out of Stock / Sold Out or invalid price
                is_oos_manual_dis = (
                    matched_id in manually_disabled_ids
                    or czm_id in manually_disabled_ids
                    or raw_pid in manually_disabled_ids
                    or (srv_sku and srv_sku in manually_disabled_ids)
                    or (model_sku and model_sku in manually_disabled_ids)
                )
                oos_inv_status = 'Disabled' if is_oos_manual_dis else 'Out of Stock'
                c.execute("""
                    UPDATE products 
                    SET name = ?, disabled = 1, active = 0,
                        manuallyDisabled = CASE WHEN ? = 1 THEN 1 ELSE COALESCE(manuallyDisabled, 0) END,
                        usdWholesale = ?, priceINR = ?, originalPriceINR = ?,
                        category = ?,
                        subCategory = ?,
                        lastRefreshed = ?
                    WHERE id = ?
                """, (p['name'], 1 if is_oos_manual_dis else 0, p['wholesaleINR'], p['priceINR'], p['originalPriceINR'], p['category'], p['subCategory'], sync_time_iso, matched_id))
                if c.rowcount == 0:
                    c.execute("""
                        INSERT OR REPLACE INTO products (
                            id, name, category, subCategory, priceINR, originalPriceINR, usdWholesale,
                            plating, primaryImg, hoverImg, videoUrl, badge, description, disabled, active, manuallyDisabled, rating, reviews,
                            gallery, setContents, stoneColor, stoneSize, more_details,
                            lastRefreshed, dateAdded
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, 0, ?, 4.9, 14, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        matched_id, p['name'], p['category'], p['subCategory'], p['priceINR'], p['originalPriceINR'],
                        p['wholesaleINR'], p['plating'], p['primaryImg'], p['hoverImg'], p['videoUrl'],
                        p['description'], 1 if is_oos_manual_dis else 0, json.dumps(p['gallery']),
                        p['setContents'], p['stoneColor'], p['stoneSize'],
                        json.dumps(p['more_details']),
                        sync_time_iso, sync_time_iso
                    ))

                c.execute("""
                    UPDATE inventory 
                    SET productName = ?,
                        status = ?, 
                        stockQty = 0, 
                        usdWholesale = ?,
                        category = ?,
                        subCategory = ?,
                        lastRefreshed = ?
                    WHERE id = ? OR sku = ? OR sku = ?
                """, (p['name'], oos_inv_status, p['wholesaleINR'], p['category'], p['subCategory'], sync_time_iso, matched_id, p['sku'], p['modelSku']))
                if c.rowcount == 0:
                    c.execute("""
                        INSERT OR REPLACE INTO inventory (
                            id, productName, sku, category, subCategory, stockQty, lowStockThreshold, status, usdWholesale, lastRefreshed, dateAdded
                        ) VALUES (?, ?, ?, ?, ?, 0, 3, ?, ?, ?, ?)
                    """, (matched_id, p['name'], p['sku'], p['category'], p['subCategory'], oos_inv_status, p['wholesaleINR'], sync_time_iso, sync_time_iso))

                sd_item = sd_by_id.get(matched_id) or sd_by_sku.get(srv_sku) or sd_by_sku.get(model_sku)
                if sd_item:
                    eff_stone = p['stoneColor'] if (p.get('hasAuthoritativeStone') or not sd_item.get('stoneColor') or sd_item.get('stoneColor') == 'Diamond Clear') else sd_item['stoneColor']
                    eff_vc = p.get('variantColor') if p.get('hasAuthoritativeStone') else (sd_item.get('variantColor') or eff_stone)
                    eff_vh = p.get('variantHex') if p.get('hasAuthoritativeStone') else (sd_item.get('variantHex') or CANONICAL_COLOR_HEX.get(eff_stone, '#e5e7eb'))
                    if sd_item.get('baseName') and ' — ' in str(sd_item.get('name', '')):
                        sd_item['name'] = f"{sd_item['baseName']} — {eff_vc}"
                    else:
                        sd_item['name'] = p['name']
                    sd_item['priceINR'] = p['priceINR']
                    sd_item['originalPriceINR'] = p['originalPriceINR']
                    sd_item['usdWholesale'] = p['wholesaleINR']
                    if p.get('category'): sd_item['category'] = p['category']
                    if p.get('subCategory'): sd_item['subCategory'] = p['subCategory']
                    sd_item['stoneColor'] = eff_stone
                    sd_item['variantColor'] = eff_vc or eff_stone
                    sd_item['variantHex'] = eff_vh or '#e5e7eb'
                    sd_item['disabled'] = 1
                    sd_item['active'] = 0
                    sd_item['stockStatus'] = oos_inv_status
                    if is_oos_manual_dis:
                        sd_item['manuallyDisabled'] = True
                    sd_item['stockQty'] = 0
                    if sd_item.get('badge') == 'New Launch':
                        sd_item['badge'] = ''
                    if p.get('czmAddedDate'):
                        sd_item['czmAddedDate'] = p['czmAddedDate']
                    elif not sd_item.get('czmAddedDate'):
                        sd_item['czmAddedDate'] = extract_valid_design_date(sd_item)
                    sd_item['lastRefreshed'] = sync_time_iso
                out_of_stock_count += 1
            else:
                # MATCHED & LIVE: Existing product in inventory. Full refresh of details, images, video, pricing, and category
                sd_existing_ref = sd_by_id.get(matched_id) or sd_by_sku.get(srv_sku) or sd_by_sku.get(model_sku)
                if not p.get('hasAuthoritativeStone') and isinstance(sd_existing_ref, dict):
                    prev_sc = sd_existing_ref.get('stoneColor')
                    if prev_sc and prev_sc != 'Diamond Clear':
                        p['stoneColor'] = prev_sc
                        p['variantColor'] = sd_existing_ref.get('variantColor') or prev_sc
                        p['variantHex'] = sd_existing_ref.get('variantHex') or CANONICAL_COLOR_HEX.get(prev_sc, '#e5e7eb')
                        if isinstance(p.get('more_details'), dict):
                            p['more_details']['stoneColor'] = prev_sc
                if not p.get('hasAuthoritativePlating') and isinstance(sd_existing_ref, dict) and sd_existing_ref.get('plating') and p.get('plating') == 'gold':
                    p['plating'] = sd_existing_ref['plating']
                    if isinstance(p.get('more_details'), dict):
                        p['more_details']['plating'] = p['plating']
                if isinstance(sd_existing_ref, dict) and sd_existing_ref.get('baseName') and int(sd_existing_ref.get('variantCount') or 1) > 1:
                    eff_vc_live = sd_existing_ref.get('variantColor') if (not p.get('hasAuthoritativeStone') and sd_existing_ref.get('variantColor')) else p['stoneColor']
                    p['name'] = f"{sd_existing_ref['baseName']} — {eff_vc_live}"

                # Preserve manual admin disable across nightly/manual stock refreshes
                is_manually_disabled = bool(
                    matched_id in manually_disabled_ids
                    or czm_id in manually_disabled_ids
                    or raw_pid in manually_disabled_ids
                    or (srv_sku and srv_sku in manually_disabled_ids)
                    or (model_sku and model_sku in manually_disabled_ids)
                    or (
                        isinstance(sd_existing_ref, dict)
                        and (sd_existing_ref.get('manuallyDisabled') or (str(sd_existing_ref.get('stockStatus') or '').strip().lower() == 'disabled' and not sd_existing_ref.get('disabledByCategory')))
                    )
                )
                if not is_manually_disabled:
                    inv_st_row = c.execute("SELECT status FROM inventory WHERE id = ? OR sku = ? OR sku = ? LIMIT 1", (matched_id, p['sku'], p['modelSku'])).fetchone()
                    if inv_st_row and str(inv_st_row[0] or '').strip().lower() == 'disabled':
                        is_manually_disabled = True
                target_disabled_val = 1 if is_manually_disabled else 0
                target_active_val = 0 if is_manually_disabled else 1
                target_inv_status = 'Disabled' if is_manually_disabled else 'In Stock'
                target_manual_dis_val = 1 if is_manually_disabled else 0

                c.execute("""
                    UPDATE products 
                    SET name = ?,
                        category = ?,
                        subCategory = ?,
                        priceINR = ?,
                        originalPriceINR = ?,
                        usdWholesale = ?,
                        plating = ?,
                        primaryImg = ?,
                        hoverImg = ?,
                        videoUrl = ?,
                        gallery = ?,
                        description = ?,
                        setContents = ?,
                        stoneColor = ?,
                        stoneSize = ?,
                        more_details = ?,
                        disabled = ?,
                        active = ?,
                        manuallyDisabled = ?,
                        badge = CASE WHEN ? = 1 AND badge = 'New Launch' THEN '' ELSE badge END,
                        lastRefreshed = ?
                    WHERE id = ?
                """, (
                    p['name'],
                    p['category'],
                    p['subCategory'],
                    p['priceINR'], p['originalPriceINR'], p['wholesaleINR'],
                    p['plating'],
                    p['primaryImg'], p['hoverImg'], p['videoUrl'],
                    json.dumps(p['gallery']),
                    p['description'],
                    p['setContents'], p['stoneColor'], p['stoneSize'],
                    json.dumps(p['more_details']),
                    target_disabled_val,
                    target_active_val,
                    target_manual_dis_val,
                    target_disabled_val,
                    sync_time_iso,
                    matched_id
                ))
                if c.rowcount == 0:
                    c.execute("""
                        INSERT OR REPLACE INTO products (
                            id, name, category, subCategory, priceINR, originalPriceINR, usdWholesale,
                            plating, primaryImg, hoverImg, videoUrl, badge, description, disabled, active, manuallyDisabled, rating, reviews,
                            gallery, setContents, stoneColor, stoneSize, more_details,
                            lastRefreshed, dateAdded
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.9, 14, ?, ?, ?, ?, ?, ?, ?)
                    """, (
                        matched_id, p['name'], p['category'], p['subCategory'], p['priceINR'], p['originalPriceINR'],
                        p['wholesaleINR'], p['plating'], p['primaryImg'], p['hoverImg'], p['videoUrl'],
                        '' if is_manually_disabled else 'New Launch',
                        p['description'], target_disabled_val, target_active_val, target_manual_dis_val, json.dumps(p['gallery']),
                        p['setContents'], p['stoneColor'], p['stoneSize'],
                        json.dumps(p['more_details']),
                        sync_time_iso, sync_time_iso
                    ))

                c.execute("""
                    UPDATE inventory 
                    SET productName = ?,
                        status = ?, 
                        stockQty = CASE WHEN stockQty <= 0 THEN 15 ELSE stockQty END, 
                        usdWholesale = ?,
                        category = ?,
                        subCategory = ?,
                        lastRefreshed = ?
                    WHERE id = ? OR sku = ? OR sku = ?
                """, (p['name'], target_inv_status, p['wholesaleINR'], p['category'], p['subCategory'], sync_time_iso, matched_id, p['sku'], p['modelSku']))
                if c.rowcount == 0:
                    c.execute("""
                        INSERT OR REPLACE INTO inventory (
                            id, productName, sku, category, subCategory, stockQty, lowStockThreshold, status, usdWholesale, lastRefreshed, dateAdded
                        ) VALUES (?, ?, ?, ?, ?, 15, 3, ?, ?, ?, ?)
                    """, (matched_id, p['name'], p['sku'], p['category'], p['subCategory'], target_inv_status, p['wholesaleINR'], sync_time_iso, sync_time_iso))

                sd_item = sd_by_id.get(matched_id) or sd_by_sku.get(srv_sku) or sd_by_sku.get(model_sku)
                if not sd_item:
                    sd_item = {
                        "id": matched_id,
                        "sku": p['sku'],
                        "name": p['name'],
                        "category": p['category'],
                        "subCategory": p['subCategory'],
                        "priceINR": p['priceINR'],
                        "originalPriceINR": p['originalPriceINR'],
                        "usdWholesale": p['wholesaleINR'],
                        "rating": 4.9,
                        "reviews": 14,
                        "plating": p['plating'],
                        "availableFinishes": ["24K Gold", "Rose Gold", "Rhodium Silver"],
                        "badge": "" if is_manually_disabled else "New Launch",
                        "disabled": target_disabled_val,
                        "active": target_active_val,
                        "stockStatus": target_inv_status,
                        "stockQty": 15,
                        "primaryImg": p['primaryImg'],
                        "hoverImg": p['hoverImg'],
                        "videoUrl": p['videoUrl'],
                        "gallery": p['gallery'],
                        "description": p['description'],
                        "setContents": p['setContents'],
                        "stoneColor": p['stoneColor'],
                        "variantColor": p.get('variantColor') or p['stoneColor'],
                        "variantHex": p.get('variantHex') or '#e5e7eb',
                        "stoneSize": p['stoneSize'],
                        "czmAddedDate": p.get('czmAddedDate') or "",
                        "more_details": p['more_details'],
                        "lastRefreshed": sync_time_iso,
                        "dateAdded": sync_time_iso
                    }
                    if is_manually_disabled:
                        sd_item["manuallyDisabled"] = True
                    sd_products.append(sd_item)
                    sd_by_id[matched_id] = sd_item
                    if srv_sku: sd_by_sku[srv_sku] = sd_item
                    if model_sku: sd_by_sku[model_sku] = sd_item
                else:
                    existing_valid_czm_date = extract_valid_design_date(sd_item)
                    eff_vc_sd = p.get('variantColor') if p.get('hasAuthoritativeStone') else (sd_item.get('variantColor') or p.get('variantColor') or p['stoneColor'])
                    eff_vh_sd = p.get('variantHex') if p.get('hasAuthoritativeStone') else (sd_item.get('variantHex') or p.get('variantHex') or '#e5e7eb')
                    if sd_item.get('baseName') and int(sd_item.get('variantCount') or 1) > 1:
                        sd_item['name'] = f"{sd_item['baseName']} — {eff_vc_sd}"
                    else:
                        sd_item['name'] = p['name']
                    sd_item['priceINR'] = p['priceINR']
                    sd_item['originalPriceINR'] = p['originalPriceINR']
                    sd_item['usdWholesale'] = p['wholesaleINR']
                    if p.get('category'):
                        sd_item['category'] = p['category']
                    if p.get('subCategory'):
                        sd_item['subCategory'] = p['subCategory']
                    sd_item['plating'] = p['plating']
                    sd_item['primaryImg'] = p['primaryImg']
                    sd_item['hoverImg'] = p['hoverImg']
                    sd_item['videoUrl'] = p['videoUrl']
                    sd_item['gallery'] = p['gallery']
                    sd_item['description'] = p['description']
                    sd_item['setContents'] = p['setContents']
                    sd_item['stoneColor'] = p['stoneColor']
                    sd_item['variantColor'] = eff_vc_sd
                    sd_item['variantHex'] = eff_vh_sd
                    sd_item['stoneSize'] = p['stoneSize']
                    sd_item['czmAddedDate'] = p.get('czmAddedDate') or existing_valid_czm_date
                    sd_item['more_details'] = p['more_details']
                    if sd_item['czmAddedDate'] and isinstance(sd_item.get('more_details'), dict) and not sd_item['more_details'].get('czmAddedDate'):
                        sd_item['more_details']['czmAddedDate'] = sd_item['czmAddedDate']
                    sd_item['disabled'] = target_disabled_val
                    sd_item['active'] = target_active_val
                    sd_item['stockStatus'] = target_inv_status
                    if is_manually_disabled:
                        sd_item['manuallyDisabled'] = True
                    sd_item['lastRefreshed'] = sync_time_iso
                    if not sd_item.get('dateAdded'):
                        sd_item['dateAdded'] = sync_time_iso
                    if int(sd_item.get('stockQty') or 0) <= 0:
                        sd_item['stockQty'] = 15

                updated_price_count += 1
        elif not p.get('isOutOfStock'):
            # UNMATCHED & LIVE: Newly discovered stock on CZMakers. Insert all fields fresh!
            c.execute("""
                INSERT OR IGNORE INTO products (
                    id, name, category, subCategory, priceINR, originalPriceINR, usdWholesale,
                    plating, primaryImg, hoverImg, videoUrl, badge, description, disabled, active, rating, reviews,
                    gallery, setContents, stoneColor, stoneSize, more_details,
                    lastRefreshed, dateAdded
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New Launch', ?, 0, 1, 4.9, 14, ?, ?, ?, ?, ?, ?, ?)
            """, (
                p['id'], p['name'], p['category'], p['subCategory'], p['priceINR'], p['originalPriceINR'],
                p['wholesaleINR'], p['plating'], p['primaryImg'], p['hoverImg'], p['videoUrl'],
                p['description'], json.dumps(p['gallery']),
                p['setContents'], p['stoneColor'], p['stoneSize'],
                json.dumps(p['more_details']),
                sync_time_iso, sync_time_iso
            ))

            c.execute("""
                INSERT OR IGNORE INTO inventory (
                    id, productName, sku, category, subCategory, stockQty, lowStockThreshold, status, usdWholesale, lastRefreshed, dateAdded
                ) VALUES (?, ?, ?, ?, ?, 15, 3, 'In Stock', ?, ?, ?)
            """, (p['id'], p['name'], p['sku'], p['category'], p['subCategory'], p['wholesaleINR'], sync_time_iso, sync_time_iso))

            new_item = {
                "id": p['id'],
                "sku": p['sku'],
                "name": p['name'],
                "category": p['category'],
                "subCategory": p['subCategory'],
                "priceINR": p['priceINR'],
                "originalPriceINR": p['originalPriceINR'],
                "usdWholesale": p['wholesaleINR'],
                "rating": 4.9,
                "reviews": 14,
                "plating": p['plating'],
                "availableFinishes": ["24K Gold", "Rose Gold", "Rhodium Silver"],
                "badge": "New Launch",
                "disabled": 0,
                "active": 1,
                "stockStatus": "In Stock",
                "stockQty": 15,
                "primaryImg": p['primaryImg'],
                "hoverImg": p['hoverImg'],
                "videoUrl": p['videoUrl'],
                "gallery": p['gallery'],
                "description": p['description'],
                "setContents": p['setContents'],
                "stoneColor": p['stoneColor'],
                "variantColor": p.get('variantColor') or p['stoneColor'],
                "variantHex": p.get('variantHex') or '#e5e7eb',
                "stoneSize": p['stoneSize'],
                "czmAddedDate": p.get('czmAddedDate') or datetime.utcnow().strftime('%Y-%m-%d'),
                "more_details": p['more_details'],
                "lastRefreshed": sync_time_iso,
                "dateAdded": sync_time_iso
            }
            sd_products.append(new_item)
            sd_by_id[p['id']] = new_item
            if srv_sku:
                sd_by_sku[srv_sku] = new_item
            existing_db_products[p['id']] = new_item
            existing_db_products[raw_pid] = new_item
            inventory_by_id[p['id']] = new_item
            inventory_by_id[raw_pid] = new_item
            sd_by_id[p['id']] = new_item
            sd_by_id[raw_pid] = new_item
            matched_existing_ids.add(p['id'])
            matched_existing_ids.add(raw_pid)
            if srv_sku:
                existing_by_sku[srv_sku] = p['id']
                sd_by_sku[srv_sku] = new_item
                if srv_sku.startswith('SRV-'):
                    existing_by_sku[srv_sku[4:]] = p['id']
                    sd_by_sku[srv_sku[4:]] = new_item
            if model_sku:
                existing_by_sku[model_sku] = p['id']
                existing_by_sku[f"SRV-{model_sku}"] = p['id']
                sd_by_sku[model_sku] = new_item
                sd_by_sku[f"SRV-{model_sku}"] = new_item
            new_added_count += 1
            new_added_ids.append(p['id'])
        else:
            # UNMATCHED & Out of Stock on CZMakers: insert as disabled / Out of Stock
            c.execute("""
                INSERT OR IGNORE INTO products (
                    id, name, category, subCategory, priceINR, originalPriceINR, usdWholesale,
                    plating, primaryImg, hoverImg, videoUrl, badge, description, disabled, active, rating, reviews,
                    gallery, setContents, stoneColor, stoneSize, more_details,
                    lastRefreshed, dateAdded
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, 0, 4.9, 14, ?, ?, ?, ?, ?, ?, ?)
            """, (
                p['id'], p['name'], p['category'], p['subCategory'], p['priceINR'], p['originalPriceINR'],
                p['wholesaleINR'], p['plating'], p['primaryImg'], p['hoverImg'], p['videoUrl'],
                p['description'], json.dumps(p['gallery']),
                p['setContents'], p['stoneColor'], p['stoneSize'],
                json.dumps(p['more_details']),
                sync_time_iso, sync_time_iso
            ))

            c.execute("""
                INSERT OR IGNORE INTO inventory (
                    id, productName, sku, category, subCategory, stockQty, lowStockThreshold, status, usdWholesale, lastRefreshed, dateAdded
                ) VALUES (?, ?, ?, ?, ?, 0, 3, 'Out of Stock', ?, ?, ?)
            """, (p['id'], p['name'], p['sku'], p['category'], p['subCategory'], p['wholesaleINR'], sync_time_iso, sync_time_iso))

            new_item = {
                "id": p['id'],
                "sku": p['sku'],
                "name": p['name'],
                "category": p['category'],
                "subCategory": p['subCategory'],
                "priceINR": p['priceINR'],
                "originalPriceINR": p['originalPriceINR'],
                "usdWholesale": p['wholesaleINR'],
                "rating": 4.9,
                "reviews": 14,
                "plating": p['plating'],
                "availableFinishes": ["24K Gold", "Rose Gold", "Rhodium Silver"],
                "badge": "",
                "disabled": 1,
                "active": 0,
                "stockStatus": "Out of Stock",
                "stockQty": 0,
                "primaryImg": p['primaryImg'],
                "hoverImg": p['hoverImg'],
                "videoUrl": p['videoUrl'],
                "gallery": p['gallery'],
                "description": p['description'],
                "setContents": p['setContents'],
                "stoneColor": p['stoneColor'],
                "variantColor": p.get('variantColor') or p['stoneColor'],
                "variantHex": p.get('variantHex') or '#e5e7eb',
                "stoneSize": p['stoneSize'],
                "czmAddedDate": p.get('czmAddedDate') or "",
                "more_details": p['more_details'],
                "lastRefreshed": sync_time_iso,
                "dateAdded": sync_time_iso
            }
            sd_products.append(new_item)
            sd_by_id[p['id']] = new_item
            sd_by_id[raw_pid] = new_item
            existing_db_products[p['id']] = new_item
            existing_db_products[raw_pid] = new_item
            inventory_by_id[p['id']] = new_item
            inventory_by_id[raw_pid] = new_item
            matched_existing_ids.add(p['id'])
            matched_existing_ids.add(raw_pid)
            if srv_sku:
                sd_by_sku[srv_sku] = new_item
                existing_by_sku[srv_sku] = p['id']
                if srv_sku.startswith('SRV-'):
                    existing_by_sku[srv_sku[4:]] = p['id']
                    sd_by_sku[srv_sku[4:]] = new_item
            if model_sku:
                sd_by_sku[model_sku] = new_item
                sd_by_sku[f"SRV-{model_sku}"] = new_item
                existing_by_sku[model_sku] = p['id']
                existing_by_sku[f"SRV-{model_sku}"] = p['id']
            out_of_stock_count += 1
            new_added_ids.append(p['id'])

    conn.commit()
    tracker.stats["updated"] = updated_price_count
    tracker.stats["added"] = new_added_count
    tracker.stats["priceAnomaliesBlocked"] = price_anomaly_blocked_count
    tracker.log(f"✓ Stock matched & synced: {updated_price_count} existing pieces refreshed, {new_added_count} new stock arrivals added.")
    if price_anomaly_blocked_count > 0:
        tracker.log(f"🛡️ Pricing Guardrail: Blocked {price_anomaly_blocked_count} abnormal price change(s) and preserved verified catalog prices.")

    # ─── STEP 3: Handle Unmatched Stock (Mark as Out of Stock) ──────────
    tracker.log("🔍 Identifying stock not matching CZMakers live website data...")
    canonical_existing_ids = set()
    for d in (existing_db_products, inventory_by_id, sd_by_id):
        for k, v in d.items():
            cid = str(v.get('id') or k).strip()
            if cid:
                canonical_existing_ids.add(cid)

    def is_id_matched(db_id):
        raw = db_id[4:] if db_id.startswith('czm_') else db_id
        return (
            db_id in matched_existing_ids
            or raw in matched_existing_ids
            or f"czm_{raw}" in matched_existing_ids
        )

    # If a specific category or subcategory was scanned, only evaluate existing products in that scope!
    if target_cat and target_cat not in ('all', ''):
        if is_main_family_target:
            scanned_cat_defs = {canonical_cat.lower()}
            unmatched_db_ids = [
                db_id for db_id in canonical_existing_ids
                if not is_id_matched(db_id)
                and (
                    str(existing_db_products.get(db_id, {}).get('category', '')).lower() in scanned_cat_defs
                    or str(inventory_by_id.get(db_id, {}).get('category', '')).lower() in scanned_cat_defs
                    or str(sd_by_id.get(db_id, {}).get('category', '')).lower() in scanned_cat_defs
                )
            ]
        else:
            scanned_subcat_defs = {c[2].lower() for c in category_list}
            unmatched_db_ids = [
                db_id for db_id in canonical_existing_ids
                if not is_id_matched(db_id)
                and (
                    str(existing_db_products.get(db_id, {}).get('subCategory', '')).lower() in scanned_subcat_defs
                    or str(inventory_by_id.get(db_id, {}).get('subCategory', '')).lower() in scanned_subcat_defs
                    or str(sd_by_id.get(db_id, {}).get('subCategory', '')).lower() in scanned_subcat_defs
                )
            ]
        tracker.log(f"  Filtering evaluation to {len(unmatched_db_ids)} pieces in scope '{category}'...")
    else:
        unmatched_db_ids = [
            db_id for db_id in canonical_existing_ids
            if not is_id_matched(db_id)
        ]

    missing_to_mark = []
    if unmatched_db_ids and mark_unmatched_oos:
        tracker.log(f"  Evaluating {len(unmatched_db_ids)} pieces whose data was not matched as per CZMakers website in current run...")
        if verify_unseen:
            tracker.log(f"  Verifying availability directly on https://czmakers.com for {len(unmatched_db_ids)} unmatched pieces...")
            opener = get_czm_opener(ssl_ctx)
            def check_single_avail(db_id):
                pid = db_id.replace('czm_', '')
                url = f"{BASE_URL}/product/{pid}/slug"
                try:
                    with opener.open(urllib.request.Request(url, headers=HEADERS), timeout=10) as resp:
                        final_url = resp.geturl()
                        if "/product/" not in final_url or final_url.rstrip("/") == BASE_URL:
                            return db_id, False
                        h = resp.read().decode('utf-8', errors='ignore').lower()
                        if "product not found" in h or "no product found" in h or "out of stock" in h or "sold out" in h:
                            return db_id, False
                        if "add to cart" not in h and "add-to-cart" not in h:
                            return db_id, False
                        return db_id, True
                except Exception:
                    return db_id, False

            with ThreadPoolExecutor(max_workers=AVAIL_CHECK_WORKERS) as executor:
                futures = {executor.submit(check_single_avail, db_id): db_id for db_id in unmatched_db_ids}
                for f in as_completed(futures):
                    try:
                        db_id, is_live = f.result()
                        if not is_live:
                            missing_to_mark.append(db_id)
                    except Exception:
                        pass
        else:
            # ─── TRIPLE-LAYER CATEGORY COLLAPSE & OOS CIRCUIT BREAKER ─────────
            # 1. Per-Subcategory 50% Collapse Floor: if a subcategory returned <50% of its currently
            #    active items, refuse to mark missing pieces OOS (partial timeout / upstream hiccup).
            active_by_sub = {}
            active_by_cat = {}
            total_active_catalog = 0
            for _p in (sd_products or []):
                if not isinstance(_p, dict):
                    continue
                if _p.get('disabled') or _p.get('active') in (0, False) or str(_p.get('stockStatus') or '').lower() in ('out of stock', 'out_of_stock', 'disabled'):
                    continue
                total_active_catalog += 1
                _ck = str(_p.get('category') or '').strip().lower()
                _sk = str(_p.get('subCategory') or '').strip().lower()
                if _ck:
                    active_by_cat[_ck] = active_by_cat.get(_ck, 0) + 1
                if _sk:
                    active_by_sub[_sk] = active_by_sub.get(_sk, 0) + 1

            safe_exhausted_subs = set(fully_exhausted_subcategories)
            safe_exhausted_cats = set(fully_exhausted_categories)
            for _sub_k, _exist_cnt in active_by_sub.items():
                if _exist_cnt >= 10:
                    _scan_cnt = subcategory_scan_counts.get(_sub_k, 0)
                    if _sub_k in safe_exhausted_subs and _scan_cnt < (_exist_cnt * 0.50):
                        safe_exhausted_subs.discard(_sub_k)
                        failed_subcategories.add(_sub_k)
                        tracker.log(
                            f"  🛡️ SUBCATEGORY COLLAPSE GUARD: '{_sub_k}' returned only {_scan_cnt}/{_exist_cnt} (<50%) — preserving all existing stock!"
                        )
            for _fam_k, _fam_subs in family_subcategories_map.items():
                if _fam_k in safe_exhausted_cats and (_fam_subs & failed_subcategories):
                    safe_exhausted_cats.discard(_fam_k)

            # 2. Only consider products whose exact subcategory OR fully-intact parent category was cleanly exhausted
            if mode == "complete_refresh" and (max_pages == 0) and (not target_cat or target_cat == 'all') and not failed_subcategories:
                missing_to_mark = unmatched_db_ids
            else:
                missing_to_mark = [
                    db_id for db_id in unmatched_db_ids
                    if (
                        str(existing_db_products.get(db_id, {}).get('subCategory', '')).strip().lower() in safe_exhausted_subs
                        or str(sd_by_id.get(db_id, {}).get('subCategory', '')).strip().lower() in safe_exhausted_subs
                        or (
                            not str(existing_db_products.get(db_id, {}).get('subCategory', '') or sd_by_id.get(db_id, {}).get('subCategory', '')).strip()
                            and (
                                str(existing_db_products.get(db_id, {}).get('category', '')).strip().lower() in safe_exhausted_cats
                                or str(sd_by_id.get(db_id, {}).get('category', '')).strip().lower() in safe_exhausted_cats
                            )
                        )
                    )
                ]

            # 3. Global & Per-Category OOS Circuit Breaker: never allow >25% of live catalog
            #    or >50% of any core category to be disabled in a single automated refresh!
            if missing_to_mark and total_active_catalog >= 200:
                cat_drops = {}
                active_missing_cnt = 0
                for _mid in missing_to_mark:
                    _ref = sd_by_id.get(_mid) or existing_db_products.get(_mid) or {}
                    if _ref.get('disabled') or _ref.get('active') in (0, False) or str(_ref.get('stockStatus') or '').lower() in ('out of stock', 'out_of_stock', 'disabled'):
                        continue
                    active_missing_cnt += 1
                    _ck = str(_ref.get('category') or '').strip().lower()
                    if _ck:
                        cat_drops[_ck] = cat_drops.get(_ck, 0) + 1

                # Block any individual category dropping >50%
                blocked_cats = set()
                for _ck, _drop_cnt in cat_drops.items():
                    _base_cnt = active_by_cat.get(_ck, 0)
                    if _base_cnt >= 20 and _drop_cnt > (_base_cnt * 0.50):
                        blocked_cats.add(_ck)
                        tracker.log(
                            f"  🚨 CATEGORY OOS CIRCUIT BREAKER: Blocked disabling {_drop_cnt}/{_base_cnt} active '{_ck}' pieces (>50% drop)!"
                        )
                if blocked_cats:
                    missing_to_mark = [
                        _mid for _mid in missing_to_mark
                        if str((sd_by_id.get(_mid) or existing_db_products.get(_mid) or {}).get('category') or '').strip().lower() not in blocked_cats
                    ]
                    active_missing_cnt = sum(
                        1 for _mid in missing_to_mark
                        if not ((sd_by_id.get(_mid) or existing_db_products.get(_mid) or {}).get('disabled'))
                        and str((sd_by_id.get(_mid) or existing_db_products.get(_mid) or {}).get('stockStatus') or '').lower() not in ('out of stock', 'out_of_stock', 'disabled')
                    )

                if active_missing_cnt > (total_active_catalog * 0.25):
                    tracker.log(
                        f"  🚨 GLOBAL OOS CIRCUIT BREAKER TRIGGERED: Attempted to mark {active_missing_cnt}/{total_active_catalog} (>25%) active products Out of Stock in one run! "
                        f"FREEZING OOS sweep — preserving 100% of live inventory."
                    )
                    try:
                        c.execute("""
                            INSERT INTO audit_log (id, employeeName, action, targetType, targetId, details)
                            VALUES (?, 'Stock Co-Worker Agent', 'OOS Circuit Breaker Triggered', 'Catalog & Inventory', 'czmakers.com', ?)
                        """, (f"log_oos_guard_{int(time.time())}", f"Froze OOS sweep of {active_missing_cnt}/{total_active_catalog} active products due to upstream timeout/collapse."))
                        conn.commit()
                    except Exception:
                        pass
                    missing_to_mark = []

            tracker.log(f"  Safeguard active: Preserving stock status for {len(unmatched_db_ids) - len(missing_to_mark)} unscanned/protected products in catalog.")

    if missing_to_mark:
        # Exclude manually disabled products from having their 'Disabled' status overwritten to 'Out of Stock'
        missing_oos_only = [mid for mid in missing_to_mark if str(mid) not in manually_disabled_ids]
        if missing_oos_only:
            tracker.log(f"🔴 Marking {len(missing_oos_only)} non-matching pieces as Out of Stock (inventory preserved, never deleted)...")
            batch_size = 500
            for i in range(0, len(missing_oos_only), batch_size):
                batch = missing_oos_only[i:i + batch_size]
                placeholders = ','.join('?' for _ in batch)
                c.execute(f"UPDATE products SET disabled = 1, active = 0, lastRefreshed = ? WHERE id IN ({placeholders})", [sync_time_iso] + batch)
                c.execute(f"UPDATE products SET badge = '' WHERE badge = 'New Launch' AND id IN ({placeholders})", batch)
                c.execute(f"UPDATE inventory SET status = 'Out of Stock', stockQty = 0, lastRefreshed = ? WHERE id IN ({placeholders})", [sync_time_iso] + batch)
            conn.commit()

            missing_set = set(missing_oos_only)
            for item in sd_products:
                if str(item.get('id')) in missing_set:
                    item['stockStatus'] = 'Out of Stock'
                    item['stockQty'] = 0
                    item['disabled'] = 1
                    item['active'] = 0
                    item['lastRefreshed'] = sync_time_iso
                    if item.get('badge') == 'New Launch':
                        item['badge'] = ''

            out_of_stock_count += len(missing_oos_only)
            tracker.log(f"🔴 Successfully marked {len(missing_oos_only)} non-matching pieces as Out of Stock.")

    tracker.stats["outOfStock"] = out_of_stock_count

    # ─── STEP 3.5: Disable products in admin-disabled categories/collections by default ─
    enforce_disabled_categories_on_refresh(conn=conn, sd=sd, sd_products=sd_products, tracker=tracker)

    # ─── STEP 3.5b: Final Manual-Disable Preservation Guard ───────────────────────
    # Re-assert disabled=1, active=0, manuallyDisabled=1, status='Disabled' for every
    # admin-disabled piece so no sync path (including complete_refresh) can ever reactivate it.
    if manually_disabled_ids:
        preserved_sd_cnt = 0
        preserved_db_ids = set(manually_disabled_canonical)
        for item in sd_products:
            if not isinstance(item, dict):
                continue
            iid = str(item.get('id') or '').strip()
            isku = str(item.get('sku') or '').strip().upper()
            if iid in manually_disabled_ids or (isku and isku in manually_disabled_ids) or item.get('manuallyDisabled'):
                item['disabled'] = 1
                item['active'] = 0
                item['stockStatus'] = 'Disabled'
                item['manuallyDisabled'] = True
                if item.get('badge') == 'New Launch':
                    item['badge'] = ''
                if iid:
                    preserved_db_ids.add(iid)
                preserved_sd_cnt += 1
        if preserved_db_ids:
            p_list = list(preserved_db_ids)
            for i in range(0, len(p_list), 400):
                batch = p_list[i:i + 400]
                ph = ','.join('?' for _ in batch)
                c.execute(f"UPDATE products SET disabled = 1, active = 0, manuallyDisabled = 1, badge = CASE WHEN badge = 'New Launch' THEN '' ELSE badge END WHERE id IN ({ph})", batch)
                c.execute(f"UPDATE inventory SET status = 'Disabled' WHERE id IN ({ph})", batch)
            conn.commit()
        tracker.log(f"🔒 Final manual-disable guard verified: {preserved_sd_cnt} admin-disabled product(s) remain strictly disabled.")

    # ─── STEP 3.6: Pull & Resize Product Images for Fast Storefront Loading ─
    if not check_stop_requested():
        sync_and_resize_product_images(sd_products=sd_products, ssl_ctx=ssl_ctx, tracker=tracker)

    # ─── STEP 3.7: Reconcile Design Variant Groups & Gemstone Swatch Colors ─
    try:
        reconcile_variant_groups_and_colors(conn=conn, sd_products=sd_products, tracker=tracker)
    except Exception as e:
        tracker.log(f"⚠ Variant color reconciliation notice: {e}")

    # ─── STEP 3.75: Enforce 100% Globally Unique Product & Design-Group Names ─
    try:
        ensure_catalog_unique_names(
            conn=conn,
            sd_products=sd_products,
            tracker=tracker,
            avoid_names_lower=prior_wipe_names if prior_wipe_names else None,
            seed_nonce=sync_time_iso if prior_wipe_names else "",
        )
    except Exception as e:
        tracker.log(f"⚠ Unique luxury naming enforcement notice: {e}")

    # ─── STEP 3.8: Refresh Homepage New Launch (FIFO), Trending & Best Sellers ─
    tracker.log("✨ Rotating Homepage New Launch arrivals, Trending & Best Sellers curations...")
    new_launch_capacity = int(sd.get('settings', {}).get('newLaunchCapacity', 30))
    retained_nl, demoted_nl = enforce_new_launch_fifo(
        conn=conn,
        sd_products=sd_products,
        new_launch_capacity=new_launch_capacity,
        newly_added_ids=new_added_ids
    )
    tracker.log(
        f"✨ New Launch FIFO rotation complete: {retained_nl} newest designs active in 'New Launch', "
        f"{demoted_nl} older pieces rotated out (Capacity: {new_launch_capacity} designs)."
    )
    try:
        refresh_homepage_curations(conn=conn, sd_products=sd_products, tracker=tracker)
    except Exception as e:
        tracker.log(f"⚠ Homepage curation refresh notice: {e}")

    # ─── STEP 3.9: Pre-Cache Homepage Product Videos & Verify Hover Photos ─
    if not check_stop_requested():
        try:
            sync_homepage_product_videos(conn=conn, sd_products=sd_products, ssl_ctx=ssl_ctx, tracker=tracker)
        except Exception as e:
            tracker.log(f"⚠ Homepage video pre-cache notice: {e}")

    # ─── STEP 4: Sort Latest Designs First & Atomically Save store-data.json ───
    tracker.log("🔄 Ordering catalog (Latest Designs first in every category) & saving store-data.json...")
    if os.path.exists(STORE_DATA_PATH):
        existing_sd_count = len(sd.get('products', []))
        if len(sd_products) == 0 and existing_sd_count > 0:
            tracker.log(f"🛑 SAFETY HALT: Refusing to overwrite store-data.json with 0 products when {existing_sd_count} products exist! Catalog preserved.")
        else:
            try:
                sd_products = [p for p in sd_products if str(p.get('category', '')).lower() not in BYPASS_CATEGORIES]
                for item in sd_products:
                    if isinstance(item, dict) and not item.get('czmAddedDate'):
                        vd = extract_valid_design_date(item)
                        if vd:
                            item['czmAddedDate'] = vd
                sd_products.sort(key=latest_design_sort_key, reverse=True)
                sd['products'] = sd_products
                if 'categories' in sd and isinstance(sd['categories'], list):
                    sd['categories'] = [c for c in sd['categories'] if (c.get('slug') if isinstance(c, dict) else str(c)).lower() not in BYPASS_CATEGORIES]
                if 'settings' in sd:
                    sd['settings']['lastStockSync'] = datetime.utcnow().isoformat() + "Z"

                sd_tmp = f"{STORE_DATA_PATH}.tmp.{os.getpid()}"
                with open(sd_tmp, 'w', encoding='utf-8') as f:
                    json.dump(sd, f, ensure_ascii=False, indent=2)
                os.replace(sd_tmp, STORE_DATA_PATH)

                # Keep store-metadata.json in sync atomically
                metadata_path = os.path.join(PROJECT_DIR, 'data', 'store-metadata.json')
                meta = {k: v for k, v in sd.items() if k != 'products'}
                meta_tmp = f"{metadata_path}.tmp.{os.getpid()}"
                with open(meta_tmp, 'w', encoding='utf-8') as mf:
                    json.dump(meta, mf, ensure_ascii=False, indent=2)
                os.replace(meta_tmp, metadata_path)

                tracker.log(f"✓ store-data.json & store-metadata.json atomically updated with {len(sd_products)} total products.")
            except Exception as e:
                tracker.log(f"⚠ store-data.json save error: {e}")

    # ─── STEP 5: Final Isolation Verification & Audit Log ──────────────
    final_ord_count, final_cust_count = verify_customer_order_isolation(conn)
    if init_ord_count != final_ord_count or init_cust_count != final_cust_count:
        conn.rollback()
        raise SystemExit(
            f"CRITICAL FAULT: Isolation breached! Orders: {init_ord_count}→{final_ord_count}, Customers: {init_cust_count}→{final_cust_count}."
        )

    # Calculate active in-stock total
    in_stock_final = c.execute("SELECT COUNT(*) FROM products WHERE disabled = 0 AND active = 1").fetchone()[0]
    tracker.stats["inStock"] = in_stock_final

    # Record audit log entry
    audit_id = f"log_sync_{int(time.time())}"
    details = (
        f"Co-Worker Sync ({mode}) as {logged_in_email}: {total_scanned_count} pieces scanned, "
        f"{updated_price_count} prices/stocks updated, {new_added_count} new arrivals added, "
        f"{out_of_stock_count} marked OOS. Orders ({final_ord_count}) & Customers ({final_cust_count}) 100% preserved."
    )
    c.execute("""
        INSERT INTO audit_log (id, employeeName, action, targetType, targetId, details)
        VALUES (?, 'Stock Co-Worker Agent', 'CZMakers Sync', 'Catalog & Inventory', 'czmakers.com', ?)
    """, (audit_id, details))
    conn.commit()
    conn.close()

    tracker.finish(
        status="completed",
        message=f"🎉 Co-Worker Sync Completed Successfully as {logged_in_email}! {new_added_count} new arrivals, {updated_price_count} updated. Orders & Customers 100% preserved."
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description="Sorèva CZMakers Stock & Price Refresh Co-Worker Agent")
    parser.add_argument('--mode', choices=['refresh_stock', 'full_discovery', 'complete_refresh'], default='full_discovery',
                        help="Operation mode: 'full_discovery' (scans every stock across all categories), 'refresh_stock' (fast refresh), 'complete_refresh' (deletes all products and does a full fresh load)")
    parser.add_argument('--max-pages', type=int, default=0,
                        help="Maximum pages to scan per category (0 = UNLIMITED, scans every page until category ends)")
    parser.add_argument('--remove-missing', action='store_true',
                        help="Permanently delete products that are 404 on CZMakers instead of marking Out of Stock")
    parser.add_argument('--verify-unseen', action='store_true',
                        help="Directly verify HTTP 200/404 for pieces not seen during category crawl")
    parser.add_argument('--wipe-products', action='store_true',
                        help="Delete all products before loading fresh catalog")
    parser.add_argument('--mark-unmatched-oos', dest='mark_unmatched_oos', action='store_true', default=True,
                        help="Mark all unmatched/non-matching CZMakers products as Out of Stock")
    parser.add_argument('--no-mark-unmatched-oos', dest='mark_unmatched_oos', action='store_false',
                        help="Do not mark unmatched products as Out of Stock")
    parser.add_argument('--category', type=str, default='all',
                        help="Specific category or collection to refresh (e.g. 'necklaces', 'earrings', 'rings', 'bracelets', 'pendants', 'silver', 'accessories', or specific slug like 'choker-necklaces')")
    args = parser.parse_args()

    run_czm_coworker_agent(
        mode=args.mode,
        max_pages=args.max_pages,
        remove_missing=args.remove_missing,
        verify_unseen=args.verify_unseen,
        wipe_products=args.wipe_products,
        mark_unmatched_oos=args.mark_unmatched_oos,
        category=args.category
    )
