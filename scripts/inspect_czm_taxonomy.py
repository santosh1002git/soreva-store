#!/usr/bin/env python3
"""
Inspect and validate CZMakers live categories against Sorèva store taxonomy.
"""

import re
import ssl
import json
import urllib.request

def inspect_czmakers_taxonomy():
    url = 'https://czmakers.com/category/cz-finger-rings?page=1'
    req = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    })
    ctx = ssl._create_unverified_context()

    try:
        with urllib.request.urlopen(req, context=ctx, timeout=25) as resp:
            html = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"Error fetching CZMakers: {e}")
        return {}

    # Extract all category links from navigation
    matches = re.findall(r'<a[^>]+href=["\']([^"\']*/category/[^"\']*)["\'][^>]*>(.*?)</a>', html, re.DOTALL | re.I)
    
    czm_cats = {}
    for href, inner in matches:
        clean = re.sub(r'<!--.*?-->', '', inner, flags=re.DOTALL)
        clean = re.sub(r'<[^>]+>', ' ', clean)
        clean = ' '.join(clean.split()).strip()
        slug = href.split('/category/')[-1].split('?')[0].strip('/')
        # Decode HTML entities
        slug = slug.replace('&amp;', '&')
        clean = clean.replace('&amp;', '&').replace('&quot;', '"').replace('&#039;', "'")
        if slug and clean and clean != "<!-- -->":
            czm_cats[slug] = clean

    print(f"==================================================")
    print(f"✨ CZMAKERS LIVE CATEGORIES DISCOVERED ({len(czm_cats)} items)")
    print(f"==================================================")
    for slug in sorted(czm_cats.keys()):
        print(f"  {slug:35} -> {czm_cats[slug]}")

    return czm_cats

if __name__ == '__main__':
    inspect_czmakers_taxonomy()
