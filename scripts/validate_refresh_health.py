#!/usr/bin/env python3
"""
Sorèva Inventory Refresh Health & Zero-Loss Validator
=====================================================
Read-only automated checkpoint run before/after every CZMakers inventory refresh
or pricing/coupon update. Exits 0 on PASS, 1 on FAIL.

Usage:
    python3 scripts/validate_refresh_health.py [--root /var/www/soreva-production]
                                               [--min-orders 4]
                                               [--min-customers 10]
"""

import argparse
import json
import os
import sqlite3
import statistics
import sys
from collections import Counter, defaultdict

# Real Sorèva unit-economics constants (INR)
COURIER_COST_INR = 200.0
CUSTOMER_SHIPPING_FEE_INR = 149.0
EXPECTED_FREE_SHIPPING_INR = 1499.0
GATEWAY_FEE_RATE = 0.02575  # 2.5% Razorpay + 3% GST

PACKAGING_BY_CAT = {
    'rings': 100.0,
    'earrings': 100.0,
    'wristwear': 120.0,
    'pendants': 120.0,
    'necklace': 150.0,
    'necklaces': 150.0,
}

# Expected launch-pricing median sanity bounds per category (catches 62x/85x spikes or /62 drops)
MEDIAN_BOUNDS_BY_CAT = {
    'rings': (400, 2500),
    'earrings': (600, 4500),
    'wristwear': (700, 5000),
    'pendants': (700, 5500),
    'necklace': (1500, 12000),
}

ABS_WHOLESALE_MIN = 30.0
ABS_WHOLESALE_MAX = 40000.0
ABS_RETAIL_MIN = 399.0
ABS_RETAIL_MAX = 75000.0
EXCLUDED_CATEGORIES = {'silver', 'accessories', '925 silver', '925-silver'}


def get_packaging_cost(category: str) -> float:
    return PACKAGING_BY_CAT.get((category or '').strip().lower(), 150.0)


def compute_net_profit(price_inr: float, wholesale_inr: float, category: str,
                       free_shipping_threshold: float, discount_inr: float = 0.0) -> float:
    """Compute Sorèva net profit in INR after all real fulfillment & gateway costs."""
    discounted_subtotal = max(0.0, price_inr - discount_inr)
    customer_shipping = 0.0 if discounted_subtotal >= free_shipping_threshold else CUSTOMER_SHIPPING_FEE_INR
    customer_paid = discounted_subtotal + customer_shipping
    gateway_fee = customer_paid * GATEWAY_FEE_RATE
    packaging = get_packaging_cost(category)
    # Net revenue received minus wholesale, packaging, full courier cost, and gateway fee
    return customer_paid - wholesale_inr - packaging - COURIER_COST_INR - gateway_fee


def validate(root_dir: str, min_orders: int = 0, min_customers: int = 0,
             min_products: int = 5000) -> int:
    errors = []
    warnings = []

    data_dir = os.path.join(root_dir, 'data')
    store_data_path = os.path.join(data_dir, 'store-data.json')
    metadata_path = os.path.join(data_dir, 'store-metadata.json')
    coupons_path = os.path.join(data_dir, 'coupons.json')
    db_path = os.path.join(root_dir, 'pb', 'pb_data', 'data.db')

    print(f"=== Sorèva Refresh Health Validator: {root_dir} ===")

    # 1. File existence & JSON load
    for label, path in [
        ('store-data.json', store_data_path),
        ('store-metadata.json', metadata_path),
        ('coupons.json', coupons_path),
    ]:
        if not os.path.exists(path):
            errors.append(f"Missing required file: {path}")

    if errors:
        for e in errors:
            print(f"[FAIL] {e}")
        return 1

    with open(store_data_path, 'r', encoding='utf-8') as f:
        store_data = json.load(f)
    with open(metadata_path, 'r', encoding='utf-8') as f:
        metadata = json.load(f)
    with open(coupons_path, 'r', encoding='utf-8') as f:
        coupons_file = json.load(f)

    products = store_data.get('products', [])
    settings = metadata.get('settings', store_data.get('settings', {}))
    free_shipping_inr = float(settings.get('freeShippingINR', EXPECTED_FREE_SHIPPING_INR))

    active_products = [
        p for p in products
        if not p.get('disabled') and p.get('active', True) is not False
        and (p.get('stockStatus') or '').lower() != 'out_of_stock'
    ]
    print(f"[INFO] Total products: {len(products)} | Active in-stock: {len(active_products)}")

    if len(active_products) < min_products:
        errors.append(
            f"Active in-stock product count ({len(active_products)}) is below threshold ({min_products})."
        )

    # 2. SQLite DB check (orders & customers preservation)
    if os.path.exists(db_path):
        try:
            con = sqlite3.connect(db_path, timeout=10)
            cur = con.cursor()
            tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            order_count = cur.execute("SELECT COUNT(*) FROM orders").fetchone()[0] if 'orders' in tables else 0
            cust_count = cur.execute("SELECT COUNT(*) FROM customers").fetchone()[0] if 'customers' in tables else 0
            db_prod_count = cur.execute("SELECT COUNT(*) FROM products").fetchone()[0] if 'products' in tables else 0
            con.close()
            print(f"[INFO] SQLite DB: products={db_prod_count}, orders={order_count}, customers={cust_count}")
            if min_orders and order_count < min_orders:
                errors.append(f"Orders count dropped! Found {order_count}, expected >= {min_orders}.")
            if min_customers and cust_count < min_customers:
                errors.append(f"Customers count dropped! Found {cust_count}, expected >= {min_customers}.")
        except Exception as exc:
            errors.append(f"Failed to read SQLite DB {db_path}: {exc}")
    else:
        warnings.append(f"SQLite DB not found at {db_path} (skipped DB count checks).")

    # 3. Price bounds, currency sanity (catches 62x/85x bugs), media & excluded categories
    prices_by_cat = defaultdict(list)
    out_of_bounds_retail = []
    out_of_bounds_wholesale = []
    bad_mrp = []
    excluded_active = []
    missing_img = []

    for p in active_products:
        pid = p.get('id', '?')
        cat = (p.get('category') or '').strip().lower()
        price = float(p.get('priceINR') or 0)
        mrp = float(p.get('originalPriceINR') or 0)
        wholesale = float(p.get('usdWholesale') or p.get('wholesaleINR') or 0)

        if cat in EXCLUDED_CATEGORIES:
            excluded_active.append((pid, cat))

        if not (p.get('primaryImg') or '').strip():
            missing_img.append(pid)

        if price < ABS_RETAIL_MIN or price > ABS_RETAIL_MAX:
            out_of_bounds_retail.append((pid, cat, price))

        if wholesale > 0 and (wholesale < ABS_WHOLESALE_MIN or wholesale > ABS_WHOLESALE_MAX):
            out_of_bounds_wholesale.append((pid, cat, wholesale))

        if mrp and mrp < price:
            bad_mrp.append((pid, price, mrp))

        prices_by_cat[cat].append(price)

    if out_of_bounds_retail:
        errors.append(
            f"{len(out_of_bounds_retail)} active products have retail price outside "
            f"[₹{ABS_RETAIL_MIN:.0f}, ₹{ABS_RETAIL_MAX:.0f}]. Sample: {out_of_bounds_retail[:5]}"
        )
    if out_of_bounds_wholesale:
        errors.append(
            f"{len(out_of_bounds_wholesale)} active products have wholesale outside "
            f"[₹{ABS_WHOLESALE_MIN:.0f}, ₹{ABS_WHOLESALE_MAX:.0f}]. Sample: {out_of_bounds_wholesale[:5]}"
        )
    if bad_mrp:
        errors.append(f"{len(bad_mrp)} active products have originalPriceINR < priceINR. Sample: {bad_mrp[:5]}")
    if excluded_active:
        errors.append(f"{len(excluded_active)} active products belong to excluded categories: {excluded_active[:5]}")
    if missing_img:
        warnings.append(f"{len(missing_img)} active products missing primaryImg. Sample: {missing_img[:5]}")

    for cat, (lo, hi) in MEDIAN_BOUNDS_BY_CAT.items():
        cat_prices = prices_by_cat.get(cat, [])
        if not cat_prices:
            warnings.append(f"No active products found in category '{cat}'.")
            continue
        med = statistics.median(cat_prices)
        print(f"[INFO] Category '{cat}': n={len(cat_prices)}, min=₹{min(cat_prices):.0f}, "
              f"median=₹{med:.0f}, max=₹{max(cat_prices):.0f}")
        if med < lo or med > hi:
            errors.append(
                f"Category '{cat}' median price ₹{med:.0f} outside expected sanity range "
                f"[₹{lo}, ₹{hi}] (possible currency/multiplier corruption!)."
            )

    # 4. Coupon sync check across coupons.json, store-metadata.json, store-data.json
    meta_coupons = metadata.get('coupons', [])
    sd_coupons = store_data.get('coupons', [])

    def norm_coupons(clist):
        return sorted(
            [
                (
                    (c.get('code') or '').upper(),
                    bool(c.get('active', False)),
                    float(c.get('discountPercent') or 0),
                    float(c.get('discountAmountINR') or 0),
                    float(c.get('minSpendINR') or 0),
                )
                for c in (clist or [])
            ]
        )

    if norm_coupons(coupons_file) != norm_coupons(meta_coupons) or norm_coupons(coupons_file) != norm_coupons(sd_coupons):
        errors.append(
            "Coupon mismatch across data/coupons.json, data/store-metadata.json, and data/store-data.json!"
        )

    # 5. Zero-Loss Unit Economics Stress Test (Base + Every Active Coupon)
    base_losses = []
    min_base_profit = float('inf')
    for p in active_products:
        wholesale = float(p.get('usdWholesale') or p.get('wholesaleINR') or 0)
        if wholesale <= 0:
            continue
        profit = compute_net_profit(
            float(p['priceINR']), wholesale, p.get('category', ''), free_shipping_inr, 0.0
        )
        if profit < min_base_profit:
            min_base_profit = profit
        if profit <= 0:
            base_losses.append((p.get('id'), p.get('category'), p.get('priceINR'), wholesale, round(profit, 2)))

    if base_losses:
        errors.append(
            f"BASE PRICING LOSS DETECTED on {len(base_losses)} products! Sample: {base_losses[:5]}"
        )
    else:
        print(f"[PASS] Base pricing (no coupon): 0 losses | min net profit = ₹{min_base_profit:.2f}")

    active_coupons = [c for c in coupons_file if c.get('active')]
    print(f"[INFO] Active coupons ({len(active_coupons)}): {[c.get('code') for c in active_coupons]}")
    for c in active_coupons:
        code = c.get('code', '?')
        pct = float(c.get('discountPercent') or 0)
        flat = float(c.get('discountAmountINR') or 0)
        min_spend = float(c.get('minSpendINR') or 0)

        coupon_losses = []
        min_cpn_profit = float('inf')
        tested = 0
        for p in active_products:
            wholesale = float(p.get('usdWholesale') or p.get('wholesaleINR') or 0)
            price = float(p.get('priceINR') or 0)
            if wholesale <= 0 or price < min_spend:
                continue
            tested += 1
            disc = (price * pct / 100.0) if pct > 0 else flat
            profit = compute_net_profit(price, wholesale, p.get('category', ''), free_shipping_inr, disc)
            if profit < min_cpn_profit:
                min_cpn_profit = profit
            if profit <= 0:
                coupon_losses.append((p.get('id'), p.get('category'), price, wholesale, round(disc, 2), round(profit, 2)))

        if coupon_losses:
            errors.append(
                f"COUPON LOSS DETECTED for '{code}' ({pct}% / ₹{flat}, min ₹{min_spend}): "
                f"{len(coupon_losses)} products lose money! Sample: {coupon_losses[:5]}"
            )
        else:
            min_str = f"₹{min_cpn_profit:.2f}" if tested else "N/A (0 eligible)"
            print(f"[PASS] Coupon '{code}' ({pct:.0f}% / ₹{flat:.0f}, min ₹{min_spend:.0f}): "
                  f"0 losses across {tested} eligible products | min net profit = {min_str}")

    # 6. Shipping threshold & announcements consistency
    if abs(free_shipping_inr - EXPECTED_FREE_SHIPPING_INR) > 1:
        warnings.append(
            f"freeShippingINR is ₹{free_shipping_inr:.0f} (expected ₹{EXPECTED_FREE_SHIPPING_INR:.0f})."
        )
    announcements = metadata.get('announcements', [])
    ann_text = " | ".join(a if isinstance(a, str) else str(a) for a in announcements)
    if 'BLACKFRIDAY' in ann_text.upper():
        errors.append("Stale BLACKFRIDAY promo found in announcements!")

    # 7. Homepage badge curation sanity (New Launch, Trending, Bestseller)
    badge_counts = Counter()
    badge_design_groups = defaultdict(Counter)
    for p in active_products:
        b = (p.get('badge') or '').strip()
        if b in ('New Launch', 'Trending', 'Bestseller'):
            badge_counts[b] += 1
            dg = p.get('designGroup') or p.get('baseName') or p.get('id')
            badge_design_groups[b][dg] += 1

    print(f"[INFO] Homepage curations: {dict(badge_counts)}")
    for b in ('New Launch', 'Trending', 'Bestseller'):
        if badge_counts[b] < 10:
            warnings.append(f"Homepage curation '{b}' has only {badge_counts[b]} active products (expected >= 10).")
        dupes = [dg for dg, cnt in badge_design_groups[b].items() if cnt > 2]
        if dupes:
            warnings.append(f"Homepage curation '{b}' has {len(dupes)} repeated design groups (>2 variants).")

    # Final verdict
    print("\n=== Validation Summary ===")
    for w in warnings:
        print(f"[WARN] {w}")
    if errors:
        for e in errors:
            print(f"[FAIL] {e}")
        print(f"\nRESULT: FAIL ({len(errors)} error(s), {len(warnings)} warning(s))")
        return 1

    print(f"RESULT: PASS (0 errors, {len(warnings)} warning(s))")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Validate Sorèva store health & zero-loss pricing after refresh.")
    parser.add_argument('--root', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        help="Path to soreva store root directory")
    parser.add_argument('--min-orders', type=int, default=0, help="Minimum expected orders in SQLite DB")
    parser.add_argument('--min-customers', type=int, default=0, help="Minimum expected customers in SQLite DB")
    parser.add_argument('--min-products', type=int, default=5000, help="Minimum expected active in-stock products")
    args = parser.parse_args()
    sys.exit(validate(args.root, args.min_orders, args.min_customers, args.min_products))


if __name__ == '__main__':
    main()
