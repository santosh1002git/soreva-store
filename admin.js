// [SORÈVA ADMIN AUTH FETCH INTERCEPTOR & 401 AUTO-RECOVERY (v103)]
(function() {
    if (typeof window === 'undefined' || !window.fetch || window.__sorevaAdminFetchWrapped) return;
    window.__sorevaAdminFetchWrapped = true;
    window.__sorevaAdmin401Handled = false;

    window.__handleExpiredAdminSession = function(reason) {
        if (window.__sorevaAdmin401Handled) return;
        window.__sorevaAdmin401Handled = true;
        try {
            sessionStorage.removeItem('soreva_admin_authenticated');
            sessionStorage.removeItem('soreva_admin_token');
        } catch (e) {}
        const loginWrapper = document.getElementById('loginWrapper');
        const adminLayout = document.getElementById('adminLayout');
        const errorBox = document.getElementById('loginErrorBox');
        const pwInput = document.getElementById('adminPassword');
        if (adminLayout) adminLayout.style.display = 'none';
        if (loginWrapper) loginWrapper.style.display = 'flex';
        if (errorBox && reason) {
            errorBox.textContent = reason;
            errorBox.style.display = 'block';
        }
        if (pwInput) {
            try { pwInput.focus(); } catch (e) {}
        }
    };

    const _origFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
        try {
            const url = (typeof input === 'string') ? input : (input && input.url ? input.url : '');
            if (url && (url.startsWith('/api/') || url.startsWith(window.location.origin + '/api/'))) {
                const opts = Object.assign({ credentials: 'same-origin' }, init || {});
                const hdrs = new Headers(opts.headers || (typeof input !== 'string' && input && input.headers ? input.headers : undefined));
                const tok = sessionStorage.getItem('soreva_admin_token') || '';
                if (tok && !hdrs.has('X-Admin-Token')) {
                    hdrs.set('X-Admin-Token', tok);
                }
                opts.headers = hdrs;
                return _origFetch(input, opts).then(resp => {
                    if (resp && resp.status === 401 && !url.includes('/api/admin/login') && !url.includes('/api/admin/logout')) {
                        if (typeof window.__handleExpiredAdminSession === 'function') {
                            window.__handleExpiredAdminSession('Your admin session expired. Please sign in again to continue.');
                        }
                    }
                    return resp;
                });
            }
        } catch (e) {}
        return _origFetch(input, init);
    };
})();

/* ==========================================================================
   SORÈVA LUXURY JEWELLERY - ADMIN CONTROL ENGINE
   Provides authentication, data synchronization, and complete CRUD operations
   for over 90% of website content.
   ========================================================================== */

let storeData = null;
let currentEditingItem = null;
let inventoryData = [];
let customersData = [];
let ordersData = [];
let databaseInfo = null;

// Default Password SHA-256 (soreva@2026)
const DEFAULT_PASSWORD_HASH = "3779c849af88128e466010f799175ce3344f2392947810fa4501766c0664d846";

function getOptimizedImgUrl(url) {
    if (!url || typeof url !== 'string') return '';
    url = url.trim();
    if (url.startsWith('/api/img/') || url.startsWith('assets/') || url.startsWith('/assets/')) return url;
    if (url.includes('/api/img/')) {
        return url.substring(url.indexOf('/api/img/'));
    }
    if (url.includes('indian-jewellery.com/core/thumb_images/product_images/')) {
        const fn = url.split('/').pop().split('?')[0];
        if (fn) return `/api/img/${fn}`;
    }
    if (url.includes('indian-jewellery.com')) {
        const fn = url.split('/').pop().split('?')[0];
        if (fn && /\.(jpg|jpeg|png|webp)$/i.test(fn)) {
            return `/api/img/${fn}`;
        }
    }
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('//')) {
        return `/api/img?url=${encodeURIComponent(url)}`;
    }
    return url;
}
window.getOptimizedImgUrl = getOptimizedImgUrl;

// ==========================================
// INITIALIZATION & AUTHENTICATION GATE
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
    checkAdminSession();
    initTabNavigation();
});

// Pure JavaScript SHA-256 implementation (works in any context, including HTTP / non-secure IPs)
function sha256Sync(ascii) {
    function rightRotate(value, amount) {
        return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    const lengthProperty = 'length';
    let i, j;
    let result = '';

    const words = [];
    const asciiBitLength = ascii[lengthProperty] * 8;

    const hash = [];
    const k = [];
    let primeCounter = 0;

    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (i = 0; i < 313; i += candidate) {
                isComposite[i] = candidate;
            }
            hash[primeCounter] = (mathPow(candidate, .5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }

    ascii += '\x80';
    while (ascii[lengthProperty] % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii[lengthProperty]; i++) {
        j = ascii.charCodeAt(i);
        if (j >> 8) return;
        words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words[lengthProperty]] = ((asciiBitLength / maxWord) | 0);
    words[words[lengthProperty]] = (asciiBitLength) | 0;

    for (j = 0; j < words[lengthProperty];) {
        const w = words.slice(j, j += 16);
        const oldHash = hash.slice(0);

        hash = hash.slice(0, 8);

        for (i = 0; i < 64; i++) {
            const i2 = i + j;
            const w15 = w[i - 15], w2 = w[i - 2];

            const a = hash[0], e = hash[4];
            const temp1 = hash[7]
                + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
                + ((e & hash[5]) ^ ((~e) & hash[6]))
                + k[i]
                + (w[i] = (i < 16) ? w[i] : (
                    w[i - 16]
                    + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
                    + w[i - 7]
                    + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
                ) | 0
                );
            const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
                + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

            hash = [(temp1 + temp2) | 0].concat(hash);
            hash[4] = (hash[4] + temp1) | 0;
        }

        for (i = 0; i < 8; i++) {
            hash[i] = (hash[i] + oldHash[i]) | 0;
        }
    }

    for (i = 0; i < 8; i++) {
        for (j = 3; j >= 0; j--) {
            const b = (hash[i] >> (8 * j)) & 255;
            result += (b < 16 ? '0' : '') + b.toString(16);
        }
    }
    return result;
}

// Calculate SHA-256 (handles both Web Crypto API in HTTPS and pure JS fallback for HTTP/IP contexts)
async function sha256(message) {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === 'function') {
        try {
            const msgBuffer = new TextEncoder().encode(message);
            const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgBuffer);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        } catch (e) {
            // Fall back to pure JS if Web Crypto digest throws
        }
    }
    return sha256Sync(message);
}

// Session Check (v103: validates live server session before unlocking dashboard)
async function checkAdminSession(skipServerVerify) {
    const isAuth = sessionStorage.getItem('soreva_admin_authenticated');
    const loginWrapper = document.getElementById('loginWrapper');
    const adminLayout = document.getElementById('adminLayout');

    if (isAuth === 'true') {
        if (!skipServerVerify) {
            try {
                const probe = await fetch('/api/database/info', { cache: 'no-store' });
                if (!probe.ok) {
                    if (typeof window.__handleExpiredAdminSession === 'function') {
                        window.__handleExpiredAdminSession('Your previous admin session expired after a security update. Please sign in again.');
                    }
                    return;
                }
            } catch (err) {
                console.warn('[Admin Session Probe]', err);
            }
        }
        window.__sorevaAdmin401Handled = false;
        if (loginWrapper) loginWrapper.style.display = 'none';
        if (adminLayout) adminLayout.style.display = 'flex';
        loadStoreData();
    } else {
        if (loginWrapper) loginWrapper.style.display = 'flex';
        if (adminLayout) adminLayout.style.display = 'none';
    }
}

// Handle Login
async function handleAdminLogin(e) {
    e.preventDefault();
    const pwInput = document.getElementById('adminPassword');
    const errorBox = document.getElementById('loginErrorBox');
    const submitBtn = document.getElementById('loginSubmitBtn');
    const password = pwInput.value.trim();

    if (!password) return;

    submitBtn.disabled = true;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Verifying...`;
    errorBox.style.display = 'none';

    try {
        let inputHash = '';
        try {
            if (typeof sha256 === 'function') {
                inputHash = await sha256(password);
            } else if (typeof sha256Sync === 'function') {
                inputHash = sha256Sync(password);
            }
        } catch (hashErr) {
            console.warn('[SHA-256 Fallback Notice]', hashErr);
            if (typeof sha256Sync === 'function') {
                inputHash = sha256Sync(password);
            }
        }

        // Try server API first
        let authenticated = false;
        try {
            const resp = await fetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    password: password, 
                    passwordHash: inputHash 
                })
            });
            if (resp.ok) {
                const res = await resp.json();
                if (res.success) {
                    authenticated = true;
                    if (res.token) {
                        sessionStorage.setItem('soreva_admin_token', res.token);
                    }
                }
            }
        } catch (err) {
            console.warn('[Admin Server API Notice]', err);
        }

        // Offline client-side auth fallback removed for security (server verification required)

        if (authenticated) {
            window.__sorevaAdmin401Handled = false;
            sessionStorage.setItem('soreva_admin_authenticated', 'true');
            checkAdminSession(true);
            showToast("Welcome to Sorèva Admin Suite!");
        } else {
            errorBox.textContent = "Incorrect administrator password. Please try again.";
            errorBox.style.display = 'block';
            pwInput.select();
        }
    } catch (err) {
        errorBox.textContent = `Authentication error: ${err.message || 'Verification failed'}`;
        errorBox.style.display = 'block';
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<i class="fa-solid fa-arrow-right-to-bracket"></i> <span>Unlock Admin Panel</span>`;
    }
}
window.handleAdminLogin = handleAdminLogin;

// Handle Logout
function handleAdminLogout() {
    if (confirm("Are you sure you want to log out of the admin session?")) {
        sessionStorage.removeItem('soreva_admin_authenticated');
        sessionStorage.removeItem('soreva_admin_token');
        fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
        checkAdminSession();
        showToast("Logged out successfully");
    }
}
window.handleAdminLogout = handleAdminLogout;

// Toggle Password Visibility
function togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    const icon = btn.querySelector('i');
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fa-regular fa-eye-slash';
    } else {
        input.type = 'password';
        icon.className = 'fa-regular fa-eye';
    }
}

// ==========================================
// DATA ENGINE (LOAD & SAVE)
// ==========================================
async function fetchLatestHeroSlides(renderAfter = true) {
    try {
        const resp = await fetch(`/api/hero-slides?t=${Date.now()}`, { cache: 'no-store' });
        if (resp.ok) {
            const data = await resp.json();
            if (data && Array.isArray(data.heroSlides) && data.heroSlides.length > 0) {
                if (storeData) {
                    storeData.heroSlides = data.heroSlides;
                }
                if (renderAfter && typeof renderHeroSlides === 'function') {
                    renderHeroSlides();
                }
                return data.heroSlides;
            }
        }
    } catch (e) {
        console.warn("[HeroSlides] Failed to fetch latest hero slides:", e);
    }
    return null;
}
window.fetchLatestHeroSlides = fetchLatestHeroSlides;

async function loadStoreData() {
    try {
        // Attempt to fetch fresh store data from server (bypass browser cache)
        const [resp, heroResp] = await Promise.all([
            fetch(`/api/store-data?t=${Date.now()}`, { cache: 'no-store' }),
            fetch(`/api/hero-slides?t=${Date.now()}`, { cache: 'no-store' }).catch(() => null)
        ]);
        if (resp.ok) {
            storeData = await resp.json();
            if (heroResp && heroResp.ok) {
                const heroJson = await heroResp.json().catch(() => null);
                if (heroJson && Array.isArray(heroJson.heroSlides) && heroJson.heroSlides.length > 0) {
                    storeData.heroSlides = heroJson.heroSlides;
                }
            }
            try {
                const cacheable = { ...storeData, products: (storeData.products || []).slice(0, 50) };
                localStorage.setItem('soreva_store_data', JSON.stringify(cacheable));
            } catch (e) {}
        } else {
            throw new Error("Server returned non-200");
        }
    } catch (err) {
        console.warn("Falling back to local storage cache:", err);
        const cached = localStorage.getItem('soreva_store_data');
        if (cached) {
            try {
                const parsed = JSON.parse(cached);
                const hasLegacyDummy = parsed && parsed.products && parsed.products.some(p => typeof p.id === 'number' || (p.primaryImg && p.primaryImg.includes('unsplash')));
                if (hasLegacyDummy) {
                    localStorage.removeItem('soreva_store_data');
                } else {
                    storeData = parsed;
                }
            } catch (e) {
                localStorage.removeItem('soreva_store_data');
            }
        }
        if (!storeData) {
            try {
                const staticResp = await fetch(`/data/store-data.json?t=${Date.now()}`, { cache: 'no-store' });
                storeData = await staticResp.json();
            } catch (e) {
                console.error("Failed to load store-data.json:", e);
            }
        }
        // Even on fallback, try to pull canonical heroSlides
        await fetchLatestHeroSlides(false);
    }

    if (storeData) {
        if (storeData.settings) {
            if (!storeData.settings.logoUrl || storeData.settings.logoUrl.includes('soreva.in')) {
                storeData.settings.logoUrl = 'assets/logo-black.png';
            }
            if (!storeData.settings.logoWhiteUrl) {
                storeData.settings.logoWhiteUrl = 'assets/logo-white.png';
            }
        }
        renderAllPanels();
        setSaveStatus(true);
    }
}

function flushAllFormsToStoreData() {
    if (!storeData) return;
    if (!storeData.settings) storeData.settings = {};

    // 1. Overview Quick Inputs
    const quickShipping = document.getElementById('quickShippingInput');
    if (quickShipping && quickShipping.value !== '') {
        const num = parseInt(quickShipping.value, 10);
        if (!isNaN(num) && num >= 0) storeData.settings.freeShippingThresholdINR = num;
    }

    const quickDomFee = document.getElementById('quickDomesticShippingFeeInput');
    if (quickDomFee && quickDomFee.value !== '') {
        const num = parseInt(quickDomFee.value, 10);
        if (!isNaN(num) && num >= 0) storeData.settings.domesticShippingFeeINR = num;
    }

    const quickDiscount = document.getElementById('quickLaunchDiscountInput');
    if (quickDiscount && quickDiscount.value !== '') {
        const num = parseInt(quickDiscount.value, 10);
        if (!isNaN(num) && num > 0 && num <= 100) {
            const coupon = (storeData.coupons || []).find(c => c.code === 'LAUNCH15');
            if (coupon) coupon.discountPercent = num;
        }
    }

    const quickSpeed = document.getElementById('quickTickerSpeedInput');
    if (quickSpeed && quickSpeed.value !== '') {
        const sec = parseFloat(quickSpeed.value);
        if (!isNaN(sec) && sec >= 1) storeData.settings.tickerSpeedMs = Math.round(sec * 1000);
    }

    // 1.5. Floating Bottom-Right Coupon Popup Settings (only flush once UI has synced from server)
    const floatPopupCheck = document.getElementById('floatingCouponPopupEnabled');
    if (floatPopupCheck && floatPopupCheck.dataset.synced === '1') {
        if (!storeData.settings.floatingCouponPopup || typeof storeData.settings.floatingCouponPopup !== 'object') {
            storeData.settings.floatingCouponPopup = {};
        }
        storeData.settings.floatingCouponPopup.enabled = !!floatPopupCheck.checked;
        const tEl = document.getElementById('floatingCouponPopupTitle');
        const sEl = document.getElementById('floatingCouponPopupSubtitle');
        const dEl = document.getElementById('floatingCouponPopupDelay');
        if (tEl && tEl.value.trim()) storeData.settings.floatingCouponPopup.title = tEl.value.trim();
        if (sEl && sEl.value.trim()) storeData.settings.floatingCouponPopup.subtitle = sEl.value.trim();
        if (dEl && dEl.value !== '') {
            const delayNum = parseInt(dEl.value, 10);
            if (!isNaN(delayNum) && delayNum >= 0) storeData.settings.floatingCouponPopup.autoOpenDelaySec = delayNum;
        }
        const tmEnEl = document.getElementById('floatingCouponTimerEnabled');
        const tmModeEl = document.getElementById('floatingCouponTimerMode');
        const tmLblEl = document.getElementById('floatingCouponTimerLabel');
        const tmMinEl = document.getElementById('floatingCouponTimerMinutes');
        const tmEndEl = document.getElementById('floatingCouponTimerEndAt');
        if (tmEnEl) storeData.settings.floatingCouponPopup.timerEnabled = !!tmEnEl.checked;
        if (tmModeEl && tmModeEl.value) storeData.settings.floatingCouponPopup.timerMode = tmModeEl.value;
        if (tmLblEl && tmLblEl.value.trim()) storeData.settings.floatingCouponPopup.timerLabel = tmLblEl.value.trim();
        if (tmMinEl && tmMinEl.value !== '') {
            const mNum = parseInt(tmMinEl.value, 10);
            if (!isNaN(mNum) && mNum >= 1) storeData.settings.floatingCouponPopup.timerMinutes = mNum;
        }
        if (tmEndEl) {
            const syncedEnd = (typeof syncCampaignEndAtHidden === 'function') ? syncCampaignEndAtHidden() : (tmEndEl.value || '');
            storeData.settings.floatingCouponPopup.timerEndAt = syncedEnd || '';
        }
    }

    // 2. Boutique Settings Panel (panel-settings)
    const storeName = document.getElementById('settingStoreName');
    if (storeName && storeName.value !== undefined) storeData.settings.storeName = storeName.value.trim();
    const tagline = document.getElementById('settingTagline');
    if (tagline && tagline.value !== undefined) storeData.settings.tagline = tagline.value.trim();
    const logoUrl = document.getElementById('settingLogoUrl');
    if (logoUrl && logoUrl.value !== undefined) storeData.settings.logoUrl = logoUrl.value.trim();
    const logoWhiteUrl = document.getElementById('settingLogoWhiteUrl');
    if (logoWhiteUrl && logoWhiteUrl.value !== undefined) storeData.settings.logoWhiteUrl = logoWhiteUrl.value.trim();
    const email = document.getElementById('settingEmail');
    if (email && email.value !== undefined) storeData.settings.contactEmail = email.value.trim();
    const phone = document.getElementById('settingPhone');
    if (phone && phone.value !== undefined) storeData.settings.contactPhone = phone.value.trim();
    const insta = document.getElementById('settingInstagram');
    if (insta && insta.value !== undefined) storeData.settings.instagramHandle = insta.value.trim();
    const gstRate = document.getElementById('settingGstRate');
    if (gstRate && gstRate.value !== '') storeData.settings.gstRate = parseFloat(gstRate.value) || 3;
    const gstEnabled = document.getElementById('settingGstEnabled');
    if (gstEnabled) storeData.settings.gstEnabled = gstEnabled.checked;
    const profitMarkup = document.getElementById('settingProfitMarkup');
    if (profitMarkup && profitMarkup.value !== '') storeData.settings.profitMarkup = parseFloat(profitMarkup.value) || 2.2;
    const profitFlat = document.getElementById('settingProfitFlat');
    if (profitFlat && profitFlat.value !== '') storeData.settings.profitFlat = parseFloat(profitFlat.value) || 0;
    if (typeof syncPricingControlsIntoStoreData === 'function') {
        syncPricingControlsIntoStoreData();
    }

    // 3. Spotlight / Brand Story Form (panel-spotlight)
    if (!storeData.spotlight) storeData.spotlight = {};
    const spotTag = document.getElementById('spotlightTagInput');
    if (spotTag && spotTag.value !== undefined) storeData.spotlight.tag = spotTag.value.trim();
    const spotTitle = document.getElementById('spotlightTitleInput');
    if (spotTitle && spotTitle.value !== undefined) storeData.spotlight.title = spotTitle.value.trim();
    const spotDesc1 = document.getElementById('spotlightDesc1Input');
    if (spotDesc1 && spotDesc1.value !== undefined) storeData.spotlight.desc1 = spotDesc1.value.trim();
    const spotDesc2 = document.getElementById('spotlightDesc2Input');
    if (spotDesc2 && spotDesc2.value !== undefined) storeData.spotlight.desc2 = spotDesc2.value.trim();
    const spotImgMain = document.getElementById('spotlightImgMainInput');
    if (spotImgMain && spotImgMain.value !== undefined) storeData.spotlight.imgMain = spotImgMain.value.trim();
    const spotImgSub = document.getElementById('spotlightImgSubInput');
    if (spotImgSub && spotImgSub.value !== undefined) storeData.spotlight.imgSub = spotImgSub.value.trim();
    const spotBadgeTitle = document.getElementById('spotlightBadgeTitleInput');
    if (spotBadgeTitle && spotBadgeTitle.value !== undefined) storeData.spotlight.badgeTitle = spotBadgeTitle.value.trim();
    const spotBadgeSub = document.getElementById('spotlightBadgeSubInput');
    if (spotBadgeSub && spotBadgeSub.value !== undefined) storeData.spotlight.badgeSub = spotBadgeSub.value.trim();

    // 4. Hero Slide Modal Form (if currently open when topbar Save All is clicked)
    const heroModal = document.getElementById('heroModalBackdrop');
    if (heroModal && heroModal.classList.contains('active')) {
        const editId = (document.getElementById('editHeroSlideId')?.value || '').trim();
        const tag = (document.getElementById('heroSlideTag')?.value || '').trim();
        const headline = (document.getElementById('heroHeadlineInput')?.value || '').trim();
        const subtitle = (document.getElementById('heroSubtitleInput')?.value || '').trim();
        const image = (document.getElementById('heroImageInput')?.value || '').trim();
        let linkUrl = (document.getElementById('heroSlideLinkUrl')?.value || '').trim();
        linkUrl = linkUrl.replace(/^https?:\/\/(dev\.)?soreva\.in\/+/i, '');
        const name = (document.getElementById('heroPieceName')?.value || '').trim();
        const finish = (document.getElementById('heroPieceFinish')?.value || '').trim();
        let productId = (document.getElementById('heroPieceProductId')?.value || '').trim();
        const pidMatch = linkUrl.match(/[?&]id=([a-zA-Z0-9_\-]+)/);
        if (pidMatch) {
            productId = pidMatch[1];
            linkUrl = `product.html?id=${productId}`;
        } else if (productId && (!linkUrl || linkUrl === 'catalog.html')) {
            linkUrl = `product.html?id=${productId}`;
        }
        const ctaText = (document.getElementById('heroCtaText')?.value || '').trim() || 'Explore Collection';
        if (!Array.isArray(storeData.heroSlides)) storeData.heroSlides = [];
        if (editId) {
            const slide = storeData.heroSlides.find(s => Number(s.id) === parseInt(editId, 10));
            if (slide) {
                if (tag) slide.tag = tag;
                if (headline) slide.headline = headline;
                if (subtitle) slide.subtitle = subtitle;
                if (image) slide.image = image;
                if (linkUrl) { slide.linkUrl = linkUrl; slide.ctaLink = linkUrl; }
                slide.ctaText = ctaText;
                if (name) slide.name = name;
                slide.finish = finish;
                slide.productId = productId;
                slide.updatedAt = Date.now();
            }
        } else if (image) {
            const newId = storeData.heroSlides.length ? Math.max(...storeData.heroSlides.map(s => Number(s.id) || 0)) + 1 : 1;
            const newSlide = {
                id: newId,
                tag: tag || `0${newId} / 08 • SIGNATURE EDIT`,
                headline: headline || 'Timeless Luxury',
                subtitle: subtitle || '',
                image,
                linkUrl: linkUrl || 'catalog.html',
                ctaLink: linkUrl || 'catalog.html',
                ctaText,
                name: name || 'Featured Piece',
                finish,
                productId,
                updatedAt: Date.now()
            };
            storeData.heroSlides.push(newSlide);
            const editIdEl = document.getElementById('editHeroSlideId');
            if (editIdEl) editIdEl.value = String(newId);
        }
    }
}
window.flushAllFormsToStoreData = flushAllFormsToStoreData;

async function saveAllStoreData(silent = false) {
    if (!storeData) {
        try {
            const resp = await fetch('/data/store-data.json');
            storeData = await resp.json();
        } catch (e) {
            showToast("Failed to initialize store configuration.");
            return;
        }
    }

    // 1. Visual feedback on Save All button immediately
    const btn = document.querySelector('.btn-save-all');
    const origHtml = btn ? btn.innerHTML : '<i class="fa-solid fa-floppy-disk"></i> <span>Save All</span>';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Saving...</span>';
    }

    setSaveStatus(false, "Saving changes...");

    // 2. Flush all active DOM form inputs across all panels into storeData
    try {
        flushAllFormsToStoreData();
    } catch (flushErr) {
        console.warn("[SaveAll] Form flush warning:", flushErr);
    }

    // 3. Save to LocalStorage safely (guard against quota exceeded)
    try {
        localStorage.setItem('soreva_store_data', JSON.stringify(storeData));
    } catch (lsErr) {
        console.warn("[SaveAll] LocalStorage quota reached or disabled:", lsErr);
    }

    let saveErrors = [];

    // 3.5. Ensure Hero Slides are either explicitly saved (if editing Hero panel/modal) or synced from server (if saving from another panel)
    try {
        const activeTabEl = document.querySelector('.tab-panel.active');
        const activeTabId = activeTabEl ? activeTabEl.id : '';
        const heroModal = document.getElementById('heroModalBackdrop');
        const isHeroActive = (activeTabId === 'panel-hero') || (heroModal && heroModal.classList.contains('active'));
        if (isHeroActive && Array.isArray(storeData.heroSlides) && storeData.heroSlides.length > 0) {
            const hsResp = await fetch('/api/admin/hero-slides/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ heroSlides: storeData.heroSlides })
            });
            if (hsResp.ok) {
                const hsJson = await hsResp.json().catch(() => null);
                if (hsJson && Array.isArray(hsJson.heroSlides)) {
                    storeData.heroSlides = hsJson.heroSlides;
                }
            }
        } else {
            await fetchLatestHeroSlides(false);
        }
    } catch (hsSyncErr) {
        console.warn("[SaveAll] Hero slides sync warning:", hsSyncErr);
    }

    // 4. Persist storeData to server disk (/api/store-data)
    try {
        const resp = await fetch('/api/store-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(storeData)
        });
        if (!resp.ok) {
            const errJson = await resp.json().catch(() => ({}));
            throw new Error(errJson.error || `HTTP ${resp.status}`);
        }
    } catch (err) {
        console.error("[SaveAll] /api/store-data failed:", err);
        saveErrors.push("Store config: " + err.message);
    }

    // 5. Also persist any active specialized panel settings if user was editing them
    try {
        const activeTabEl = document.querySelector('.tab-panel.active');
        const activeTabId = activeTabEl ? activeTabEl.id : '';

        if (activeTabId === 'panel-welcome-popup' && typeof savePopupOfferSettings === 'function') {
            await savePopupOfferSettings();
        } else if (activeTabId === 'panel-newsletter' && typeof saveNewsletterSettings === 'function') {
            await saveNewsletterSettings();
        } else if (activeTabId === 'panel-notifications' && typeof saveNotificationSettings === 'function') {
            await saveNotificationSettings();
        } else if (activeTabId === 'panel-payments' && typeof saveRazorpaySettings === 'function') {
            await saveRazorpaySettings(false);
        } else if (activeTabId === 'panel-meta-pixel' && typeof saveMetaPixelSettings === 'function') {
            await saveMetaPixelSettings(false);
        } else if (activeTabId === 'panel-google-seo' && typeof saveGoogleSeoSettings === 'function') {
            await saveGoogleSeoSettings(false);
        } else if (activeTabId === 'panel-instagram' && typeof saveInstagramSettings === 'function') {
            await saveInstagramSettings();
        }
    } catch (specialErr) {
        console.warn("[SaveAll] Secondary panel save warning:", specialErr);
    }

    // 6. Visual feedback on completion
    if (saveErrors.length === 0) {
        setSaveStatus(true, "All Changes Saved");
        if (btn) {
            btn.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #4ade80;"></i> <span>Saved!</span>';
            setTimeout(() => {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }, 1800);
        }
        if (!silent) {
            showToast("✨ All boutique changes saved to disk & live store!");
        }
    } else {
        setSaveStatus(true, "Saved with Warnings");
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
        if (!silent) {
            showToast("Warning saving to server: " + saveErrors.join(', '));
        }
    }

    // 7. Refresh metrics & counts
    if (typeof updateBadgeCounts === 'function') {
        updateBadgeCounts();
    }
}
window.saveAllStoreData = saveAllStoreData;

function setSaveStatus(saved, text) {
    const pill = document.getElementById('saveStatusPill');
    if (!pill) return;
    if (saved) {
        pill.className = "save-status-pill";
        pill.style.background = "";
        pill.style.borderColor = "";
        pill.style.color = "";
        pill.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>${text || 'All Changes Saved'}</span>`;
    } else {
        pill.className = "save-status-pill";
        pill.style.background = "rgba(197, 160, 89, 0.2)";
        pill.style.borderColor = "var(--gold)";
        pill.style.color = "var(--gold-light)";
        pill.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> <span>${text || 'Saving...'}</span>`;
    }
}
window.setSaveStatus = setSaveStatus;

// ==========================================
// TAB NAVIGATION
// ==========================================
function initTabNavigation() {
    const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const tabName = item.dataset.tab;
            switchTab(tabName);
        });
    });
}

function switchTab(tabName) {
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    });

    const titleEl = document.getElementById('currentSectionTitle');
    const titles = {
        overview: "Dashboard Overview",
        orders: "Orders & Sales Fulfillment",
        reports: "Jewellery E-Commerce Reports & India GST Filing Center",
        inventory: "Stock & Inventory Control",
        customers: "Customer Directory & CRM",
        'abandoned-carts': "Abandoned Carts & Offer Recovery",
        database: "PocketBase & SQLite Database Hub",
        hero: "Hero Slider Looks",
        products: "Product Catalog Management",
        'ai-studio': "AI Model & Multi-Angle Photoshoot Studio",
        categories: "Category Cards Showcase",
        occasions: "Shop by Occasion Curator",
        announcements: "Promotional Announcement Ticker",
        coupons: "Promo Coupons & Discount Codes",
        'welcome-popup': "Festive Offer Pop-Up & Client Email",
        newsletter: "Sorèva Circle Newsletter & Welcome Offer",
        currencies: "Currency & Exchange Rates",
        spotlight: "Brand Story & Craftsmanship",
        testimonials: "Customer Testimonials",
        instagram: "#SorèvaMoments Social Feed",
        payments: "Razorpay Payment Gateway",
        'meta-pixel': "Meta Ads & Pixel Campaign Engine",
        'google-seo': "Google SEO, Search Console & Rich Indexing",
        notifications: "Automated Order Notifications (Email & WhatsApp)",
        settings: "Boutique Settings & Security"
    };
    if (titleEl && titles[tabName]) {
        titleEl.textContent = titles[tabName];
    }

    // Trigger data refresh on tab switch
    if (tabName === 'hero') fetchLatestHeroSlides(true);
    if (tabName === 'orders') fetchOrders();
    if (tabName === 'reports' && typeof loadAdminReportsData === 'function') loadAdminReportsData();
    if (tabName === 'website-visits' && typeof loadWebsiteVisitsAnalytics === 'function') loadWebsiteVisitsAnalytics();
    if (tabName === 'inventory') fetchInventory();
    if (tabName === 'products') {
        if (typeof fetchInventory === 'function') fetchInventory();
        renderProductsTable();
        updateBadgeCounts();
    }
    if (tabName === 'customers') fetchCustomers();
    if (tabName === 'abandoned-carts' && typeof loadAbandonedCarts === 'function') loadAbandonedCarts();
    if (tabName === 'database') fetchDatabaseInfo();
    if (tabName === 'instagram') { renderInstagramGrid(); loadInstagramSettingsForm(); if (typeof loadInstagramPublishQueue === 'function') loadInstagramPublishQueue(); if (typeof loadCanvaStatus === 'function') loadCanvaStatus(); }
    if (tabName === 'settings' || tabName === 'payments') loadRazorpaySettings();
    if (tabName === 'meta-pixel' && typeof loadMetaPixelSettings === 'function') loadMetaPixelSettings();
    if (tabName === 'google-seo' && typeof loadGoogleSeoWorkspace === 'function') loadGoogleSeoWorkspace();
    if (tabName === 'notifications') loadNotificationSettings();
    if (tabName === 'welcome-popup') loadPopupOfferSettings();
    if (tabName === 'newsletter') loadNewsletterSettings();
    if (tabName === 'ai-studio' && typeof initAiStudioPanel === 'function') initAiStudioPanel();
    if (tabName === 'occasions' && typeof renderOccasionsAdmin === 'function') renderOccasionsAdmin();
    
    // Close mobile sidebar if open
    const sidebar = document.getElementById('adminSidebar');
    if (sidebar) sidebar.classList.remove('open');
}
window.switchTab = switchTab;
window.switchAdminTab = switchTab;

function toggleSidebar() {
    const sidebar = document.getElementById('adminSidebar');
    if (sidebar) sidebar.classList.toggle('open');
}

// ==========================================
// MASTER RENDER DISPATCHER
// ==========================================
function renderAllPanels() {
    if (!storeData) return;
    renderOverview();
    renderHeroSlides();
    if (typeof updateProductSubCategoryOptions === 'function') updateProductSubCategoryOptions();
    renderProductsTable();
    renderCategoriesGrid();
    if (typeof renderOccasionsAdmin === 'function') renderOccasionsAdmin();
    renderAnnouncementsList();
    renderCouponsGrid();
    renderCurrenciesTable();
    renderSpotlightForm();
    renderTestimonialsGrid();
    renderInstagramGrid();
    renderSettingsForm();
    updateBadgeCounts();

    // Fetch live database tables
    fetchInventory();
    fetchCustomers();
    fetchOrders();
    fetchDatabaseInfo();
    if (typeof loadRazorpaySettings === 'function') loadRazorpaySettings();
    if (typeof loadNotificationSettings === 'function') loadNotificationSettings();
}

function updateBadgeCounts() {
    if (!storeData) return;
    const heroCount = (storeData.heroSlides || []).length;
    const prodCount = (storeData.products || []).length;
    const catCount = (storeData.categories || []).length;
    const couponCount = (storeData.coupons || []).length;
    const reviewCount = (storeData.testimonials || []).length;

    const setBadge = (id, count) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (typeof count === 'number') ? count.toLocaleString('en-IN') : count;
    };

    setBadge('countBadgeHero', heroCount);
    setBadge('countBadgeProducts', prodCount);
    const occCount = (typeof getAdminOccasions === 'function') ? getAdminOccasions().length : 4;
    setBadge('countBadgeOccasions', occCount);
    setBadge('countBadgeCategories', catCount);
    setBadge('countBadgeCoupons', couponCount);
    setBadge('countBadgeReviews', reviewCount);

    setBadge('statTotalProducts', prodCount);
    setBadge('statHeroSlides', heroCount);
    setBadge('statCategories', catCount);
    setBadge('statCoupons', couponCount);
    setBadge('productsCountLabel', prodCount);
    setBadge('heroSlidesCountLabel', heroCount);

    const allProds = storeData.products || [];
    const oosCount = allProds.filter(p => 
        p.disabled == 1 || p.active === false || p.active === 0 || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0)
    ).length;
    const inStockCount = Math.max(0, allProds.length - oosCount);
    setBadge('oosProductBadge', oosCount);
    setBadge('invSummaryOutOfStock', oosCount);
    setBadge('inStockProductCount', inStockCount);
    setBadge('inStockProductBadge', inStockCount);
    setBadge('invSummaryInStock', inStockCount);

    if (inventoryData && inventoryData.length) {
        setBadge('countBadgeInventory', inventoryData.length);
        setBadge('inventoryCountHeader', inventoryData.length);
        const totalUnits = inventoryData.reduce((acc, i) => acc + (Number(i.stockQty) || 0), 0);
        setBadge('statTotalInventory', totalUnits);
    } else {
        setBadge('countBadgeInventory', prodCount);
        setBadge('inventoryCountHeader', prodCount);
    }
    if (customersData && customersData.length) {
        setBadge('countBadgeCustomers', customersData.length);
        setBadge('customersCountHeader', customersData.length);
        setBadge('statTotalCustomers', customersData.length);
    }
    if (ordersData && ordersData.length) {
        setBadge('countBadgeOrders', ordersData.length);
        setBadge('ordersCountHeader', ordersData.length);
        setBadge('statTotalOrders', ordersData.length);
    }
}

// ==========================================
// 1. OVERVIEW PANEL
// ==========================================
function renderOverview() {
    if (typeof loadMetaPixelSettings === 'function') loadMetaPixelSettings(false);
    if (typeof loadAbandonedCarts === 'function') loadAbandonedCarts(false, true);
    if (typeof loadWebsiteVisitsAnalytics === 'function') loadWebsiteVisitsAnalytics(false, true);
    const settings = storeData.settings || {};
    const shippingInput = document.getElementById('quickShippingInput');
    const domFeeInput = document.getElementById('quickDomesticShippingFeeInput');
    const launchDiscountInput = document.getElementById('quickLaunchDiscountInput');
    const tickerSpeedInput = document.getElementById('quickTickerSpeedInput');

    if (shippingInput) {
        shippingInput.value = (settings.freeShippingThresholdINR !== undefined && settings.freeShippingThresholdINR !== null)
            ? settings.freeShippingThresholdINR
            : 500;
    }
    if (domFeeInput) {
        domFeeInput.value = (settings.domesticShippingFeeINR !== undefined && settings.domesticShippingFeeINR !== null)
            ? settings.domesticShippingFeeINR
            : 149;
    }

    const launchCoupon = (storeData.coupons || []).find(c => c.code === 'LAUNCH15');
    if (launchDiscountInput && launchCoupon) launchDiscountInput.value = launchCoupon.discountPercent;

    if (tickerSpeedInput) tickerSpeedInput.value = (settings.tickerSpeedMs || 4500) / 1000;
}

function updateShippingThreshold(val) {
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 0) {
        if (!storeData.settings) storeData.settings = {};
        storeData.settings.freeShippingThresholdINR = num;
        saveAllStoreData(true);
        showToast(`Free shipping threshold set to ₹${num.toLocaleString('en-IN')}`);
    }
}

function updateDomesticShippingFee(val) {
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 0) {
        if (!storeData.settings) storeData.settings = {};
        storeData.settings.domesticShippingFeeINR = num;
        saveAllStoreData(true);
        showToast(`Domestic shipping fee (below threshold) set to ₹${num.toLocaleString('en-IN')}`);
    }
}

function updateLaunchDiscount(val) {
    const num = parseInt(val, 10);
    if (!isNaN(num) && num > 0 && num <= 100) {
        const coupon = storeData.coupons.find(c => c.code === 'LAUNCH15');
        if (coupon) {
            coupon.discountPercent = num;
            saveAllStoreData(true);
            showToast(`LAUNCH15 coupon discount updated to ${num}%`);
        }
    }
}

function updateTickerSpeed(val) {
    const sec = parseFloat(val);
    if (!isNaN(sec) && sec >= 1) {
        storeData.settings.tickerSpeedMs = Math.round(sec * 1000);
        saveAllStoreData(true);
        showToast(`Ticker speed set to ${sec}s`);
    }
}

// ==========================================
// 2. HERO SLIDES MANAGER
// ==========================================
function renderHeroSlides() {
    const container = document.getElementById('heroSlidesAdminList');
    if (!container) return;

    const slides = storeData.heroSlides || [];
    if (slides.length === 0) {
        container.innerHTML = `<p style="color: var(--admin-text-muted);">No hero slides found. Click 'Add New Slide' to create one.</p>`;
        return;
    }

    container.innerHTML = slides.map((slide, idx) => {
        const targetUrl = slide.linkUrl || slide.ctaLink || (slide.productId ? `product.html?id=${slide.productId}` : '');
        const imgSrc = slide.image || `assets/hero/hero-slide-${(idx % 8) + 1}.jpg`;
        return `
        <div class="hero-slide-admin-card" data-id="${slide.id}">
            <div class="slide-img-preview" onclick="inspectImageDetails('${(imgSrc || '').replace(/'/g, "\\'")}', 'heroPreviewImg', 'Hero Slide: ${(slide.name || 'Banner').replace(/'/g, "\\'")}')" style="cursor: pointer;" title="Click to inspect slide resolution & specs">
                <img src="${imgSrc}" alt="${slide.name || 'Hero slide'}">
                <span class="slide-tag-pill">${slide.tag || `Look 0${idx + 1}`}</span>
            </div>
            <div class="slide-card-body">
                <h4>${(slide.headline || '').replace(/<[^>]*>?/gm, '')}</h4>
                <p>${slide.subtitle || ''}</p>
                <div class="slide-card-meta">
                    <span>${slide.name || 'Featured Look'}</span>
                    <span style="color: var(--gold-light); font-weight: 500;">${slide.finish || 'Signature Look'}</span>
                </div>
                <div class="slide-card-link" style="margin-top: 8px; padding: 6px 10px; background: rgba(197, 160, 89, 0.08); border: 1px dashed rgba(197, 160, 89, 0.25); border-radius: var(--radius-sm); font-size: 0.78rem; display: flex; align-items: center; gap: 6px; word-break: break-all;">
                    <i class="fa-solid fa-arrow-up-right-from-square" style="color: var(--gold); font-size: 0.75rem;"></i>
                    <span style="color: var(--admin-text-muted);">Jump:</span>
                    <a href="${targetUrl || '#'}" target="_blank" onclick="event.stopPropagation();" style="color: var(--gold); text-decoration: underline;">
                        ${targetUrl || 'None set (click to edit)'}
                    </a>
                </div>
                <div class="slide-card-actions" style="margin-top: 14px;">
                    <button class="btn-admin-outline btn-sm" onclick="openHeroSlideModal(${slide.id})">
                        <i class="fa-regular fa-pen-to-square"></i> Edit
                    </button>
                    ${idx > 0 ? `<button class="btn-icon btn-sm" onclick="moveHeroSlide(${idx}, -1)" title="Move Left/Up"><i class="fa-solid fa-arrow-left"></i></button>` : ''}
                    ${idx < slides.length - 1 ? `<button class="btn-icon btn-sm" onclick="moveHeroSlide(${idx}, 1)" title="Move Right/Down"><i class="fa-solid fa-arrow-right"></i></button>` : ''}
                    <button class="btn-icon btn-delete btn-sm" onclick="deleteHeroSlide(${slide.id})" title="Delete Slide" style="margin-left: auto;">
                        <i class="fa-regular fa-trash-can"></i>
                    </button>
                </div>
            </div>
        </div>
        `;
    }).join('');

}

function openHeroSlideModal(id = null) {
    const backdrop = document.getElementById('heroModalBackdrop');
    const title = document.getElementById('heroModalTitle');
    const form = document.getElementById('heroSlideForm');
    const productSelect = document.getElementById('heroPieceProductId');

    const allProds = storeData.products || [];
    const topProds = allProds.slice(0, 150);
    const slide = id ? (storeData.heroSlides || []).find(s => Number(s.id) === Number(id)) : null;
    const currentPid = slide && slide.productId ? String(slide.productId).trim() : '';
    let extraOptionHtml = '';
    if (currentPid && !topProds.some(p => String(p.id) === currentPid)) {
        const matchedProd = allProds.find(p => String(p.id) === currentPid);
        const label = matchedProd ? `${matchedProd.name} (${matchedProd.category || 'Jewellery'})` : `Product ${currentPid}`;
        extraOptionHtml = `<option value="${currentPid}">${label}</option>`;
    }

    // Populate products dropdown
    productSelect.innerHTML = `<option value="">-- Custom Link / None --</option>` + extraOptionHtml + topProds.map(p => `
        <option value="${p.id}">${p.name} (${p.category || 'Jewellery'})</option>
    `).join('');

    if (id && slide) {
        title.textContent = "Edit Hero Slide";
        document.getElementById('editHeroSlideId').value = slide.id;
        document.getElementById('heroSlideTag').value = slide.tag || '';
        document.getElementById('heroHeadlineInput').value = slide.headline || '';
        document.getElementById('heroSubtitleInput').value = slide.subtitle || '';
        document.getElementById('heroImageInput').value = slide.image || '';
        document.getElementById('heroSlideLinkUrl').value = slide.linkUrl || slide.ctaLink || (slide.productId ? `product.html?id=${slide.productId}` : '');
        document.getElementById('heroPieceName').value = slide.name || '';
        document.getElementById('heroPieceFinish').value = slide.finish || '';
        document.getElementById('heroPieceProductId').value = slide.productId || '';
        document.getElementById('heroCtaText').value = slide.ctaText || 'Explore Collection';
        previewImg(slide.image, 'heroPreviewImg');
    } else {
        title.textContent = "Add New Hero Slide";
        form.reset();
        document.getElementById('editHeroSlideId').value = "";
        const nextNum = (storeData.heroSlides?.length || 0) + 1;
        document.getElementById('heroSlideTag').value = `0${nextNum} / 0${Math.max(8, nextNum)} • SIGNATURE EDIT`;
        document.getElementById('heroSlideLinkUrl').value = "catalog.html";
        document.getElementById('heroCtaText').value = "Explore Collection";
        previewImg('', 'heroPreviewImg');
    }

    backdrop.classList.add('active');
}

function closeHeroSlideModal() {
    document.getElementById('heroModalBackdrop').classList.remove('active');
}

async function handleSaveHeroSlide(e) {
    e.preventDefault();
    const editId = document.getElementById('editHeroSlideId').value;
    const tag = document.getElementById('heroSlideTag').value.trim();
    const headline = document.getElementById('heroHeadlineInput').value.trim();
    const subtitle = document.getElementById('heroSubtitleInput').value.trim();
    const image = document.getElementById('heroImageInput').value.trim();
    let linkUrl = document.getElementById('heroSlideLinkUrl').value.trim();
    linkUrl = linkUrl.replace(/^https?:\/\/(dev\.)?soreva\.in\/+/i, '');
    const name = document.getElementById('heroPieceName').value.trim();
    const finish = document.getElementById('heroPieceFinish').value.trim();
    let productId = document.getElementById('heroPieceProductId').value.trim();
    const pidMatch = linkUrl.match(/[?&]id=([a-zA-Z0-9_\-]+)/);
    if (pidMatch) {
        productId = pidMatch[1];
        linkUrl = `product.html?id=${productId}`;
    } else if (productId && (!linkUrl || linkUrl === 'catalog.html')) {
        linkUrl = `product.html?id=${productId}`;
    }
    const ctaText = (document.getElementById('heroCtaText')?.value || '').trim() || 'Explore Collection';
    const nowTs = Date.now();

    let savedSlideObj = null;
    if (!Array.isArray(storeData.heroSlides)) storeData.heroSlides = [];

    if (editId) {
        const slide = storeData.heroSlides.find(s => Number(s.id) === parseInt(editId, 10));
        if (slide) {
            slide.tag = tag;
            slide.headline = headline;
            slide.subtitle = subtitle;
            slide.image = image;
            slide.linkUrl = linkUrl;
            slide.ctaLink = linkUrl;
            slide.ctaText = ctaText;
            slide.name = name;
            slide.finish = finish;
            slide.productId = productId;
            slide.updatedAt = nowTs;
            savedSlideObj = slide;
        }
    }
    if (!savedSlideObj) {
        const newId = editId ? parseInt(editId, 10) : (storeData.heroSlides.length ? Math.max(...storeData.heroSlides.map(s => Number(s.id) || 0)) + 1 : 1);
        savedSlideObj = {
            id: newId,
            tag,
            headline,
            subtitle,
            image,
            linkUrl,
            ctaLink: linkUrl,
            ctaText,
            name,
            finish,
            productId,
            updatedAt: nowTs
        };
        storeData.heroSlides.push(savedSlideObj);
    }

    closeHeroSlideModal();
    renderHeroSlides();
    setSaveStatus(false, "Saving hero slide...");

    try {
        const resp = await fetch('/api/admin/hero-slides/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slide: savedSlideObj })
        });
        const res = await resp.json();
        if (resp.ok && res.success) {
            if (Array.isArray(res.heroSlides)) {
                storeData.heroSlides = res.heroSlides;
            }
            renderHeroSlides();
            setSaveStatus(true, "Hero Slide Saved");
            showToast(editId ? "Hero slide updated & saved!" : "New hero slide created & saved!");
            return;
        }
    } catch (err) {
        console.warn("[HeroSlide Save] Direct endpoint error, falling back to saveAllStoreData:", err);
    }

    await saveAllStoreData(true);
    renderHeroSlides();
    showToast(editId ? "Hero slide updated!" : "New hero slide created!");
}

function fillHeroLinkWithProduct() {
    const sel = document.getElementById('heroPieceProductId');
    if (!sel || !sel.value) {
        showToast("Please select a Linked Product first");
        return;
    }
    const linkInput = document.getElementById('heroSlideLinkUrl');
    if (linkInput) {
        linkInput.value = `product.html?id=${encodeURIComponent(sel.value)}`;
        showToast("Applied linked product URL!");
    }
}

function onHeroProductSelect(productId) {
    if (!productId) return;
    const linkInput = document.getElementById('heroSlideLinkUrl');
    if (linkInput && (!linkInput.value || linkInput.value === 'catalog.html' || linkInput.value.includes('product.html?id='))) {
        linkInput.value = `product.html?id=${encodeURIComponent(productId)}`;
    }
    const prod = (storeData.products || []).find(p => String(p.id) === String(productId));
    if (prod) {
        const nameInput = document.getElementById('heroPieceName');
        if (nameInput && !nameInput.value.trim()) {
            nameInput.value = prod.name;
        }
    }
}
window.fillHeroLinkWithProduct = fillHeroLinkWithProduct;
window.onHeroProductSelect = onHeroProductSelect;

async function moveHeroSlide(idx, delta) {
    const slides = storeData.heroSlides;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= slides.length) return;
    const temp = slides[idx];
    slides[idx] = slides[targetIdx];
    slides[targetIdx] = temp;
    slides.forEach(s => { s.updatedAt = Date.now(); });
    renderHeroSlides();
    try {
        const resp = await fetch('/api/admin/hero-slides/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ heroSlides: slides })
        });
        const res = await resp.json();
        if (resp.ok && res.success && Array.isArray(res.heroSlides)) {
            storeData.heroSlides = res.heroSlides;
            renderHeroSlides();
            setSaveStatus(true, "Hero Slides Reordered");
        }
    } catch (e) {
        await saveAllStoreData(true);
    }
    showToast("Hero slides reordered");
}

async function deleteHeroSlide(id) {
    if (confirm("Are you sure you want to delete this hero slide?")) {
        storeData.heroSlides = storeData.heroSlides.filter(s => Number(s.id) !== Number(id));
        renderHeroSlides();
        try {
            const resp = await fetch('/api/admin/hero-slides/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });
            const res = await resp.json();
            if (resp.ok && res.success && Array.isArray(res.heroSlides)) {
                storeData.heroSlides = res.heroSlides;
                renderHeroSlides();
                setSaveStatus(true, "Hero Slide Deleted");
            }
        } catch (e) {
            await saveAllStoreData(true);
        }
        showToast("Hero slide deleted");
    }
}

// ==========================================
// 3. PRODUCT CATALOG MANAGER
// ==========================================
let adminCatalogPage = 1;
const adminCatalogPageSize = 50;
let adminSelectedProductIds = new Set();
let adminCurrentFilteredProducts = [];

// Date format helper for stock refreshes & new product additions
function formatRefreshDate(isoStr) {
    if (!isoStr) return '<span style="color: var(--admin-muted); font-size: 0.8rem;">—</span>';
    try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return `<span style="color: var(--admin-muted); font-size: 0.8rem;">${isoStr}</span>`;
        const day = String(d.getDate()).padStart(2, '0');
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        const month = months[d.getMonth()];
        const year = d.getFullYear();
        let hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        const strHours = String(hours).padStart(2, '0');
        return `<span title="${isoStr}" style="white-space: nowrap;">${day} ${month} ${year}, ${strHours}:${minutes} ${ampm}</span>`;
    } catch (e) {
        return `<span style="color: var(--admin-muted); font-size: 0.8rem;">${isoStr}</span>`;
    }
}

function isRecentlyAdded(item) {
    if (!item) return false;
    // An item is newly added if it has a dateAdded property differing from baseline
    if (item.dateAdded && item.dateAdded !== '2026-10-06T01:48:39Z') {
        return true;
    }
    return false;
}

// ==========================================
// CANONICAL MASTER CATEGORIES & SUBCATEGORIES
// Matching CZMakers and Sorèva store taxonomy
// ==========================================
const MASTER_CATEGORY_SUBCATEGORIES = {
    'necklace': [
        'Necklaces', 'Traditional Necklaces', 'Bridal Necklaces',
        'Classic Necklaces', 'Collar Necklaces', 'Aurous Collection'
    ],
    'earrings': [
        'Earrings', 'Jhumka Earrings', 'Big Size Earrings', 'Medium Earrings',
        'Small Earrings', 'Tops & Studs'
    ],
    'wristwear': [
        'Wristwear', 'CZ Bangles', 'CZ Bracelets', 'Bracelets & Rings Combo'
    ],
    'rings': [
        'Finger Rings', 'CZ Finger Rings'
    ],
    'pendants': [
        'Pendants', 'CZ Pendant Sets', 'Pendants with Broad Chain', 'Pendants with Medium Chain', 'CZ Mangalsutra'
    ]
};

// ==========================================
// SUB-CATEGORY EXTRACTION & SELECT POPULATION
// ==========================================
function getDistinctSubCategories(category = 'all', source = 'products') {
    const list = source === 'inventory' ? (inventoryData || []) : (storeData?.products || []);
    const subcats = new Set();
    const normCategory = (category || 'all').toLowerCase();

    // 1. Seed with canonical master subcategories so filters & datalists are always fully populated
    if (normCategory === 'all') {
        Object.values(MASTER_CATEGORY_SUBCATEGORIES).forEach(subs => subs.forEach(s => subcats.add(s)));
    } else if (normCategory === 'wristwear' || normCategory === 'bracelets') {
        (MASTER_CATEGORY_SUBCATEGORIES['wristwear'] || []).forEach(s => subcats.add(s));
    } else if (MASTER_CATEGORY_SUBCATEGORIES[normCategory]) {
        MASTER_CATEGORY_SUBCATEGORIES[normCategory].forEach(s => subcats.add(s));
    }
    
    // 2. Also union with any distinct subcategories present in live inventory/products
    list.forEach(item => {
        const itemCat = (item.category || '').toLowerCase();
        let match = false;
        if (category === 'all') {
            match = true;
        } else if (category === 'wristwear' || category === 'bracelets') {
            match = (itemCat === 'wristwear' || itemCat === 'bracelets');
        } else if (category === 'necklace') {
            match = itemCat.includes('neck');
        } else if (category === 'earrings') {
            match = itemCat.includes('ear');
        } else if (category === 'rings') {
            match = (itemCat === 'rings' || (itemCat.includes('ring') && !itemCat.includes('ear')));
        } else if (category === 'pendants') {
            match = itemCat.includes('pendant');
        } else {
            match = itemCat === category.toLowerCase();
        }

        if (match) {
            const sub = (item.subCategory || item.sub_category || '').trim();
            if (sub && sub !== '—' && sub !== '-') {
                subcats.add(sub);
            }
        }
    });

    return Array.from(subcats).sort((a, b) => a.localeCompare(b));
}

function updateProductSubCategoryOptions(selectedVal = null) {
    const catSelect = document.getElementById('productCategoryFilter');
    const subSelect = document.getElementById('productSubCategoryFilter');
    if (!subSelect) return;
    
    const cat = catSelect ? catSelect.value : 'all';
    const currentVal = selectedVal || subSelect.value || 'all';
    const subcats = getDistinctSubCategories(cat, 'products');

    let html = '<option value="all">All Sub-Categories</option>';
    subcats.forEach(sub => {
        const isSel = (sub === currentVal) ? 'selected' : '';
        html += `<option value="${sub.replace(/"/g, '&quot;')}" ${isSel}>${sub.replace(/</g, '&lt;')}</option>`;
    });

    subSelect.innerHTML = html;
    if (subcats.includes(currentVal)) {
        subSelect.value = currentVal;
    } else {
        subSelect.value = 'all';
    }

    updateSubCategoryDatalist();
}

function updateSubCategoryDatalist(catOverride = null) {
    const datalist = document.getElementById('subCategoryDatalist');
    if (!datalist) return;
    const catSelect = document.getElementById('prodCategory');
    const cat = catOverride || (catSelect ? catSelect.value : 'all');
    const allSubs = getDistinctSubCategories(cat || 'all', 'products');
    datalist.innerHTML = allSubs.map(s => `<option value="${s.replace(/"/g, '&quot;')}">`).join('');
}

// Render subcategory <option>s for table row select or modal
function renderSubCategoryOptionsForSelect(category, currentVal) {
    const cur = (currentVal || '').trim();
    const subs = getDistinctSubCategories(category || 'wristwear', 'products');
    let html = '<option value="">— None —</option>';
    let found = false;

    subs.forEach(s => {
        const isSel = (s.toLowerCase() === cur.toLowerCase());
        if (isSel) found = true;
        html += `<option value="${s.replace(/"/g, '&quot;')}" ${isSel ? 'selected' : ''}>${s.replace(/</g, '&lt;')}</option>`;
    });

    if (cur && !found && cur !== '—' && cur !== '-') {
        html += `<option value="${cur.replace(/"/g, '&quot;')}" selected>${cur.replace(/</g, '&lt;')}</option>`;
    }

    html += '<option value="__custom__">✏️ Custom...</option>';
    return html;
}

function onProductCategoryChange() {
    updateProductSubCategoryOptions();
    filterAdminProducts();
}

function updateInventorySubCategoryOptions(selectedVal = null) {
    const catSelect = document.getElementById('inventoryCategoryFilter');
    const subSelect = document.getElementById('inventorySubCategoryFilter');
    if (!subSelect) return;

    const cat = catSelect ? catSelect.value : 'all';
    const currentVal = selectedVal || subSelect.value || 'all';
    const subcats = getDistinctSubCategories(cat, 'inventory');

    let html = '<option value="all">All Sub-Categories</option>';
    subcats.forEach(sub => {
        const isSel = (sub === currentVal) ? 'selected' : '';
        html += `<option value="${sub.replace(/"/g, '&quot;')}" ${isSel}>${sub.replace(/</g, '&lt;')}</option>`;
    });

    subSelect.innerHTML = html;
    if (subcats.includes(currentVal)) {
        subSelect.value = currentVal;
    } else {
        subSelect.value = 'all';
    }
}

function onInventoryCategoryChange() {
    updateInventorySubCategoryOptions();
    handleInventoryFilter(true);
}

function formatAdminPlatingBadge(plating) {
    const pl = (plating || 'gold').toLowerCase();
    if (pl === 'silver' || pl.includes('silver') || pl.includes('rhodium')) {
        return '<span class="badge" style="background: rgba(148, 163, 184, 0.15); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.3); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-gem" style="margin-right:3px;"></i>Rhodium Silver</span>';
    }
    if (pl === 'rosegold' || pl.includes('rose')) {
        return '<span class="badge" style="background: rgba(244, 114, 182, 0.15); color: #f472b6; border: 1px solid rgba(244, 114, 182, 0.3); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-sparkles" style="margin-right:3px;"></i>Rose Gold</span>';
    }
    if (pl === 'two-tone' || pl.includes('tone')) {
        return '<span class="badge" style="background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.3); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-circle-half-stroke" style="margin-right:3px;"></i>Two-Tone</span>';
    }
    if (pl === 'oxidised' || pl.includes('oxidi')) {
        return '<span class="badge" style="background: rgba(100, 116, 139, 0.2); color: #94a3b8; border: 1px solid rgba(100, 116, 139, 0.35); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-moon" style="margin-right:3px;"></i>Oxidised</span>';
    }
    if (pl === 'antique' || pl.includes('antique') || pl.includes('mehndi')) {
        return '<span class="badge" style="background: rgba(217, 119, 6, 0.15); color: #fbbf24; border: 1px solid rgba(217, 119, 6, 0.3); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-sun" style="margin-right:3px;"></i>Antique Mehndi</span>';
    }
    return '<span class="badge" style="background: rgba(234, 179, 8, 0.15); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.3); font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; white-space: nowrap;"><i class="fa-solid fa-coins" style="margin-right:3px;"></i>24K Gold</span>';
}

function filterAdminProducts() {
    const text = document.getElementById('productSearchFilter') ? document.getElementById('productSearchFilter').value : '';
    const cat = document.getElementById('productCategoryFilter') ? document.getElementById('productCategoryFilter').value : 'all';
    const subCat = document.getElementById('productSubCategoryFilter') ? document.getElementById('productSubCategoryFilter').value : 'all';
    const plating = document.getElementById('productPlatingFilter') ? document.getElementById('productPlatingFilter').value : 'all';
    const badge = document.getElementById('productBadgeFilter') ? document.getElementById('productBadgeFilter').value : 'all';
    const stock = document.getElementById('productStockFilter') ? document.getElementById('productStockFilter').value : 'all';
    const sort = document.getElementById('productSortFilter') ? document.getElementById('productSortFilter').value : 'default';
    const imageFilter = document.getElementById('productImageFilter') ? document.getElementById('productImageFilter').value : 'all';
    adminCatalogPage = 1;
    renderProductsTable(text, cat, badge, stock, sort, subCat, plating, imageFilter);
}

function renderProductsTable(filterText = '', filterCat = 'all', filterBadge = 'all', filterStock = 'all', filterSort = 'default', filterSubCat = 'all', filterPlating = 'all', filterImages = 'all') {
    const tbody = document.getElementById('productsAdminTbody');
    if (!tbody) return;

    if (filterBadge === 'all' && document.getElementById('productBadgeFilter')) {
        filterBadge = document.getElementById('productBadgeFilter').value || 'all';
    }
    if (filterCat === 'all' && document.getElementById('productCategoryFilter')) {
        filterCat = document.getElementById('productCategoryFilter').value || 'all';
    }
    if (filterSubCat === 'all' && document.getElementById('productSubCategoryFilter')) {
        filterSubCat = document.getElementById('productSubCategoryFilter').value || 'all';
    }
    if (filterPlating === 'all' && document.getElementById('productPlatingFilter')) {
        filterPlating = document.getElementById('productPlatingFilter').value || 'all';
    }
    if (!filterText && document.getElementById('productSearchFilter')) {
        filterText = document.getElementById('productSearchFilter').value || '';
    }
    if (filterSort === 'default' && document.getElementById('productSortFilter')) {
        filterSort = document.getElementById('productSortFilter').value || 'default';
    }
    if (filterImages === 'all' && document.getElementById('productImageFilter')) {
        filterImages = document.getElementById('productImageFilter').value || 'all';
    }

    let items = [...(storeData?.products || [])];

    if (filterStock === 'all' && document.getElementById('productStockFilter')) {
        filterStock = document.getElementById('productStockFilter').value || 'all';
    }

    if (filterStock === 'out_of_stock') {
        items = items.filter(p => p.disabled == 1 || p.active === false || p.active === 0 || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0));
    } else if (filterStock === 'in_stock') {
        items = items.filter(p => !(p.disabled == 1 || p.active === false || p.active === 0 || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0)));
    }

    if (filterCat !== 'all') {
        if (filterCat === 'wristwear' || filterCat === 'bracelets') {
            items = items.filter(p => p.category === 'wristwear' || p.category === 'bracelets');
        } else if (filterCat === 'silver') {
            items = items.filter(p => p.category === 'silver' || (p.subCategory && p.subCategory.toLowerCase().includes('silver')));
        } else {
            items = items.filter(p => p.category === filterCat);
        }
    }
    if (filterSubCat !== 'all') {
        items = items.filter(p => {
            const sub = (p.subCategory || p.sub_category || '').toLowerCase();
            return sub === filterSubCat.toLowerCase();
        });
    }
    if (filterPlating && filterPlating !== 'all') {
        items = items.filter(p => {
            const pl = (p.plating || 'gold').toLowerCase();
            if (filterPlating === 'gold') return pl.includes('gold') && !pl.includes('rose') && !pl.includes('white');
            if (filterPlating === 'silver') return pl.includes('silver') || pl.includes('rhodium');
            if (filterPlating === 'rosegold') return pl.includes('rose');
            if (filterPlating === 'two-tone') return pl.includes('two') || pl.includes('tone') || pl.includes('dual');
            if (filterPlating === 'oxidised') return pl.includes('oxidi') || pl.includes('black');
            if (filterPlating === 'antique') return pl.includes('antique') || pl.includes('mehndi');
            return pl === filterPlating.toLowerCase();
        });
    }
    if (filterBadge !== 'all') {
        if (filterBadge === 'none') {
            items = items.filter(p => !p.badge || !p.badge.trim());
        } else {
            items = items.filter(p => (p.badge || '').trim().toLowerCase() === filterBadge.toLowerCase());
        }
    }
    const filterOccasion = document.getElementById('productOccasionFilter') ? document.getElementById('productOccasionFilter').value : 'all';
    if (filterOccasion && filterOccasion !== 'all') {
        items = items.filter(p => {
            const pOccs = (typeof getProductOccasionsList === 'function') ? getProductOccasionsList(p) : [];
            if (filterOccasion === '__any__') return pOccs.length > 0;
            if (filterOccasion === '__none__') return pOccs.length === 0;
            return pOccs.includes(filterOccasion);
        });
    }
    if (filterImages && filterImages !== 'all') {
        items = items.filter(p => {
            const imgs = normalizeProductImages(p);
            if (filterImages === 'has_hidden') return imgs.some(i => i.visible === false);
            if (filterImages === 'multiple') return imgs.length > 1;
            if (filterImages === 'single') return imgs.length === 1;
            return true;
        });
    }
    if (filterText) {
        const q = filterText.toLowerCase();
        items = items.filter(p => 
            (p.name && p.name.toLowerCase().includes(q)) || 
            (p.subCategory && p.subCategory.toLowerCase().includes(q)) || 
            (p.sku && p.sku.toLowerCase().includes(q)) || 
            (p.id && String(p.id).toLowerCase().includes(q)) || 
            (p.description && p.description.toLowerCase().includes(q))
        );
    }

    const countLabel = document.getElementById('productsCountLabel');
    if (countLabel) countLabel.textContent = items.length.toLocaleString('en-IN');

    if (items.length === 0) {
        adminCurrentFilteredProducts = [];
        tbody.innerHTML = `<tr><td colspan="11" style="text-align: center; padding: 40px; color: var(--admin-text-muted);">No products found matching filters.</td></tr>`;
        renderTablePagination(0, 1);
        updateBulkBar();
        return;
    }

    // Sort items
    if (filterSort === 'recently_refreshed') {
        items.sort((a, b) => {
            const timeA = a.lastRefreshed ? new Date(a.lastRefreshed).getTime() : 0;
            const timeB = b.lastRefreshed ? new Date(b.lastRefreshed).getTime() : 0;
            return timeB - timeA;
        });
    } else if (filterSort === 'newest_added') {
        items.sort((a, b) => {
            const timeA = a.dateAdded ? new Date(a.dateAdded).getTime() : (a.lastRefreshed ? new Date(a.lastRefreshed).getTime() : 0);
            const timeB = b.dateAdded ? new Date(b.dateAdded).getTime() : (b.lastRefreshed ? new Date(b.lastRefreshed).getTime() : 0);
            return timeB - timeA;
        });
    } else if (filterSort === 'price_asc') {
        items.sort((a, b) => (Number(a.priceINR) || 0) - (Number(b.priceINR) || 0));
    } else if (filterSort === 'price_desc') {
        items.sort((a, b) => (Number(b.priceINR) || 0) - (Number(a.priceINR) || 0));
    } else {
        // Group by category if we are viewing 'all' and default sort
        if (filterCat === 'all' && !filterText && filterBadge === 'all' && filterSubCat === 'all') {
            items.sort((a, b) => (a.category || '').localeCompare(b.category || ''));
        }
    }

    adminCurrentFilteredProducts = items;
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / adminCatalogPageSize));
    if (adminCatalogPage > totalPages) adminCatalogPage = totalPages;
    if (adminCatalogPage < 1) adminCatalogPage = 1;

    const startIdx = (adminCatalogPage - 1) * adminCatalogPageSize;
    let pageItems = items.slice(startIdx, startIdx + adminCatalogPageSize);

    let currentRenderCategory = null;
    let html = '';

    pageItems.forEach(p => {
        if (filterCat === 'all' && !filterText && filterBadge === 'all' && filterSubCat === 'all' && p.category !== currentRenderCategory) {
            currentRenderCategory = p.category;
            html += `<tr><td colspan="11" style="background: rgba(197, 160, 89, 0.1); color: var(--gold); font-weight: bold; text-transform: uppercase; letter-spacing: 1px; padding: 12px 16px;">${currentRenderCategory || 'Uncategorized'}</td></tr>`;
        }
        
        const isDisabled = (p.disabled == 1 || p.disabled === true || p.active === false || p.active === 0 || String(p.stockStatus || '').toLowerCase() === 'disabled');
        const isOutOfStock = isDisabled || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0);
        const opacity = isOutOfStock ? '0.55' : '1';
        const isSelected = adminSelectedProductIds.has(String(p.id));
        const badgeVal = (p.badge || '').trim();
        const knownBadges = ['Sorèva Exclusive', 'Trending', 'New Launch', 'Bestseller'];
        const isCustom = badgeVal && !knownBadges.includes(badgeVal);

        const prodImgs = normalizeProductImages(p);
        const totalImgs = prodImgs.length;
        const visibleImgs = prodImgs.filter(i => i.visible !== false).length;
        const hiddenImgs = totalImgs - visibleImgs;
        const optPrimary = getOptimizedImgUrl(p.primaryImg || (prodImgs[0]?.url || ''));
        
        html += `
        <tr style="opacity: ${opacity};" id="row_prod_${p.id}">
            <td style="text-align: center;">
                <input type="checkbox" class="prod-row-checkbox" value="${p.id}" ${isSelected ? 'checked' : ''} onchange="handleProductRowSelect('${p.id}', this.checked)">
            </td>
            <td>
                <div class="prod-table-media-cell" onclick="openProductImagesQuickModal('${p.id}')" title="Click to manage photos, set visibility ON/OFF, or upload">
                    <div class="prod-table-thumbs-preview">
                        <img src="${optPrimary}" alt="${(p.name || '').replace(/"/g, '&quot;')}" class="table-thumb" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
                        ${prodImgs.slice(1, 3).map(img => `
                            <img src="${getOptimizedImgUrl(img.url)}" class="table-mini-thumb ${img.visible === false ? 'is-off' : ''}" title="${img.visible === false ? 'Hidden from storefront' : 'Visible on storefront'}" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
                        `).join('')}
                        ${totalImgs > 3 ? `<span class="table-thumb-more">+${totalImgs - 3}</span>` : ''}
                    </div>
                    <button type="button" class="btn-manage-media-pill ${hiddenImgs > 0 ? 'has-hidden' : ''}" onclick="event.stopPropagation(); openProductImagesQuickModal('${p.id}')" title="Click to manage images: toggle ON/OFF, set Primary/Hover, upload custom photos">
                        <i class="fa-solid fa-photo-film"></i>
                        <span>${visibleImgs}/${totalImgs} Visible</span>
                        ${hiddenImgs > 0 ? `<span class="badge-hidden-alert">${hiddenImgs} Off</span>` : ''}
                    </button>
                </div>
            </td>
            <td>
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <strong style="color: var(--admin-text);">${(p.name || '').replace(/</g, '&lt;')}</strong>
                    ${isRecentlyAdded(p) ? '<span class="badge" style="background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); font-size: 0.68rem; padding: 1px 6px; border-radius: 4px; font-weight: 600;"><i class="fa-solid fa-sparkles"></i> New Added</span>' : ''}
                </div>
                <div style="display: flex; gap: 8px; align-items: center; margin-top: 3px; flex-wrap: wrap;">
                    <span style="color: var(--admin-text-muted); font-size: 0.78rem;">SKU: ${p.sku || p.id} • ${(p.subCategory || '').replace(/</g, '&lt;')}</span>
                    ${p.lastRefreshed ? `<span style="font-size: 0.74rem; color: #a1a1aa; background: rgba(255,255,255,0.04); padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.08);" title="Last stock refresh timestamp"><i class="fa-regular fa-clock" style="color: var(--gold); margin-right: 3px;"></i>Refreshed: ${formatRefreshDate(p.lastRefreshed)}</span>` : ''}
                </div>
                ${typeof formatAdminOccasionPillsHtml === 'function' ? formatAdminOccasionPillsHtml(p) : ''}
            </td>
            <td>
                <select class="admin-table-cat-select" data-id="${p.id}" onchange="changeProductCategory('${p.id}', this.value)" title="Change category for this piece">
                    <option value="wristwear" ${p.category === 'wristwear' ? 'selected' : ''}>Wristwear</option>
                    <option value="necklace" ${p.category === 'necklace' ? 'selected' : ''}>Necklaces</option>
                    <option value="earrings" ${p.category === 'earrings' ? 'selected' : ''}>Earrings</option>
                    <option value="rings" ${p.category === 'rings' ? 'selected' : ''}>Finger Rings</option>
                    <option value="pendants" ${p.category === 'pendants' ? 'selected' : ''}>Pendants</option>
                    ${!['wristwear', 'necklace', 'earrings', 'rings', 'pendants'].includes(p.category) && p.category ? `<option value="${p.category}" selected>${p.category}</option>` : ''}
                </select>
            </td>
            <td>
                <div class="admin-table-subcat-wrap">
                    <select class="admin-table-subcat-select" data-id="${p.id}" onchange="changeProductSubCategory('${p.id}', this.value)" title="Change subcategory for this piece">
                        ${renderSubCategoryOptionsForSelect(p.category, p.subCategory || p.sub_category)}
                    </select>
                    <button type="button" class="btn-subcat-edit" onclick="quickEditSubCategoryCustom('${p.id}')" title="Custom subcategory name">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                </div>
            </td>
            <td>
                <strong style="color: var(--gold-light);">₹${(p.priceINR || 0).toLocaleString('en-IN')}</strong>
                <div style="font-size: 0.74rem; color: #10b981; font-weight: 600; margin-top: 3px;" title="Retained CZMakers actual wholesale cost">
                    <i class="fa-solid fa-tag"></i> CZM Cost: ₹${p.usdWholesale ? Number(p.usdWholesale).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '—'}
                </div>
            </td>
            <td><span style="text-decoration: line-through; color: var(--admin-text-muted);">₹${((p.originalPriceINR || p.priceINR) || 0).toLocaleString('en-IN')}</span></td>
            <td>${formatAdminPlatingBadge(p.plating)}</td>
            <td>
                <div class="admin-badge-cell">
                    <select class="admin-badge-select" data-id="${p.id}" data-badge="${badgeVal.replace(/"/g, '&quot;')}" onchange="changeProductBadge('${p.id}', this.value)">
                        <option value="Sorèva Exclusive" ${badgeVal === 'Sorèva Exclusive' ? 'selected' : ''}>💎 Sorèva Exclusive</option>
                        <option value="Trending" ${badgeVal === 'Trending' ? 'selected' : ''}>🔥 Trending</option>
                        <option value="New Launch" ${badgeVal === 'New Launch' ? 'selected' : ''}>✨ New Launch</option>
                        <option value="Bestseller" ${badgeVal === 'Bestseller' ? 'selected' : ''}>👑 Bestseller</option>
                        <option value="" ${!badgeVal ? 'selected' : ''}>— None (No Badge) —</option>
                        ${isCustom ? `<option value="${badgeVal.replace(/"/g, '&quot;')}" selected>✏️ ${badgeVal.replace(/</g, '&lt;')}</option>` : ''}
                    </select>
                    <button class="btn-icon" onclick="quickEditBadgeCustom('${p.id}')" title="Custom badge text" style="font-size:0.7rem; padding:4px;"><i class="fa-solid fa-pen"></i></button>
                </div>
            </td>
            <td>
                ${isDisabled ? '<span class="status-badge" style="background:rgba(239,68,68,0.18);color:#f87171;border:1px solid rgba(239,68,68,0.4);"><i class="fa-solid fa-eye-slash"></i> Disabled</span>' : (isOutOfStock ? '<span class="status-badge" style="background:rgba(245,158,11,0.18);color:#fbbf24;border:1px solid rgba(245,158,11,0.4);"><i class="fa-solid fa-ban"></i> Out of Stock</span>' : '<span class="status-badge badge-green"><i class="fa-solid fa-check"></i> In Stock</span>')}
            </td>
            <td>
                <div class="table-actions">
                    <button class="btn-icon" onclick="openAiStudioForProduct('${p.id}')" title="AI Model Studio: Generate Multi-Angle Model Photos" style="color: #fbbf24; background: rgba(197, 160, 89, 0.22); border: 1px solid rgba(197, 160, 89, 0.55);">
                        <i class="fa-solid fa-wand-magic-sparkles"></i>
                    </button>
                    <button class="btn-icon" onclick="openProductImagesQuickModal('${p.id}')" title="Manage Images & Visibility (Upload, Show/Hide)" style="color: var(--gold-light); background: rgba(197, 160, 89, 0.16); border: 1px solid rgba(197, 160, 89, 0.4);">
                        <i class="fa-solid fa-photo-film"></i>
                    </button>
                    <button class="btn-icon" onclick="openImageCropStudioForProduct('${p.id}')" title="${p.imageFrame ? 'Custom Image Framing Active — Click to Adjust/Crop' : 'Crop & Reframe Product Display Image'}" style="color: ${p.imageFrame ? '#4ade80' : '#f4cdd5'}; background: ${p.imageFrame ? 'rgba(74, 222, 128, 0.14)' : 'rgba(229, 174, 184, 0.14)'}; border: 1px solid ${p.imageFrame ? 'rgba(74, 222, 128, 0.45)' : 'rgba(229, 174, 184, 0.4)'};">
                        <i class="fa-solid fa-crop-simple"></i>
                    </button>
                    <button class="btn-icon" onclick="toggleProductDisable('${p.id}')" title="${isDisabled ? 'Enable Product' : 'Disable Product'}">
                        <i class="fa-solid ${isDisabled ? 'fa-eye' : 'fa-eye-slash'}"></i>
                    </button>
                    <button class="btn-icon" onclick="openProductModal('${p.id}')" title="Edit Piece">
                        <i class="fa-regular fa-pen-to-square"></i>
                    </button>
                    <button class="btn-icon btn-delete" onclick="deleteProduct('${p.id}')" title="Delete Piece" style="${isOutOfStock ? 'color:#f87171;' : ''}">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            </td>
        </tr>
        `;
    });

    tbody.innerHTML = html;
    renderTablePagination(total, totalPages);
    updateBulkBar();
}

// Table Pagination Logic
function renderTablePagination(total, totalPages) {
    const container = document.getElementById('adminProductsPagination');
    if (!container) return;
    if (total === 0) {
        container.innerHTML = '';
        return;
    }

    const start = (adminCatalogPage - 1) * adminCatalogPageSize + 1;
    const end = Math.min(total, adminCatalogPage * adminCatalogPageSize);

    container.innerHTML = `
        <div>Showing <strong>${start}–${end}</strong> of <strong>${total.toLocaleString('en-IN')}</strong> pieces</div>
        <div style="display: flex; align-items: center; gap: 8px;">
            <button type="button" class="admin-page-btn" ${adminCatalogPage <= 1 ? 'disabled' : ''} onclick="goToAdminProductsPage(1)" title="First Page">
                <i class="fa-solid fa-angles-left"></i>
            </button>
            <button type="button" class="admin-page-btn" ${adminCatalogPage <= 1 ? 'disabled' : ''} onclick="goToAdminProductsPage(${adminCatalogPage - 1})" title="Previous Page">
                <i class="fa-solid fa-angle-left"></i> Prev
            </button>
            <span style="font-weight: 600; padding: 0 6px;">Page ${adminCatalogPage} of ${totalPages}</span>
            <button type="button" class="admin-page-btn" ${adminCatalogPage >= totalPages ? 'disabled' : ''} onclick="goToAdminProductsPage(${adminCatalogPage + 1})" title="Next Page">
                Next <i class="fa-solid fa-angle-right"></i>
            </button>
            <button type="button" class="admin-page-btn" ${adminCatalogPage >= totalPages ? 'disabled' : ''} onclick="goToAdminProductsPage(${totalPages})" title="Last Page">
                <i class="fa-solid fa-angles-right"></i>
            </button>
        </div>
    `;
}

function goToAdminProductsPage(page) {
    adminCatalogPage = page;
    const text = document.getElementById('productSearchFilter') ? document.getElementById('productSearchFilter').value : '';
    const cat = document.getElementById('productCategoryFilter') ? document.getElementById('productCategoryFilter').value : 'all';
    const subCat = document.getElementById('productSubCategoryFilter') ? document.getElementById('productSubCategoryFilter').value : 'all';
    const badge = document.getElementById('productBadgeFilter') ? document.getElementById('productBadgeFilter').value : 'all';
    const stock = document.getElementById('productStockFilter') ? document.getElementById('productStockFilter').value : 'all';
    const sort = document.getElementById('productSortFilter') ? document.getElementById('productSortFilter').value : 'default';
    renderProductsTable(text, cat, badge, stock, sort, subCat);
    const tbl = document.getElementById('productsAdminTable');
    if (tbl) tbl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Instant Badge Update
async function changeProductBadge(id, newBadge) {
    const badge = (newBadge || '').trim();
    try {
        const res = await fetch('/api/db/products/badge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, badge, employeeName: 'Admin' })
        });
        const data = await res.json();
        if (data.success) {
            const prod = (storeData.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
            if (prod) prod.badge = badge;

            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    const cp = (parsed.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
                    if (cp) cp.badge = badge;
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            const sel = document.querySelector(`.admin-badge-select[data-id="${id}"]`);
            if (sel) {
                sel.setAttribute('data-badge', badge);
                sel.value = badge;
            }

            showToast(badge ? `Product marked as "${badge}"` : 'Product badge removed');
        } else {
            showToast(data.error || 'Failed to update badge');
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    }
}

// Custom Badge Prompt
async function quickEditBadgeCustom(id) {
    const product = (storeData.products || []).find(p => String(p.id) === String(id));
    if (!product) return;
    const current = product.badge || '';
    const newBadge = prompt("Enter badge label for this piece (e.g. Sorèva Exclusive, Trending, New Launch, Bestseller, or custom text):", current);
    if (newBadge === null) return;
    await changeProductBadge(id, newBadge.trim());
    filterAdminProducts();
}

// Inline Table Category Change
async function changeProductCategory(id, newCat) {
    if (!newCat) return;
    try {
        const res = await fetch('/api/db/products/category', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, category: newCat, employeeName: 'Admin' })
        });
        const data = await res.json();
        if (data.success) {
            const prod = (storeData.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
            if (prod) {
                prod.category = newCat;
            }
            if (window.inventoryData) {
                const inv = inventoryData.find(i => String(i.id) === String(id) || String(i.sku) === String(prod?.sku));
                if (inv) inv.category = newCat;
            }
            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    const cp = (parsed.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
                    if (cp) cp.category = newCat;
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            // Immediately update the subcategory options for this row
            const subSel = document.querySelector(`.admin-table-subcat-select[data-id="${id}"]`);
            if (subSel) {
                subSel.innerHTML = renderSubCategoryOptionsForSelect(newCat, prod?.subCategory || '');
            }

            showToast(`Category updated to "${newCat}"`);
        } else {
            showToast(data.error || 'Failed to update category');
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    }
}

// Inline Table SubCategory Change
async function changeProductSubCategory(id, newSub) {
    if (newSub === '__custom__') {
        quickEditSubCategoryCustom(id);
        return;
    }
    const sub = (newSub || '').trim();
    try {
        const res = await fetch('/api/db/products/category', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, subCategory: sub, employeeName: 'Admin' })
        });
        const data = await res.json();
        if (data.success) {
            const prod = (storeData.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
            if (prod) {
                prod.subCategory = sub;
            }
            if (window.inventoryData) {
                const inv = inventoryData.find(i => String(i.id) === String(id) || String(i.sku) === String(prod?.sku));
                if (inv) inv.subCategory = sub;
            }
            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    const cp = (parsed.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
                    if (cp) cp.subCategory = sub;
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            const subSel = document.querySelector(`.admin-table-subcat-select[data-id="${id}"]`);
            if (subSel) {
                subSel.innerHTML = renderSubCategoryOptionsForSelect(prod?.category || 'wristwear', sub);
                subSel.value = sub;
            }

            showToast(sub ? `Subcategory updated to "${sub}"` : 'Subcategory cleared');
        } else {
            showToast(data.error || 'Failed to update subcategory');
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    }
}

// Quick Custom SubCategory Prompt
async function quickEditSubCategoryCustom(id) {
    const product = (storeData.products || []).find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
    if (!product) return;
    const current = product.subCategory || product.sub_category || '';
    const newSub = prompt("Enter subcategory name for this piece (e.g. CZ Bangles, Choker Necklaces, Jhumka Earrings, etc.):", current);
    if (newSub === null) {
        const subSel = document.querySelector(`.admin-table-subcat-select[data-id="${id}"]`);
        if (subSel) subSel.value = current;
        return;
    }
    await changeProductSubCategory(id, newSub.trim());
}

// Bulk Selection and Update Logic
function handleProductRowSelect(id, checked) {
    if (checked) {
        adminSelectedProductIds.add(String(id));
    } else {
        adminSelectedProductIds.delete(String(id));
    }
    updateBulkBar();
}

function toggleSelectAllProds(checked) {
    const checkboxes = document.querySelectorAll('.prod-row-checkbox');
    checkboxes.forEach(cb => {
        cb.checked = checked;
        if (checked) {
            adminSelectedProductIds.add(String(cb.value));
        } else {
            adminSelectedProductIds.delete(String(cb.value));
        }
    });
    updateBulkBar();
}

function updateBulkBar() {
    const bar = document.getElementById('adminBulkBadgeBar');
    const countEl = document.getElementById('bulkSelectedCount');
    const selectAllCb = document.getElementById('selectAllProdsCheckbox');
    const count = adminSelectedProductIds.size;
    if (countEl) countEl.textContent = count.toLocaleString('en-IN');
    if (bar) {
        bar.style.display = count > 0 ? 'flex' : 'none';
    }
    if (selectAllCb) {
        const checkboxes = document.querySelectorAll('.prod-row-checkbox');
        selectAllCb.checked = checkboxes.length > 0 && Array.from(checkboxes).every(cb => cb.checked);
    }
    const wrap = document.getElementById('bulkSelectAllFilteredWrap');
    const totalSpan = document.getElementById('bulkFilteredTotalSpan');
    if (wrap && totalSpan && adminCurrentFilteredProducts) {
        const totalMatching = adminCurrentFilteredProducts.length;
        if (count > 0 && count < totalMatching) {
            wrap.style.display = 'inline';
            totalSpan.textContent = totalMatching.toLocaleString('en-IN');
        } else {
            wrap.style.display = 'none';
        }
    }
}

function selectAllFilteredProducts() {
    if (!adminCurrentFilteredProducts || adminCurrentFilteredProducts.length === 0) return;
    adminCurrentFilteredProducts.forEach(p => {
        if (p.id) adminSelectedProductIds.add(String(p.id));
    });
    const checkboxes = document.querySelectorAll('.prod-row-checkbox');
    checkboxes.forEach(cb => cb.checked = true);
    const selectAllCb = document.getElementById('selectAllProdsCheckbox');
    if (selectAllCb) selectAllCb.checked = true;
    updateBulkBar();
}

function deselectAllProducts() {
    adminSelectedProductIds.clear();
    const checkboxes = document.querySelectorAll('.prod-row-checkbox');
    checkboxes.forEach(cb => cb.checked = false);
    const selectAllCb = document.getElementById('selectAllProdsCheckbox');
    if (selectAllCb) selectAllCb.checked = false;
    updateBulkBar();
}

// Bulk Status Action: Disable or Enable Selected Products
async function applyBulkDisable(disabled = 1) {
    const ids = Array.from(adminSelectedProductIds);
    if (ids.length === 0) {
        showToast('Please select at least one product first');
        return;
    }

    const actionWord = disabled === 1 ? 'disable' : 'enable';
    const actionPast = disabled === 1 ? 'disabled' : 'enabled';
    const confirmPrompt = `Are you sure you want to ${actionWord} ${ids.length} selected product(s)?\n\n${disabled === 1 ? 'Disabled pieces will be hidden from the storefront catalog.' : 'Enabled pieces will be visible to customers on the storefront.'}`;
    if (!confirm(confirmPrompt)) {
        return;
    }

    const btnDisable = document.getElementById('btnBulkDisable');
    const btnEnable = document.getElementById('btnBulkEnable');
    if (btnDisable) btnDisable.disabled = true;
    if (btnEnable) btnEnable.disabled = true;

    try {
        const res = await fetch('/api/db/products/bulk-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ids,
                disabled: disabled,
                active: disabled === 1 ? 0 : 1,
                employeeName: 'Admin'
            })
        });
        const data = await res.json();
        if (data.success) {
            const idSet = new Set(ids.map(String));
            (storeData.products || []).forEach(p => {
                if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                    p.disabled = (disabled === 1);
                    p.active = (disabled === 0);
                    if (disabled === 1) {
                        p.stockStatus = 'Disabled';
                    } else {
                        const qty = p.stockQty;
                        p.stockStatus = (qty === undefined || qty > 0) ? 'In Stock' : 'Out of Stock';
                    }
                }
            });

            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    (parsed.products || []).forEach(p => {
                        if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                            p.disabled = (disabled === 1);
                            p.active = (disabled === 0);
                            if (disabled === 1) {
                                p.stockStatus = 'Disabled';
                            } else {
                                const qty = p.stockQty;
                                p.stockStatus = (qty === undefined || qty > 0) ? 'In Stock' : 'Out of Stock';
                            }
                        }
                    });
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            showToast(data.message || `Successfully ${actionPast} ${ids.length} product(s)`);
            deselectAllProducts();
            updateBadgeCounts();
            filterAdminProducts();
        } else {
            showToast(data.error || `Failed to ${actionWord} products`);
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    } finally {
        if (btnDisable) btnDisable.disabled = false;
        if (btnEnable) btnEnable.disabled = false;
    }
}

async function applyBulkBadgeChange() {
    const ids = Array.from(adminSelectedProductIds);
    if (ids.length === 0) return;
    const sel = document.getElementById('bulkBadgeSelect');
    const newBadge = sel ? sel.value.trim() : '';

    try {
        const res = await fetch('/api/db/products/badge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids, badge: newBadge, employeeName: 'Admin' })
        });
        const data = await res.json();
        if (data.success) {
            const idSet = new Set(ids.map(String));
            (storeData.products || []).forEach(p => {
                if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                    p.badge = newBadge;
                }
            });
            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    (parsed.products || []).forEach(p => {
                        if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                            p.badge = newBadge;
                        }
                    });
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            showToast(data.message || `Updated badge for ${ids.length} piece(s)`);
            deselectAllProducts();
            updateBadgeCounts();
            filterAdminProducts();
        } else {
            showToast(data.error || 'Failed to update badges');
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    }
}

// Bulk Category & SubCategory Actions
function onBulkCategoryChange(cat) {
    const subSelect = document.getElementById('bulkSubCategorySelect');
    if (!subSelect) return;
    if (!cat) {
        subSelect.innerHTML = '<option value="">— Select Sub-Category —</option>';
        return;
    }
    const subs = getDistinctSubCategories(cat, 'products');
    let html = '<option value="">— Select Sub-Category (Optional) —</option>';
    subs.forEach(s => {
        html += `<option value="${s.replace(/"/g, '&quot;')}">${s.replace(/</g, '&lt;')}</option>`;
    });
    html += '<option value="__custom__">✏️ Custom Sub-Category...</option>';
    subSelect.innerHTML = html;
}

async function applyBulkCategoryChange() {
    const ids = Array.from(adminSelectedProductIds);
    if (ids.length === 0) {
        showToast('Please select at least one piece first');
        return;
    }
    const catSel = document.getElementById('bulkCategorySelect');
    const subSel = document.getElementById('bulkSubCategorySelect');
    const cat = catSel ? catSel.value.trim() : '';
    let sub = subSel ? subSel.value.trim() : '';

    if (sub === '__custom__') {
        const customSub = prompt("Enter custom subcategory for selected pieces:");
        if (customSub === null) return;
        sub = customSub.trim();
    }

    if (!cat && !sub) {
        showToast('Please select a Category or Subcategory to apply');
        return;
    }

    const confirmText = `Are you sure you want to update ${ids.length} selected piece(s)?\n` +
        (cat ? `• Category: ${cat}\n` : '') +
        (sub ? `• Subcategory: ${sub}\n` : '');
    if (!confirm(confirmText)) return;

    try {
        const res = await fetch('/api/db/products/category', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ids,
                category: cat || undefined,
                subCategory: sub !== '' ? sub : undefined,
                employeeName: 'Admin'
            })
        });
        const data = await res.json();
        if (data.success) {
            const idSet = new Set(ids.map(String));
            (storeData.products || []).forEach(p => {
                if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                    if (cat) p.category = cat;
                    if (sub !== '') p.subCategory = sub;
                }
            });
            if (window.inventoryData) {
                (inventoryData || []).forEach(inv => {
                    if (idSet.has(String(inv.id)) || idSet.has(String(inv.sku))) {
                        if (cat) inv.category = cat;
                        if (sub !== '') inv.subCategory = sub;
                    }
                });
            }
            try {
                const cached = localStorage.getItem('soreva_store_data');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    (parsed.products || []).forEach(p => {
                        if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                            if (cat) p.category = cat;
                            if (sub !== '') p.subCategory = sub;
                        }
                    });
                    localStorage.setItem('soreva_store_data', JSON.stringify(parsed));
                }
            } catch (e) {}

            showToast(data.message || `Updated category for ${ids.length} piece(s)`);
            deselectAllProducts();
            filterAdminProducts();
        } else {
            showToast(data.error || 'Failed to apply category change');
        }
    } catch (e) {
        showToast('Error: ' + e.message);
    }
}

// Quick action to disable/enable product
async function toggleProductDisable(id) {
    const product = (storeData && storeData.products || []).find(p => String(p.id) === String(id));
    if (!product) return;

    const currentDisabled = Boolean(product.disabled) || product.active === false || product.active === 0 || String(product.stockStatus || '').toLowerCase() === 'disabled';
    const newDisabled = currentDisabled ? 0 : 1;

    try {
        const res = await fetch('/api/db/products/bulk-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ids: [String(product.id)],
                disabled: newDisabled,
                active: newDisabled === 1 ? 0 : 1,
                employeeName: 'Admin'
            })
        });
        const data = await res.json();
        if (data.success) {
            product.disabled = (newDisabled === 1);
            product.active = (newDisabled === 0);
            if (newDisabled === 1) {
                product.stockStatus = 'Disabled';
                product.manuallyDisabled = true;
            } else {
                const qty = product.stockQty;
                product.stockStatus = (qty === undefined || qty > 0) ? 'In Stock' : 'Out of Stock';
                delete product.manuallyDisabled;
                delete product.disabledByCategory;
            }
            if (Array.isArray(inventoryData)) {
                const inv = inventoryData.find(i => String(i.id) === String(product.id) || (product.sku && String(i.sku) === String(product.sku)));
                if (inv) {
                    inv.disabled = newDisabled;
                    inv.active = newDisabled === 1 ? 0 : 1;
                    inv.status = newDisabled === 1 ? 'Disabled' : ((Number(inv.stockQty) || 0) > 0 ? 'In Stock' : 'Out of Stock');
                }
            }
            showToast(`Product ${newDisabled ? 'disabled (hidden from storefront)' : 'enabled (live on storefront)'}`);
            updateBadgeCounts();
            filterAdminProducts();
        } else {
            showToast(data.error || 'Failed to toggle product');
        }
    } catch (e) {
        showToast(e.message);
    }
}


function handleModalBadgeSelectChange(val) {
    const input = document.getElementById('prodBadge');
    if (!input) return;
    if (val === '__custom__') {
        input.style.display = 'block';
        input.focus();
    } else {
        input.style.display = 'none';
        input.value = val;
    }
}

// ==========================================
// PRODUCT IMAGES & VISIBILITY MANAGER LOGIC
// ==========================================
let modalEditingProductImages = [];
let quickEditingProductImages = [];
let quickCurrentProductId = null;

function normalizeProductImages(prod) {
    if (!prod) return [];
    
    // If product already has structured images array
    if (Array.isArray(prod.images) && prod.images.length > 0) {
        return prod.images.map((img, idx) => ({
            id: img.id || ('img_' + Math.random().toString(36).substr(2, 8)),
            url: typeof img === 'string' ? img : (img.url || ''),
            visible: typeof img === 'object' && img.visible !== undefined ? !!img.visible : true,
            isPrimary: typeof img === 'object' && img.isPrimary !== undefined ? !!img.isPrimary : (idx === 0),
            isHover: typeof img === 'object' && img.isHover !== undefined ? !!img.isHover : (idx === 1)
        })).filter(item => item.url && item.url.trim() !== '');
    }

    const list = [];
    const seen = new Set();

    const addImg = (url, isPrimary = false, isHover = false) => {
        if (!url || typeof url !== 'string') return;
        const clean = url.trim();
        if (!clean || seen.has(clean)) return;
        seen.add(clean);
        list.push({
            id: 'img_' + Math.random().toString(36).substr(2, 8),
            url: clean,
            visible: true,
            isPrimary: isPrimary,
            isHover: isHover
        });
    };

    if (prod.primaryImg) addImg(prod.primaryImg, true, false);
    if (prod.hoverImg) addImg(prod.hoverImg, list.length === 0, list.length > 0);

    if (Array.isArray(prod.gallery)) {
        prod.gallery.forEach(u => addImg(u, false, false));
    }

    // Ensure at least one is primary if list has items
    if (list.length > 0 && !list.some(i => i.isPrimary)) {
        list[0].isPrimary = true;
    }
    // Ensure hover is set if list has 2+ items
    if (list.length > 1 && !list.some(i => i.isHover)) {
        list[1].isHover = true;
    }

    return list;
}

function renderProductImagesManagerGrid(context = 'modal') {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const gridEl = document.getElementById(context === 'modal' ? 'modalProductImagesGrid' : 'quickProductImagesGrid');
    const badgeEl = document.getElementById(context === 'modal' ? 'modalImagesStatsBadge' : 'quickImagesSummaryStats');

    if (!gridEl) return;

    const total = list.length;
    const visibleCount = list.filter(i => i.visible !== false).length;
    const hiddenCount = total - visibleCount;

    if (badgeEl) {
        if (context === 'modal') {
            badgeEl.innerHTML = `<i class="fa-solid fa-camera"></i> <strong>${total}</strong> Images (${visibleCount} Visible${hiddenCount > 0 ? `, <span style="color:#fca5a5;">${hiddenCount} Hidden</span>` : ''})`;
        } else {
            badgeEl.innerHTML = `Showing <strong>${total}</strong> photos: <span style="color: #6ee7b7; font-weight: 600;">${visibleCount} Visible in Store</span>${hiddenCount > 0 ? ` • <span style="color: #fca5a5; font-weight: 600;">${hiddenCount} Hidden from Customers</span>` : ''}`;
        }
    }

    // Check wholesale angle button visibility
    const detectBtn = document.getElementById(context === 'modal' ? 'btnDetectSupplierAnglesModal' : 'btnDetectSupplierAnglesQuick');
    if (detectBtn) {
        const prodId = context === 'modal' ? document.getElementById('editProductId').value : quickCurrentProductId;
        const prod = storeData?.products?.find(p => String(p.id) === String(prodId));
        const hasCzmPattern = (prod?.sku && /^\d+/.test(prod.sku)) || (prod?.primaryImg && prod.primaryImg.includes('indian-jewellery.com'));
        detectBtn.style.display = hasCzmPattern ? 'inline-flex' : 'none';
    }

    if (total === 0) {
        gridEl.innerHTML = `
            <div class="prod-images-empty-state">
                <i class="fa-regular fa-image" style="font-size: 2rem; color: var(--gold); margin-bottom: 8px; display: block;"></i>
                <strong style="color: var(--admin-text); font-size: 0.95rem;">No Images Added Yet</strong>
                <p style="margin: 4px 0 0 0; color: var(--admin-text-muted);">
                    Click <strong>Upload My Own Images</strong> above or drag & drop photos here to add imagery for this piece.
                </p>
            </div>
        `;
        if (context === 'modal') {
            const primInput = document.getElementById('prodPrimaryImg');
            const hovInput = document.getElementById('prodHoverImg');
            if (primInput) primInput.value = '';
            if (hovInput) hovInput.value = '';
        }
        return;
    }

    gridEl.innerHTML = list.map((item, idx) => {
        const isPrim = !!item.isPrimary;
        const isHov = !!item.isHover;
        const isVis = item.visible !== false;
        const optUrl = getOptimizedImgUrl(item.url);

        return `
        <div class="prod-img-card ${isPrim ? 'is-primary' : ''} ${isHov ? 'is-hover' : ''} ${!isVis ? 'is-hidden' : ''}" id="card_${context}_${item.id}">
            <div class="img-card-thumb-wrap">
                ${isPrim ? `<div class="card-role-pill pill-primary" title="Primary image shown on catalog cards and initial PDP load"><i class="fa-solid fa-star"></i> Primary</div>` : ''}
                ${isHov && !isPrim ? `<div class="card-role-pill pill-hover" title="Hover perspective image shown when mousing over catalog card"><i class="fa-solid fa-arrows-rotate"></i> Hover Flip</div>` : ''}
                
                <div class="card-status-pill ${isVis ? 'pill-status-visible' : 'pill-status-hidden'}" title="Storefront display status">
                    ${isVis ? '<i class="fa-solid fa-eye"></i> Visible' : '<i class="fa-solid fa-eye-slash"></i> Hidden'}
                </div>

                <img src="${optUrl}" alt="Photo ${idx + 1}" 
                     onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';" 
                     onclick="inspectImageDetails('${(item.url || '').replace(/'/g, "\\'")}', 'prodPrimaryPreview', 'Product Photo ${idx + 1}')"
                     style="cursor: pointer;" title="Click to inspect resolution details">
            </div>

            <div class="img-card-body">
                <!-- Visibility Toggle Switch -->
                <button type="button" 
                        class="visibility-toggle-btn ${isVis ? 'btn-is-visible' : 'btn-is-hidden'}" 
                        onclick="toggleProductImageVisibility('${item.id}', '${context}')"
                        title="${isVis ? 'Click to hide this image from storefront' : 'Click to display this image in storefront'}">
                    ${isVis ? '<i class="fa-solid fa-eye"></i> Display in Store (ON)' : '<i class="fa-solid fa-eye-slash"></i> Hidden from Store (OFF)'}
                </button>

                <!-- Primary & Hover Selection Buttons -->
                <div class="card-role-buttons">
                    <button type="button" 
                            class="btn-role-action ${isPrim ? 'active-primary' : ''}" 
                            onclick="setProductImagePrimary('${item.id}', '${context}')"
                            title="Set as the main featured photo for catalog and PDP">
                        ${isPrim ? '★ Primary' : 'Make Primary'}
                    </button>
                    <button type="button" 
                            class="btn-role-action ${isHov ? 'active-hover' : ''}" 
                            onclick="setProductImageHover('${item.id}', '${context}')"
                            title="Set as card hover flip photo">
                        ${isHov ? '⟲ Hover' : 'Make Hover'}
                    </button>
                </div>

                <!-- Order and Actions Toolbar -->
                <div class="img-card-actions-row">
                    <div style="display: flex; gap: 4px;">
                        <button type="button" class="card-action-icon-btn" ${idx === 0 ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''} onclick="moveProductImageOrder('${item.id}', -1, '${context}')" title="Move Left / Earlier in Gallery">
                            <i class="fa-solid fa-arrow-left"></i>
                        </button>
                        <button type="button" class="card-action-icon-btn" ${idx === list.length - 1 ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''} onclick="moveProductImageOrder('${item.id}', 1, '${context}')" title="Move Right / Later in Gallery">
                            <i class="fa-solid fa-arrow-right"></i>
                        </button>
                    </div>
                    <div style="display: flex; gap: 4px;">
                        <button type="button" class="card-action-icon-btn" onclick="openImageCropStudioForItem('${item.id}', '${context}')" title="Crop & Reframe Display Alignment" style="color: #f4cdd5; border-color: rgba(229,174,184,0.4);">
                            <i class="fa-solid fa-crop-simple"></i>
                        </button>
                        <button type="button" class="card-action-icon-btn" onclick="inspectImageDetails('${(item.url || '').replace(/'/g, "\\'")}', 'prodPrimaryPreview', 'Image Specs')" title="Inspect Specs & Resolution">
                            <i class="fa-solid fa-expand"></i>
                        </button>
                        <button type="button" class="card-action-icon-btn btn-delete-img" onclick="deleteProductImageItem('${item.id}', '${context}')" title="Delete image from product">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </div>
            </div>
        </div>
        `;
    }).join('');

    // Sync form hidden inputs if in Product Modal
    if (context === 'modal') {
        const primInput = document.getElementById('prodPrimaryImg');
        const hovInput = document.getElementById('prodHoverImg');
        const primItem = list.find(i => i.isPrimary && i.visible !== false) || list.find(i => i.visible !== false) || list[0];
        const hovItem = list.find(i => i.isHover && i.visible !== false) || (list.filter(i => i.visible !== false)[1] || primItem);

        if (primInput) primInput.value = primItem ? primItem.url : '';
        if (hovInput) hovInput.value = hovItem ? hovItem.url : (primItem ? primItem.url : '');
    }
}

function toggleProductImageVisibility(imgId, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const item = list.find(i => i.id === imgId);
    if (!item) return;

    item.visible = item.visible === false ? true : false;

    // If we hid the primary image, pick the next available visible image as primary
    if (item.isPrimary && item.visible === false) {
        item.isPrimary = false;
        const nextVisible = list.find(i => i.visible !== false && i.id !== imgId);
        if (nextVisible) {
            nextVisible.isPrimary = true;
        }
    }

    // If we hid the hover image, clear or reassign
    if (item.isHover && item.visible === false) {
        item.isHover = false;
        const nextHover = list.find(i => i.visible !== false && !i.isPrimary);
        if (nextHover) {
            nextHover.isHover = true;
        }
    }

    renderProductImagesManagerGrid(context);
    showToast(item.visible ? "Image is now VISIBLE on store" : "Image is now HIDDEN from store");
}

function setProductImagePrimary(imgId, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const item = list.find(i => i.id === imgId);
    if (!item) return;

    list.forEach(i => {
        i.isPrimary = (i.id === imgId);
        if (i.id === imgId) {
            i.visible = true; // Auto-enable visibility
            if (i.isHover) i.isHover = false;
        }
    });

    renderProductImagesManagerGrid(context);
    showToast("Set as Primary storefront photo");
}

function setProductImageHover(imgId, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const item = list.find(i => i.id === imgId);
    if (!item) return;

    list.forEach(i => {
        i.isHover = (i.id === imgId);
        if (i.id === imgId) {
            i.visible = true; // Auto-enable visibility
            if (i.isPrimary) i.isPrimary = false;
        }
    });

    renderProductImagesManagerGrid(context);
    showToast("Set as Catalog Hover Flip photo");
}

function moveProductImageOrder(imgId, direction, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const idx = list.findIndex(i => i.id === imgId);
    if (idx < 0) return;
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= list.length) return;

    const temp = list[idx];
    list[idx] = list[newIdx];
    list[newIdx] = temp;

    renderProductImagesManagerGrid(context);
}

function deleteProductImageItem(imgId, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const idx = list.findIndex(i => i.id === imgId);
    if (idx < 0) return;

    const removed = list.splice(idx, 1)[0];
    if (removed.isPrimary && list.length > 0) {
        const nextVis = list.find(i => i.visible !== false) || list[0];
        if (nextVis) nextVis.isPrimary = true;
    }

    renderProductImagesManagerGrid(context);
    showToast("Image removed from product");
}

async function handleModalImageFilesUpload(event, context) {
    const files = event.target.files;
    if (!files || !files.length) return;

    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    showToast(`Uploading ${files.length} image(s) to server...`);

    let uploadedCount = 0;
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
            const url = await uploadImageFile(file, 'products');
            if (url) {
                const isFirst = list.length === 0;
                list.push({
                    id: 'img_' + Math.random().toString(36).substr(2, 8),
                    url: url,
                    visible: true,
                    isPrimary: isFirst,
                    isHover: !isFirst && list.length === 1
                });
                uploadedCount++;
            }
        } catch (err) {
            console.error("Upload error for file", file.name, err);
        }
    }

    event.target.value = '';
    renderProductImagesManagerGrid(context);
    showToast(`Successfully added ${uploadedCount} new product image(s)!`);
}

function handleImageDropOver(event, el) {
    event.preventDefault();
    event.stopPropagation();
    el.classList.add('drag-active');
}

function handleImageDropLeave(event, el) {
    event.preventDefault();
    event.stopPropagation();
    el.classList.remove('drag-active');
}

async function handleImageDrop(event, el, context) {
    event.preventDefault();
    event.stopPropagation();
    el.classList.remove('drag-active');

    const dt = event.dataTransfer;
    const files = dt?.files;
    if (files && files.length > 0) {
        await handleModalImageFilesUpload({ target: { files: files, value: '' } }, context);
    }
}

function handleAddCustomImageUrl(context) {
    const input = document.getElementById(context === 'modal' ? 'modalAddImageUrlInput' : 'quickAddImageUrlInput');
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) {
        showToast("Please enter an image URL");
        return;
    }

    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const isFirst = list.length === 0;
    list.push({
        id: 'img_' + Math.random().toString(36).substr(2, 8),
        url: raw,
        visible: true,
        isPrimary: isFirst,
        isHover: !isFirst && list.length === 1
    });

    input.value = '';
    renderProductImagesManagerGrid(context);
    showToast("Image URL added to piece!");
}

async function handleScanSupplierAngles(context) {
    const prodId = context === 'modal' ? document.getElementById('editProductId').value : quickCurrentProductId;
    const prod = storeData?.products?.find(p => String(p.id) === String(prodId));
    if (!prod || !prod.primaryImg) {
        showToast("No base image to scan candidate angles for");
        return;
    }

    const basePrimary = prod.primaryImg;
    const match = basePrimary.match(/^(.*?)(([A-Za-z0-9]+?)(\.[a-zA-Z0-9]+))$/);
    if (!match) {
        showToast("Could not determine base wholesale image pattern");
        return;
    }

    showToast("Checking supplier angles repository...");
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const existingUrls = new Set(list.map(i => i.url));

    const candidates = ['A', 'B', 'C', 'D'];
    let addedAngles = 0;

    for (const suffix of candidates) {
        let candidateUrl = '';
        if (basePrimary.endsWith('.jpg') || basePrimary.endsWith('.jpeg') || basePrimary.endsWith('.png') || basePrimary.endsWith('.webp')) {
            const ext = basePrimary.substring(basePrimary.lastIndexOf('.'));
            const stem = basePrimary.substring(0, basePrimary.lastIndexOf('.')).replace(/[A-Z]$/, '');
            candidateUrl = `${stem}${suffix}${ext}`;
        }

        if (candidateUrl && !existingUrls.has(candidateUrl)) {
            try {
                const testUrl = getOptimizedImgUrl(candidateUrl);
                const resp = await fetch(testUrl, { method: 'HEAD' });
                if (resp.ok) {
                    list.push({
                        id: 'img_' + Math.random().toString(36).substr(2, 8),
                        url: candidateUrl,
                        visible: true,
                        isPrimary: false,
                        isHover: (list.length === 1)
                    });
                    existingUrls.add(candidateUrl);
                    addedAngles++;
                }
            } catch (e) {}
        }
    }

    renderProductImagesManagerGrid(context);
    if (addedAngles > 0) {
        showToast(`Found and added ${addedAngles} alternate angle(s) from wholesale repository!`);
    } else {
        showToast("No additional alternate angles found. You can upload your own photos!");
    }
}

// ----------------------------------------------------
// QUICK PRODUCT IMAGES MODAL OPEN & SAVE
// ----------------------------------------------------
function openProductImagesQuickModal(productId) {
    const prod = storeData?.products?.find(p => String(p.id) === String(productId));
    if (!prod) {
        showToast("Product not found");
        return;
    }

    quickCurrentProductId = productId;
    const idField = document.getElementById('quickImagesProductId');
    if (idField) idField.value = productId;

    // Populate header preview
    const headerEl = document.getElementById('quickImagesProductHeader');
    if (headerEl) {
        headerEl.innerHTML = `
            <img src="${getOptimizedImgUrl(prod.primaryImg)}" alt="${(prod.name || '').replace(/"/g, '&quot;')}" class="quick-img-prod-thumb" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
            <div style="flex: 1; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <h4 style="margin: 0; color: var(--gold-light); font-size: 1.05rem;">${(prod.name || 'Jewelry Piece').replace(/</g, '&lt;')}</h4>
                    <span class="subcat-badge" style="font-size: 0.72rem; padding: 1px 6px;">${prod.category || 'Jewelry'}</span>
                </div>
                <div style="font-size: 0.78rem; color: var(--admin-text-muted); margin-top: 3px;">
                    SKU: <strong>${prod.sku || prod.id}</strong> • Selling Price: <strong style="color: var(--gold);">₹${(prod.priceINR || 0).toLocaleString('en-IN')}</strong>
                </div>
            </div>
        `;
    }

    quickEditingProductImages = normalizeProductImages(prod);
    renderProductImagesManagerGrid('quick');

    const backdrop = document.getElementById('productImagesModalBackdrop');
    if (backdrop) backdrop.classList.add('active');
}

function closeProductImagesQuickModal() {
    const backdrop = document.getElementById('productImagesModalBackdrop');
    if (backdrop) backdrop.classList.remove('active');
}

async function saveQuickProductImages() {
    if (!quickCurrentProductId) return;
    const prod = storeData?.products?.find(p => String(p.id) === String(quickCurrentProductId));
    if (!prod) return;

    const list = quickEditingProductImages;
    const visibleList = list.filter(i => i.visible !== false);

    const primaryImg = list.find(i => i.isPrimary && i.visible !== false)?.url || visibleList[0]?.url || prod.primaryImg;
    const hoverImg = list.find(i => i.isHover && i.visible !== false)?.url || (visibleList[1]?.url || primaryImg);
    const gallery = visibleList.length > 0 ? visibleList.map(i => i.url) : [primaryImg, hoverImg].filter(Boolean);

    // Update in-memory product
    prod.images = list;
    prod.gallery = gallery;
    prod.primaryImg = primaryImg;
    prod.hoverImg = hoverImg;

    saveAllStoreData(true);
    filterAdminProducts();
    closeProductImagesQuickModal();

    showToast("Product images & visibility saved!");

    try {
        await fetch('/api/db/products/images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: prod.dbId || prod.id,
                images: list,
                primaryImg: primaryImg,
                hoverImg: hoverImg,
                gallery: gallery
            })
        });
    } catch (e) {
        console.warn("Could not sync images to database:", e);
    }
}

window.openProductImagesQuickModal = openProductImagesQuickModal;
window.closeProductImagesQuickModal = closeProductImagesQuickModal;
window.saveQuickProductImages = saveQuickProductImages;
window.toggleProductImageVisibility = toggleProductImageVisibility;
window.setProductImagePrimary = setProductImagePrimary;
window.setProductImageHover = setProductImageHover;
window.moveProductImageOrder = moveProductImageOrder;
window.deleteProductImageItem = deleteProductImageItem;
window.handleModalImageFilesUpload = handleModalImageFilesUpload;
window.handleImageDropOver = handleImageDropOver;
window.handleImageDropLeave = handleImageDropLeave;
window.handleImageDrop = handleImageDrop;
window.handleAddCustomImageUrl = handleAddCustomImageUrl;
window.handleScanSupplierAngles = handleScanSupplierAngles;

// ==========================================
// MODAL CATEGORY & SUBCATEGORY SYNC
// ==========================================
function populateModalSubCategory(category, currentVal = '') {
    const select = document.getElementById('prodSubCategorySelect');
    const input = document.getElementById('prodSubCategory');
    if (!select) return;

    const cat = category || 'wristwear';
    const cur = (currentVal || '').trim();
    const subs = getDistinctSubCategories(cat, 'products');
    let html = '<option value="">— Select Sub-Category —</option>';
    let found = false;

    subs.forEach(s => {
        const isSel = (s.toLowerCase() === cur.toLowerCase());
        if (isSel) found = true;
        html += `<option value="${s.replace(/"/g, '&quot;')}" ${isSel ? 'selected' : ''}>${s.replace(/</g, '&lt;')}</option>`;
    });

    if (cur && !found && cur !== '__custom__' && cur !== '—' && cur !== '-') {
        html += `<option value="${cur.replace(/"/g, '&quot;')}" selected>${cur.replace(/</g, '&lt;')}</option>`;
        found = true;
    }

    html += '<option value="__custom__">✏️ Custom Sub-Category...</option>';
    select.innerHTML = html;

    if (input) {
        if (cur && !found) {
            select.value = '__custom__';
            input.style.display = 'block';
            input.value = cur;
        } else {
            select.value = cur || '';
            input.style.display = 'none';
            input.value = cur || '';
        }
    }
    updateSubCategoryDatalist(cat);
}

function handleModalCategoryChange(newCat) {
    populateModalSubCategory(newCat, '');
}

function handleModalSubCategorySelectChange(val) {
    const input = document.getElementById('prodSubCategory');
    if (!input) return;
    if (val === '__custom__') {
        input.style.display = 'block';
        input.value = '';
        input.focus();
    } else {
        input.style.display = 'none';
        input.value = val;
    }
}

function openProductModal(id = null) {
    const backdrop = document.getElementById('productModalBackdrop');
    const title = document.getElementById('productModalTitle');
    const form = document.getElementById('productForm');

    if (id) {
        title.textContent = "Edit Jewelry Piece";
        const prod = storeData.products.find(p => String(p.id) === String(id));
        if (prod) {
            document.getElementById('editProductId').value = prod.id;
            document.getElementById('prodName').value = prod.name;
            document.getElementById('prodCategory').value = prod.category || 'wristwear';
            populateModalSubCategory(prod.category || 'wristwear', prod.subCategory || '');
            document.getElementById('prodPlating').value = prod.plating || 'gold';
            document.getElementById('prodPriceINR').value = prod.priceINR;
            document.getElementById('prodOrigPriceINR').value = prod.originalPriceINR || prod.priceINR;
            const wholesaleInp = document.getElementById('prodUsdWholesale');
            if (wholesaleInp) wholesaleInp.value = prod.usdWholesale ? Number(prod.usdWholesale).toFixed(2) : '';
            const skuInp = document.getElementById('prodSku');
            if (skuInp) skuInp.value = prod.sku || '';
            const badgeVal = prod.badge || '';
            const knownBadges = ['Sorèva Exclusive', 'Trending', 'New Launch', 'Bestseller', ''];
            const badgeSelect = document.getElementById('prodBadgeSelect');
            const badgeInput = document.getElementById('prodBadge');
            if (badgeSelect && badgeInput) {
                if (knownBadges.includes(badgeVal)) {
                    badgeSelect.value = badgeVal;
                    badgeInput.value = badgeVal;
                    badgeInput.style.display = 'none';
                } else {
                    badgeSelect.value = '__custom__';
                    badgeInput.value = badgeVal;
                    badgeInput.style.display = 'block';
                }
            } else if (badgeInput) {
                badgeInput.value = badgeVal;
            }
            document.getElementById('prodFinishes').value = (prod.availableFinishes || []).join(', ');
            document.getElementById('prodDescription').value = prod.description || '';
            document.getElementById('prodRating').value = prod.rating || 5.0;
            document.getElementById('prodReviews').value = prod.reviews || 25;
            if (typeof setModalOccasionCheckboxes === 'function') {
                setModalOccasionCheckboxes(getProductOccasionsList(prod));
            }

            // Load & render product images manager
            modalEditingProductImages = normalizeProductImages(prod);
            renderProductImagesManagerGrid('modal');
        }
    } else {
        title.textContent = "Add New Jewelry Piece";
        form.reset();
        document.getElementById('editProductId').value = "";
        const prodCatEl = document.getElementById('prodCategory');
        const initCat = prodCatEl ? prodCatEl.value : 'wristwear';
        populateModalSubCategory(initCat, '');
        const wholesaleReset = document.getElementById('prodUsdWholesale');
        if (wholesaleReset) wholesaleReset.value = '';
        const skuReset = document.getElementById('prodSku');
        if (skuReset) skuReset.value = '';
        const badgeSelect = document.getElementById('prodBadgeSelect');
        const badgeInput = document.getElementById('prodBadge');
        if (badgeSelect) badgeSelect.value = 'Sorèva Exclusive';
        if (badgeInput) {
            badgeInput.value = 'Sorèva Exclusive';
            badgeInput.style.display = 'none';
        }
        modalEditingProductImages = [];
        renderProductImagesManagerGrid('modal');
        if (typeof setModalOccasionCheckboxes === 'function') {
            setModalOccasionCheckboxes([]);
        }
    }

    backdrop.classList.add('active');
}

function closeProductModal() {
    document.getElementById('productModalBackdrop').classList.remove('active');
}

function handleSaveProduct(e) {
    e.preventDefault();
    const editId = document.getElementById('editProductId').value;
    const name = document.getElementById('prodName').value.trim();
    const category = document.getElementById('prodCategory').value;
    const subCatSelect = document.getElementById('prodSubCategorySelect');
    const subCatInput = document.getElementById('prodSubCategory');
    let subCategory = '';
    if (subCatSelect && subCatSelect.value === '__custom__') {
        subCategory = (subCatInput ? subCatInput.value : '').trim();
    } else if (subCatSelect && subCatSelect.value) {
        subCategory = subCatSelect.value.trim();
    } else if (subCatInput) {
        subCategory = subCatInput.value.trim();
    }
    const plating = document.getElementById('prodPlating').value;
    const priceINR = parseInt(document.getElementById('prodPriceINR').value, 10);
    const originalPriceINR = parseInt(document.getElementById('prodOrigPriceINR').value, 10) || priceINR;
    const badge = document.getElementById('prodBadge').value.trim();
    const finishesRaw = document.getElementById('prodFinishes').value.trim();
    const availableFinishes = finishesRaw ? finishesRaw.split(',').map(s => s.trim()) : ["24K Gold", "Rhodium Silver"];
    const description = document.getElementById('prodDescription').value.trim();
    const rating = parseFloat(document.getElementById('prodRating').value) || 5.0;
    const reviews = parseInt(document.getElementById('prodReviews').value, 10) || 10;

    const images = modalEditingProductImages;
    const visibleImages = images.filter(img => img.visible !== false);
    const primaryImg = images.find(img => img.isPrimary && img.visible !== false)?.url 
                    || visibleImages[0]?.url 
                    || (images[0]?.url || document.getElementById('prodPrimaryImg').value.trim());
    const hoverImg = images.find(img => img.isHover && img.visible !== false)?.url 
                   || (visibleImages[1]?.url || primaryImg);
    const gallery = visibleImages.length > 0 ? visibleImages.map(img => img.url) : (primaryImg ? [primaryImg] : []);

    if (!primaryImg && images.length === 0) {
        showToast("Please add or upload at least one image for this jewelry piece.");
        return;
    }

    const usdWholesaleVal = document.getElementById('prodUsdWholesale') ? parseFloat(document.getElementById('prodUsdWholesale').value) : null;
    const skuVal = document.getElementById('prodSku') ? document.getElementById('prodSku').value.trim() : '';
    const selectedOccasions = (typeof getModalSelectedOccasions === 'function') ? getModalSelectedOccasions() : [];

    if (editId) {
        const p = storeData.products.find(item => item.id === parseInt(editId, 10) || String(item.id) === String(editId));
        if (p) {
            Object.assign(p, {
                name, category, subCategory, plating, priceINR, originalPriceINR,
                badge, availableFinishes, primaryImg, hoverImg, description,
                rating, reviews, gallery, images, occasions: selectedOccasions
            });
            if (usdWholesaleVal !== null && !isNaN(usdWholesaleVal)) p.usdWholesale = usdWholesaleVal;
            if (skuVal) p.sku = skuVal;
            if (window.inventoryData) {
                const inv = inventoryData.find(i => String(i.id) === String(editId) || (skuVal && String(i.sku) === String(skuVal)));
                if (inv) {
                    inv.productName = name;
                    inv.category = category;
                    inv.subCategory = subCategory;
                }
            }
            // Persist occasions cleanly to SQLite + store-data.json
            fetch('/api/db/products/occasions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: [String(p.id)], occasions: selectedOccasions, mode: 'set', employeeName: 'Admin' })
            }).catch(() => {});
        }
        showToast("Product updated!");
    } else {
        const newId = storeData.products.length ? Math.max(...storeData.products.map(p => typeof p.id === 'number' ? p.id : 0)) + 1 : 1;
        storeData.products.push({
            id: newId,
            name, category, subCategory, plating, priceINR, originalPriceINR,
            badge, availableFinishes, primaryImg, hoverImg, description,
            rating, reviews, gallery, images, occasions: selectedOccasions, launchOffer: true
        });
        showToast("New jewelry piece added!");
    }

    closeProductModal();
    saveAllStoreData();
    filterAdminProducts();
    if (typeof renderOccasionsAdmin === 'function') renderOccasionsAdmin();
    if (typeof fetchInventory === 'function') fetchInventory();

    // Two-way sync with SQLite database (preserve existing disabled/active/stockQty state)
    const existingProdForSync = editId ? (storeData.products || []).find(item => String(item.id) === String(editId)) : null;
    const preservedDisabled = existingProdForSync ? ((existingProdForSync.disabled == 1 || existingProdForSync.disabled === true || existingProdForSync.active === false || existingProdForSync.active === 0 || String(existingProdForSync.stockStatus || '').toLowerCase() === 'disabled') ? 1 : 0) : 0;
    const preservedStockQty = (existingProdForSync && existingProdForSync.stockQty !== undefined) ? Number(existingProdForSync.stockQty) : 15;
    const preservedThreshold = (existingProdForSync && existingProdForSync.lowStockThreshold !== undefined) ? Number(existingProdForSync.lowStockThreshold) : 5;
    try {
        fetch(editId ? '/api/db/products/update' : '/api/db/products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: editId,
                name, category, subCategory, plating, priceINR, originalPriceINR,
                badge, availableFinishes, primaryImg, hoverImg, description,
                gallery, images,
                disabled: preservedDisabled,
                active: preservedDisabled ? 0 : 1,
                stockQty: preservedStockQty, lowStockThreshold: preservedThreshold,
                usdWholesale: (typeof usdWholesaleVal !== 'undefined' && usdWholesaleVal !== null && !isNaN(usdWholesaleVal)) ? usdWholesaleVal : 0.0,
                sku: skuVal || '',
                employeeName: 'Owner'
            })
        });
    } catch (err) {
        console.warn("Could not sync to SQLite:", err);
    }
}

async function deleteProduct(id) {
    if (confirm("Are you sure you want to permanently delete this jewelry piece?\n\nNOTE: Customer accounts and order histories will remain 100% exclusive and intact.")) {
        const prod = storeData.products.find(p => String(p.id) === String(id));
        const name = prod ? prod.name : '';
        storeData.products = storeData.products.filter(p => String(p.id) !== String(id));
        if (Array.isArray(inventoryData)) {
            inventoryData = inventoryData.filter(i => String(i.id) !== String(id) && (!prod || !prod.sku || String(i.sku) !== String(prod.sku)));
        }
        saveAllStoreData();
        filterAdminProducts();
        if (typeof fetchInventory === 'function') fetchInventory();
        updateBadgeCounts();
        showToast("Product deleted");

        // Sync delete with SQLite
        try {
            await fetch('/api/db/products/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: prod?.dbId || id, name, employeeName: 'Owner' })
            });
        } catch (e) {
            console.warn("Could not sync delete to SQLite:", e);
        }
    }
}

// ==========================================
// 4. CATEGORIES MANAGER
// ==========================================
const ADMIN_DEFAULT_DISABLED_SUBCATEGORIES = ['Aurous Collection', 'Traditional Necklaces'];
const ADMIN_COLLECTION_CATALOG = [
    { parent: 'necklace', parentLabel: 'Necklaces', name: 'Collar Necklaces' },
    { parent: 'necklace', parentLabel: 'Necklaces', name: 'Classic Necklaces' },
    { parent: 'necklace', parentLabel: 'Necklaces', name: 'Bridal Necklaces' },
    { parent: 'necklace', parentLabel: 'Necklaces', name: 'Aurous Collection' },
    { parent: 'necklace', parentLabel: 'Necklaces', name: 'Traditional Necklaces' },
    { parent: 'earrings', parentLabel: 'Earrings', name: 'Big Size Earrings' },
    { parent: 'earrings', parentLabel: 'Earrings', name: 'Medium Earrings' },
    { parent: 'earrings', parentLabel: 'Earrings', name: 'Small Earrings' },
    { parent: 'earrings', parentLabel: 'Earrings', name: 'Tops & Studs' },
    { parent: 'earrings', parentLabel: 'Earrings', name: 'Jhumka Earrings' },
    { parent: 'wristwear', parentLabel: 'Wristwear', name: 'CZ Bangles' },
    { parent: 'wristwear', parentLabel: 'Wristwear', name: 'CZ Bracelets' },
    { parent: 'wristwear', parentLabel: 'Wristwear', name: 'Bracelets & Rings Combo' },
    { parent: 'rings', parentLabel: 'Finger Rings', name: 'CZ Finger Rings' },
    { parent: 'pendants', parentLabel: 'Pendants', name: 'CZ Pendant Sets' },
    { parent: 'pendants', parentLabel: 'Pendants', name: 'Pendants with Medium Chain' },
    { parent: 'pendants', parentLabel: 'Pendants', name: 'Pendants with Broad Chain' },
    { parent: 'pendants', parentLabel: 'Pendants', name: 'CZ Mangalsutra' }
];

function _adminNormKey(v) {
    const s = String(v || '').trim().toLowerCase();
    const map = { necklaces: 'necklace', 'traditional sets': 'traditional necklaces', 'traditional-necklaces': 'traditional necklaces', 'aurous-collection': 'aurous collection' };
    return map[s] || s;
}

function getAdminDisabledCategoryLists() {
    const st = (storeData && storeData.settings) ? storeData.settings : {};
    const cats = Array.isArray(st.disabledCategories) ? st.disabledCategories : [];
    const subs = Array.isArray(st.disabledSubCategories) ? st.disabledSubCategories : ADMIN_DEFAULT_DISABLED_SUBCATEGORIES.slice();
    return { cats, subs };
}

function renderCategoriesGrid() {
    const grid = document.getElementById('categoriesAdminGrid');
    if (!grid) return;
    const { cats: disCats } = getAdminDisabledCategoryLists();
    const disCatSet = new Set(disCats.map(_adminNormKey));

    grid.innerHTML = (storeData.categories || []).map((cat, idx) => {
        const slug = cat.slug || String(cat.name || '').toLowerCase();
        const isDisabled = Boolean(cat.disabled) || disCatSet.has(_adminNormKey(slug));
        return `
        <div class="category-admin-card" style="${isDisabled ? 'opacity: 0.68; border-color: rgba(239, 68, 68, 0.45);' : ''}">
            <div style="position: relative;">
                <img src="${cat.image}" alt="${cat.name}" onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=600&q=80'">
                <span style="position: absolute; top: 10px; left: 10px; padding: 3px 10px; border-radius: 999px; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; background: ${isDisabled ? 'rgba(220, 38, 38, 0.9)' : 'rgba(16, 185, 129, 0.9)'}; color: #fff;">
                    ${isDisabled ? 'Disabled' : 'Active'}
                </span>
            </div>
            <div class="category-card-body">
                <h4>${cat.name}</h4>
                <span>${cat.countLabel || ''}</span>
                <div style="margin-top: 12px; display: flex; gap: 6px; justify-content: space-between; align-items: center; flex-wrap: wrap;">
                    <button type="button" class="btn-admin-outline btn-sm" onclick="toggleCategoryVisibility('category', '${slug.replace(/'/g, "\\'")}', ${!isDisabled})" style="${isDisabled ? 'border-color: rgba(16,185,129,0.5); color: #6ee7b7;' : 'border-color: rgba(239,68,68,0.45); color: #fca5a5;'}" title="${isDisabled ? 'Enable this category across storefront' : 'Disable this category and its products across storefront'}">
                        <i class="fa-solid ${isDisabled ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isDisabled ? 'Enable' : 'Disable'}
                    </button>
                    <div style="display: flex; gap: 6px;">
                        <button class="btn-admin-outline btn-sm" onclick="openCategoryEditModal(${idx})" title="Edit category details and image">
                            <i class="fa-regular fa-pen-to-square"></i> Edit
                        </button>
                        <button class="btn-icon btn-delete btn-sm" onclick="deleteCategoryItem(${idx})" title="Delete Category" style="color: #ff6b6b; border: 1px solid rgba(255, 107, 107, 0.3); border-radius: 4px; padding: 4px 8px;">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </div>
            </div>
        </div>
        `;
    }).join('');

    renderSubCategoriesVisibilityPanel();
}

function renderSubCategoriesVisibilityPanel() {
    const grid = document.getElementById('subCategoriesVisibilityGrid');
    const badge = document.getElementById('disabledCollectionsSummaryBadge');
    if (!grid) return;

    const { cats: disCats, subs: disSubs } = getAdminDisabledCategoryLists();
    const disSubSet = new Set(disSubs.map(_adminNormKey));
    const disCatSet = new Set(disCats.map(_adminNormKey));

    // Count active & disabled products per subcategory from storeData.products
    const counts = {};
    const extraSubs = [];
    const knownSet = new Set(ADMIN_COLLECTION_CATALOG.map(c => _adminNormKey(c.name)));
    (storeData.products || []).forEach(p => {
        if (!p || !p.subCategory) return;
        const sk = _adminNormKey(p.subCategory);
        if (!counts[sk]) counts[sk] = { total: 0, active: 0, disabled: 0 };
        counts[sk].total++;
        const isOff = Boolean(p.disabled) || p.active === 0 || p.active === false || String(p.stockStatus || '').toLowerCase() === 'disabled';
        if (isOff) counts[sk].disabled++;
        else counts[sk].active++;
        if (!knownSet.has(sk)) {
            knownSet.add(sk);
            extraSubs.push({ parent: _adminNormKey(p.category), parentLabel: p.category || 'Other', name: p.subCategory });
        }
    });

    const allRows = ADMIN_COLLECTION_CATALOG.concat(extraSubs);
    const totalDis = disCats.length + disSubs.length;
    if (badge) {
        badge.textContent = totalDis === 0 ? 'All Collections Active' : `${disSubs.length} Collection${disSubs.length === 1 ? '' : 's'} Disabled`;
        badge.style.background = totalDis === 0 ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
        badge.style.color = totalDis === 0 ? '#6ee7b7' : '#fca5a5';
    }

    grid.innerHTML = allRows.map(item => {
        const sk = _adminNormKey(item.name);
        const parentDis = disCatSet.has(_adminNormKey(item.parent));
        const isDisabled = disSubSet.has(sk) || parentDis;
        const st = counts[sk] || { total: 0, active: 0, disabled: 0 };
        const safeName = item.name.replace(/'/g, "\\'");
        return `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 10px; background: ${isDisabled ? 'rgba(239, 68, 68, 0.08)' : 'rgba(255, 255, 255, 0.03)'}; border: 1px solid ${isDisabled ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.08)'};">
                <div style="min-width: 0;">
                    <div style="font-size: 0.68rem; text-transform: uppercase; letter-spacing: 1px; color: var(--gold); font-weight: 700;">${item.parentLabel}</div>
                    <div style="font-size: 0.9rem; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${item.name}</div>
                    <div style="font-size: 0.72rem; color: var(--admin-muted); margin-top: 2px;">
                        ${st.total} pcs · <span style="color: ${isDisabled ? '#fca5a5' : '#6ee7b7'}; font-weight: 600;">${isDisabled ? `${st.disabled} disabled` : `${st.active} active`}</span>
                    </div>
                </div>
                <button type="button" class="btn-admin-outline btn-sm" onclick="toggleCategoryVisibility('subcategory', '${safeName}', ${!disSubSet.has(sk)})" ${parentDis ? 'disabled title="Parent category is disabled"' : ''} style="white-space: nowrap; ${isDisabled ? 'border-color: rgba(16,185,129,0.5); color: #6ee7b7;' : 'border-color: rgba(239,68,68,0.45); color: #fca5a5;'}">
                    <i class="fa-solid ${isDisabled ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isDisabled ? 'Enable' : 'Disable'}
                </button>
            </div>
        `;
    }).join('');
}

async function toggleCategoryVisibility(type, key, disableFlag) {
    const verb = disableFlag ? 'DISABLE' : 'ENABLE';
    if (!confirm(`${verb} "${key}" across the storefront and ${disableFlag ? 'disable all its products (and keep them disabled during stock refreshes)' : 're-enable its products'}?`)) {
        return;
    }
    try {
        const resp = await fetch('/api/admin/category/visibility', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, key, disabled: disableFlag, syncProducts: true })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) {
            showToast('Error: ' + (res.error || 'Could not update category visibility'));
            return;
        }
        if (!storeData.settings) storeData.settings = {};
        storeData.settings.disabledCategories = res.disabledCategories || [];
        storeData.settings.disabledSubCategories = res.disabledSubCategories || [];
        if (type === 'category' && Array.isArray(storeData.categories)) {
            const nk = _adminNormKey(key);
            storeData.categories.forEach(c => {
                if (_adminNormKey(c.slug || c.name) === nk) c.disabled = Boolean(disableFlag);
            });
        }
        // Sync local storeData.products counts immediately
        const nk = _adminNormKey(key);
        (storeData.products || []).forEach(p => {
            if (!p) return;
            const match = type === 'category' ? (_adminNormKey(p.category) === nk) : (_adminNormKey(p.subCategory) === nk);
            if (!match) return;
            if (disableFlag) {
                if (!p.disabled && p.active !== 0 && p.active !== false) p.disabledByCategory = true;
                p.disabled = 1; p.active = 0; p.stockStatus = 'Disabled';
            } else if (p.disabledByCategory || String(p.stockStatus || '').toLowerCase() === 'disabled') {
                p.disabled = 0; p.active = 1; p.stockStatus = 'In Stock';
                delete p.disabledByCategory;
            }
        });
        renderCategoriesGrid();
        if (typeof renderProductsTable === 'function') renderProductsTable();
        showToast(res.message || `"${key}" updated!`);
    } catch (e) {
        showToast('Failed to update category visibility: ' + e.message);
    }
}
window.toggleCategoryVisibility = toggleCategoryVisibility;
window.renderSubCategoriesVisibilityPanel = renderSubCategoriesVisibilityPanel;

function editCategoryPrompt(idx) {
    const cat = storeData.categories[idx];
    const newName = prompt("Enter Category Name:", cat.name);
    if (!newName) return;
    const newCountLabel = prompt("Enter Subtitle / Count Label:", cat.countLabel);
    const newImage = prompt("Enter Image URL:", cat.image);

    cat.name = newName;
    if (newCountLabel !== null) cat.countLabel = newCountLabel;
    if (newImage) cat.image = newImage;

    saveAllStoreData();
    renderCategoriesGrid();
    showToast("Category updated!");
}

function openCategoryModal() {
    const name = prompt("Enter New Category Name:");
    if (!name) return;
    const countLabel = prompt("Enter Subtitle (e.g. Modern Sets):", "Signature Collection");
    const image = prompt("Enter High-Resolution Image URL:", "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=600&q=80");
    const slug = name.toLowerCase().replace(/\s+/g, '-');

    storeData.categories.push({
        id: storeData.categories.length + 1,
        name,
        countLabel,
        image,
        slug
    });

    saveAllStoreData();
    renderCategoriesGrid();
    showToast("Category added!");
}

// ==========================================
// 5. ANNOUNCEMENTS TICKER
// ==========================================
function renderAnnouncementsList() {
    const list = document.getElementById('announcementsAdminList');
    if (!list) return;

    list.innerHTML = (storeData.announcements || []).map((notice, idx) => `
        <div class="announcement-item-row">
            <i class="fa-solid fa-bullhorn" style="color: var(--gold);"></i>
            <input type="text" value="${notice.replace(/"/g, '&quot;')}" onchange="updateAnnouncement(${idx}, this.value)">
            <button class="btn-icon btn-delete" onclick="deleteAnnouncement(${idx})" title="Remove">
                <i class="fa-regular fa-trash-can"></i>
            </button>
        </div>
    `).join('');
}

function updateAnnouncement(idx, val) {
    storeData.announcements[idx] = val;
    saveAllStoreData(true);
    showToast("Notice updated");
}

function addAnnouncementRow() {
    const notice = prompt("Enter new announcement notice (HTML supported, e.g. <strong>LAUNCH15</strong>):");
    if (notice) {
        storeData.announcements.push(notice);
        saveAllStoreData();
        renderAnnouncementsList();
        showToast("Announcement added");
    }
}

function deleteAnnouncement(idx) {
    storeData.announcements.splice(idx, 1);
    saveAllStoreData();
    renderAnnouncementsList();
    showToast("Announcement deleted");
}

// ==========================================
// 6. DISCOUNT COUPONS
// ==========================================
function syncCampaignEndAtHidden() {
    const dVal = (document.getElementById('floatingCouponTimerEndDate')?.value || '').trim();
    const tVal = (document.getElementById('floatingCouponTimerEndTime')?.value || '23:59').trim() || '23:59';
    const hiddenEl = document.getElementById('floatingCouponTimerEndAt');
    if (hiddenEl) {
        hiddenEl.value = dVal ? `${dVal}T${tVal}` : '';
    }
    return hiddenEl ? hiddenEl.value : '';
}
window.syncCampaignEndAtHidden = syncCampaignEndAtHidden;

function setCampaignEndPreset(daysFromToday) {
    const dt = new Date();
    dt.setDate(dt.getDate() + (parseInt(daysFromToday, 10) || 0));
    const pad2 = n => String(n).padStart(2, '0');
    const dateStr = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    const dEl = document.getElementById('floatingCouponTimerEndDate');
    const tEl = document.getElementById('floatingCouponTimerEndTime');
    if (dEl) dEl.value = dateStr;
    if (tEl) tEl.value = '23:59';
    syncCampaignEndAtHidden();
    if (typeof showToast === 'function') {
        showToast(`Campaign end set to ${dateStr} 23:59 IST — click "Save Popup Settings" to apply.`);
    }
}
window.setCampaignEndPreset = setCampaignEndPreset;

function toggleFloatingCouponTimerUI() {
    const enabled = !!(document.getElementById('floatingCouponTimerEnabled') && document.getElementById('floatingCouponTimerEnabled').checked);
    const mode = document.getElementById('floatingCouponTimerMode')?.value || 'session_minutes';
    const fieldsWrap = document.getElementById('floatingCouponTimerFields');
    const minWrap = document.getElementById('floatingCouponTimerMinutesWrap');
    const endWrap = document.getElementById('floatingCouponTimerEndAtWrap');
    if (fieldsWrap) fieldsWrap.style.opacity = enabled ? '1' : '0.45';
    if (minWrap) minWrap.style.display = (mode === 'session_minutes') ? 'block' : 'none';
    if (endWrap) {
        endWrap.style.display = (mode === 'fixed_datetime') ? 'block' : 'none';
        if (mode === 'fixed_datetime') {
            const dEl = document.getElementById('floatingCouponTimerEndDate');
            const tEl = document.getElementById('floatingCouponTimerEndTime');
            if (dEl && !dEl.value) {
                const dt = new Date();
                dt.setDate(dt.getDate() + 3);
                const pad2 = n => String(n).padStart(2, '0');
                dEl.value = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
                if (tEl && !tEl.value) tEl.value = '23:59';
                syncCampaignEndAtHidden();
            }
        }
    }
}
window.toggleFloatingCouponTimerUI = toggleFloatingCouponTimerUI;

function syncFloatingCouponPopupUI() {
    if (!storeData) return;
    if (!storeData.settings) storeData.settings = {};
    const cfg = (storeData.settings.floatingCouponPopup && typeof storeData.settings.floatingCouponPopup === 'object')
        ? storeData.settings.floatingCouponPopup
        : {
            enabled: false,
            title: 'Exclusive Sorèva Offers',
            subtitle: 'Tap any code below to apply instantly to your bag',
            autoOpenDelaySec: 3,
            timerEnabled: false,
            timerMode: 'session_minutes',
            timerLabel: 'Wedding Season Flash Offer ends in',
            timerMinutes: 10,
            timerEndAt: ''
        };

    const enabledEl = document.getElementById('floatingCouponPopupEnabled');
    const titleEl = document.getElementById('floatingCouponPopupTitle');
    const subtitleEl = document.getElementById('floatingCouponPopupSubtitle');
    const delayEl = document.getElementById('floatingCouponPopupDelay');
    const timerEnabledEl = document.getElementById('floatingCouponTimerEnabled');
    const timerModeEl = document.getElementById('floatingCouponTimerMode');
    const timerLabelEl = document.getElementById('floatingCouponTimerLabel');
    const timerMinEl = document.getElementById('floatingCouponTimerMinutes');
    const timerEndEl = document.getElementById('floatingCouponTimerEndAt');
    const badgeEl = document.getElementById('floatingCouponPopupStatusBadge');
    const hintEl = document.getElementById('floatingCouponPopupSelectionHint');

    if (enabledEl) {
        enabledEl.checked = !!cfg.enabled;
        enabledEl.dataset.synced = '1';
    }
    if (titleEl) titleEl.value = cfg.title || 'Exclusive Sorèva Offers';
    if (subtitleEl) subtitleEl.value = cfg.subtitle || 'Tap any code below to apply instantly to your bag';
    if (delayEl) delayEl.value = (cfg.autoOpenDelaySec !== undefined && cfg.autoOpenDelaySec !== null) ? cfg.autoOpenDelaySec : 3;
    if (timerEnabledEl) timerEnabledEl.checked = !!cfg.timerEnabled;
    if (timerModeEl) timerModeEl.value = cfg.timerMode || 'session_minutes';
    if (timerLabelEl) timerLabelEl.value = cfg.timerLabel || 'Wedding Season Flash Offer ends in';
    if (timerMinEl) timerMinEl.value = (cfg.timerMinutes !== undefined && cfg.timerMinutes !== null) ? cfg.timerMinutes : 10;
    if (timerEndEl) {
        const rawEnd = String(cfg.timerEndAt || '').trim();
        timerEndEl.value = rawEnd;
        const dEl = document.getElementById('floatingCouponTimerEndDate');
        const tEl = document.getElementById('floatingCouponTimerEndTime');
        if (rawEnd && rawEnd.includes('T')) {
            const parts = rawEnd.split('T');
            if (dEl) dEl.value = parts[0].slice(0, 10);
            if (tEl) tEl.value = (parts[1] || '23:59').slice(0, 5);
        } else if (rawEnd && /^\d{4}-\d{2}-\d{2}/.test(rawEnd)) {
            if (dEl) dEl.value = rawEnd.slice(0, 10);
            if (tEl) tEl.value = '23:59';
        } else {
            if (dEl) dEl.value = '';
            if (tEl) tEl.value = '23:59';
        }
    }
    toggleFloatingCouponTimerUI();

    const popupCoupons = (storeData.coupons || []).filter(c => c && c.active && c.showInPopup);
    if (badgeEl) {
        if (cfg.enabled && popupCoupons.length > 0) {
            badgeEl.textContent = `LIVE ON WEBSITE (${popupCoupons.length})`;
            badgeEl.style.background = 'rgba(46, 125, 50, 0.25)';
            badgeEl.style.color = '#81c784';
            badgeEl.style.border = '1px solid rgba(129, 199, 132, 0.45)';
        } else if (cfg.enabled && popupCoupons.length === 0) {
            badgeEl.textContent = 'ENABLED — SELECT A COUPON BELOW';
            badgeEl.style.background = 'rgba(245, 158, 11, 0.2)';
            badgeEl.style.color = '#fcd34d';
            badgeEl.style.border = '1px solid rgba(252, 211, 77, 0.45)';
        } else {
            badgeEl.textContent = 'DISABLED';
            badgeEl.style.background = 'rgba(255, 255, 255, 0.08)';
            badgeEl.style.color = '#a3958f';
            badgeEl.style.border = '1px solid rgba(255, 255, 255, 0.14)';
        }
    }

    if (hintEl) {
        if (popupCoupons.length > 0) {
            const codesList = popupCoupons.map(c => `<strong style="color:#fff; background:rgba(197,160,89,0.22); padding:2px 7px; border-radius:6px; border:1px solid rgba(197,160,89,0.45);">${c.code}</strong>`).join(' ');
            hintEl.innerHTML = `<i class="fa-solid fa-circle-check" style="color:#81c784;"></i> <span>Featured in bottom-right popup: ${codesList}</span>`;
        } else {
            hintEl.innerHTML = `<i class="fa-solid fa-circle-info"></i> <span>Toggle <strong>"Show in Website Popup"</strong> on any coupon card below (e.g. <strong>WEDDING20</strong>) to display it at the bottom-right of your store.</span>`;
        }
    }
}

function toggleFloatingCouponPopupEnabled(checked) {
    if (!storeData.settings) storeData.settings = {};
    if (!storeData.settings.floatingCouponPopup || typeof storeData.settings.floatingCouponPopup !== 'object') {
        storeData.settings.floatingCouponPopup = {};
    }
    storeData.settings.floatingCouponPopup.enabled = !!checked;
    syncFloatingCouponPopupUI();
    saveAllStoreData(true);
    const featuredCount = (storeData.coupons || []).filter(c => c && c.active && c.showInPopup).length;
    if (checked && featuredCount === 0) {
        showToast('Bottom-right popup enabled! Now toggle "Show in Website Popup" on a coupon card below.');
    } else {
        showToast(`Bottom-right website coupon popup ${checked ? 'enabled' : 'disabled'}!`);
    }
}

function saveFloatingCouponPopupSettings() {
    if (!storeData.settings) storeData.settings = {};
    const enabled = !!(document.getElementById('floatingCouponPopupEnabled') && document.getElementById('floatingCouponPopupEnabled').checked);
    const title = (document.getElementById('floatingCouponPopupTitle')?.value || '').trim() || 'Exclusive Sorèva Offers';
    const subtitle = (document.getElementById('floatingCouponPopupSubtitle')?.value || '').trim() || 'Tap any code below to apply instantly to your bag';
    const rawDelay = parseInt(document.getElementById('floatingCouponPopupDelay')?.value, 10);
    const autoOpenDelaySec = (!isNaN(rawDelay) && rawDelay >= 0) ? rawDelay : 3;

    const timerEnabled = !!(document.getElementById('floatingCouponTimerEnabled') && document.getElementById('floatingCouponTimerEnabled').checked);
    const timerMode = document.getElementById('floatingCouponTimerMode')?.value || 'session_minutes';
    const timerLabel = (document.getElementById('floatingCouponTimerLabel')?.value || '').trim() || 'Wedding Season Flash Offer ends in';
    const rawMins = parseInt(document.getElementById('floatingCouponTimerMinutes')?.value, 10);
    const timerMinutes = (!isNaN(rawMins) && rawMins >= 1) ? Math.min(1440, rawMins) : 10;
    const timerEndAt = syncCampaignEndAtHidden() || (document.getElementById('floatingCouponTimerEndAt')?.value || '').trim();

    if (timerEnabled && timerMode === 'fixed_datetime' && !timerEndAt) {
        if (typeof showToast === 'function') showToast('Please pick a Campaign End Date before saving.');
        return;
    }

    storeData.settings.floatingCouponPopup = {
        enabled,
        title,
        subtitle,
        autoOpenDelaySec,
        timerEnabled,
        timerMode,
        timerLabel,
        timerMinutes,
        timerEndAt
    };
    syncFloatingCouponPopupUI();
    saveAllStoreData(false);
    showToast('Bottom-right coupon popup & countdown timer settings saved!');
}

function renderCouponsGrid() {
    syncFloatingCouponPopupUI();
    const grid = document.getElementById('couponsAdminGrid');
    if (!grid) return;

    grid.innerHTML = (storeData.coupons || []).map((coupon, idx) => {
        const discLabel = coupon.discountAmountINR ? `₹${Number(coupon.discountAmountINR).toLocaleString('en-IN')} OFF` : `${coupon.discountPercent || 0}% OFF`;
        const inPopup = !!coupon.showInPopup;
        return `
        <div class="coupon-admin-card" style="${inPopup ? 'border-color: rgba(197, 160, 89, 0.65); box-shadow: 0 0 0 1px rgba(197, 160, 89, 0.25);' : ''}">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
                <div class="coupon-code-pill" style="margin-bottom: 0;">${coupon.code}</div>
                ${inPopup ? '<span style="font-size: 0.68rem; font-weight: 700; padding: 3px 8px; border-radius: 999px; background: rgba(197, 160, 89, 0.22); color: #dfbd7c; border: 1px solid rgba(197, 160, 89, 0.45);"><i class="fa-solid fa-sparkles"></i> In Popup</span>' : ''}
            </div>
            <h4 style="color: var(--gold-light); font-size: 1.25rem; margin-bottom: 4px;">${discLabel}</h4>
            ${coupon.description ? `<p style="color: #e5ddd5; font-size: 0.8rem; margin-bottom: 6px;">${coupon.description}</p>` : ''}
            <p style="color: var(--admin-text-muted); font-size: 0.82rem; margin-bottom: 14px;">
                ${coupon.minSpendINR > 0 ? `Min. spend ₹${coupon.minSpendINR.toLocaleString('en-IN')}` : 'No minimum spend required'}
            </p>
            <div style="display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.08);">
                <label class="checkbox-label" style="font-size: 0.8rem; color: ${inPopup ? '#dfbd7c' : 'var(--admin-text-muted)'}; font-weight: ${inPopup ? '600' : '400'};">
                    <input type="checkbox" ${inPopup ? 'checked' : ''} onchange="toggleCouponPopup(${idx}, this.checked)">
                    <span><i class="fa-solid fa-tags" style="margin-right: 4px;"></i> Show in Website Popup</span>
                </label>
                <div style="display: flex; align-items: center; justify-content: space-between;">
                    <label class="checkbox-label" style="font-size: 0.8rem;">
                        <input type="checkbox" ${coupon.active ? 'checked' : ''} onchange="toggleCouponActive(${idx}, this.checked)">
                        <span>${coupon.active ? 'Active' : 'Disabled'}</span>
                    </label>
                    <div style="display: flex; gap: 6px;">
                        <button class="btn-icon" onclick="openCouponModal(${idx})" title="Edit Coupon">
                            <i class="fa-regular fa-pen-to-square"></i>
                        </button>
                        <button class="btn-icon btn-delete" onclick="deleteCoupon(${idx})" title="Delete">
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    </div>
                </div>
            </div>
        </div>`;
    }).join('');
}

function openCouponModal(editIdx = null) {
    document.getElementById('couponForm').reset();
    const idxInput = document.getElementById('editCouponIndex');
    const titleEl = document.getElementById('couponModalTitle');
    if (editIdx !== null && editIdx !== undefined && storeData.coupons && storeData.coupons[editIdx]) {
        const c = storeData.coupons[editIdx];
        if (idxInput) idxInput.value = String(editIdx);
        if (titleEl) titleEl.textContent = `Edit Coupon (${c.code})`;
        document.getElementById('couponCode').value = c.code || '';
        document.getElementById('couponPercent').value = c.discountPercent || 15;
        document.getElementById('couponMinSpend').value = c.minSpendINR || 0;
        const descEl = document.getElementById('couponDescription');
        if (descEl) descEl.value = c.description || '';
        document.getElementById('couponActiveCheck').checked = c.active !== false;
        const popupEl = document.getElementById('couponShowInPopupCheck');
        if (popupEl) popupEl.checked = !!c.showInPopup;
    } else {
        if (idxInput) idxInput.value = '';
        if (titleEl) titleEl.textContent = 'Create Promo Coupon';
        document.getElementById('couponActiveCheck').checked = true;
        const popupEl = document.getElementById('couponShowInPopupCheck');
        if (popupEl) popupEl.checked = false;
    }
    document.getElementById('couponModalBackdrop').classList.add('active');
}

function closeCouponModal() {
    document.getElementById('couponModalBackdrop').classList.remove('active');
}

function syncCouponOfferDetailsAcrossStore(oldCoupon, newCoupon, syncBanner = false) {
    if (!storeData || !newCoupon || !newCoupon.code) return;
    const oldCode = oldCoupon && oldCoupon.code ? String(oldCoupon.code).trim().toUpperCase() : '';
    const newCode = String(newCoupon.code).trim().toUpperCase();
    const newPct = Number(newCoupon.discountPercent || 0);
    const pctText = newPct > 0 ? `${newPct}% OFF` : '';

    const replaceOfferTokens = (str) => {
        let out = String(str || '');
        if (oldCode && oldCode !== newCode) {
            out = out.replace(new RegExp(`\\b${oldCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), newCode);
        }
        if (pctText && /\d+\s*%\s*off/i.test(out)) {
            out = out.replace(/\d+\s*%\s*off/gi, pctText);
        }
        return out;
    };

    // 1. Keep Bottom-Right Popup subtitle & timer label aligned when this coupon is shown in popup
    if (newCoupon.showInPopup && storeData.settings && storeData.settings.floatingCouponPopup) {
        const fcp = storeData.settings.floatingCouponPopup;
        if (fcp.subtitle) fcp.subtitle = replaceOfferTokens(fcp.subtitle);
        if (fcp.timerLabel) fcp.timerLabel = replaceOfferTokens(fcp.timerLabel);
    }

    // 2. Keep Top Announcement Bar aligned whenever an existing announcement mentions this coupon OR syncBanner is enabled for featured coupon
    if (Array.isArray(storeData.announcements)) {
        let matchedAny = false;
        storeData.announcements = storeData.announcements.map(ann => {
            const s = String(ann || '');
            const mentionsOld = oldCode && new RegExp(`\\b${oldCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s);
            const mentionsNew = new RegExp(`\\b${newCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s);
            if (mentionsOld || mentionsNew) {
                matchedAny = true;
                return replaceOfferTokens(s);
            }
            return ann;
        });

        if (!matchedAny && syncBanner && newCoupon.showInPopup && newCoupon.active) {
            const promoIdx = storeData.announcements.findIndex(a => /use code|%\s*off|sale:/i.test(String(a || '')) && !/shipping|delivery/i.test(String(a || '')));
            const minTxt = newCoupon.minSpendINR > 0 ? ` on orders above ₹${Number(newCoupon.minSpendINR).toLocaleString('en-IN')}` : ' across all products';
            const headlinePrefix = newCoupon.description ? `${newCoupon.description.split('—')[0].trim()}: ` : 'Special Offer: ';
            const newBanner = `✨ ${headlinePrefix}Use code ${newCode} for ${pctText || 'special savings'}${minTxt}`;
            if (promoIdx >= 0) {
                storeData.announcements[promoIdx] = newBanner;
            } else {
                storeData.announcements.unshift(newBanner);
            }
        }
        if (typeof renderAnnouncementsList === 'function') renderAnnouncementsList();
    }
}

function handleSaveCoupon(e) {
    e.preventDefault();
    const editIdxRaw = document.getElementById('editCouponIndex')?.value;
    const code = document.getElementById('couponCode').value.trim().toUpperCase();
    const discountPercent = parseInt(document.getElementById('couponPercent').value, 10);
    const minSpendINR = parseInt(document.getElementById('couponMinSpend').value, 10) || 0;
    const description = (document.getElementById('couponDescription')?.value || '').trim();
    const active = document.getElementById('couponActiveCheck').checked;
    const showInPopup = !!(document.getElementById('couponShowInPopupCheck') && document.getElementById('couponShowInPopupCheck').checked);
    const syncBanner = !!(document.getElementById('couponSyncOfferBannerCheck') && document.getElementById('couponSyncOfferBannerCheck').checked);

    const payload = { code, discountPercent, minSpendINR, active, showInPopup, description };

    if (!Array.isArray(storeData.coupons)) storeData.coupons = [];
    let oldCoupon = null;
    if (editIdxRaw !== '' && editIdxRaw !== undefined && storeData.coupons[parseInt(editIdxRaw, 10)]) {
        const idx = parseInt(editIdxRaw, 10);
        oldCoupon = { ...storeData.coupons[idx] };
        storeData.coupons[idx] = { ...storeData.coupons[idx], ...payload };
    } else {
        oldCoupon = storeData.coupons.find(c => c && String(c.code || '').toUpperCase() === code) || null;
        storeData.coupons = storeData.coupons.filter(c => c.code !== code);
        storeData.coupons.push(payload);
    }

    syncCouponOfferDetailsAcrossStore(oldCoupon, payload, syncBanner);

    closeCouponModal();
    renderCouponsGrid();
    saveAllStoreData();
    showToast(`Coupon ${code} (${discountPercent}% OFF) saved & synced across website!`);
}

function toggleCouponPopup(idx, checked) {
    if (!storeData.coupons || !storeData.coupons[idx]) return;
    storeData.coupons[idx].showInPopup = !!checked;
    if (checked && !storeData.coupons[idx].active) {
        storeData.coupons[idx].active = true;
    }
    if (checked) {
        syncCouponOfferDetailsAcrossStore(storeData.coupons[idx], storeData.coupons[idx], false);
    }
    renderCouponsGrid();
    saveAllStoreData(true);
    const c = storeData.coupons[idx];
    showToast(checked ? `${c.code} (${c.discountPercent || 0}% OFF) live in bottom-right website popup!` : `${c.code} removed from website popup`);
}

function toggleCouponActive(idx, checked) {
    storeData.coupons[idx].active = checked;
    saveAllStoreData(true);
    renderCouponsGrid();
    showToast(`Coupon ${checked ? 'enabled' : 'disabled'}`);
}

function deleteCoupon(idx) {
    if (confirm("Delete this coupon code?")) {
        storeData.coupons.splice(idx, 1);
        saveAllStoreData();
        renderCouponsGrid();
        showToast("Coupon deleted");
    }
}

// ==========================================
// 7. CURRENCIES & EXCHANGE RATES
// ==========================================
function renderCurrenciesTable() {
    const tbody = document.getElementById('currenciesAdminTbody');
    if (!tbody) return;

    const currencies = storeData.currencies || {};
    tbody.innerHTML = Object.keys(currencies).map(code => {
        const cur = currencies[code];
        const isBase = code === 'INR';
        const sampleConverted = (1000 * cur.rate).toFixed(code === 'INR' ? 0 : 2);

        return `
            <tr>
                <td><strong style="color: var(--gold-light);">${code}</strong></td>
                <td><span style="font-size: 1.1rem; color: var(--gold);">${cur.symbol}</span></td>
                <td>${cur.label}</td>
                <td>
                    ${isBase ? '<span class="status-badge badge-gold">1.00 (Base)</span>' : `
                        <input type="number" step="0.0001" value="${cur.rate}" class="admin-input" style="width: 110px;" onchange="updateCurrencyRate('${code}', this.value)">
                    `}
                </td>
                <td>${cur.symbol}${sampleConverted}</td>
                <td style="text-align: right;">
                    ${isBase ? '-' : `
                        <button class="btn-icon btn-delete" onclick="deleteCurrency('${code}')" title="Delete">
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    `}
                </td>
            </tr>
        `;
    }).join('');

}

function updateCurrencyRate(code, val) {
    const rate = parseFloat(val);
    if (!isNaN(rate) && rate > 0) {
        storeData.currencies[code].rate = rate;
        saveAllStoreData(true);
        renderCurrenciesTable();
        showToast(`Rate for ${code} updated to ${rate}`);
    }
}

async function autoSyncCurrencies() {
    showToast("Syncing live rates from Frankfurter API...", "info");
    try {
        const resp = await fetch("https://api.frankfurter.dev/v1/latest?base=INR");
        if (!resp.ok) throw new Error("API response not OK");
        const data = await resp.json();
        
        if (!data.rates) throw new Error("No rates returned");
        
        let updatedCount = 0;
        const currencies = storeData.currencies || {};
        
        for (const code of Object.keys(currencies)) {
            if (code === 'INR') continue;
            
            if (data.rates[code]) {
                currencies[code].rate = data.rates[code];
                updatedCount++;
            } else if (code === 'AED' && data.rates['USD']) {
                // AED is pegged to USD (1 USD = 3.6725 AED)
                currencies['AED'].rate = data.rates['USD'] * 3.6725;
                updatedCount++;
            }
        }
        
        if (updatedCount > 0) {
            saveAllStoreData(true);
            renderCurrenciesTable();
            showToast(`Successfully synced ${updatedCount} exchange rates!`);
        } else {
            showToast("No matching currencies found to sync.");
        }
    } catch (err) {
        console.error("Currency sync failed:", err);
        showToast("Failed to sync live rates. Check console.");
    }
}

function openCurrencyModal() {
    const code = prompt("Enter 3-letter Currency Code (e.g. CAD, AUD, SGD):");
    if (!code) return;
    const upper = code.trim().toUpperCase();
    const symbol = prompt(`Enter Symbol for ${upper} (e.g. $, C$, S$):`, '$');
    const rate = parseFloat(prompt(`Enter conversion rate vs 1 INR (e.g. 0.016):`, '0.016'));

    if (upper && symbol && !isNaN(rate)) {
        storeData.currencies[upper] = {
            symbol,
            rate,
            label: `${upper} (${symbol})`
        };
        saveAllStoreData();
        renderCurrenciesTable();
        showToast(`Currency ${upper} added!`);
    }
}

function deleteCurrency(code) {
    if (confirm(`Remove currency ${code}?`)) {
        delete storeData.currencies[code];
        saveAllStoreData();
        renderCurrenciesTable();
        showToast(`Currency ${code} removed`);
    }
}

// ==========================================
// 8. BRAND SPOTLIGHT STORY
// ==========================================
function renderSpotlightForm() {
    const s = storeData.spotlight || {};
    document.getElementById('spotlightTagInput').value = s.tag || '';
    document.getElementById('spotlightTitleInput').value = s.title || '';
    document.getElementById('spotlightDesc1Input').value = s.desc1 || '';
    document.getElementById('spotlightDesc2Input').value = s.desc2 || '';
    document.getElementById('spotlightImgMainInput').value = s.imgMain || '';
    document.getElementById('spotlightImgSubInput').value = s.imgSub || '';
    document.getElementById('spotlightBadgeTitleInput').value = s.badgeTitle || '';
    document.getElementById('spotlightBadgeSubInput').value = s.badgeSub || '';

    previewImg(s.imgMain, 'spotlightPreviewMain');
    previewImg(s.imgSub, 'spotlightPreviewSub');

    // Features
    const featContainer = document.getElementById('spotlightFeaturesAdmin');
    if (featContainer) {
        featContainer.innerHTML = (s.features || []).map((f, idx) => `
            <div style="background: var(--admin-surface-light); padding: 14px; border-radius: var(--radius-sm); border: 1px solid var(--admin-border);">
                <label style="color: var(--gold); font-size: 0.75rem; font-weight: 700;">PILLAR 0${idx + 1}</label>
                <input type="text" value="${f.title}" class="admin-input" style="margin-bottom: 8px; font-weight: 600;" onchange="storeData.spotlight.features[${idx}].title = this.value">
                <textarea rows="2" class="admin-textarea" onchange="storeData.spotlight.features[${idx}].desc = this.value">${f.desc}</textarea>
            </div>
        `).join('');
    }
}

function saveSpotlightSettings() {
    storeData.spotlight.tag = document.getElementById('spotlightTagInput').value.trim();
    storeData.spotlight.title = document.getElementById('spotlightTitleInput').value.trim();
    storeData.spotlight.desc1 = document.getElementById('spotlightDesc1Input').value.trim();
    storeData.spotlight.desc2 = document.getElementById('spotlightDesc2Input').value.trim();
    storeData.spotlight.imgMain = document.getElementById('spotlightImgMainInput').value.trim();
    storeData.spotlight.imgSub = document.getElementById('spotlightImgSubInput').value.trim();
    storeData.spotlight.badgeTitle = document.getElementById('spotlightBadgeTitleInput').value.trim();
    storeData.spotlight.badgeSub = document.getElementById('spotlightBadgeSubInput').value.trim();

    saveAllStoreData();
    showToast("Brand Story updated!");
}

// ==========================================
// 9. CUSTOMER TESTIMONIALS (Full Create / Edit / Upload / Delete)
// ==========================================
function renderTestimonialsGrid() {
    const grid = document.getElementById('testimonialsAdminGrid');
    if (!grid) return;

    const list = storeData.testimonials || [];
    grid.innerHTML = list.map((t) => {
        const safeName = String(t.name || '').replace(/</g, '&lt;');
        const safeCity = String(t.city || '').replace(/</g, '&lt;');
        const safeTitle = String(t.title || '').replace(/</g, '&lt;');
        const safeText = String(t.text || '').replace(/</g, '&lt;');
        const safeProd = String(t.productName || '').replace(/</g, '&lt;');
        return `
        <div class="admin-card" style="margin: 0; padding: 0; overflow: hidden; display: flex; flex-direction: column;">
            <div style="width: 100%; height: 210px; overflow: hidden; background: #f8f3ee;">
                <img src="${t.avatar || ''}" alt="${safeName}" style="width: 100%; height: 100%; object-fit: cover; object-position: center 20%;" onerror="this.style.opacity='0.2'">
            </div>
            <div style="padding: 14px; display: flex; flex-direction: column; flex: 1;">
                <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px;">
                    <div>
                        <h4 style="margin: 0; font-size: 0.95rem; color: var(--admin-text);">${safeName}</h4>
                        <span style="color: var(--admin-text-muted); font-size: 0.78rem;">${safeCity} • ⭐ ${t.rating || 5}/5</span>
                    </div>
                </div>
                ${safeTitle ? `<p style="color: var(--admin-text); font-size: 0.84rem; font-weight: 600; margin: 0 0 6px 0; line-height: 1.35;">"${safeTitle}"</p>` : ''}
                <p style="color: var(--admin-text-muted); font-size: 0.82rem; font-style: italic; line-height: 1.45; margin: 0 0 12px 0; flex: 1;">"${safeText}"</p>
                ${safeProd ? `<div style="font-size: 0.74rem; color: var(--gold-light); margin-bottom: 10px;"><i class="fa-regular fa-gem"></i> ${safeProd}</div>` : ''}
                <div style="display: flex; justify-content: flex-end; gap: 8px; padding-top: 8px; border-top: 1px solid var(--admin-border);">
                    <button type="button" class="btn-icon" onclick="openTestimonialModal(${t.id})" title="Edit Feedback" style="background: rgba(197, 160, 89, 0.14); color: var(--gold-light);">
                        <i class="fa-regular fa-pen-to-square"></i>
                    </button>
                    <button type="button" class="btn-icon btn-delete" onclick="deleteTestimonial(${t.id})" title="Delete Feedback">
                        <i class="fa-regular fa-trash-can"></i>
                    </button>
                </div>
            </div>
        </div>
        `;
    }).join('');
}

function openTestimonialModal(editId = null) {
    const form = document.getElementById('testimonialForm');
    if (form) form.reset();

    const idInput = document.getElementById('editTestimonialId');
    const titleEl = document.getElementById('testimonialModalTitle');
    const previewEl = document.getElementById('reviewAvatarPreview');

    if (editId !== null && editId !== undefined) {
        const existing = (storeData.testimonials || []).find(t => String(t.id) === String(editId));
        if (existing) {
            if (idInput) idInput.value = String(existing.id);
            if (titleEl) titleEl.textContent = 'Edit Customer Feedback';
            document.getElementById('reviewName').value = existing.name || '';
            document.getElementById('reviewCity').value = existing.city || '';
            document.getElementById('reviewRating').value = String(existing.rating || 5);
            document.getElementById('reviewAvatar').value = existing.avatar || '';
            const rTitle = document.getElementById('reviewTitle');
            if (rTitle) rTitle.value = existing.title || '';
            const rProdName = document.getElementById('reviewProductName');
            if (rProdName) rProdName.value = existing.productName || '';
            const rProdId = document.getElementById('reviewProductId');
            if (rProdId) rProdId.value = existing.productId || '';
            document.getElementById('reviewText').value = existing.text || '';
            if (previewEl) previewEl.src = existing.avatar || '';
            document.getElementById('testimonialModalBackdrop').classList.add('active');
            return;
        }
    }

    if (idInput) idInput.value = '';
    if (titleEl) titleEl.textContent = 'Add Customer Review';
    if (previewEl) previewEl.src = '';
    document.getElementById('testimonialModalBackdrop').classList.add('active');
}

function closeTestimonialModal() {
    document.getElementById('testimonialModalBackdrop').classList.remove('active');
}

function handleSaveTestimonial(e) {
    e.preventDefault();
    const editId = (document.getElementById('editTestimonialId')?.value || '').trim();
    const name = document.getElementById('reviewName').value.trim();
    const city = document.getElementById('reviewCity').value.trim();
    const rating = parseInt(document.getElementById('reviewRating').value, 10) || 5;
    const avatar = document.getElementById('reviewAvatar').value.trim();
    const title = (document.getElementById('reviewTitle')?.value || '').trim();
    const productName = (document.getElementById('reviewProductName')?.value || '').trim();
    const productId = (document.getElementById('reviewProductId')?.value || '').trim();
    const text = document.getElementById('reviewText').value.trim();

    if (!Array.isArray(storeData.testimonials)) storeData.testimonials = [];

    if (editId) {
        const idx = storeData.testimonials.findIndex(t => String(t.id) === editId);
        if (idx !== -1) {
            storeData.testimonials[idx] = {
                ...storeData.testimonials[idx],
                name,
                city,
                rating,
                avatar,
                title,
                productName,
                productId,
                text,
                verified: true
            };
            closeTestimonialModal();
            saveAllStoreData();
            renderTestimonialsGrid();
            showToast("Customer feedback updated!");
            return;
        }
    }

    const newId = storeData.testimonials.length ? Math.max(...storeData.testimonials.map(t => Number(t.id) || 0)) + 1 : 1;
    storeData.testimonials.push({
        id: newId,
        name,
        city,
        rating,
        avatar,
        title,
        productName,
        productId,
        text,
        verified: true
    });

    closeTestimonialModal();
    saveAllStoreData();
    renderTestimonialsGrid();
    showToast("Customer review added!");
}

function deleteTestimonial(id) {
    if (confirm("Delete this review?")) {
        storeData.testimonials = (storeData.testimonials || []).filter(t => String(t.id) !== String(id));
        saveAllStoreData();
        renderTestimonialsGrid();
        showToast("Review deleted");
    }
}

// ==========================================
// 10. INSTAGRAM REELS & VIDEO GALLERY MANAGER
// ==========================================
function renderInstagramGrid() {
    const grid = document.getElementById('instagramAdminGrid');
    if (!grid) return;

    loadInstagramSettingsForm();

    const countLabel = document.getElementById('reelsCountLabel');
    if (countLabel) countLabel.textContent = (storeData.instagram || []).length;

    if (!storeData.instagram || storeData.instagram.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 36px; color: var(--admin-text-muted);">No reels added yet. Paste a link above or sync from Instagram.</div>`;
        return;
    }

    grid.innerHTML = (storeData.instagram || []).map((item, idx) => {
        const videoSrc = item.videoUrl || item.rawVideoUrl || '';
        const posterSrc = item.thumbnail || '';
        const permalink = item.permalink || 'https://www.instagram.com/soreva_jewels';
        const title = item.title || 'Sorèva Reel';
        const caption = item.caption || title;

        return `
        <div class="insta-edit-card" id="insta_card_${item.id || idx}">
            <video src="${videoSrc}" poster="${posterSrc}" controls preload="metadata" style="width: 100%; aspect-ratio: 9/16; max-height: 200px; object-fit: cover; border-radius: 6px; background: #000; margin-bottom: 8px;"></video>
            
            <div class="form-group" style="margin-bottom: 8px;">
                <label style="font-size: 0.72rem; color: var(--admin-text-muted);">Reel Title / Product</label>
                <input type="text" value="${(title || '').replace(/"/g, '&quot;')}" class="admin-input" style="font-size: 0.8rem; padding: 6px;" onchange="storeData.instagram[${idx}].title = this.value">
            </div>

            <div class="form-group" style="margin-bottom: 8px;">
                <label style="font-size: 0.72rem; color: var(--admin-text-muted);">Caption</label>
                <textarea class="admin-textarea" rows="2" style="font-size: 0.78rem; padding: 6px;" onchange="storeData.instagram[${idx}].caption = this.value">${(caption || '').replace(/</g, '&lt;')}</textarea>
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; padding-top: 6px; border-top: 1px solid var(--admin-border); margin-top: 6px;">
                <a href="${permalink}" target="_blank" rel="noopener" style="font-size: 0.74rem; color: var(--gold-light); text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                    <i class="fa-brands fa-instagram"></i> View on IG
                </a>
                <button type="button" class="btn-icon btn-delete" onclick="deleteReelFromGallery('${item.id || idx}')" title="Delete Reel" style="height: 28px; width: 28px; font-size: 0.78rem;">
                    <i class="fa-regular fa-trash-can"></i>
                </button>
            </div>
        </div>
        `;
    }).join('');

}

function copyInstaWebhookUrl() {
    const el = document.getElementById('instaWebhookCallbackUrl');
    const url = el ? el.value : `${window.location.origin}/api/webhooks/instagram`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => showToast('Webhook Callback URL copied!'));
    } else if (el) {
        el.select();
        document.execCommand('copy');
        showToast('Webhook Callback URL copied!');
    }
}

function onInstaScheduleModeChange() {
    const autoSync = document.getElementById('instaSettingAutoSync')?.checked ?? true;
    const mode = document.getElementById('instaSettingScheduleMode')?.value || 'realtime';
    const fieldsWrap = document.getElementById('instaScheduleConfigFields');
    const rtGroup = document.getElementById('instaRealtimeMinutesGroup');
    const whBox = document.getElementById('instaWebhookConfigBox');
    const dailyGroup = document.getElementById('instaDailyTimeGroup');
    const intervalGroup = document.getElementById('instaIntervalGroup');
    const nextBadge = document.getElementById('instaNextSyncBadge');
    const nextLabel = document.getElementById('instaNextSyncLabel');
    const rtMinsVal = document.getElementById('instaSettingRealtimeMinutes')?.value || '2';
    const dailyTimeVal = document.getElementById('instaSettingDailyTime')?.value || '02:00';
    const intervalVal = document.getElementById('instaSettingIntervalHours')?.value || '24';

    if (fieldsWrap) {
        fieldsWrap.style.opacity = autoSync ? '1' : '0.45';
        fieldsWrap.style.pointerEvents = autoSync ? 'auto' : 'none';
    }
    if (whBox) {
        whBox.style.opacity = autoSync ? '1' : '0.45';
    }
    if (rtGroup) rtGroup.style.display = mode === 'realtime' ? '' : 'none';
    if (dailyGroup) dailyGroup.style.display = mode === 'daily_time' ? '' : 'none';
    if (intervalGroup) intervalGroup.style.display = mode === 'interval' ? '' : 'none';

    if (nextBadge && nextLabel) {
        if (!autoSync) {
            nextBadge.style.background = 'rgba(245, 158, 11, 0.14)';
            nextBadge.style.color = '#fbbf24';
            nextBadge.style.borderColor = 'rgba(245, 158, 11, 0.3)';
            nextLabel.textContent = 'Auto-Refresh Paused (Manual Only)';
        } else {
            nextBadge.style.background = 'rgba(16, 185, 129, 0.14)';
            nextBadge.style.color = '#34d399';
            nextBadge.style.borderColor = 'rgba(16, 185, 129, 0.3)';
            if (mode === 'realtime') {
                nextLabel.textContent = `Real-Time Auto-Detect (Every ${rtMinsVal} min + Instant Webhook)`;
            } else if (mode === 'daily_time') {
                const [hh, mm] = dailyTimeVal.split(':').map(n => parseInt(n || '0', 10));
                const suffix = hh >= 12 ? 'PM' : 'AM';
                const h12 = String(hh % 12 || 12).padStart(2, '0');
                const mStr = String(mm || 0).padStart(2, '0');
                nextLabel.textContent = `Next Auto-Sync: Daily at ${h12}:${mStr} ${suffix} IST`;
            } else {
                nextLabel.textContent = `Next Auto-Sync: Every ${intervalVal} Hours`;
            }
        }
    }
}

function loadInstagramSettingsForm() {
    const s = storeData.settings?.instagram || {};
    if (s.metaAccessToken && s.metaAccessToken.startsWith('EAIplBm8YawQBStVveBOSRHpc6ZAuePcw')) {
        s.metaAccessToken = '';
    }
    const handleInput = document.getElementById('instaSettingHandle');
    const tokenInput = document.getElementById('instaSettingToken');
    const accountInput = document.getElementById('instaSettingAccountId');
    const autoSyncInput = document.getElementById('instaSettingAutoSync');
    const scheduleModeInput = document.getElementById('instaSettingScheduleMode');
    const rtMinsInput = document.getElementById('instaSettingRealtimeMinutes');
    const dailyTimeInput = document.getElementById('instaSettingDailyTime');
    const intervalInput = document.getElementById('instaSettingIntervalHours');
    const whUrlInput = document.getElementById('instaWebhookCallbackUrl');
    const whVerifyInput = document.getElementById('instaWebhookVerifyToken');
    const whSecretInput = document.getElementById('instaWebhookAppSecret');
    const lastCheckedLabel = document.getElementById('instaLastCheckedLabel');
    const statusPill = document.getElementById('instaConnStatus');
    const lastSyncLabel = document.getElementById('instaLastSyncLabel');
    const lastSyncSourceBadge = document.getElementById('instaLastSyncSourceBadge');
    const nextSyncLabel = document.getElementById('instaNextSyncLabel');

    if (handleInput) handleInput.value = s.handle || 'soreva_jewels';
    if (tokenInput) tokenInput.value = s.metaAccessToken || '';
    if (accountInput) accountInput.value = s.instagramAccountId || '17841439896942804';
    if (autoSyncInput) autoSyncInput.checked = s.autoSync !== false;
    if (scheduleModeInput) scheduleModeInput.value = s.autoSyncScheduleMode || 'realtime';
    if (rtMinsInput) rtMinsInput.value = String(s.realtimeCheckMinutes || 2);
    if (dailyTimeInput) dailyTimeInput.value = s.autoSyncDailyTime || '02:00';
    if (intervalInput) intervalInput.value = String(s.autoSyncIntervalHours || 24);
    if (whUrlInput) whUrlInput.value = `${window.location.origin}${s.webhookCallbackPath || '/api/webhooks/instagram'}`;
    if (whVerifyInput) whVerifyInput.value = s.webhookVerifyToken || 'soreva_ig_live_2026';
    if (whSecretInput && s.hasWebhookSecret && !whSecretInput.value) whSecretInput.value = '••••••••';
    if (lastCheckedLabel) {
        if (s.lastWebhookIST) {
            lastCheckedLabel.textContent = `Last webhook push: ${s.lastWebhookIST}`;
        } else if (s.lastCheckedIST) {
            lastCheckedLabel.textContent = `Last live check: ${s.lastCheckedIST}`;
        } else {
            lastCheckedLabel.textContent = 'Live watcher active';
        }
    }

    onInstaScheduleModeChange();

    if (nextSyncLabel && s.nextScheduledSyncLabel && s.autoSync !== false) {
        nextSyncLabel.textContent = s.nextScheduledSyncLabel;
    }

    if (statusPill) {
        if (s.metaAccessToken || s.hasToken) {
            statusPill.className = 'insta-status-pill connected';
            statusPill.innerHTML = '<i class="fa-solid fa-circle-check"></i> Meta API Connected';
        } else {
            statusPill.className = 'insta-status-pill ready';
            statusPill.innerHTML = '<i class="fa-solid fa-circle-check"></i> Gallery Live Active';
        }
    }

    if (lastSyncLabel) {
        if (s.lastSyncIST) {
            lastSyncLabel.textContent = `Last synced: ${s.lastSyncIST}`;
        } else if (s.lastSync) {
            lastSyncLabel.textContent = `Last synced: ${new Date(s.lastSync).toLocaleString('en-IN')}`;
        } else {
            lastSyncLabel.textContent = 'Last synced: Today';
        }
    }

    if (lastSyncSourceBadge) {
        if (s.lastSyncSource) {
            lastSyncSourceBadge.style.display = 'inline-block';
            lastSyncSourceBadge.textContent = s.lastSyncSource;
        } else {
            lastSyncSourceBadge.style.display = 'none';
        }
    }

    // Fetch live schedule status from server once per session/render if nextScheduledSyncLabel is missing
    if (!window._instaFeedStatusFetched) {
        window._instaFeedStatusFetched = true;
        fetch('/api/instagram/feed')
            .then(r => r.json())
            .then(data => {
                if (data && data.success && data.settings) {
                    if (!storeData.settings) storeData.settings = {};
                    storeData.settings.instagram = Object.assign({}, storeData.settings.instagram || {}, data.settings);
                    loadInstagramSettingsForm();
                }
            })
            .catch(() => {});
    }
}

async function saveInstagramSettings() {
    const handle = document.getElementById('instaSettingHandle')?.value.trim() || 'soreva_jewels';
    const metaAccessToken = document.getElementById('instaSettingToken')?.value.trim() || '';
    const instagramAccountId = document.getElementById('instaSettingAccountId')?.value.trim() || '17841439896942804';
    const autoSync = document.getElementById('instaSettingAutoSync')?.checked ?? true;
    const autoSyncScheduleMode = document.getElementById('instaSettingScheduleMode')?.value || 'realtime';
    const realtimeCheckMinutes = parseInt(document.getElementById('instaSettingRealtimeMinutes')?.value || '2', 10) || 2;
    const autoSyncDailyTime = document.getElementById('instaSettingDailyTime')?.value || '02:00';
    const autoSyncIntervalHours = parseInt(document.getElementById('instaSettingIntervalHours')?.value || '24', 10) || 24;
    const webhookVerifyToken = document.getElementById('instaWebhookVerifyToken')?.value.trim() || 'soreva_ig_live_2026';
    const webhookAppSecret = document.getElementById('instaWebhookAppSecret')?.value.trim() || '';

    if (!storeData.settings) storeData.settings = {};
    storeData.settings.instagram = Object.assign({}, storeData.settings.instagram || {}, {
        handle,
        profileUrl: `https://www.instagram.com/${handle}`,
        metaAccessToken,
        instagramAccountId,
        autoSync,
        autoSyncScheduleMode,
        realtimeCheckMinutes,
        autoSyncDailyTime,
        autoSyncTimezone: 'Asia/Kolkata',
        autoSyncIntervalHours,
        webhookVerifyToken
    });

    saveAllStoreData();

    try {
        const res = await fetch('/api/instagram/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                handle,
                metaAccessToken,
                instagramAccountId,
                autoSync,
                autoSyncScheduleMode,
                realtimeCheckMinutes,
                autoSyncDailyTime,
                autoSyncTimezone: 'Asia/Kolkata',
                autoSyncIntervalHours,
                webhookVerifyToken,
                webhookAppSecret
            })
        });
        const data = await res.json();
        if (data.success) {
            if (data.settings) {
                storeData.settings.instagram = Object.assign({}, storeData.settings.instagram, data.settings);
            }
            loadInstagramSettingsForm();
            showToast(data.message || `Instagram daily ${autoSyncDailyTime} IST auto-sync saved!`);
        } else {
            showToast(data.error || "Failed to save settings");
        }
    } catch (e) {
        showToast("Settings saved locally");
    }
}

async function syncInstagramFeed() {
    const btn = document.getElementById('btnSyncInsta');
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Syncing Reels...';
    }

    const tokenInputEl = document.getElementById('instaSettingToken');
    const token = tokenInputEl?.value.trim() || '';
    const accountId = document.getElementById('instaSettingAccountId')?.value.trim();
    const handle = document.getElementById('instaSettingHandle')?.value.trim() || 'soreva_jewels';

    try {
        const res = await fetch('/api/instagram/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessToken: token, accountId, handle })
        });
        const data = await res.json();
        if (data.success && data.items) {
            storeData.instagram = data.items;
            if (!storeData.settings) storeData.settings = {};
            if (!storeData.settings.instagram) storeData.settings.instagram = {};
            if (data.settings) {
                storeData.settings.instagram = Object.assign({}, storeData.settings.instagram, data.settings);
            }
            if (data.tokenCleared) {
                storeData.settings.instagram.metaAccessToken = '';
                if (tokenInputEl) tokenInputEl.value = '';
            }
            storeData.settings.instagram.lastSync = data.lastSync || new Date().toISOString();
            if (data.lastSyncIST) storeData.settings.instagram.lastSyncIST = data.lastSyncIST;
            if (data.lastSyncSource) storeData.settings.instagram.lastSyncSource = data.lastSyncSource;
            if (data.nextScheduledSyncLabel) storeData.settings.instagram.nextScheduledSyncLabel = data.nextScheduledSyncLabel;
            saveAllStoreData();
            renderInstagramGrid();
            showToast(data.message || `Synced ${data.items.length} reels from Instagram!`);
        } else {
            alert("Instagram Sync Notice:\n\n" + (data.error || "Could not sync from Meta API. Make sure your Meta Access Token is valid."));
        }
    } catch (e) {
        alert("Sync error: " + e.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalText;
        }
    }
}

async function addNewReelToGallery() {
    const urlInput = document.getElementById('newReelUrl');
    const titleInput = document.getElementById('newReelTitle');
    const captionInput = document.getElementById('newReelCaption');

    const url = urlInput ? urlInput.value.trim() : '';
    const title = titleInput ? titleInput.value.trim() : '';
    const caption = captionInput ? captionInput.value.trim() : '';

    if (!url) {
        alert("Please enter an Instagram reel URL or video link.");
        return;
    }

    try {
        const res = await fetch('/api/instagram/reels/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, title, caption })
        });
        const data = await res.json();
        if (data.success && data.item) {
            if (!storeData.instagram) storeData.instagram = [];
            storeData.instagram.unshift(data.item);
            saveAllStoreData();
            renderInstagramGrid();
            if (urlInput) urlInput.value = '';
            if (titleInput) titleInput.value = '';
            if (captionInput) captionInput.value = '';
            showToast("New reel added to gallery!");
        } else {
            showToast(data.error || "Failed to add reel");
        }
    } catch (e) {
        showToast("Error: " + e.message);
    }
}

async function deleteReelFromGallery(id) {
    if (!confirm("Are you sure you want to remove this reel from your social gallery?")) return;

    try {
        await fetch('/api/instagram/reels/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
        });
        storeData.instagram = (storeData.instagram || []).filter(r => String(r.id) !== String(id));
        saveAllStoreData();
        renderInstagramGrid();
        showToast("Reel removed from gallery");
    } catch (e) {
        showToast("Error removing reel");
    }
}

function saveInstagramFeed() {
    saveAllStoreData();
    showToast("Instagram Gallery changes saved!");
}

// ==========================================
// 11. SETTINGS & SECURITY
// ==========================================
function renderSettingsForm() {
    const s = storeData.settings || {};
    document.getElementById('settingStoreName').value = s.storeName || 'Sorèva';
    document.getElementById('settingTagline').value = s.tagline || '';
    document.getElementById('settingLogoUrl').value = s.logoUrl || 'assets/logo-black.png';
    document.getElementById('settingLogoWhiteUrl').value = s.logoWhiteUrl || 'assets/logo-white.png';
    document.getElementById('settingEmail').value = s.contactEmail || '';
    document.getElementById('settingPhone').value = s.contactPhone || '';
    document.getElementById('settingInstagram').value = s.instagramHandle || '';
    const gstinEl = document.getElementById('settingGstin');
    if (gstinEl) gstinEl.value = s.gstin || '29AFZFS8289K1ZF';
    const gstRateEl = document.getElementById('settingGstRate');
    if (gstRateEl) gstRateEl.value = (s.gstRate !== undefined) ? s.gstRate : 3;
    const gstEnabledEl = document.getElementById('settingGstEnabled');
    if (gstEnabledEl) gstEnabledEl.checked = (s.gstEnabled !== undefined) ? Boolean(s.gstEnabled) : true;
    
    const profitMarkupEl = document.getElementById('settingProfitMarkup');
    const profitFlatEl = document.getElementById('settingProfitFlat');
    if (profitMarkupEl) profitMarkupEl.value = (s.profitMarkup !== undefined) ? s.profitMarkup : 2.2;
    if (profitFlatEl) profitFlatEl.value = (s.profitFlat !== undefined) ? s.profitFlat : 0;

    populatePricingEngineSettings(s);

    previewImg(s.logoUrl || 'assets/logo-black.png', 'logoPreview');
    previewImg(s.logoWhiteUrl || 'assets/logo-white.png', 'logoWhitePreview');
}

const DEFAULT_ADMIN_PRICING_EXPENSES = {
    boxEarringsRingsINR: 60,
    boxBanglesPendantsINR: 80,
    boxNecklaceINR: 150,
    boxDefaultINR: 100,
    shippingINR: 200,
    razorpayPct: 2.5,
    gstPct: 3.0,
    monthlyMarketingINR: 15000,
    monthlyHostingINR: 2000,
    monthlyAiINR: 2000,
    roundToBoutique: true
};

const DEFAULT_ADMIN_PRICING_TIERS = [
    { id: 't1', label: 'Under ₹250 (Studs, Rings)',        minCost: 0,    maxCost: 250,    baseFactor: 1.85, minPureProfit: 220,  adsTechShare: 180 },
    { id: 't2', label: '₹250 – ₹499 (Small Earrings)',     minCost: 250,  maxCost: 500,    baseFactor: 1.75, minPureProfit: 300,  adsTechShare: 250 },
    { id: 't3', label: '₹500 – ₹999 (Jhumkas, Bangles)',   minCost: 500,  maxCost: 1000,   baseFactor: 1.68, minPureProfit: 420,  adsTechShare: 330 },
    { id: 't4', label: '₹1,000 – ₹1,999 (Classic Sets)',   minCost: 1000, maxCost: 2000,   baseFactor: 1.62, minPureProfit: 700,  adsTechShare: 420 },
    { id: 't5', label: '₹2,000 – ₹3,999 (Collar/Festive)', minCost: 2000, maxCost: 4000,   baseFactor: 1.52, minPureProfit: 1250, adsTechShare: 550 },
    { id: 't6', label: '₹4,000+ (Bridal Necklaces)',       minCost: 4000, maxCost: 999999, baseFactor: 1.48, minPureProfit: 2100, adsTechShare: 700 }
];

function updateMonthlyOverheadTotalLabel() {
    const mkt = parseFloat(document.getElementById('expMonthlyMarketing')?.value) || 0;
    const host = parseFloat(document.getElementById('expMonthlyHosting')?.value) || 0;
    const ai = parseFloat(document.getElementById('expMonthlyAi')?.value) || 0;
    const lbl = document.getElementById('expMonthlyTotalLabel');
    if (lbl) lbl.textContent = `₹${Math.round(mkt + host + ai).toLocaleString('en-IN')}/mo`;
}

function togglePricingModeUI() {
    const modeEl = document.getElementById('settingPricingMode');
    const mode = modeEl ? modeEl.value : 'flat';
    const tieredBlock = document.getElementById('tieredPricingConfigBlock');
    const flatBlock = document.getElementById('flatPricingConfigBlock');
    const badge = document.getElementById('pricingActiveModeBadge');
    if (tieredBlock) tieredBlock.style.display = (mode === 'tiered') ? 'block' : 'none';
    if (flatBlock) flatBlock.style.display = (mode === 'flat') ? 'block' : 'none';
    if (badge) {
        if (mode === 'tiered') {
            badge.textContent = '6-Tier Expense-Backed';
            badge.style.background = 'rgba(244,198,207,0.18)';
            badge.style.color = '#f4c6cf';
        } else {
            badge.textContent = 'Classic Flat Multiplier';
            badge.style.background = 'rgba(255,255,255,0.1)';
            badge.style.color = '#e5e7eb';
        }
    }
}

function renderPricingTiersTable(tiers) {
    const tbody = document.getElementById('pricingTiersTableBody');
    if (!tbody) return;
    const list = (Array.isArray(tiers) && tiers.length > 0) ? tiers : DEFAULT_ADMIN_PRICING_TIERS;
    tbody.innerHTML = list.map((t, idx) => `
        <tr data-tier-idx="${idx}" data-tier-id="${t.id || ('t' + (idx + 1))}" style="border-bottom: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 6px 6px;">
                <input type="text" class="admin-input tier-label-inp" value="${String(t.label || '').replace(/"/g, '&quot;')}" style="padding: 5px 8px; font-size: 0.75rem; min-width: 155px;">
            </td>
            <td style="padding: 6px 6px;">
                <input type="number" class="admin-input tier-min-inp" step="1" value="${Number(t.minCost ?? 0)}" style="padding: 5px 8px; font-size: 0.75rem; width: 82px;">
            </td>
            <td style="padding: 6px 6px;">
                <input type="number" class="admin-input tier-max-inp" step="1" value="${Number(t.maxCost ?? 999999)}" style="padding: 5px 8px; font-size: 0.75rem; width: 88px;">
            </td>
            <td style="padding: 6px 6px;">
                <input type="number" class="admin-input tier-factor-inp" step="0.01" value="${Number(t.baseFactor ?? 1.65)}" style="padding: 5px 8px; font-size: 0.75rem; width: 78px;">
            </td>
            <td style="padding: 6px 6px;">
                <input type="number" class="admin-input tier-profit-inp" step="10" value="${Number(t.minPureProfit ?? 300)}" style="padding: 5px 8px; font-size: 0.75rem; width: 84px;">
            </td>
            <td style="padding: 6px 6px;">
                <input type="number" class="admin-input tier-adstech-inp" step="10" value="${Number(t.adsTechShare ?? 300)}" style="padding: 5px 8px; font-size: 0.75rem; width: 84px;">
            </td>
        </tr>
    `).join('');
}

function resetPricingTiersToDefault() {
    renderPricingTiersTable(JSON.parse(JSON.stringify(DEFAULT_ADMIN_PRICING_TIERS)));
    const exp = DEFAULT_ADMIN_PRICING_EXPENSES;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    setVal('expBoxEarrings', exp.boxEarringsRingsINR);
    setVal('expBoxBangles', exp.boxBanglesPendantsINR);
    setVal('expBoxNecklace', exp.boxNecklaceINR);
    setVal('expShippingINR', exp.shippingINR);
    setVal('expRazorpayPct', exp.razorpayPct);
    setVal('expMonthlyMarketing', exp.monthlyMarketingINR);
    setVal('expMonthlyHosting', exp.monthlyHostingINR);
    setVal('expMonthlyAi', exp.monthlyAiINR);
    setVal('expFlat200MinSpend', 1299);
    const rb = document.getElementById('expRoundBoutique');
    if (rb) rb.checked = true;
    updateMonthlyOverheadTotalLabel();
    showToast('Reset to recommended 6-tier expense defaults.');
}

function collectPricingConfigFromDOM() {
    const mode = document.getElementById('settingPricingMode')?.value || 'flat';
    const profitMarkup = parseFloat(document.getElementById('settingProfitMarkup')?.value) || 2.2;
    const profitFlat = parseFloat(document.getElementById('settingProfitFlat')?.value) || 0;
    const pricingExpenses = {
        boxEarringsRingsINR: parseFloat(document.getElementById('expBoxEarrings')?.value) || 60,
        boxBanglesPendantsINR: parseFloat(document.getElementById('expBoxBangles')?.value) || 80,
        boxNecklaceINR: parseFloat(document.getElementById('expBoxNecklace')?.value) || 150,
        boxDefaultINR: 100,
        shippingINR: parseFloat(document.getElementById('expShippingINR')?.value) || 200,
        razorpayPct: parseFloat(document.getElementById('expRazorpayPct')?.value) || 2.5,
        gstPct: parseFloat(document.getElementById('settingGstRate')?.value) || 3.0,
        monthlyMarketingINR: parseFloat(document.getElementById('expMonthlyMarketing')?.value) || 15000,
        monthlyHostingINR: parseFloat(document.getElementById('expMonthlyHosting')?.value) || 2000,
        monthlyAiINR: parseFloat(document.getElementById('expMonthlyAi')?.value) || 2000,
        roundToBoutique: document.getElementById('expRoundBoutique') ? Boolean(document.getElementById('expRoundBoutique').checked) : true
    };
    const rows = Array.from(document.querySelectorAll('#pricingTiersTableBody tr'));
    const pricingTiers = rows.length > 0 ? rows.map((tr, idx) => ({
        id: tr.getAttribute('data-tier-id') || ('t' + (idx + 1)),
        label: tr.querySelector('.tier-label-inp')?.value.trim() || `Tier ${idx + 1}`,
        minCost: parseFloat(tr.querySelector('.tier-min-inp')?.value) || 0,
        maxCost: parseFloat(tr.querySelector('.tier-max-inp')?.value) || 999999,
        baseFactor: parseFloat(tr.querySelector('.tier-factor-inp')?.value) || 1.65,
        minPureProfit: parseFloat(tr.querySelector('.tier-profit-inp')?.value) || 0,
        adsTechShare: parseFloat(tr.querySelector('.tier-adstech-inp')?.value) || 0
    })) : JSON.parse(JSON.stringify(DEFAULT_ADMIN_PRICING_TIERS));
    const flat200El = document.getElementById('expFlat200MinSpend');
    const flat200MinSpendINR = flat200El && flat200El.value !== '' ? Math.max(0, parseInt(flat200El.value, 10) || 0) : 1299;
    return { pricingMode: mode, profitMarkup, profitFlat, pricingExpenses, pricingTiers, flat200MinSpendINR };
}

function syncPricingControlsIntoStoreData() {
    if (!storeData || !storeData.settings) return;
    const modeEl = document.getElementById('settingPricingMode');
    if (!modeEl) return;
    const cfg = collectPricingConfigFromDOM();
    storeData.settings.pricingMode = cfg.pricingMode;
    storeData.settings.profitMarkup = cfg.profitMarkup;
    storeData.settings.profitFlat = cfg.profitFlat;
    storeData.settings.pricingExpenses = cfg.pricingExpenses;
    storeData.settings.pricingTiers = cfg.pricingTiers;
    if (Array.isArray(storeData.coupons)) {
        const cpn = storeData.coupons.find(c => c && String(c.code || '').toUpperCase() === 'FLAT200');
        if (cpn) cpn.minSpendINR = cfg.flat200MinSpendINR;
    }
}

function renderRollbackStatusBanner(statusData) {
    const infoEl = document.getElementById('pricingRollbackInfoText');
    const btnBase = document.getElementById('btnRollbackBaselinePrices');
    const btnPrev = document.getElementById('btnRollbackPreviousPrices');
    if (!infoEl || !statusData) return;

    const base = statusData.baseline;
    const prev = statusData.previous;
    if (base && base.productCount > 0) {
        const dtStr = base.createdAt ? new Date(base.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Saved';
        infoEl.innerHTML = `<i class="fa-solid fa-shield-halved" style="color: #86efac;"></i> <strong>Rollback Ready:</strong> Original <code>${base.profitMarkup || 2.2}x</code> baseline backed up (${Number(base.productCount).toLocaleString('en-IN')} products • ${dtStr}).`;
        if (btnBase) btnBase.style.display = 'inline-flex';
    } else {
        infoEl.innerHTML = `<i class="fa-solid fa-shield-halved" style="color: #f4c6cf;"></i> Automatic snapshot protection enabled — exact prior prices are backed up before every recalculation.`;
        if (btnBase) btnBase.style.display = 'none';
    }

    if (btnPrev) {
        const hasDistinctPrev = prev && prev.productCount > 0 && (!base || prev.createdAt !== base.createdAt);
        btnPrev.style.display = hasDistinctPrev ? 'inline-flex' : 'none';
    }
}

async function refreshPricingRollbackStatus() {
    try {
        const resp = await fetch('/api/admin/pricing-rollback-status');
        if (!resp.ok) return;
        const data = await resp.json();
        if (data && data.success) {
            renderRollbackStatusBanner(data);
            const flatEl = document.getElementById('expFlat200MinSpend');
            if (flatEl && typeof data.flat200MinSpendINR === 'number') {
                flatEl.value = data.flat200MinSpendINR;
            }
        }
    } catch (_) {}
}

function populatePricingEngineSettings(s) {
    const modeEl = document.getElementById('settingPricingMode');
    const activeMode = (s && s.pricingMode) ? String(s.pricingMode).toLowerCase() : 'flat';
    if (modeEl) modeEl.value = (activeMode === 'tiered') ? 'tiered' : 'flat';

    const exp = Object.assign({}, DEFAULT_ADMIN_PRICING_EXPENSES, (s && s.pricingExpenses) || {});
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
    setVal('expBoxEarrings', exp.boxEarringsRingsINR);
    setVal('expBoxBangles', exp.boxBanglesPendantsINR);
    setVal('expBoxNecklace', exp.boxNecklaceINR);
    setVal('expShippingINR', exp.shippingINR);
    setVal('expRazorpayPct', exp.razorpayPct);
    setVal('expMonthlyMarketing', exp.monthlyMarketingINR);
    setVal('expMonthlyHosting', exp.monthlyHostingINR);
    setVal('expMonthlyAi', exp.monthlyAiINR);
    const rb = document.getElementById('expRoundBoutique');
    if (rb) rb.checked = exp.roundToBoutique !== false;

    if (storeData && Array.isArray(storeData.coupons)) {
        const cpn = storeData.coupons.find(c => c && String(c.code || '').toUpperCase() === 'FLAT200');
        if (cpn && cpn.minSpendINR !== undefined) setVal('expFlat200MinSpend', cpn.minSpendINR);
    }

    const tiers = (s && Array.isArray(s.pricingTiers) && s.pricingTiers.length > 0) ? s.pricingTiers : DEFAULT_ADMIN_PRICING_TIERS;
    renderPricingTiersTable(tiers);
    updateMonthlyOverheadTotalLabel();
    togglePricingModeUI();
    refreshPricingRollbackStatus();
}

function saveGeneralSettings() {
    storeData.settings.storeName = document.getElementById('settingStoreName').value.trim();
    storeData.settings.tagline = document.getElementById('settingTagline').value.trim();
    storeData.settings.logoUrl = document.getElementById('settingLogoUrl').value.trim();
    storeData.settings.logoWhiteUrl = document.getElementById('settingLogoWhiteUrl').value.trim();
    storeData.settings.contactEmail = document.getElementById('settingEmail').value.trim();
    storeData.settings.contactPhone = document.getElementById('settingPhone').value.trim();
    storeData.settings.instagramHandle = document.getElementById('settingInstagram').value.trim();
    const gstinEl = document.getElementById('settingGstin');
    const gstRateEl = document.getElementById('settingGstRate');
    const gstEnabledEl = document.getElementById('settingGstEnabled');
    storeData.settings.gstin = gstinEl ? (gstinEl.value.trim().toUpperCase() || '29AFZFS8289K1ZF') : '29AFZFS8289K1ZF';
    storeData.settings.gstRate = gstRateEl ? (parseFloat(gstRateEl.value) || 0) : 3;
    storeData.settings.gstEnabled = gstEnabledEl ? gstEnabledEl.checked : true;

    syncPricingControlsIntoStoreData();

    saveAllStoreData();
    showToast("Store settings saved!");
}

async function recalculateCatalogPrices() {
    const cfg = collectPricingConfigFromDOM();
    const modeLabel = cfg.pricingMode === 'tiered'
        ? '6-Tier Expense-Backed Pricing (with automatic rollback backup)'
        : `Classic Flat ${cfg.profitMarkup}x Multiplier`;
    if (!confirm(`Apply ${modeLabel} across ALL catalog products now?\n\nYour current prices will be automatically backed up first so you can roll back in 1 click anytime.`)) return;

    syncPricingControlsIntoStoreData();
    const btn = document.getElementById('btnRecalculateCatalogPrices') || document.querySelector('button[onclick="recalculateCatalogPrices()"]');
    if (btn) btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Backing up &amp; Updating...';

    try {
        const resp = await fetch('/api/admin/recalculate-prices', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cfg)
        });
        const res = await resp.json();
        if (res.success) {
            if (res.rollbackStatus) renderRollbackStatusBanner(res.rollbackStatus);
            showToast(`Updated ${res.updated} products (${res.snapshotSaved || res.updated} prior prices backed up for rollback).`);
            setTimeout(() => window.location.reload(), 1400);
        } else {
            showToast(res.error || "Failed to recalculate prices", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Network error. Try again.", "error");
    } finally {
        if (btn) btn.innerHTML = '<i class="fa-solid fa-calculator"></i> Apply to Entire Catalog Now';
    }
}

async function rollbackCatalogPrices(target = 'baseline') {
    const targetDesc = target === 'previous'
        ? 'the immediately previous price snapshot'
        : 'your original 2.2x flat-multiplier catalog prices';
    if (!confirm(`Roll back ALL product prices to ${targetDesc} right now?`)) return;

    const btnId = target === 'previous' ? 'btnRollbackPreviousPrices' : 'btnRollbackBaselinePrices';
    const btn = document.getElementById(btnId);
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Rolling back...';

    try {
        const resp = await fetch('/api/admin/rollback-prices', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target })
        });
        const res = await resp.json();
        if (res.success) {
            showToast(`Rolled back ${res.restored} products to ${res.restoredMode === 'flat' ? (res.profitMarkup + 'x flat') : res.restoredMode} pricing!`);
            setTimeout(() => window.location.reload(), 1300);
        } else {
            showToast(res.error || "Rollback failed", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Network error during rollback.", "error");
    } finally {
        if (btn && origHtml) btn.innerHTML = origHtml;
    }
}

// Password Change Handler
async function handleAdminPasswordChange(e) {
    e.preventDefault();
    const currentPw = document.getElementById('currentAdminPw').value;
    const newPw = document.getElementById('newAdminPw').value;
    const confirmPw = document.getElementById('confirmAdminPw').value;
    const msg = document.getElementById('pwChangeMsg');

    if (newPw !== confirmPw) {
        msg.innerHTML = `<span style="color: #ff6b6b;"><i class="fa-solid fa-circle-exclamation"></i> New passwords do not match.</span>`;
        return;
    }

    if (newPw.length < 6) {
        msg.innerHTML = `<span style="color: #ff6b6b;"><i class="fa-solid fa-circle-exclamation"></i> Password must be at least 6 characters.</span>`;
        return;
    }

    try {
        const oldHash = await sha256(currentPw);
        const newHash = await sha256(newPw);

        // Check against current stored hash
        const savedHash = storeData.settings?.adminPasswordHash || DEFAULT_PASSWORD_HASH;
        if (oldHash !== savedHash) {
            msg.innerHTML = `<span style="color: #ff6b6b;"><i class="fa-solid fa-circle-exclamation"></i> Current password is incorrect.</span>`;
            return;
        }

        // Try updating on server
        try {
            await fetch('/api/admin/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ oldPassword: currentPw, newPassword: newPw })
            });
        } catch (err) {}

        storeData.settings.adminPasswordHash = newHash;
        saveAllStoreData(true);

        msg.innerHTML = `<span style="color: #81c784;"><i class="fa-solid fa-circle-check"></i> Admin password updated successfully!</span>`;
        document.getElementById('currentAdminPw').value = '';
        document.getElementById('newAdminPw').value = '';
        document.getElementById('confirmAdminPw').value = '';
        showToast("Password updated successfully!");
    } catch (err) {
        msg.innerHTML = `<span style="color: #ff6b6b;">Error: ${err.message}</span>`;
    }
}

// Backup JSON Download
function downloadStoreBackup() {
    if (!storeData) return;
    const jsonStr = JSON.stringify(storeData, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `soreva-store-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Store backup JSON downloaded!");
}

// Import JSON
function handleImportStoreJson(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const imported = JSON.parse(evt.target.result);
            if (imported && imported.products && imported.heroSlides) {
                if (confirm("Replace current store configuration with this backup file?")) {
                    storeData = imported;
                    saveAllStoreData();
                    renderAllPanels();
                    showToast("Backup imported successfully!");
                }
            } else {
                alert("Invalid store backup file structure.");
            }
        } catch (err) {
            alert(`Failed to parse JSON file: ${err.message}`);
        }
    };
    reader.readAsText(file);
}

// Restore Factory Defaults
async function triggerRestoreDefaultData() {
    if (confirm("WARNING: This will reset all store content, products, slides, and settings back to factory default. Continue?")) {
        try {
            const resp = await fetch('/data/store-data.json');
            storeData = await resp.json();
            saveAllStoreData();
            renderAllPanels();
            showToast("Factory defaults restored!");
        } catch (err) {
            alert("Could not load default template: " + err.message);
        }
    }
}

// ==========================================
// IMAGE STANDARDS & SPECIFICATIONS REGISTRY
// ==========================================
const IMAGE_SPEC_STANDARDS = {
    'logoPreview': {
        name: 'Primary Header Logo (Black / Light Header)',
        purpose: 'Top sticky navigation bar on light backgrounds and desktop store pages.',
        targetWidth: 800,
        targetHeight: 200,
        ratioLabel: '4:1 (Wide Strip)',
        ratioVal: 4,
        format: 'PNG with Transparent Background',
        maxSizeKb: 150,
        ruleText: 'Must have transparent background and tight bounding box with minimal padding so it fits the 44px header bar.'
    },
    'logoWhitePreview': {
        name: 'Inverted Header Logo (White / Gold on Dark)',
        purpose: 'Overlaid on dark hero carousel slides, dark mobile drawer, and footer.',
        targetWidth: 800,
        targetHeight: 200,
        ratioLabel: '4:1 (Wide Strip)',
        ratioVal: 4,
        format: 'PNG with Transparent Background',
        maxSizeKb: 150,
        ruleText: 'Crisp white or gold lettering on transparent background for contrast on dark themes.'
    },
    'prodPrimaryPreview': {
        name: 'Product Primary Catalog Image',
        purpose: 'Main catalog photo for shop grids, search results, category showcases, and cart previews.',
        targetWidth: 'Flexible (Any Size)',
        targetHeight: 'Flexible (Any Size)',
        ratioLabel: 'Any Ratio (Adaptive)',
        ratioVal: null,
        format: 'JPG, WebP, PNG',
        maxSizeKb: 2500,
        ruleText: 'Upload whatever size or ratio you have (portrait, square, landscape). Auto-adaptive scaling ensures natural display without cropping or restrictive boxes.'
    },
    'prodHoverPreview': {
        name: 'Product Secondary / Hover Image',
        purpose: 'Alternate perspective or on-model editorial photo revealed smoothly when customer hovers over a product card.',
        targetWidth: 'Flexible (Any Size)',
        targetHeight: 'Flexible (Any Size)',
        ratioLabel: 'Any Ratio (Adaptive)',
        ratioVal: null,
        format: 'JPG, WebP, PNG',
        maxSizeKb: 2500,
        ruleText: 'Upload whatever size or ratio you have. Displays naturally without cropping or distortion.'
    },
    'heroPreviewImg': {
        name: 'Hero Slide Cinematic Banner',
        purpose: 'Full-bleed cinematic widescreen banner across the top of the homepage.',
        targetWidth: 1920,
        targetHeight: 1080,
        ratioLabel: '16:9 (Cinematic Widescreen)',
        ratioVal: 16 / 9,
        format: 'JPG or WebP',
        maxSizeKb: 800,
        ruleText: 'High definition widescreen landscape. Keep main visual focus centered or to the right so headline typography stays clear.'
    },
    'spotlightPreviewMain': {
        name: 'Craftsmanship Spotlight Main Image',
        purpose: 'Dominant portrait editorial photo highlighting artisan craft in the homepage Spotlight section.',
        targetWidth: 1000,
        targetHeight: 1200,
        ratioLabel: '5:6 (Editorial Portrait)',
        ratioVal: 5 / 6,
        format: 'JPG or WebP',
        maxSizeKb: 600,
        ruleText: 'High-fashion editorial portrait showing hands crafting jewelry or dramatic close-up jewelry styling.'
    },
    'spotlightPreviewSub': {
        name: 'Craftsmanship Spotlight Sub / Detailing Image',
        purpose: 'Secondary floating macro detail photo showing fine clasps, hallmarks, or gem cuts.',
        targetWidth: 800,
        targetHeight: 800,
        ratioLabel: '1:1 (Square Detail)',
        ratioVal: 1,
        format: 'JPG or WebP',
        maxSizeKb: 400,
        ruleText: 'Extreme macro zoom on gold plating texture or stone setting.'
    }
};

function getDefaultSpec(key, customTitle) {
    return {
        name: customTitle || 'Store Image Asset',
        purpose: 'Media asset used across store banners, grids, or promotional cards.',
        targetWidth: 'Adaptive',
        targetHeight: 'Adaptive',
        ratioLabel: 'Any Ratio (Adaptive)',
        ratioVal: null,
        format: 'JPG, WebP, or PNG',
        maxSizeKb: 2000,
        ruleText: 'Adaptive auto-fit displays any image naturally without cropping.'
    };
}

function analyzeImageHealth(nw, nh, spec) {
    if (!nw || !nh) {
        return {
            status: 'error',
            icon: 'fa-solid fa-circle-xmark',
            title: 'Image Load Error',
            msg: 'Could not read image dimensions. Verify that the URL is public or file was loaded correctly.',
            ratioStr: 'Unknown'
        };
    }

    const actualRatio = nw / nh;
    let ratioStr = `${nw}:${nh}`;
    if (Math.abs(actualRatio - 1) < 0.04) ratioStr = '1:1 (Square)';
    else if (Math.abs(actualRatio - (16 / 9)) < 0.06) ratioStr = '16:9 (Landscape)';
    else if (Math.abs(actualRatio - 4) < 0.2) ratioStr = '4:1 (Wide Strip)';
    else if (Math.abs(actualRatio - (5 / 6)) < 0.06) ratioStr = '5:6 (Portrait)';
    else if (Math.abs(actualRatio - (4 / 3)) < 0.05) ratioStr = '4:3 (Standard)';
    else if (Math.abs(actualRatio - (3 / 4)) < 0.05) ratioStr = '3:4 (Portrait)';
    else if (Math.abs(actualRatio - (2 / 3)) < 0.05) ratioStr = '2:3 (Tall Portrait)';
    else if (Math.abs(actualRatio - (9 / 16)) < 0.06) ratioStr = '9:16 (Vertical)';
    else ratioStr = `${actualRatio.toFixed(2)}:1`;

    let status = 'optimal';
    let icon = 'fa-solid fa-circle-check';
    let title = 'Adaptive Proportions: Perfect Fit';
    let msg = `This image displays at its natural size (${nw} × ${nh} px, ${ratioStr}) without cropping, stretching, or restrictive box constraints.`;

    if (spec.ratioVal !== null && spec.ratioVal !== undefined) {
        const ratioDiff = Math.abs(actualRatio - spec.ratioVal) / spec.ratioVal;
        if (ratioDiff > 0.25) {
            status = 'caution';
            icon = 'fa-solid fa-circle-info';
            title = 'Recommended Aspect Ratio Note';
            msg = `Detected aspect ratio is ${ratioStr}. This specific slot generally looks best at ${spec.ratioLabel}, but will still render cleanly.`;
        }
    }

    if (nw < 180 || nh < 180) {
        status = 'caution';
        icon = 'fa-solid fa-triangle-exclamation';
        title = 'Low Resolution Notice';
        msg = `At ${nw} × ${nh} px, this image is small and may appear slightly soft on high-DPI Retina screens.`;
    }

    return { status, icon, title, msg, ratioStr, actualRatio };
}

// ==========================================
// DYNAMIC IMAGE PREVIEWS & INSPECTOR
// ==========================================
function previewImg(url, targetId) {
    const el = document.getElementById(targetId);
    if (!el) return;
    const metaContainer = document.getElementById(`meta_${targetId}`);
    const cleanUrl = (url || '').trim();

    if (!cleanUrl) {
        el.src = '';
        el.style.display = 'none';
        if (metaContainer) metaContainer.innerHTML = '';
        return;
    }

    el.style.display = 'block';
    
    // Wire click to inspect on preview box & image
    if (el.parentElement && el.parentElement.classList.contains('img-preview-box')) {
        el.parentElement.style.cursor = 'pointer';
        el.parentElement.title = 'Click to view complete details & health report';
        el.parentElement.onclick = () => inspectImageDetails(cleanUrl, targetId);
    }
    el.style.cursor = 'pointer';
    el.title = 'Click to view complete details & health report';
    el.onclick = () => inspectImageDetails(cleanUrl, targetId);

    // Dynamic measurement on load
    el.onload = function() {
        const nw = el.naturalWidth || 0;
        const nh = el.naturalHeight || 0;
        const spec = IMAGE_SPEC_STANDARDS[targetId] || getDefaultSpec(targetId);
        const analysis = analyzeImageHealth(nw, nh, spec);

        if (metaContainer) {
            metaContainer.innerHTML = `
                <div class="img-live-meta-badge" onclick="inspectImageDetails('${cleanUrl.replace(/'/g, "\\'")}', '${targetId}')" title="Click to view complete details & health report">
                    <span class="status-dot ${analysis.status}"></span>
                    <span>Live: <strong>${nw} × ${nh} px</strong> (${analysis.ratioStr})</span>
                    <span style="margin-left: auto; color: var(--gold-light); font-weight: 500;">Details & Health <i class="fa-solid fa-arrow-right" style="font-size: 0.65rem;"></i></span>
                </div>
            `;
        }
    };

    el.onerror = function() {
        if (metaContainer) {
            metaContainer.innerHTML = `
                <div class="img-live-meta-badge" style="border-color: rgba(244,67,54,0.4);">
                    <span class="status-dot error"></span>
                    <span style="color: #ef9a9a;">Could not load image from this URL</span>
                </div>
            `;
        }
    };

    el.src = getOptimizedImgUrl(cleanUrl);
}

function handleFileUpload(event, inputId, previewId) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const dataUrl = e.target.result;
        const inputEl = document.getElementById(inputId);
        if (inputEl) {
            inputEl.value = dataUrl;
        }
        if (previewId) {
            previewImg(dataUrl, previewId);
        }
        showToast(`Loaded image "${file.name}" (${(file.size / 1024).toFixed(0)} KB)`);
    };
    reader.readAsDataURL(file);
}

function inspectImageDetails(urlOrTargetId, slotKey, customTitle) {
    let url = '';
    let key = slotKey || '';

    const el = document.getElementById(urlOrTargetId);
    if (el && el.tagName === 'IMG') {
        url = el.src;
        key = key || urlOrTargetId;
    } else if (typeof urlOrTargetId === 'string' && (urlOrTargetId.startsWith('http') || urlOrTargetId.startsWith('assets/') || urlOrTargetId.startsWith('/') || urlOrTargetId.startsWith('data:'))) {
        url = urlOrTargetId;
    } else if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        url = el.value.trim();
        key = key || urlOrTargetId;
    }

    if (!url) {
        showToast("Please enter an image URL first to inspect details.");
        return;
    }

    const spec = IMAGE_SPEC_STANDARDS[key] || getDefaultSpec(key, customTitle);

    const modalBackdrop = document.getElementById('imageInspectorModalBackdrop');
    const modalTitle = document.getElementById('inspectorModalTitle');
    const imgEl = document.getElementById('inspectorImageEl');
    const slotName = document.getElementById('inspectorSlotName');
    const slotPurpose = document.getElementById('inspectorSlotPurpose');
    const liveRes = document.getElementById('inspectorLiveRes');
    const liveRatio = document.getElementById('inspectorLiveRatio');
    const targetRes = document.getElementById('inspectorTargetRes');
    const targetRatio = document.getElementById('inspectorTargetRatio');
    const verdictBox = document.getElementById('inspectorVerdictBox');
    const verdictIcon = document.getElementById('inspectorVerdictIcon');
    const verdictTitle = document.getElementById('inspectorVerdictTitle');
    const verdictMsg = document.getElementById('inspectorVerdictMsg');
    const urlInput = document.getElementById('inspectorUrlInput');
    const openLink = document.getElementById('inspectorOpenLink');

    if (modalTitle) modalTitle.textContent = customTitle ? `Inspector: ${customTitle}` : "Image Details & Resolution Inspector";
    if (slotName) slotName.textContent = spec.name;
    if (slotPurpose) slotPurpose.textContent = `${spec.purpose} Target format: ${spec.format} • Max size: < ${spec.maxSizeKb} KB.`;
    if (targetRes) targetRes.textContent = `${spec.targetWidth} × ${spec.targetHeight} px`;
    if (targetRatio) targetRatio.textContent = `Target: ${spec.ratioLabel}`;
    if (urlInput) urlInput.value = url;
    if (openLink) openLink.href = url;

    if (liveRes) liveRes.textContent = "Detecting...";
    if (liveRatio) liveRatio.textContent = "Measuring dimensions...";

    imgEl.onload = function() {
        const nw = imgEl.naturalWidth || 0;
        const nh = imgEl.naturalHeight || 0;
        const analysis = analyzeImageHealth(nw, nh, spec);

        if (liveRes) liveRes.textContent = `${nw} × ${nh} px`;
        if (liveRatio) liveRatio.textContent = `Ratio: ${analysis.ratioStr}`;

        if (verdictBox) {
            verdictBox.className = `img-verdict-box ${analysis.status}`;
        }
        if (verdictIcon) {
            verdictIcon.className = analysis.icon;
        }
        if (verdictTitle) verdictTitle.textContent = analysis.title;
        if (verdictMsg) verdictMsg.textContent = analysis.msg;
    };

    imgEl.onerror = function() {
        if (liveRes) liveRes.textContent = "Error loading";
        if (liveRatio) liveRatio.textContent = "Could not decode image";
        if (verdictBox) verdictBox.className = "img-verdict-box error";
        if (verdictIcon) verdictIcon.className = "fa-solid fa-circle-xmark";
        if (verdictTitle) verdictTitle.textContent = "Image Load Failure";
        if (verdictMsg) verdictMsg.textContent = "Browser failed to load or decode image from this URL. Please verify that the link is directly accessible.";
    };

    imgEl.src = url;

    if (modalBackdrop) {
        modalBackdrop.classList.add('active');
    }
}

function inspectDirectImage(url, slotKey, customTitle) {
    inspectImageDetails(url, slotKey, customTitle);
}

function closeImageInspector() {
    const backdrop = document.getElementById('imageInspectorModalBackdrop');
    if (backdrop) backdrop.classList.remove('active');
}

function openImageGuidelinesModal() {
    const backdrop = document.getElementById('imageSpecsModalBackdrop');
    if (backdrop) backdrop.classList.add('active');
}

function closeImageGuidelinesModal() {
    const backdrop = document.getElementById('imageSpecsModalBackdrop');
    if (backdrop) backdrop.classList.remove('active');
}

function copyInspectorUrl() {
    const input = document.getElementById('inspectorUrlInput');
    if (!input || !input.value) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(input.value).then(() => {
            showToast("Image URL copied to clipboard!");
        }).catch(() => {
            input.select();
            document.execCommand('copy');
            showToast("Image URL copied!");
        });
    } else {
        input.select();
        document.execCommand('copy');
        showToast("Image URL copied!");
    }
}

// ==========================================
// UTILITY HELPERS
// ==========================================

function showToast(msg) {
    const container = document.getElementById('adminToastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<i class="fa-solid fa-sparkles"></i> <span>${msg}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3200);
}

// ==========================================================================
// 12. POCKETBASE DATABASE & REAL-TIME INVENTORY MANAGEMENT
// ==========================================================================

// --- INVENTORY CONTROLLERS ---
// ==========================================
// 8. STOCK & INVENTORY CONTROLLERS (High-Performance Paginated Engine)
// ==========================================
inventoryData = [];
let currentInventoryPage = 1;
let inventoryPageSize = 50;
let inventoryFilteredItems = [];
let adminSelectedInventoryIds = new Set();

async function fetchInventory() {
    try {
        const resp = await fetch(`/api/inventory?t=${Date.now()}`, { cache: 'no-store' });
        if (resp.ok) {
            inventoryData = await resp.json();

            // Sync live inventory & pricing data into storeData.products in memory
            if (storeData && Array.isArray(storeData.products)) {
                const invMap = new Map();
                inventoryData.forEach(item => {
                    if (item.id) invMap.set(String(item.id), item);
                    if (item.sku) invMap.set(String(item.sku), item);
                });
                let pricesChanged = false;
                storeData.products.forEach(p => {
                    const match = invMap.get(String(p.id)) || (p.sku && invMap.get(String(p.sku)));
                    if (match) {
                        p.stockQty = Number(match.stockQty) || 0;
                        p.lowStockThreshold = Number(match.lowStockThreshold) || 5;
                        p.stockStatus = match.status || (p.stockQty <= 0 ? 'Out of Stock' : 'In Stock');
                        p.disabled = (match.disabled !== undefined ? match.disabled : (p.stockQty <= 0 ? 1 : 0));
                        p.active = (match.active !== undefined ? match.active : (p.stockQty <= 0 ? 0 : 1));
                        if (match.usdWholesale && Number(match.usdWholesale) > 0 && Number(p.usdWholesale) !== Number(match.usdWholesale)) {
                            p.usdWholesale = Number(match.usdWholesale);
                            pricesChanged = true;
                        }
                        if (match.priceINR && Number(match.priceINR) > 0 && Number(p.priceINR) !== Number(match.priceINR)) {
                            p.priceINR = Number(match.priceINR);
                            pricesChanged = true;
                        }
                        if (match.originalPriceINR && Number(match.originalPriceINR) > 0 && Number(p.originalPriceINR) !== Number(match.originalPriceINR)) {
                            p.originalPriceINR = Number(match.originalPriceINR);
                            pricesChanged = true;
                        }
                        if (!match.priceINR && p.priceINR) match.priceINR = p.priceINR;
                        if (!match.originalPriceINR && p.originalPriceINR) match.originalPriceINR = p.originalPriceINR;
                    }
                });
                if (pricesChanged && typeof filterAdminProducts === 'function') {
                    filterAdminProducts(false);
                }
            }

            if (typeof updateInventorySubCategoryOptions === 'function') {
                updateInventorySubCategoryOptions();
            }
            handleInventoryFilter(false);
            updateBadgeCounts();
        }
    } catch (err) {
        console.warn("Could not fetch inventory:", err);
    }
}

function handleInventoryFilter(resetPage = false) {
    if (resetPage) currentInventoryPage = 1;

    const search = (document.getElementById('inventorySearchInput')?.value || '').toLowerCase().trim();
    const cat = document.getElementById('inventoryCategoryFilter')?.value || 'all';
    const subCat = document.getElementById('inventorySubCategoryFilter')?.value || 'all';
    const status = document.getElementById('inventoryStatusFilter')?.value || 'all';
    const pageSizeEl = document.getElementById('inventoryPageSize');
    if (pageSizeEl) {
        inventoryPageSize = parseInt(pageSizeEl.value, 10) || 50;
    }

    // Filter items efficiently
    inventoryFilteredItems = (inventoryData || []).filter(item => {
        // Search filter
        if (search) {
            const name = (item.productName || '').toLowerCase();
            const sku = (item.sku || '').toLowerCase();
            const id = String(item.id || '').toLowerCase();
            const sub = (item.subCategory || '').toLowerCase();
            if (!name.includes(search) && !sku.includes(search) && !id.includes(search) && !sub.includes(search)) {
                return false;
            }
        }

        // Category filter
        if (cat !== 'all') {
            const itemCat = (item.category || '').toLowerCase();
            if (cat === 'necklace' && !itemCat.includes('neck')) return false;
            else if (cat === 'wristwear' && !itemCat.includes('wrist') && !itemCat.includes('bracelet')) return false;
            else if (cat === 'earrings' && !itemCat.includes('ear')) return false;
            else if (cat === 'rings' && (!itemCat.includes('ring') || itemCat.includes('ear'))) return false;
            else if (cat === 'pendants' && !itemCat.includes('pendant')) return false;
            else if (cat === 'silver' && !itemCat.includes('silver')) return false;
            else if (cat === 'accessories' && !itemCat.includes('access')) return false;
            else if (!itemCat.includes(cat)) return false;
        }

        // Subcategory filter
        if (subCat !== 'all') {
            const itemSub = (item.subCategory || '').toLowerCase();
            if (itemSub !== subCat.toLowerCase()) return false;
        }

        // Status filter
        const qty = Number(item.stockQty) || 0;
        const thresh = Number(item.lowStockThreshold) || 5;
        const isDisabled = (item.disabled == 1 || item.status === 'Disabled' || item.active === 0);

        if (status === 'hidden') {
            if (!isDisabled) return false;
        } else if (status === 'visible') {
            if (isDisabled) return false;
        } else if (status === 'in_stock') {
            if (qty <= thresh || isDisabled) return false;
        } else if (status === 'low_stock') {
            if (qty <= 0 || qty > thresh || isDisabled) return false;
        } else if (status === 'out_of_stock') {
            if (qty > 0 || isDisabled) return false;
        }

        return true;
    });

    // Sort items
    const sortVal = document.getElementById('inventorySortFilter')?.value || 'default';
    if (sortVal === 'recently_refreshed') {
        inventoryFilteredItems.sort((a, b) => {
            const timeA = a.lastRefreshed ? new Date(a.lastRefreshed).getTime() : 0;
            const timeB = b.lastRefreshed ? new Date(b.lastRefreshed).getTime() : 0;
            return timeB - timeA;
        });
    } else if (sortVal === 'newest_added') {
        inventoryFilteredItems.sort((a, b) => {
            const timeA = a.dateAdded ? new Date(a.dateAdded).getTime() : (a.lastRefreshed ? new Date(a.lastRefreshed).getTime() : 0);
            const timeB = b.dateAdded ? new Date(b.dateAdded).getTime() : (b.lastRefreshed ? new Date(b.lastRefreshed).getTime() : 0);
            return timeB - timeA;
        });
    } else if (sortVal === 'stock_desc') {
        inventoryFilteredItems.sort((a, b) => (Number(b.stockQty) || 0) - (Number(a.stockQty) || 0));
    } else if (sortVal === 'stock_asc') {
        inventoryFilteredItems.sort((a, b) => (Number(a.stockQty) || 0) - (Number(b.stockQty) || 0));
    }

    renderInventoryMetrics();
    renderInventoryTable();
}

function filterInventoryByStatus(statusVal) {
    const sel = document.getElementById('inventoryStatusFilter');
    if (sel) {
        sel.value = statusVal;
        handleInventoryFilter(true);
    }
}

function renderInventoryMetrics() {
    let totalUnits = 0;
    let inStock = 0;
    let lowStock = 0;
    let outStock = 0;
    let hiddenCount = 0;

    (inventoryData || []).forEach(item => {
        const qty = Number(item.stockQty) || 0;
        const thresh = Number(item.lowStockThreshold) || 5;
        const isDisabled = (item.disabled == 1 || item.status === 'Disabled' || item.active === 0);
        totalUnits += qty;
        if (isDisabled) {
            hiddenCount++;
        } else if (qty <= 0) {
            outStock++;
        } else if (qty <= thresh) {
            lowStock++;
        } else {
            inStock++;
        }
    });

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val.toLocaleString(); };
    setVal('invSummaryTotalUnits', totalUnits);
    setVal('invSummaryInStock', inStock);
    setVal('invSummaryLowStock', lowStock);
    setVal('invSummaryOutOfStock', outStock);
    setVal('invSummaryHidden', hiddenCount);
    setVal('statTotalInventory', totalUnits);

    const countHeader = document.getElementById('inventoryCountHeader');
    if (countHeader) {
        const total = (inventoryData || []).length;
        const filtered = (inventoryFilteredItems || []).length;
        if (filtered < total) {
            countHeader.textContent = `${filtered.toLocaleString()} filtered of ${total.toLocaleString()}`;
        } else {
            countHeader.textContent = `${total.toLocaleString()}`;
        }
    }

    if (typeof loadCzmStockSchedule === 'function' && !window._czmScheduleFetchedOnce) {
        window._czmScheduleFetchedOnce = true;
        loadCzmStockSchedule();
    }
}

function renderInventoryTable() {
    const tbody = document.getElementById('inventoryTableBody');
    if (!tbody) return;

    const totalFiltered = inventoryFilteredItems.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / inventoryPageSize));

    if (currentInventoryPage > totalPages) currentInventoryPage = totalPages;
    if (currentInventoryPage < 1) currentInventoryPage = 1;

    const startIndex = (currentInventoryPage - 1) * inventoryPageSize;
    const endIndex = Math.min(startIndex + inventoryPageSize, totalFiltered);
    const pageItems = inventoryFilteredItems.slice(startIndex, endIndex);

    // Update pagination controls
    const setElem = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setElem('invPageStart', totalFiltered > 0 ? (startIndex + 1).toLocaleString() : '0');
    setElem('invPageEnd', endIndex.toLocaleString());
    setElem('invTotalFiltered', totalFiltered.toLocaleString());
    setElem('invCurrentPage', currentInventoryPage);
    setElem('invTotalPages', totalPages);

    const prevBtn = document.getElementById('btnInvPrevPage');
    const nextBtn = document.getElementById('btnInvNextPage');
    if (prevBtn) prevBtn.disabled = (currentInventoryPage <= 1);
    if (nextBtn) nextBtn.disabled = (currentInventoryPage >= totalPages);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 48px 20px; color: var(--admin-muted);">
                    <i class="fa-solid fa-boxes-stacked" style="font-size: 2.2rem; margin-bottom: 12px; display: block; color: var(--gold-light); opacity: 0.5;"></i>
                    <strong style="display: block; font-size: 1rem; color: var(--admin-text); margin-bottom: 4px;">No matching inventory pieces found</strong>
                    <span style="font-size: 0.85rem;">Try adjusting your search query, category selection, or availability filter.</span>
                </td>
            </tr>
        `;
        updateInventoryBulkBar();
        return;
    }

    tbody.innerHTML = pageItems.map(item => {
        const qty = Number(item.stockQty) || 0;
        const thresh = Number(item.lowStockThreshold) || 5;
        const isSelected = adminSelectedInventoryIds.has(String(item.id));
        const isDisabled = (item.disabled == 1 || item.status === 'Disabled' || item.active === 0);

        let statusClass = 'in-stock';
        let statusIcon = 'fa-check';
        let statusText = 'In Stock';

        if (qty <= 0) {
            statusClass = 'out-of-stock';
            statusIcon = 'fa-xmark';
            statusText = 'Out of Stock';
        } else if (qty <= thresh) {
            statusClass = 'low-stock';
            statusIcon = 'fa-triangle-exclamation';
            statusText = 'Low Stock';
        }

        const safeName = (item.productName || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

        return `
            <tr style="${isSelected ? 'background: rgba(197, 160, 89, 0.08);' : ''}">
                <td style="text-align: center;">
                    <input type="checkbox" class="inv-row-checkbox" value="${item.id}" ${isSelected ? 'checked' : ''} onchange="handleInventoryRowSelect('${item.id}', this.checked)" style="cursor: pointer; width: 16px; height: 16px;">
                </td>
                <td>
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                        <strong style="color: var(--admin-text); font-size: 0.92rem;">${item.productName}</strong>
                        ${isRecentlyAdded(item) ? '<span class="badge" style="background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); font-size: 0.68rem; padding: 1px 6px; border-radius: 4px; font-weight: 600;"><i class="fa-solid fa-sparkles"></i> New Added</span>' : ''}
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center; margin-top: 3px; flex-wrap: wrap;">
                        <span style="font-size: 0.76rem; color: var(--admin-muted);">ID: ${item.id}</span>
                        ${item.usdWholesale ? `<span style="font-size: 0.74rem; color: #10b981; font-weight: 600;" title="Retained CZM wholesale cost"><i class="fa-solid fa-tag"></i> CZM Cost: ₹${Number(item.usdWholesale).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>` : ''}
                        ${item.priceINR ? `<span style="font-size: 0.74rem; color: var(--gold-light); font-weight: 600;" title="Final Storefront Selling Price"><i class="fa-solid fa-indian-rupee-sign"></i> Selling Price: ₹${Number(item.priceINR).toLocaleString('en-IN')}${item.originalPriceINR && Number(item.originalPriceINR) > Number(item.priceINR) ? ` <s style="color: var(--admin-muted); font-weight: 400;">₹${Number(item.originalPriceINR).toLocaleString('en-IN')}</s>` : ''}</span>` : ''}
                    </div>
                </td>
                <td>
                    <code style="background: var(--admin-surface-light); padding: 3px 8px; border-radius: 4px; color: var(--gold-light); font-size: 0.82rem; font-family: monospace;">${item.sku || 'N/A'}</code>
                </td>
                <td>
                    <span style="text-transform: capitalize; color: var(--admin-text-muted); font-size: 0.85rem;">${item.category || 'General'}</span>
                </td>
                <td>
                    <span class="subcat-badge" style="display: inline-block; font-size: 0.78rem; font-weight: 500; color: #fef08a; background: rgba(197, 160, 89, 0.12); border: 1px solid rgba(197, 160, 89, 0.28); border-radius: 4px; padding: 2px 8px; white-space: nowrap;">
                        ${(item.subCategory || '—').replace(/</g, '&lt;')}
                    </span>
                </td>
                <td>
                    <div class="stock-stepper">
                        <button type="button" class="btn-stock-step" onclick="adjustStock('${item.id}', '${item.sku}', -1)" title="Decrement stock by 1" ${qty <= 0 ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>
                            <i class="fa-solid fa-minus"></i>
                        </button>
                        <span class="stock-num-display" id="stock-val-${item.id}" style="${qty <= 0 ? 'color:#ef9a9a;' : (qty <= thresh ? 'color:#ffb74d;' : '')}">${qty}</span>
                        <button type="button" class="btn-stock-step" onclick="adjustStock('${item.id}', '${item.sku}', 1)" title="Increment stock by 1">
                            <i class="fa-solid fa-plus"></i>
                        </button>
                    </div>
                </td>
                <td>
                    <span style="color: var(--admin-text-muted); font-size: 0.85rem;">≤ ${thresh} units</span>
                </td>
                <td>
                    <span class="stock-pill ${statusClass}">
                        <i class="fa-solid ${statusIcon}"></i> ${statusText}
                    </span>
                </td>
                <td>
                    ${isDisabled ? `
                        <span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.35); font-size: 0.74rem; padding: 2px 8px; border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;" title="Hidden from customer storefront catalog">
                            <i class="fa-solid fa-eye-slash"></i> Hidden
                        </span>
                    ` : `
                        <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.35); font-size: 0.74rem; padding: 2px 8px; border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;" title="Visible to customers on storefront catalog">
                            <i class="fa-solid fa-eye"></i> Live
                        </span>
                    `}
                </td>
                <td>
                    <div style="font-size: 0.82rem; color: #e4e4e7; white-space: nowrap; display: flex; align-items: center; gap: 5px;">
                        <i class="fa-regular fa-clock" style="color: var(--gold); font-size: 0.85rem;"></i>
                        <span>${formatRefreshDate(item.lastRefreshed)}</span>
                    </div>
                    ${item.dateAdded ? `<div style="font-size: 0.72rem; color: var(--admin-muted); margin-top: 2px;" title="Date first imported/added">Added: ${formatRefreshDate(item.dateAdded)}</div>` : ''}
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <div style="display: inline-flex; align-items: center; gap: 6px; justify-content: flex-end;">
                        ${isDisabled ? `
                            <button type="button" class="btn-admin-outline btn-sm" onclick="toggleSingleInventoryVisibility('${item.id}', false)" title="Enable visibility (Show on website storefront)" style="color: #6ee7b7; border-color: rgba(16,185,129,0.3); padding: 5px 9px;">
                                <i class="fa-solid fa-eye"></i> Show
                            </button>
                        ` : `
                            <button type="button" class="btn-admin-outline btn-sm" onclick="toggleSingleInventoryVisibility('${item.id}', true)" title="Disable visibility (Hide from website storefront)" style="color: #fca5a5; border-color: rgba(239,68,68,0.3); padding: 5px 9px;">
                                <i class="fa-solid fa-eye-slash"></i> Hide
                            </button>
                        `}
                        <button type="button" class="btn-admin-outline btn-sm" onclick="openStockModal('${item.id}')" title="Adjust piece stock quantity and alert threshold" style="padding: 5px 9px;">
                            <i class="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button type="button" class="btn-admin-outline btn-sm" onclick="confirmDeleteSingleInventoryProduct('${item.id}', '${safeName}')" title="Permanently delete product from catalog and inventory" style="color: #ef4444; border-color: rgba(239,68,68,0.3); padding: 5px 9px;">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    updateInventoryBulkBar();
}

// Bulk Selection and Update Logic for Inventory
function handleInventoryRowSelect(id, checked) {
    if (checked) {
        adminSelectedInventoryIds.add(String(id));
    } else {
        adminSelectedInventoryIds.delete(String(id));
    }
    updateInventoryBulkBar();
}

function toggleSelectAllInventory(checked) {
    const checkboxes = document.querySelectorAll('.inv-row-checkbox');
    checkboxes.forEach(cb => {
        cb.checked = checked;
        if (checked) {
            adminSelectedInventoryIds.add(String(cb.value));
        } else {
            adminSelectedInventoryIds.delete(String(cb.value));
        }
    });
    updateInventoryBulkBar();
}

function updateInventoryBulkBar() {
    const bar = document.getElementById('adminBulkInventoryBar');
    const countEl = document.getElementById('invBulkSelectedCount');
    const badgeEl = document.getElementById('invBulkDeleteBadge');
    const selectAllCb = document.getElementById('selectAllInventoryCheckbox');
    const count = adminSelectedInventoryIds.size;
    
    if (countEl) countEl.textContent = count.toLocaleString('en-IN');
    if (badgeEl) badgeEl.textContent = count.toLocaleString('en-IN');
    if (bar) bar.style.display = count > 0 ? 'flex' : 'none';

    if (selectAllCb) {
        const checkboxes = document.querySelectorAll('.inv-row-checkbox');
        selectAllCb.checked = checkboxes.length > 0 && Array.from(checkboxes).every(cb => cb.checked);
    }

    const wrap = document.getElementById('invBulkSelectAllFilteredWrap');
    const totalSpan = document.getElementById('invBulkFilteredTotalSpan');
    if (wrap && totalSpan && inventoryFilteredItems) {
        const totalMatching = inventoryFilteredItems.length;
        if (count > 0 && count < totalMatching) {
            wrap.style.display = 'inline';
            totalSpan.textContent = totalMatching.toLocaleString('en-IN');
        } else {
            wrap.style.display = 'none';
        }
    }
}

function selectAllFilteredInventory() {
    if (!inventoryFilteredItems || inventoryFilteredItems.length === 0) return;
    inventoryFilteredItems.forEach(item => {
        if (item.id) adminSelectedInventoryIds.add(String(item.id));
    });
    const checkboxes = document.querySelectorAll('.inv-row-checkbox');
    checkboxes.forEach(cb => cb.checked = true);
    const selectAllCb = document.getElementById('selectAllInventoryCheckbox');
    if (selectAllCb) selectAllCb.checked = true;
    updateInventoryBulkBar();
}

function deselectAllInventory() {
    adminSelectedInventoryIds.clear();
    const checkboxes = document.querySelectorAll('.inv-row-checkbox');
    checkboxes.forEach(cb => cb.checked = false);
    const selectAllCb = document.getElementById('selectAllInventoryCheckbox');
    if (selectAllCb) selectAllCb.checked = false;
    updateInventoryBulkBar();
}

// Single Item Visibility Toggle
async function toggleSingleInventoryVisibility(id, disable) {
    const item = (inventoryData || []).find(i => String(i.id) === String(id));
    const name = item ? item.productName : id;
    const actionVerb = disable ? 'disabled (hidden from storefront)' : 'enabled (live on storefront)';

    try {
        const res = await fetch('/api/db/products/bulk-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ids: [String(id)],
                disabled: disable ? 1 : 0,
                active: disable ? 0 : 1,
                employeeName: 'Admin'
            })
        });
        const data = await res.json();
        if (data.success) {
            if (item) {
                item.disabled = disable ? 1 : 0;
                item.active = disable ? 0 : 1;
                if (disable) {
                    item.status = 'Disabled';
                } else {
                    const qty = Number(item.stockQty) || 0;
                    item.status = qty > 0 ? 'In Stock' : 'Out of Stock';
                }
            }
            if (window.storeData && Array.isArray(window.storeData.products)) {
                const sp = window.storeData.products.find(p => String(p.id) === String(id) || String(p.dbId) === String(id));
                if (sp) {
                    sp.disabled = disable;
                    sp.active = !disable;
                    sp.stockStatus = disable ? 'Disabled' : ((sp.stockQty || 0) > 0 ? 'In Stock' : 'Out of Stock');
                }
            }
            showToast(`Product "${name}" is now ${actionVerb}`);
            handleInventoryFilter(false);
        } else {
            showToast('Error updating visibility: ' + (data.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Failed to update visibility: ' + err.message, 'error');
    }
}

// Bulk Inventory Visibility Toggle
async function applyBulkInventoryVisibility(disabled = 1) {
    const ids = Array.from(adminSelectedInventoryIds);
    if (ids.length === 0) {
        showToast('Please select at least one inventory item first');
        return;
    }

    const actionWord = disabled === 1 ? 'disable visibility for (hide on website)' : 'enable visibility for (show on website)';
    const confirmPrompt = `Are you sure you want to ${actionWord} ${ids.length} selected product(s)?\n\n${disabled === 1 ? 'Hidden pieces will not appear in the customer storefront catalog or search.' : 'Enabled pieces will be visible to customers on the storefront.'}`;
    if (!confirm(confirmPrompt)) return;

    const btnDisable = document.getElementById('btnBulkInvDisable');
    const btnEnable = document.getElementById('btnBulkInvEnable');
    if (btnDisable) btnDisable.disabled = true;
    if (btnEnable) btnEnable.disabled = true;

    try {
        const res = await fetch('/api/db/products/bulk-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ids,
                disabled: disabled,
                active: disabled === 1 ? 0 : 1,
                employeeName: 'Admin'
            })
        });
        const data = await res.json();
        if (data.success) {
            const idSet = new Set(ids.map(String));
            (inventoryData || []).forEach(item => {
                if (idSet.has(String(item.id))) {
                    item.disabled = disabled;
                    item.active = (disabled === 0 ? 1 : 0);
                    if (disabled === 1) {
                        item.status = 'Disabled';
                    } else {
                        const qty = Number(item.stockQty) || 0;
                        item.status = qty > 0 ? 'In Stock' : 'Out of Stock';
                    }
                }
            });
            if (window.storeData && Array.isArray(window.storeData.products)) {
                window.storeData.products.forEach(p => {
                    if (idSet.has(String(p.id)) || idSet.has(String(p.dbId))) {
                        p.disabled = (disabled === 1);
                        p.active = (disabled === 0);
                        p.stockStatus = (disabled === 1 ? 'Disabled' : ((p.stockQty || 0) > 0 ? 'In Stock' : 'Out of Stock'));
                    }
                });
            }
            deselectAllInventory();
            showToast(data.message || `Updated visibility for ${ids.length} product(s)`);
            handleInventoryFilter(false);
        } else {
            showToast('Error: ' + (data.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Failed to update inventory visibility: ' + err.message, 'error');
    } finally {
        if (btnDisable) btnDisable.disabled = false;
        if (btnEnable) btnEnable.disabled = false;
    }
}

// Single Item Product Deletion from Inventory
async function confirmDeleteSingleInventoryProduct(id, name) {
    const confirmed = confirm(
        `Are you sure you want to permanently delete "${name}" (ID: ${id})?\n\n` +
        `This will permanently remove the piece from the store catalog and inventory database.\n\n` +
        `🛡️ EXCLUSIVE DATA GUARANTEE:\nAll customer accounts and past order records will remain 100% preserved.`
    );
    if (!confirmed) return;

    try {
        const resp = await fetch('/api/db/products/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: String(id), employeeName: 'Admin' })
        });
        const res = await resp.json();
        if (res.success) {
            showToast(res.message || `Deleted "${name}"`);
            inventoryData = (inventoryData || []).filter(i => String(i.id) !== String(id));
            adminSelectedInventoryIds.delete(String(id));
            if (window.storeData && Array.isArray(window.storeData.products)) {
                window.storeData.products = window.storeData.products.filter(p => String(p.id) !== String(id) && String(p.dbId) !== String(id));
            }
            updateInventoryBulkBar();
            handleInventoryFilter(false);
        } else {
            showToast('Delete error: ' + (res.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Failed to delete product: ' + err.message, 'error');
    }
}

// Batch Product Deletion from Inventory
async function confirmDeleteBatchInventoryProducts() {
    const ids = Array.from(adminSelectedInventoryIds);
    if (ids.length === 0) {
        showToast('Please select at least one product first');
        return;
    }

    const confirmed = confirm(
        `⚠️ PERMANENT DELETION WARNING:\n\n` +
        `Are you sure you want to permanently delete all ${ids.length} selected product(s) from the website catalog and inventory?\n\n` +
        `🛡️ EXCLUSIVE DATA GUARANTEE:\n` +
        `All customer accounts and past order records will remain 100% preserved.`
    );
    if (!confirmed) return;

    const btn = document.getElementById('btnBulkInvDelete');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting...';
    }

    try {
        const resp = await fetch('/api/db/products/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ids, employeeName: 'Admin' })
        });
        const res = await resp.json();
        if (res.success) {
            showToast(res.message || `Deleted ${ids.length} pieces from catalog and inventory.`);
            const idSet = new Set(ids.map(String));
            inventoryData = (inventoryData || []).filter(i => !idSet.has(String(i.id)));
            if (window.storeData && Array.isArray(window.storeData.products)) {
                window.storeData.products = window.storeData.products.filter(p => !idSet.has(String(p.id)) && !idSet.has(String(p.dbId)));
            }
            deselectAllInventory();
            handleInventoryFilter(false);
        } else {
            showToast('Delete error: ' + (res.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Failed to delete selected products: ' + err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Delete Selected (<span id="invBulkDeleteBadge">0</span>)';
        }
    }
}

// Window attachments for inline triggers
window.handleInventoryRowSelect = handleInventoryRowSelect;
window.toggleSelectAllInventory = toggleSelectAllInventory;
window.updateInventoryBulkBar = updateInventoryBulkBar;
window.selectAllFilteredInventory = selectAllFilteredInventory;
window.deselectAllInventory = deselectAllInventory;
window.toggleSingleInventoryVisibility = toggleSingleInventoryVisibility;
window.applyBulkInventoryVisibility = applyBulkInventoryVisibility;
window.confirmDeleteSingleInventoryProduct = confirmDeleteSingleInventoryProduct;
window.confirmDeleteBatchInventoryProducts = confirmDeleteBatchInventoryProducts;

function changeInventoryPage(delta) {
    const totalPages = Math.max(1, Math.ceil(inventoryFilteredItems.length / inventoryPageSize));
    const newPage = currentInventoryPage + delta;
    if (newPage >= 1 && newPage <= totalPages) {
        currentInventoryPage = newPage;
        renderInventoryTable();
        // Smooth scroll to top of table
        const tbl = document.getElementById('inventoryTable'); if (tbl && typeof tbl.scrollIntoView === 'function') tbl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

async function adjustStock(id, sku, delta) {
    const item = (inventoryData || []).find(i => String(i.id) === String(id) || (sku && String(i.sku) === String(sku)));
    if (!item) return;

    const oldQty = Number(item.stockQty) || 0;
    const newQty = Math.max(0, oldQty + delta);
    if (newQty === oldQty) return;

    item.stockQty = newQty;
    const thresh = Number(item.lowStockThreshold) || 5;
    if (newQty <= 0) item.status = "Out of Stock";
    else if (newQty <= thresh) item.status = "Low Stock";
    else item.status = "In Stock";

    // Fast local UI update
    renderInventoryMetrics();
    renderInventoryTable();

    try {
        const resp = await fetch('/api/inventory/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: item.id,
                sku: item.sku,
                productName: item.productName,
                stockQty: newQty,
                lowStockThreshold: thresh
            })
        });
        const res = await resp.json();
        if (res.success) {
            if (res.item) {
                item.stockQty = res.item.stockQty;
                item.status = res.item.status;
                if (res.item.lastRefreshed) item.lastRefreshed = res.item.lastRefreshed;
            }
            // Also sync in storeData.products if present
            const prod = (storeData.products || []).find(p => String(p.id) === String(id) || (sku && String(p.sku) === String(sku)));
            if (prod) {
                prod.stockQty = newQty;
                prod.stockStatus = item.status;
                prod.disabled = (newQty <= 0 ? 1 : 0);
                prod.active = (newQty <= 0 ? 0 : 1);
                if (res.item && res.item.lastRefreshed) prod.lastRefreshed = res.item.lastRefreshed;
            }
            renderInventoryMetrics();
            renderInventoryTable();
            updateBadgeCounts();
            showToast(`${item.productName}: Stock adjusted to ${newQty} units`);
        } else {
            throw new Error(res.error || "Update failed");
        }
    } catch (err) {
        item.stockQty = oldQty; // rollback
        if (oldQty <= 0) item.status = "Out of Stock";
        else if (oldQty <= thresh) item.status = "Low Stock";
        else item.status = "In Stock";
        renderInventoryMetrics();
        renderInventoryTable();
        showToast("Error updating stock: " + err.message);
    }
}

function openStockModal(id, sku, encName, qty, threshold) {
    let item = (inventoryData || []).find(i => String(i.id) === String(id));
    if (!item && sku) {
        item = (inventoryData || []).find(i => String(i.sku) === String(sku));
    }

    const prodId = item ? item.id : id;
    const prodSku = item ? (item.sku || '') : (sku || '');
    let prodName = item ? (item.productName || '') : '';
    if (!prodName && encName) {
        try { prodName = decodeURIComponent(encName); } catch (e) { prodName = encName; }
    }
    const stockQty = item ? (Number(item.stockQty) || 0) : (Number(qty) || 0);
    const stockThreshold = item ? (Number(item.lowStockThreshold) || 5) : (Number(threshold) || 5);

    const idEl = document.getElementById('editStockId');
    if (idEl) idEl.value = prodId;
    const skuEl = document.getElementById('editStockSku');
    if (skuEl) skuEl.value = prodSku;
    const nameEl = document.getElementById('editStockProdName');
    if (nameEl) nameEl.value = prodName;
    const skuDisplay = document.getElementById('editStockSkuDisplay');
    if (skuDisplay) skuDisplay.value = prodSku || 'N/A';
    const catEl = document.getElementById('editStockCategory');
    if (catEl) catEl.value = item ? (item.category || '') : '';
    const subCatEl = document.getElementById('editStockSubCategory');
    if (subCatEl) subCatEl.value = item ? (item.subCategory || '—') : '—';
    const qtyEl = document.getElementById('editStockQty');
    if (qtyEl) qtyEl.value = stockQty;
    const threshEl = document.getElementById('editStockThreshold');
    if (threshEl) threshEl.value = stockThreshold;

    updateModalStockPreview();

    const backdrop = document.getElementById('stockModalBackdrop');
    if (backdrop) {
        backdrop.classList.add('active');
    }
}

function closeStockModal() {
    const backdrop = document.getElementById('stockModalBackdrop');
    if (backdrop) {
        backdrop.classList.remove('active');
    }
}

function updateModalStockPreview() {
    const qty = parseInt(document.getElementById('editStockQty')?.value, 10) || 0;
    const thresh = parseInt(document.getElementById('editStockThreshold')?.value, 10) || 5;
    const badge = document.getElementById('modalStockStatusBadge');
    if (!badge) return;

    if (qty <= 0) {
        badge.className = 'stock-pill out-of-stock';
        badge.innerHTML = '<i class="fa-solid fa-xmark"></i> Out of Stock';
    } else if (qty <= thresh) {
        badge.className = 'stock-pill low-stock';
        badge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Low Stock Alert';
    } else {
        badge.className = 'stock-pill in-stock';
        badge.innerHTML = '<i class="fa-solid fa-check"></i> In Stock';
    }
}

function modalStockQuickAdd(amt) {
    const qtyInp = document.getElementById('editStockQty');
    if (qtyInp) {
        const current = parseInt(qtyInp.value, 10) || 0;
        qtyInp.value = Math.max(0, current + amt);
        updateModalStockPreview();
    }
}

function modalStockQuickSet(val) {
    const qtyInp = document.getElementById('editStockQty');
    if (qtyInp) {
        qtyInp.value = val;
        updateModalStockPreview();
    }
}

async function handleSaveStock(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const id = document.getElementById('editStockId').value;
    const sku = document.getElementById('editStockSku').value;
    const prodName = document.getElementById('editStockProdName').value;
    const stockQty = parseInt(document.getElementById('editStockQty').value, 10);
    const lowStockThreshold = parseInt(document.getElementById('editStockThreshold').value, 10);

    if (isNaN(stockQty) || stockQty < 0) {
        showToast("Please enter a valid stock quantity (≥ 0)");
        return;
    }
    if (isNaN(lowStockThreshold) || lowStockThreshold < 1) {
        showToast("Please enter a valid low stock alert threshold (≥ 1)");
        return;
    }

    try {
        const resp = await fetch('/api/inventory/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, sku, productName: prodName, stockQty, lowStockThreshold })
        });
        const res = await resp.json();
        if (res.success) {
            closeStockModal();
            showToast("Inventory stock updated successfully!");

            // Update local object immediately
            const item = (inventoryData || []).find(i => String(i.id) === String(id) || (sku && String(i.sku) === String(sku)));
            if (item) {
                item.stockQty = stockQty;
                item.lowStockThreshold = lowStockThreshold;
                if (res.item && res.item.lastRefreshed) {
                    item.lastRefreshed = res.item.lastRefreshed;
                } else {
                    item.lastRefreshed = new Date().toISOString();
                }
                if (stockQty <= 0) item.status = "Out of Stock";
                else if (stockQty <= lowStockThreshold) item.status = "Low Stock";
                else item.status = "In Stock";
            }
            // Also sync storeData.products
            const prod = (storeData.products || []).find(p => String(p.id) === String(id) || (sku && String(p.sku) === String(sku)));
            if (prod) {
                prod.stockQty = stockQty;
                prod.lowStockThreshold = lowStockThreshold;
                prod.stockStatus = (stockQty <= 0 ? 'Out of Stock' : (stockQty <= lowStockThreshold ? 'Low Stock' : 'In Stock'));
                prod.disabled = (stockQty <= 0 ? 1 : 0);
                prod.active = (stockQty <= 0 ? 0 : 1);
                if (res.item && res.item.lastRefreshed) prod.lastRefreshed = res.item.lastRefreshed;
            }
            renderInventoryMetrics();
            renderInventoryTable();
            updateBadgeCounts();
        } else {
            showToast("Error: " + (res.error || "Could not update stock"));
        }
    } catch (err) {
        showToast("Server error: " + err.message);
    }
}

// ==========================================
// 4. CUSTOMER DIRECTORY & CRM CONTROLLERS
// ==========================================
let customerSearchQuery = '';

async function fetchCustomers(isManual = false) {
    try {
        const resp = await fetch('/api/customers');
        if (resp.ok) {
            customersData = await resp.json();
            renderCustomers();
            updateBadgeCounts();
            if (isManual) {
                showToast(`Customer directory refreshed (${customersData.length} patrons)`);
            }
        } else {
            console.warn("Server returned error for customers:", resp.status);
            if (isManual) showToast("Could not refresh customer directory.");
        }
    } catch (err) {
        console.warn("Could not fetch customers:", err);
        if (isManual) showToast("Network error fetching customers.");
    }
}
window.fetchCustomers = fetchCustomers;

function filterCustomers() {
    const input = document.getElementById('customerSearchInput');
    customerSearchQuery = input ? input.value.trim().toLowerCase() : '';
    renderCustomers();
}
window.filterCustomers = filterCustomers;

function renderCustomers() {
    const tbody = document.getElementById('customersTableBody');
    const headerCount = document.getElementById('customersCountHeader');
    if (!tbody) return;

    if (!Array.isArray(customersData)) {
        customersData = [];
    }

    if (headerCount) {
        headerCount.textContent = customersData.length;
    }

    // Filter by search query if any
    let displayList = customersData;
    if (customerSearchQuery) {
        displayList = customersData.filter(c => {
            const name = (c.name || '').toLowerCase();
            const email = (c.email || '').toLowerCase();
            const phone = (c.phone || '').toLowerCase();
            const city = (c.city || '').toLowerCase();
            const address = (c.address || '').toLowerCase();
            return name.includes(customerSearchQuery) ||
                   email.includes(customerSearchQuery) ||
                   phone.includes(customerSearchQuery) ||
                   city.includes(customerSearchQuery) ||
                   address.includes(customerSearchQuery);
        });
    }

    if (displayList.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" style="text-align: center; padding: 48px 16px; color: var(--admin-text-muted);">
                    <div style="font-size: 2.2rem; opacity: 0.4; margin-bottom: 10px;">
                        <i class="fa-solid fa-users-slash"></i>
                    </div>
                    <strong style="color: var(--admin-text); font-size: 1rem; display: block; margin-bottom: 4px;">
                        ${customerSearchQuery ? 'No patrons matching search criteria' : 'No patrons in directory yet'}
                    </strong>
                    <span style="font-size: 0.85rem;">
                        ${customerSearchQuery ? 'Try searching by a different name, email, or city.' : 'Click "+ Add Customer" above to create your first client profile.'}
                    </span>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = displayList.map(c => {
        const safeName = (c.name || '').trim();
        let initials = 'C';
        if (safeName) {
            const parts = safeName.split(/\s+/).filter(Boolean);
            initials = parts.slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'C';
        }

        const spent = Number(c.totalSpent) || 0;
        const orders = Number(c.totalOrders) || 0;

        let tierBadge = `<span class="vip-pill"><i class="fa-solid fa-crown"></i> VIP PATRON</span>`;
        if (spent < 5000 && orders <= 1) {
            tierBadge = `<span class="status-badge badge-green">PATRON</span>`;
        } else if (spent < 15000 && orders < 3) {
            tierBadge = `<span class="status-badge badge-gold">LOYAL CLIENT</span>`;
        }

        const safeId = c.id || '';
        const safeEmail = c.email || '';
        const safePhone = c.phone || '';
        const safeCity = c.city || 'India';
        const safeAddress = c.address || '—';

        // Escaped for inline attributes
        const escNameAttr = safeName.replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const escEmailAttr = safeEmail.replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const escIdAttr = safeId.replace(/'/g, "\\'").replace(/"/g, '&quot;');

        return `
            <tr>
                <td>
                    <div class="customer-name-box">
                        <div class="customer-avatar">${initials}</div>
                        <div>
                            <strong style="color: var(--admin-text);">${safeName || 'Unnamed Patron'}</strong>
                        </div>
                    </div>
                </td>
                <td>
                    <div style="font-size: 0.88rem;">
                        <a href="mailto:${encodeURI(safeEmail)}" style="color: var(--admin-text); text-decoration: none;">${safeEmail || '—'}</a>
                    </div>
                    <div style="font-size: 0.78rem; color: var(--admin-text-muted);">
                        ${safePhone ? `<a href="tel:${safePhone.replace(/\s+/g, '')}" style="color: var(--admin-text-muted); text-decoration: none;">${safePhone}</a>` : '—'}
                    </div>
                </td>
                <td>
                    <strong style="color: var(--gold-light);">${safeCity}</strong>
                    <div style="font-size: 0.78rem; color: var(--admin-text-muted); max-width: 220px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${safeAddress}">
                        ${safeAddress}
                    </div>
                </td>
                <td>
                    <strong style="font-size: 0.95rem; color: var(--admin-text);">${orders}</strong>
                </td>
                <td>
                    <strong style="color: var(--gold-light); font-size: 0.95rem;">₹${spent.toLocaleString('en-IN')}</strong>
                </td>
                <td>
                    ${tierBadge}
                </td>
                <td style="text-align: right;">
                    <div style="display: inline-flex; gap: 6px; align-items: center; justify-content: flex-end;">
                        <button class="btn-admin-outline btn-sm" onclick="openCustomerModal('${escIdAttr}')" title="Edit patron profile">
                            <i class="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button class="btn-admin-outline btn-sm" onclick="promptDeleteCustomer('${escIdAttr}', '${escNameAttr}', '${escEmailAttr}')" title="Delete patron profile" style="color: #f43f5e; border-color: rgba(244,63,94,0.35);">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

}
window.renderCustomers = renderCustomers;

function openCustomerModal(id = null) {
    const title = document.getElementById('customerModalTitle');
    const idInput = document.getElementById('editCustId');
    const nameInput = document.getElementById('custName');
    const emailInput = document.getElementById('custEmail');
    const phoneInput = document.getElementById('custPhone');
    const addressInput = document.getElementById('custAddress');
    const cityInput = document.getElementById('custCity');
    const ordersSection = document.getElementById('customerOrdersInvoicesSection');
    const ordersListEl = document.getElementById('customerOrdersInvoicesList');
    const ordersCountBadge = document.getElementById('customerOrdersCountBadge');

    if (id) {
        const c = customersData.find(item => item.id === id);
        if (c) {
            title.textContent = "Edit Patron Profile & Retained Invoices";
            if (idInput) idInput.value = c.id;
            if (nameInput) nameInput.value = c.name || '';
            if (emailInput) emailInput.value = c.email || '';
            if (phoneInput) phoneInput.value = c.phone || '';
            if (addressInput) addressInput.value = c.address || '';
            if (cityInput) cityInput.value = c.city || '';

            if (ordersSection && ordersListEl) {
                const custEmailLower = (c.email || '').trim().toLowerCase();
                const custOrders = (ordersData || []).filter(o =>
                    (custEmailLower && (o.customerEmail || '').trim().toLowerCase() === custEmailLower)
                );
                ordersSection.style.display = 'block';
                if (ordersCountBadge) {
                    ordersCountBadge.textContent = `${custOrders.length} ${custOrders.length === 1 ? 'Order / Invoice' : 'Orders / Invoices'}`;
                }
                if (custOrders.length === 0) {
                    ordersListEl.innerHTML = `<div style="font-size: 0.82rem; color: var(--admin-muted); padding: 8px 4px;">No orders or tax invoices recorded for this patron yet.</div>`;
                } else {
                    ordersListEl.innerHTML = custOrders.map(o => {
                        const invNum = o.invoiceNumber || ('INV-' + (o.orderNumber || '').replace('SRV-', ''));
                        const invStatus = o.invoiceStatus || ((o.status || '').toLowerCase().includes('paid') ? 'Paid' : 'Issued');
                        return `
                            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--admin-border); border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                        <strong style="color: var(--gold-light); font-size: 0.88rem;">${o.orderNumber}</strong>
                                        <span style="font-family: monospace; font-size: 0.78rem; color: #fff; background: rgba(197,160,89,0.15); border: 1px solid rgba(197,160,89,0.35); padding: 1px 6px; border-radius: 4px;">
                                            <i class="fa-solid fa-file-invoice"></i> ${invNum} (${invStatus})
                                        </span>
                                        <span style="font-weight: 700; color: #81c784; font-size: 0.86rem;">₹${Number(o.totalAmount || 0).toLocaleString('en-IN')}</span>
                                    </div>
                                    <div style="font-size: 0.75rem; color: var(--admin-muted); margin-top: 3px;">
                                        ${o.createdAt || ''} &bull; ${o.itemsSummary || 'Luxury Jewellery'}
                                    </div>
                                </div>
                                <div style="display: flex; gap: 6px; align-items: center;">
                                    <a href="/api/orders/invoice?id=${o.id}" target="_blank" class="btn-admin-outline btn-sm" style="color: var(--gold-light); border-color: rgba(197,160,89,0.4); text-decoration: none; padding: 4px 9px; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 4px;" title="Open & Print Retained Tax Invoice">
                                        <i class="fa-solid fa-file-invoice-dollar"></i> Invoice
                                    </a>
                                    <button type="button" class="btn-admin-outline btn-sm" onclick="sendInvoiceForOrderId('${o.id}', this)" style="color: #81c784; border-color: rgba(129,199,132,0.4); padding: 4px 9px; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 4px;" title="Email Tax Invoice to Patron">
                                        <i class="fa-solid fa-paper-plane"></i> Email
                                    </button>
                                    <button type="button" class="btn-admin-primary btn-sm" onclick="closeCustomerModal(); openOrderModal('${o.id}')" style="padding: 4px 9px; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 4px;" title="Open Full Order & Invoice Dossier">
                                        <i class="fa-solid fa-sliders"></i> Manage
                                    </button>
                                </div>
                            </div>
                        `;
                    }).join('');
                }
            }
        }
    } else {
        title.textContent = "Add New Patron Profile";
        if (idInput) idInput.value = '';
        if (nameInput) nameInput.value = '';
        if (emailInput) emailInput.value = '';
        if (phoneInput) phoneInput.value = '';
        if (addressInput) addressInput.value = '';
        if (cityInput) cityInput.value = '';
        if (ordersSection) ordersSection.style.display = 'none';
    }

    const backdrop = document.getElementById('customerModalBackdrop');
    if (backdrop) {
        backdrop.style.display = 'flex';
        backdrop.classList.add('active');
    }
}
window.openCustomerModal = openCustomerModal;

function closeCustomerModal() {
    const backdrop = document.getElementById('customerModalBackdrop');
    if (backdrop) {
        backdrop.classList.remove('active');
        backdrop.style.display = 'none';
    }
}
window.closeCustomerModal = closeCustomerModal;

async function handleSaveCustomer(e) {
    if (e && e.preventDefault) e.preventDefault();
    const id = document.getElementById('editCustId')?.value || '';
    const name = document.getElementById('custName')?.value.trim() || '';
    const email = document.getElementById('custEmail')?.value.trim() || '';
    const phone = document.getElementById('custPhone')?.value.trim() || '';
    const address = document.getElementById('custAddress')?.value.trim() || '';
    const city = document.getElementById('custCity')?.value.trim() || '';

    if (!name || !email) {
        showToast("Full Name and Email Address are required.");
        return;
    }

    try {
        const resp = await fetch('/api/customers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, name, email, phone, address, city })
        });
        const res = await resp.json();
        if (resp.ok && res.success) {
            closeCustomerModal();
            showToast("Customer profile saved successfully!");
            await fetchCustomers();
        } else {
            showToast("Error: " + (res.error || "Failed to save customer profile"));
        }
    } catch (err) {
        showToast("Server error saving customer: " + err.message);
    }
}
window.handleSaveCustomer = handleSaveCustomer;

// --- DELETE PATRON DIALOG & CONTROLLER ---
function promptDeleteCustomer(id, name, email) {
    const modal = document.getElementById('deleteCustomerModalBackdrop');
    const idInput = document.getElementById('deleteCustIdInput');
    const nameText = document.getElementById('deleteCustNameText');
    const emailText = document.getElementById('deleteCustEmailText');

    if (idInput) idInput.value = id || '';
    if (nameText) nameText.textContent = name || 'this patron';
    if (emailText) emailText.textContent = email || '';

    if (modal) {
        modal.style.display = 'flex';
        modal.classList.add('active');
    }
}
window.promptDeleteCustomer = promptDeleteCustomer;

function closeDeleteCustomerModal() {
    const modal = document.getElementById('deleteCustomerModalBackdrop');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }
}
window.closeDeleteCustomerModal = closeDeleteCustomerModal;

async function confirmDeleteCustomer() {
    const idInput = document.getElementById('deleteCustIdInput');
    const id = idInput ? idInput.value.trim() : '';
    const btn = document.getElementById('confirmDeleteCustBtn');

    if (!id) {
        showToast("Error: No customer selected for deletion.");
        closeDeleteCustomerModal();
        return;
    }

    const origBtnHtml = btn ? btn.innerHTML : 'Delete';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting...';
    }

    try {
        const resp = await fetch('/api/customers/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
        });
        const res = await resp.json();

        if (resp.ok && res.success) {
            closeDeleteCustomerModal();
            showToast(`Patron '${res.name || 'Customer'}' permanently removed from CRM.`);
            await fetchCustomers();
        } else {
            showToast("Deletion failed: " + (res.error || "Unknown server error"));
        }
    } catch (err) {
        showToast("Server error deleting customer: " + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origBtnHtml;
        }
    }
}
window.confirmDeleteCustomer = confirmDeleteCustomer;

function exportCustomersCSV() {
    if (!customersData || customersData.length === 0) {
        showToast("No customer records to export.");
        return;
    }

    const headers = ["ID", "Name", "Email", "Phone", "City", "Shipping Address", "Total Orders", "Lifetime Spend (INR)"];
    const rows = customersData.map(c => [
        `"${(c.id || '').replace(/"/g, '""')}"`,
        `"${(c.name || '').replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(c.phone || '').replace(/"/g, '""')}"`,
        `"${(c.city || '').replace(/"/g, '""')}"`,
        `"${(c.address || '').replace(/"/g, '""')}"`,
        Number(c.totalOrders) || 0,
        Number(c.totalSpent) || 0
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `soreva_patron_crm_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${customersData.length} patrons to CSV`);
}
window.exportCustomersCSV = exportCustomersCSV;

// --- ORDER MANAGEMENT CONTROLLERS ---
async function fetchOrders() {
    try {
        const resp = await fetch('/api/orders');
        if (resp.ok) {
            ordersData = await resp.json();
            renderOrders();
            updateBadgeCounts();
        }
    } catch (err) {
        console.warn("Could not fetch orders:", err);
    }
}

function renderOrders() {
    const tbody = document.getElementById('ordersTableBody');
    if (!tbody || !ordersData) return;

    // Calculate revenue
    let totalRev = 0;
    ordersData.forEach(o => {
        if (o.status !== 'Cancelled') {
            totalRev += (Number(o.totalAmount) || 0);
        }
    });

    const revEl = document.getElementById('statTotalRevenue');
    if (revEl) revEl.textContent = `₹${totalRev.toLocaleString('en-IN')}`;

    tbody.innerHTML = ordersData.map(o => {
        const status = o.status || 'Processing';
        const stLower = status.toLowerCase();

        const phone = (o.customerPhone || '').trim();
        const rawDigits = phone.replace(/\D/g, '');
        const cleanWaDigits = (rawDigits.length === 10 ? '91' + rawDigits : rawDigits);
        const waMsg = encodeURIComponent(`Hello ${o.customerName}, this is Sorèva Atelier Concierge regarding your order ${o.orderNumber} (₹${Number(o.totalAmount || 0).toLocaleString('en-IN')}). We are preparing your luxury jewellery package. Please let us know if you need any assistance!`);
        const waLink = cleanWaDigits ? `https://wa.me/${cleanWaDigits}?text=${waMsg}` : '#';

        const destCity = o.city || 'India';
        const destRegion = [o.state, o.pincode ? ('PIN: ' + o.pincode) : ''].filter(Boolean).join(', ');
        const destFullSnippet = [o.shippingAddress, o.addressLine2].filter(Boolean).join(', ');

        const invNum = o.invoiceNumber || ('INV-' + (o.orderNumber || '').replace('SRV-', ''));
        const safeOrderNum = String(o.orderNumber || o.id || '').replace(/'/g, "\\'");
        const safeCustName = String(o.customerName || 'Customer').replace(/'/g, "\\'");

        return `
            <tr>
                <td style="text-align: center;">
                    <input type="checkbox" class="order-select-chk" value="${o.id}" onchange="updateSelectedOrdersUI()" aria-label="Select order ${o.orderNumber}">
                </td>
                <td>
                    <strong style="color: var(--gold-light); font-family: var(--font-heading); font-size: 0.95rem; display: block;">${o.orderNumber}</strong>
                    <a href="/api/orders/invoice?id=${o.id}" target="_blank" style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.72rem; color: #e5c483; background: rgba(197, 160, 89, 0.12); border: 1px solid rgba(197, 160, 89, 0.3); border-radius: 4px; padding: 2px 6px; margin-top: 3px; text-decoration: none;" title="Open Digital Tax Invoice">
                        <i class="fa-solid fa-file-invoice"></i> ${invNum}
                    </a>
                    <span style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-top: 2px;">${o.createdAt || 'Recent'}</span>
                </td>
                <td>
                    <div><strong style="color: var(--admin-text);">${o.customerName}</strong></div>
                    <div style="font-size: 0.78rem; color: var(--admin-text-muted);">${o.customerEmail}</div>
                    ${phone ? `<div style="font-size: 0.76rem; color: #81c784; margin-top: 3px; display: flex; align-items: center; gap: 4px;">
                        <i class="fa-brands fa-whatsapp"></i> ${phone}
                    </div>` : ''}
                </td>
                <td>
                    <div style="font-size: 0.88rem; font-weight: 600; color: #fff;">${destCity}${destRegion ? ` <span style="font-size: 0.78rem; font-weight: 400; color: var(--gold-light); font-family: monospace;">(${destRegion})</span>` : ''}</div>
                    <div style="font-size: 0.76rem; color: var(--admin-text-muted); max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;" title="${destFullSnippet || o.shippingAddress}">
                        <i class="fa-solid fa-location-dot" style="font-size: 0.7rem; color: var(--gold);"></i> ${destFullSnippet || o.shippingAddress || 'Address on file'}
                    </div>
                </td>
                <td>
                    <div style="max-width: 260px; font-size: 0.84rem; line-height: 1.4; color: var(--admin-text);">${o.itemsSummary}</div>
                    ${Array.isArray(o.manufacturerItems) && o.manufacturerItems.length > 0 ? `
                        <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px;">
                            ${o.manufacturerItems.map(mi => {
                                const srvId = String(mi.sorevaProductId || mi.sku || '').trim();
                                const cid = String(mi.czmProductId || '').trim();
                                const mdl = String(mi.czmModelNo || '').trim();
                                const q = Number(mi.qty || 1);
                                const badges = [];
                                if (srvId) {
                                    badges.push(`<span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.69rem; font-family: monospace; font-weight: 700; color: #86efac; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.38); border-radius: 4px; padding: 2px 6px;" title="Sorèva Product ID printed on Customer Tax Invoice &amp; Retained Record"><i class="fa-solid fa-tag" style="font-size: 0.6rem;"></i> ${srvId}${q > 1 ? ` ×${q}` : ''}</span>`);
                                }
                                if (cid || mdl) {
                                    const labelParts = [];
                                    if (cid) labelParts.push(`CZM: ${cid}`);
                                    if (mdl) labelParts.push(`Code: ${mdl}`);
                                    const txt = `${labelParts.join(' · ')}${q > 1 ? ` ×${q}` : ''}`;
                                    badges.push(mi.czmUrl
                                        ? `<a href="${mi.czmUrl}" target="_blank" rel="noopener" style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.69rem; font-family: monospace; font-weight: 700; color: #f4cdd5; background: rgba(229,174,184,0.14); border: 1px solid rgba(229,174,184,0.4); border-radius: 4px; padding: 2px 6px; text-decoration: none;" title="Internal Wholesaler ID — Open on CZMakers.com"><i class="fa-solid fa-industry" style="font-size: 0.62rem;"></i> ${txt}</a>`
                                        : `<span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.69rem; font-family: monospace; font-weight: 700; color: #f4cdd5; background: rgba(229,174,184,0.14); border: 1px solid rgba(229,174,184,0.4); border-radius: 4px; padding: 2px 6px;">${txt}</span>`
                                    );
                                }
                                return badges.join('');
                            }).join('')}
                        </div>
                    ` : ''}
                </td>
                <td>
                    <strong style="color: var(--gold); font-size: 0.95rem; display: block;">₹${Number(o.totalAmount || 0).toLocaleString('en-IN')}</strong>
                    <span style="font-size: 0.76rem; color: var(--admin-text-muted); display: block; margin-top: 2px;">${o.paymentMethod || 'Razorpay'}</span>
                </td>
                <td>
                    <span class="order-status-badge ${stLower}">
                        <i class="fa-solid fa-circle-dot"></i> ${status}
                    </span>
                    <div style="margin-top: 5px; font-size: 0.73rem; color: var(--gold-light); font-weight: 600;">
                        <i class="fa-solid fa-truck-fast" style="color: var(--gold);"></i> ${(o.orderTracking && o.orderTracking.trackingStage) ? o.orderTracking.trackingStage : (status === 'Delivered' ? 'Delivered' : (status === 'Shipped' ? 'Dispatched / Shipped' : 'Order Confirmed'))}
                    </div>
                    ${(o.orderTracking && (o.orderTracking.awbNumber || o.orderTracking.courierPartner)) ? `
                        <div style="margin-top: 3px; font-size: 0.72rem; color: #93c5fd; font-family: monospace;">
                            ${o.orderTracking.courierPartner || 'Courier'}${o.orderTracking.awbNumber ? `: ${o.orderTracking.awbNumber}` : ''}
                        </div>
                    ` : ''}
                    ${o.returnClaim ? `
                        <div style="margin-top: 5px;">
                            <span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.7rem; font-weight: 700; padding: 2px 7px; border-radius: 4px; background: ${o.returnClaim.refundStatus === 'Processed' ? 'rgba(74,222,128,0.18)' : 'rgba(248,113,113,0.18)'}; color: ${o.returnClaim.refundStatus === 'Processed' ? '#4ade80' : '#fca5a5'}; border: 1px solid ${o.returnClaim.refundStatus === 'Processed' ? 'rgba(74,222,128,0.4)' : 'rgba(248,113,113,0.4)'};">
                                <i class="fa-solid fa-rotate-left"></i> ${o.returnClaim.status || 'Return Claim'}
                            </span>
                        </div>
                    ` : ''}
                </td>
                <td style="text-align: right;">
                    <div style="display: flex; gap: 6px; justify-content: flex-end; align-items: center; flex-wrap: wrap;">
                        <button type="button" class="btn-admin-primary btn-sm" onclick="toggleInlineOrderTracking('${o.id}')" style="background: linear-gradient(135deg, #c5a059, #a37c35); color: #141110; font-weight: 700; padding: 6px 10px; display: inline-flex; align-items: center; gap: 5px;" title="Update Order Tracking & Send Email / WhatsApp">
                            <i class="fa-solid fa-truck-fast"></i> Track Order
                        </button>
                        <a href="/api/orders/invoice?id=${o.id}" target="_blank" class="btn-admin-outline btn-sm" style="color: var(--gold-light); border-color: rgba(197,160,89,0.35); text-decoration: none; padding: 6px 10px; display: inline-flex; align-items: center; gap: 4px;" title="View & Print Official Digital Tax Invoice">
                            <i class="fa-solid fa-file-invoice-dollar"></i> Invoice
                        </a>
                        <a href="/api/admin/orders/manufacturer-sheet?id=${o.id}" target="_blank" class="btn-admin-outline btn-sm" style="color: #f4cdd5; border-color: rgba(229,174,184,0.45); background: rgba(229,174,184,0.08); text-decoration: none; padding: 6px 10px; display: inline-flex; align-items: center; gap: 4px; font-weight: 600;" title="Open CZ Makers Manufacturer Order Sheet (Wholesaler IDs & Codes)">
                            <i class="fa-solid fa-industry"></i> CZM Sheet
                        </a>
                        <button type="button" class="btn-admin-outline btn-sm" onclick="openOrderModal('${o.id}')" style="color: #fff; border-color: rgba(255,255,255,0.3); padding: 6px 10px;" title="Inspect Full Order Details">
                            <i class="fa-solid fa-receipt"></i> Inspect
                        </button>
                        <button type="button" class="btn-admin-outline btn-sm" onclick="openOrderModal('${o.id}', 'refund')" style="color: #f4cdd5; border-color: rgba(229,174,184,0.5); background: rgba(229,174,184,0.1); padding: 6px 10px; display: inline-flex; align-items: center; gap: 4px; font-weight: 600;" title="Process Full or Partial Refund via Razorpay API">
                            <i class="fa-solid fa-rotate-left"></i> Refund
                        </button>
                        ${cleanWaDigits ? `
                        <a href="${waLink}" target="_blank" rel="noopener" class="btn-admin-outline btn-sm" style="color: #25D366; border-color: rgba(37,211,102,0.35); text-decoration: none; padding: 6px 10px; display: inline-flex; align-items: center; gap: 4px;" title="Open WhatsApp Chat with ${o.customerName}">
                            <i class="fa-brands fa-whatsapp"></i> Chat
                        </a>` : ''}
                        <button type="button" class="btn-admin-outline btn-sm" onclick="deleteOrderRecord('${o.id}', '${safeOrderNum}', '${safeCustName}')" style="color: #fca5a5; border-color: rgba(239,68,68,0.45); background: rgba(239,68,68,0.08); padding: 6px 10px; display: inline-flex; align-items: center; gap: 4px;" title="Permanently Remove Order">
                            <i class="fa-regular fa-trash-can"></i> Remove
                        </button>
                    </div>
                </td>
            </tr>
            <tr id="inlineTrackRow_${o.id}" style="display: none; background: rgba(18, 14, 13, 0.96);">
                <td colspan="8" style="padding: 16px 20px; border-bottom: 2px solid rgba(197, 160, 89, 0.45);">
                    ${renderInlineOrderTrackingHtml(o)}
                </td>
            </tr>
        `;
    }).join('');

    const selectAllChk = document.getElementById('ordersSelectAllChk');
    if (selectAllChk) selectAllChk.checked = false;
    updateSelectedOrdersUI();
    renderAdminReturnClaimsDesk();
}

function toggleSelectAllOrders(checked) {
    document.querySelectorAll('.order-select-chk').forEach(cb => {
        cb.checked = !!checked;
    });
    updateSelectedOrdersUI();
}
window.toggleSelectAllOrders = toggleSelectAllOrders;

function updateSelectedOrdersUI() {
    const checkedBoxes = Array.from(document.querySelectorAll('.order-select-chk:checked'));
    const btn = document.getElementById('btnRemoveSelectedOrders');
    const countSpan = document.getElementById('selectedOrdersCount');
    if (countSpan) countSpan.textContent = String(checkedBoxes.length);
    if (btn) btn.style.display = checkedBoxes.length > 0 ? 'inline-flex' : 'none';
}
window.updateSelectedOrdersUI = updateSelectedOrdersUI;

async function deleteOrderRecord(orderId, orderNumber, customerName) {
    if (!orderId) return;
    const label = orderNumber ? `${orderNumber} (${customerName || 'Customer'})` : orderId;
    const ok = confirm(`Permanently remove order ${label}?\n\nThis will delete the order, its tax invoice, and tracking record from Orders & Sales Fulfillment. This cannot be undone.`);
    if (!ok) return;

    try {
        const resp = await fetch('/api/admin/orders/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: orderId, orderNumber: orderNumber || '' })
        });
        const res = await resp.json().catch(() => ({}));
        if (resp.ok && res.success) {
            if (typeof showToast === 'function') {
                showToast(res.message || `Order ${orderNumber || orderId} removed.`);
            }
            await fetchOrders();
            if (typeof fetchCustomers === 'function') fetchCustomers();
        } else {
            throw new Error(res.error || 'Failed to remove order');
        }
    } catch (err) {
        console.error('[deleteOrderRecord Error]', err);
        if (typeof showToast === 'function') showToast('Error removing order: ' + err.message);
    }
}
window.deleteOrderRecord = deleteOrderRecord;

async function deleteSelectedOrders() {
    const selectedIds = Array.from(document.querySelectorAll('.order-select-chk:checked')).map(cb => cb.value).filter(Boolean);
    if (!selectedIds.length) return;
    const ok = confirm(`Permanently remove ${selectedIds.length} selected order(s)?\n\nThis will delete the selected orders, their tax invoices, and tracking records from Orders & Sales Fulfillment. This cannot be undone.`);
    if (!ok) return;

    try {
        const resp = await fetch('/api/admin/orders/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: selectedIds })
        });
        const res = await resp.json().catch(() => ({}));
        if (resp.ok && res.success) {
            if (typeof showToast === 'function') {
                showToast(res.message || `Removed ${selectedIds.length} order(s).`);
            }
            await fetchOrders();
            if (typeof fetchCustomers === 'function') fetchCustomers();
        } else {
            throw new Error(res.error || 'Failed to remove selected orders');
        }
    } catch (err) {
        console.error('[deleteSelectedOrders Error]', err);
        if (typeof showToast === 'function') showToast('Error removing orders: ' + err.message);
    }
}
window.deleteSelectedOrders = deleteSelectedOrders;

function renderInlineOrderTrackingHtml(o) {
    const t = o.orderTracking || {};
    const stage = t.trackingStage || (o.status === 'Delivered' ? 'Delivered' : (o.status === 'Shipped' ? 'Dispatched / Shipped' : 'Quality Check & Atelier Packaging'));
    const stageOptions = [
        'Order Confirmed',
        'Quality Check & Atelier Packaging',
        'Dispatched / Shipped',
        'In Transit',
        'Out for Delivery',
        'Delivered',
        'Delivery Exception'
    ];
    const courierOptions = [
        '',
        'Blue Dart',
        'Delhivery',
        'DTDC',
        'Xpressbees',
        'Ecom Express',
        'Shadowfax',
        'India Post Speed Post',
        'Shiprocket',
        'Sorèva Express'
    ];
    return `
        <div style="background: linear-gradient(145deg, rgba(197,160,89,0.12), rgba(24,19,17,0.98)); border: 1px solid rgba(197,160,89,0.45); border-radius: 12px; padding: 16px 18px; text-align: left;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08);">
                <div>
                    <div style="font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.9px; color: var(--gold); font-weight: 700;">
                        <i class="fa-solid fa-truck-fast"></i> Order Tracking &amp; Customer Notification Desk — ${o.orderNumber} (${o.customerName})
                    </div>
                    <div style="font-size: 0.75rem; color: var(--admin-muted); margin-top: 3px; display: flex; gap: 12px; flex-wrap: wrap;">
                        <span>Email: <strong style="color:#fff;">${o.customerEmail || 'N/A'}</strong></span>
                        <span>WhatsApp: <strong style="color:#4ade80;">${o.customerPhone || 'N/A'}</strong></span>
                        ${t.lastEmailedAt ? `<span style="color:#86efac;"><i class="fa-solid fa-envelope-circle-check"></i> Last Emailed: ${t.lastEmailedAt}</span>` : ''}
                        ${t.lastWhatsappAt ? `<span style="color:#4ade80;"><i class="fa-brands fa-whatsapp"></i> Last WhatsApp: ${t.lastWhatsappAt}</span>` : ''}
                    </div>
                </div>
                <button type="button" class="btn-admin-outline btn-sm" onclick="toggleInlineOrderTracking('${o.id}')" style="padding: 4px 10px;">
                    <i class="fa-solid fa-xmark"></i> Close
                </button>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; margin-bottom: 10px;">
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Tracking Stage</label>
                    <select id="inlineTrackStage_${o.id}" class="admin-select" style="width: 100%; padding: 7px 10px; font-size: 0.83rem;">
                        ${stageOptions.map(opt => `<option value="${opt}" ${stage === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Courier Partner</label>
                    <select id="inlineTrackCourier_${o.id}" class="admin-select" onchange="autoFillInlineTrackingUrl('${o.id}')" style="width: 100%; padding: 7px 10px; font-size: 0.83rem;">
                        ${courierOptions.map(c => `<option value="${c}" ${(t.courierPartner || '') === c ? 'selected' : ''}>${c || '— Select Courier —'}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">AWB / Tracking No.</label>
                    <input type="text" id="inlineTrackAwb_${o.id}" class="admin-input" oninput="autoFillInlineTrackingUrl('${o.id}')" value="${(t.awbNumber || '').replace(/"/g, '&quot;')}" placeholder="e.g. BD839201948" style="width: 100%; padding: 7px 10px; font-family: monospace; font-size: 0.83rem;">
                </div>
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Current Hub / Location</label>
                    <input type="text" id="inlineTrackLoc_${o.id}" class="admin-input" value="${(t.currentLocation || 'Sorèva Atelier, Bengaluru').replace(/"/g, '&quot;')}" placeholder="e.g. Mumbai Hub" style="width: 100%; padding: 7px 10px; font-size: 0.83rem;">
                </div>
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Estimated Delivery (ETA)</label>
                    <input type="text" id="inlineTrackEta_${o.id}" class="admin-input" value="${(t.estimatedDelivery || '').replace(/"/g, '&quot;')}" placeholder="e.g. 04 Nov 2026" style="width: 100%; padding: 7px 10px; font-size: 0.83rem;">
                </div>
                <div>
                    <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Live Tracking Link</label>
                    <input type="text" id="inlineTrackUrl_${o.id}" class="admin-input" value="${(t.trackingUrl || '').replace(/"/g, '&quot;')}" placeholder="https://..." style="width: 100%; padding: 7px 10px; font-size: 0.82rem;">
                </div>
            </div>

            <div style="margin-bottom: 12px;">
                <label style="font-size: 0.73rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Customer Tracking Update Message (Sent in Email &amp; WhatsApp)</label>
                <input type="text" id="inlineTrackNote_${o.id}" class="admin-input" value="${(t.trackingNote || '').replace(/"/g, '&quot;')}" placeholder="e.g. Your Sorèva luxury jewellery parcel has been dispatched and is on its way." style="width: 100%; padding: 7px 10px; font-size: 0.83rem;">
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <button type="button" class="btn-admin-outline btn-sm" onclick="saveInlineOrderTracking('${o.id}', false, false, this)" style="padding: 7px 14px; color: #fff; border-color: rgba(255,255,255,0.3);">
                    <i class="fa-solid fa-floppy-disk"></i> Save Tracking Update
                </button>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" class="btn-admin-outline btn-sm" onclick="saveInlineOrderTracking('${o.id}', true, false, this)" style="padding: 7px 14px; color: var(--gold-light); border-color: rgba(197,160,89,0.6); font-weight: 600;">
                        <i class="fa-solid fa-envelope"></i> Save &amp; Send Email to Customer
                    </button>
                    <button type="button" class="btn-admin-outline btn-sm" onclick="saveInlineOrderTracking('${o.id}', false, true, this)" style="padding: 7px 14px; color: #4ade80; border-color: rgba(37,211,102,0.55); font-weight: 600;">
                        <i class="fa-brands fa-whatsapp"></i> Save &amp; Send WhatsApp to Customer
                    </button>
                    <button type="button" class="btn-admin-primary btn-sm" onclick="saveInlineOrderTracking('${o.id}', true, true, this)" style="padding: 7px 16px; font-weight: 700;">
                        <i class="fa-solid fa-paper-plane"></i> Save &amp; Notify Both (Email + WhatsApp)
                    </button>
                </div>
            </div>
        </div>
    `;
}

window.toggleInlineOrderTracking = function(orderId) {
    const row = document.getElementById(`inlineTrackRow_${orderId}`);
    if (!row) return;
    row.style.display = (row.style.display === 'none' || !row.style.display) ? 'table-row' : 'none';
};

window.autoFillInlineTrackingUrl = function(orderId) {
    const courierEl = document.getElementById(`inlineTrackCourier_${orderId}`);
    const awbEl = document.getElementById(`inlineTrackAwb_${orderId}`);
    const urlEl = document.getElementById(`inlineTrackUrl_${orderId}`);
    if (!urlEl || !awbEl) return;
    const courier = (courierEl ? courierEl.value : '').trim().toLowerCase();
    const awb = (awbEl.value || '').trim();
    if (!awb) return;
    const enc = encodeURIComponent(awb);
    let url = '';
    if (courier.includes('blue dart') || courier.includes('bluedart')) {
        url = `https://www.bluedart.com/web/guest/trackdartresultthirdparty?trackFor=0&trackNo=${enc}`;
    } else if (courier.includes('delhivery')) {
        url = `https://www.delhivery.com/track/package/${enc}`;
    } else if (courier.includes('dtdc')) {
        url = `https://www.dtdc.in/trace.asp?strCnno=${enc}`;
    } else if (courier.includes('xpressbees')) {
        url = `https://www.xpressbees.com/shipment/tracking?awbNo=${enc}`;
    } else if (courier.includes('ecom')) {
        url = `https://ecomexpress.in/tracking/?awb_field=${enc}`;
    } else if (courier.includes('shadowfax')) {
        url = `https://tracker.shadowfax.in/#/track/${enc}`;
    } else if (courier.includes('shiprocket')) {
        url = `https://shiprocket.co/tracking/${enc}`;
    } else if (courier.includes('india post')) {
        url = `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx`;
    }
    if (url) urlEl.value = url;
};

window.saveInlineOrderTracking = async function(orderId, sendEmail = false, sendWhatsapp = false, btnEl = null) {
    const o = ordersData.find(item => item.id === orderId);
    if (!o) return;

    const trackingStage = (document.getElementById(`inlineTrackStage_${orderId}`)?.value || 'Order Confirmed').trim();
    const courierPartner = (document.getElementById(`inlineTrackCourier_${orderId}`)?.value || '').trim();
    const awbNumber = (document.getElementById(`inlineTrackAwb_${orderId}`)?.value || '').trim();
    const currentLocation = (document.getElementById(`inlineTrackLoc_${orderId}`)?.value || '').trim();
    const estimatedDelivery = (document.getElementById(`inlineTrackEta_${orderId}`)?.value || '').trim();
    const trackingUrl = (document.getElementById(`inlineTrackUrl_${orderId}`)?.value || '').trim();
    const trackingNote = (document.getElementById(`inlineTrackNote_${orderId}`)?.value || '').trim();

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
    }

    try {
        const resp = await fetch('/api/orders/tracking/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: o.id,
                orderNumber: o.orderNumber,
                trackingStage,
                courierPartner,
                awbNumber,
                currentLocation,
                estimatedDelivery,
                trackingUrl,
                trackingNote,
                syncOrderStatus: true,
                sendEmail,
                sendWhatsapp
            })
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            o.orderTracking = data.orderTracking;
            if (data.orderStatus) o.status = data.orderStatus;
            renderOrders();
            const reopened = document.getElementById(`inlineTrackRow_${orderId}`);
            if (reopened) reopened.style.display = 'table-row';

            if (sendWhatsapp && data.whatsappUrl) {
                window.open(data.whatsappUrl, '_blank', 'noopener');
            }
            if (typeof showToast === 'function') {
                showToast(data.message || 'Order tracking updated!', 'success');
            }
        } else {
            throw new Error(data.error || 'Failed to update order tracking');
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast('Tracking Error: ' + err.message, 'error');
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = origHtml;
        }
    }
};

let currentModalOrder = null;

function openOrderModal(orderId, focusSection) {
    const o = ordersData.find(item => String(item.id) === String(orderId));
    if (!o) return;
    currentModalOrder = o;

    // Order Tracking & Meta
    const elId = document.getElementById('inspectOrderId');
    if (elId) elId.value = o.id;

    const elNum = document.getElementById('inspectOrderNum');
    if (elNum) elNum.textContent = o.orderNumber;

    const elDate = document.getElementById('inspectOrderDate');
    if (elDate) elDate.textContent = o.createdAt ? `Placed: ${o.createdAt}` : 'Recent Placement';
    
    const badge = document.getElementById('inspectOrderStatusBadge');
    if (badge) {
        badge.className = `order-status-badge ${(o.status || 'processing').toLowerCase()}`;
        badge.textContent = o.status || 'Processing';
    }

    // Official Digital Tax Invoice Dossier
    const invNum = o.invoiceNumber || ('INV-' + (o.orderNumber || '').replace('SRV-', ''));
    const elInvNum = document.getElementById('inspectInvoiceNum');
    if (elInvNum) elInvNum.textContent = invNum;

    const invStatus = o.invoiceStatus || ((o.status || '').toLowerCase().includes('paid') || o.status === 'Delivered' ? 'Paid' : (o.status === 'Cancelled' ? 'Cancelled' : 'Issued'));
    const elInvStatusBadge = document.getElementById('inspectInvoiceStatusBadge');
    if (elInvStatusBadge) {
        elInvStatusBadge.textContent = invStatus;
        if (invStatus === 'Cancelled') {
            elInvStatusBadge.style.color = '#f87171';
            elInvStatusBadge.style.background = 'rgba(248, 113, 113, 0.15)';
            elInvStatusBadge.style.borderColor = 'rgba(248, 113, 113, 0.35)';
        } else {
            elInvStatusBadge.style.color = '#81c784';
            elInvStatusBadge.style.background = 'rgba(129, 199, 132, 0.15)';
            elInvStatusBadge.style.borderColor = 'rgba(129, 199, 132, 0.35)';
        }
    }

    const elInvDate = document.getElementById('inspectInvoiceDate');
    if (elInvDate) elInvDate.textContent = o.invoiceCreatedAt ? `Generated: ${o.invoiceCreatedAt}` : `Generated: ${o.createdAt || 'At Order Placement'}`;

    const elInvSentAt = document.getElementById('inspectInvoiceSentAt');
    if (elInvSentAt) {
        elInvSentAt.textContent = o.invoiceSentAt ? `✉️ Last Emailed: ${o.invoiceSentAt}` : '✉️ Ready for instant email dispatch';
    }

    const elInvBtn = document.getElementById('inspectInvoiceViewBtn');
    if (elInvBtn) elInvBtn.href = `/api/orders/invoice?id=${o.id}`;

    const elCzmSheetBtn = document.getElementById('inspectCzmSheetBtn');
    if (elCzmSheetBtn) elCzmSheetBtn.href = `/api/admin/orders/manufacturer-sheet?id=${o.id}`;

    // Populate Invoice Management Drawer inputs
    const drawer = document.getElementById('invoiceEditDrawer');
    if (drawer) drawer.style.display = 'none';
    const editInvNumEl = document.getElementById('editInvNumber');
    if (editInvNumEl) editInvNumEl.value = invNum;
    const editInvStatusEl = document.getElementById('editInvStatus');
    if (editInvStatusEl) editInvStatusEl.value = invStatus;
    const editInvGstinEl = document.getElementById('editInvGstin');
    if (editInvGstinEl) editInvGstinEl.value = o.customerGstin || '';
    const defaultBilling = [o.shippingAddress, o.addressLine2, o.city, o.state, o.pincode ? `PIN: ${o.pincode}` : '', o.country || 'India'].filter(Boolean).join(', ');
    const editInvBillEl = document.getElementById('editInvBillingAddress');
    if (editInvBillEl) editInvBillEl.value = o.billingAddress || defaultBilling;
    const editInvEmailEl = document.getElementById('editInvEmail');
    if (editInvEmailEl) editInvEmailEl.value = o.customerEmail || '';

    // Client Profile
    const elCustName = document.getElementById('inspectCustName');
    if (elCustName) elCustName.textContent = o.customerName || 'Valued Client';

    const elCustEmail = document.getElementById('inspectCustEmail');
    if (elCustEmail) elCustEmail.textContent = o.customerEmail || 'N/A';

    const elCustEmailLink = document.getElementById('inspectCustEmailLink');
    if (elCustEmailLink && o.customerEmail) elCustEmailLink.href = `mailto:${o.customerEmail}`;

    const phone = (o.customerPhone || '').trim();
    const rawDigits = phone.replace(/\D/g, '');
    const cleanWaDigits = (rawDigits.length === 10 ? '91' + rawDigits : rawDigits);

    const elCustPhone = document.getElementById('inspectCustPhone');
    if (elCustPhone) elCustPhone.textContent = phone || 'N/A';

    const waLink = document.getElementById('inspectCustWaLink');
    if (waLink) {
        if (cleanWaDigits) {
            const waMsg = encodeURIComponent(`Hello ${o.customerName}, this is Sorèva Atelier Concierge regarding your order ${o.orderNumber} (₹${Number(o.totalAmount || 0).toLocaleString('en-IN')}). We are preparing your luxury jewellery package. Please let us know if you need any assistance!`);
            waLink.href = `https://wa.me/${cleanWaDigits}?text=${waMsg}`;
            waLink.style.display = 'inline-flex';
        } else {
            waLink.style.display = 'none';
        }
    }

    // Complete Shipping & Delivery Address Dossier
    const elCustAddr = document.getElementById('inspectCustAddr');
    if (elCustAddr) elCustAddr.textContent = o.shippingAddress || 'Address on file';

    const elCustAddr2 = document.getElementById('inspectCustAddr2');
    if (elCustAddr2) elCustAddr2.textContent = o.addressLine2 || '—';

    const cityStatePin = [o.city, o.state, o.pincode ? (`PIN: ${o.pincode}`) : ''].filter(Boolean).join(', ') || 'India';
    const elCustCityStatePin = document.getElementById('inspectCustCityStatePin');
    if (elCustCityStatePin) elCustCityStatePin.textContent = cityStatePin;

    const elCustCountry = document.getElementById('inspectCustCountry');
    if (elCustCountry) elCustCountry.textContent = o.country || 'India';

    // Google Maps Navigation Shortcut
    const mapsBtn = document.getElementById('inspectMapsBtn');
    if (mapsBtn) {
        const fullAddrQuery = [o.shippingAddress, o.addressLine2, o.city, o.state, o.pincode, o.country || 'India'].filter(Boolean).join(', ');
        mapsBtn.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddrQuery)}`;
    }

    // Atelier Packaging & Order Notes
    const notesWrap = document.getElementById('inspectNotesWrap');
    const notesEl = document.getElementById('inspectCustNotes');
    if (notesWrap && notesEl) {
        if (o.orderNotes && o.orderNotes.trim() && o.orderNotes !== 'None') {
            notesEl.textContent = `"${o.orderNotes.trim()}"`;
            notesWrap.style.display = 'block';
        } else {
            notesWrap.style.display = 'none';
        }
    }

    // Financials & Payment Breakdown
    const elPayMode = document.getElementById('inspectPaymentMode');
    if (elPayMode) elPayMode.textContent = o.paymentMethod || 'Razorpay';

    const elPayId = document.getElementById('inspectPaymentId');
    if (elPayId) elPayId.textContent = o.paymentId || (o.paymentMethod && o.paymentMethod.includes('(') ? o.paymentMethod.split('(')[1].replace(')', '') : 'N/A');

    const subtotal = Number(o.subtotalAmount || o.totalAmount || 0);
    const discount = Number(o.discountAmount || 0);
    const total = Number(o.totalAmount || 0);

    const elSub = document.getElementById('inspectSubtotal');
    if (elSub) elSub.textContent = `₹${subtotal.toLocaleString('en-IN')}`;

        const gstWrap = document.getElementById('inspectGstRowWrap');
    const gstEl = document.getElementById('inspectGstRow');
    const gstAmt = Number(o.gstAmount || 0);
    if (gstWrap && gstEl) {
        if (gstAmt > 0) {
            gstEl.textContent = `+₹${gstAmt.toLocaleString('en-IN')}${o.gstRate ? ` (${o.gstRate}%)` : ''}`;
            gstWrap.style.display = 'block';
        } else {
            gstWrap.style.display = 'none';
        }
    }

    const discWrap = document.getElementById('inspectDiscountRowWrap');
    const discEl = document.getElementById('inspectDiscountRow');
    if (discWrap && discEl) {
        if (discount > 0) {
            discEl.textContent = `-₹${discount.toLocaleString('en-IN')}${o.couponCode ? ` (Code: ${o.couponCode})` : ''}`;
            discWrap.style.display = 'block';
        } else {
            discWrap.style.display = 'none';
        }
    }

    const elTotal = document.getElementById('inspectTotalAmt');
    if (elTotal) elTotal.textContent = `₹${total.toLocaleString('en-IN')}`;

    // Itemized Manifest Table (with CZ Makers Wholesaler Product IDs & Model Codes)
    const itemsContainer = document.getElementById('inspectItemsList');
    if (itemsContainer) {
        let itemsArr = [];
        if (Array.isArray(o.manufacturerItems) && o.manufacturerItems.length > 0) {
            itemsArr = o.manufacturerItems;
        } else if (o.itemsJson) {
            try {
                itemsArr = (typeof o.itemsJson === 'string') ? JSON.parse(o.itemsJson) : o.itemsJson;
            } catch (e) {
                itemsArr = [];
            }
        }

        if (Array.isArray(itemsArr) && itemsArr.length > 0) {
            itemsContainer.innerHTML = itemsArr.map(it => {
                const qty = Number(it.qty || 1);
                const unitPrice = Number(it.price || it.priceINR || 0);
                const lineTotal = unitPrice * qty;
                const name = it.name || it.productName || 'Sorèva Luxury Jewellery Piece';
                const finish = it.finish ? `<span style="background: rgba(197,160,89,0.15); color: var(--gold-light); font-size: 0.72rem; padding: 2px 6px; border-radius: 4px; margin-left: 6px;">${it.finish}</span>` : '';
                const stone = it.stoneColor ? `<span style="background: rgba(255,255,255,0.08); color: #d4d4d8; font-size: 0.7rem; padding: 2px 6px; border-radius: 4px; margin-left: 4px;">${it.stoneColor}</span>` : '';
                const rawPid = String(it.productId || it.id || '').trim();
                const srvId = String(it.sorevaProductId || (String(it.sku || '').toUpperCase().startsWith('SRV-') ? it.sku : '')).trim();
                const czmId = String(it.czmProductId || it.czmId || (rawPid.startsWith('czm_') ? rawPid.slice(4) : '')).trim();
                const modelNo = String(it.czmModelNo || it.modelNo || '').trim();
                const czmUrl = String(it.czmUrl || (/^\d+$/.test(czmId) ? `https://czmakers.com/product/${czmId}` : '')).trim();
                const safeSrvId = srvId.replace(/'/g, "\\'");
                const safeCzmId = czmId.replace(/'/g, "\\'");
                const safeModelNo = modelNo.replace(/'/g, "\\'");

                const thumbHtml = it.primaryImg
                    ? `<img src="${it.primaryImg}" alt="" style="width: 42px; height: 42px; border-radius: 7px; object-fit: cover; border: 1px solid rgba(229,174,184,0.35); flex-shrink: 0;">`
                    : `<div style="width: 42px; height: 42px; border-radius: 7px; background: rgba(229,174,184,0.14); display: flex; align-items: center; justify-content: center; color: #f4cdd5; flex-shrink: 0;"><i class="fa-solid fa-gem" style="font-size: 0.9rem;"></i></div>`;

                const czmBadgesHtml = `
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px;">
                        ${srvId ? `
                            <span style="display: inline-flex; align-items: center; gap: 5px; font-family: monospace; font-size: 0.75rem; font-weight: 700; color: #86efac; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.42); padding: 2px 8px; border-radius: 5px;" title="Sorèva Product ID printed on Customer Invoice &amp; Retained DB Record">
                                <i class="fa-solid fa-tag" style="font-size: 0.68rem;"></i> Sorèva ID: ${srvId}
                                <button type="button" onclick="copyCzmText('${safeSrvId}', 'Sorèva Product ID')" style="background: none; border: none; color: #86efac; cursor: pointer; padding: 0 2px; font-size: 0.72rem;" title="Copy Sorèva Product ID"><i class="fa-regular fa-copy"></i></button>
                            </span>
                        ` : ''}
                        ${czmId ? `
                            <span style="display: inline-flex; align-items: center; gap: 5px; font-family: monospace; font-size: 0.75rem; font-weight: 700; color: #111111; background: #f4cdd5; padding: 2px 8px; border-radius: 5px;" title="Internal Wholesaler ID (Admin Only — Never Sent to Customer)">
                                <i class="fa-solid fa-industry" style="font-size: 0.68rem;"></i> CZM ID: ${czmId}
                                <button type="button" onclick="copyCzmText('${safeCzmId}', 'CZM Product ID')" style="background: none; border: none; color: #111111; cursor: pointer; padding: 0 2px; font-size: 0.72rem;" title="Copy CZM Product ID"><i class="fa-regular fa-copy"></i></button>
                            </span>
                        ` : `<span style="font-size: 0.72rem; color: #fca5a5; background: rgba(248,113,113,0.12); border: 1px solid rgba(248,113,113,0.3); padding: 2px 7px; border-radius: 5px;">CZM ID: Not Mapped</span>`}
                        ${modelNo ? `
                            <span style="display: inline-flex; align-items: center; gap: 5px; font-family: monospace; font-size: 0.74rem; font-weight: 600; color: #ffffff; background: rgba(229,174,184,0.16); border: 1px solid rgba(229,174,184,0.4); padding: 2px 8px; border-radius: 5px;">
                                Model/Code: ${modelNo}
                                <button type="button" onclick="copyCzmText('${safeModelNo}', 'CZM Model Code')" style="background: none; border: none; color: #f4cdd5; cursor: pointer; padding: 0 2px; font-size: 0.72rem;" title="Copy CZM Model Code"><i class="fa-regular fa-copy"></i></button>
                            </span>
                        ` : ''}
                        ${czmUrl ? `<a href="${czmUrl}" target="_blank" rel="noopener" style="font-size: 0.73rem; color: #f4cdd5; text-decoration: underline; display: inline-flex; align-items: center; gap: 3px;">CZMakers <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.65rem;"></i></a>` : ''}
                    </div>
                `;

                return `
                    <div style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
                        <div style="display: flex; align-items: flex-start; gap: 11px; flex: 1;">
                            ${thumbHtml}
                            <div style="flex: 1;">
                                <div style="font-weight: 600; color: #fff;">${name} ${finish}${stone}</div>
                                <div style="font-size: 0.78rem; color: var(--admin-muted); margin-top: 2px;">Qty: ${qty} × ₹${unitPrice.toLocaleString('en-IN')}</div>
                                ${czmBadgesHtml}
                            </div>
                        </div>
                        <strong style="color: var(--gold-light); font-size: 0.95rem; white-space: nowrap;">₹${lineTotal.toLocaleString('en-IN')}</strong>
                    </div>
                `;
            }).join('');
        } else {
            // Fallback to text itemsSummary
            itemsContainer.innerHTML = (o.itemsSummary || '').split(', ').map(it => `
                <div style="padding: 6px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); display: flex; align-items: center; gap: 8px;">
                    <i class="fa-solid fa-gem" style="color: var(--gold); font-size: 0.75rem;"></i>
                    <span style="color: #fff;">${it}</span>
                </div>
            `).join('');
        }
    }

    // Status select
    const sel = document.getElementById('inspectStatusSelect');
    if (sel) sel.value = o.status || 'Processing';

    renderModalReturnClaimDesk(o);
    renderModalOrderTrackingDesk(o);

    const backdrop = document.getElementById('orderModalBackdrop');
    if (backdrop) {
        backdrop.style.display = 'flex';
        backdrop.classList.add('active');
    }

    if (focusSection === 'refund') {
        setTimeout(() => {
            const refundBox = document.getElementById('inspectReturnClaimContainer');
            if (refundBox) {
                refundBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 120);
    }
}

function renderModalOrderTrackingDesk(o) {
    const container = document.getElementById('inspectOrderTrackingContainer');
    if (!container || !o) return;

    const t = o.orderTracking || {
        trackingStage: o.status === 'Delivered' ? 'Delivered' : (o.status === 'Shipped' ? 'Dispatched / Shipped' : 'Quality Check & Atelier Packaging'),
        courierPartner: '',
        awbNumber: '',
        trackingUrl: '',
        estimatedDelivery: '',
        currentLocation: 'Sorèva Atelier, Bengaluru',
        trackingNote: '',
        updatedAt: o.createdAt || '',
        lastEmailedAt: '',
        lastWhatsappAt: '',
        history: []
    };

    const stage = t.trackingStage || 'Order Confirmed';
    const stLower = stage.toLowerCase();
    let activeStep = 1;
    if (stLower.includes('pack') || stLower.includes('quality')) activeStep = 2;
    else if (stLower.includes('dispatch') || stLower.includes('ship') || stLower.includes('transit')) activeStep = 3;
    else if (stLower.includes('out for delivery')) activeStep = 4;
    else if (stLower.includes('deliver') && !stLower.includes('out') && !stLower.includes('exception')) activeStep = 5;

    const steps = [
        { num: 1, label: 'Order Confirmed', icon: 'fa-clipboard-check' },
        { num: 2, label: 'QC & Packed', icon: 'fa-box-open' },
        { num: 3, label: 'Shipped / In Transit', icon: 'fa-truck-fast' },
        { num: 4, label: 'Out for Delivery', icon: 'fa-motorcycle' },
        { num: 5, label: 'Delivered', icon: 'fa-house-circle-check' }
    ];

    const stageOptions = [
        'Order Confirmed',
        'Quality Check & Atelier Packaging',
        'Dispatched / Shipped',
        'In Transit',
        'Out for Delivery',
        'Delivered',
        'Delivery Exception'
    ];

    const courierOptions = [
        '',
        'Blue Dart',
        'Delhivery',
        'DTDC',
        'Xpressbees',
        'Ecom Express',
        'Shadowfax',
        'India Post Speed Post',
        'Shiprocket',
        'Sorèva Express'
    ];

    const historyArr = Array.isArray(t.history) ? t.history.slice().reverse() : [];

    container.innerHTML = `
        <div style="background: linear-gradient(145deg, rgba(197,160,89,0.11), rgba(18,14,13,0.95)); border: 1px solid rgba(197,160,89,0.45); border-radius: 12px; padding: 18px 20px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 14px;">
                <div>
                    <div style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.9px; color: var(--gold); font-weight: 700;">
                        <i class="fa-solid fa-truck-fast"></i> Order Tracking &amp; Customer Shipment Updates
                    </div>
                    <h4 style="margin: 4px 0 0; font-size: 1.02rem; color: #fff;">
                        Stage: <span style="color: var(--gold-light);">${stage}</span>
                        ${t.awbNumber ? `<span style="font-family: monospace; font-size: 0.85rem; color: #93c5fd; margin-left: 8px;">(AWB: ${t.awbNumber})</span>` : ''}
                    </h4>
                    <div style="font-size: 0.74rem; color: var(--admin-muted); margin-top: 3px; display: flex; gap: 12px; flex-wrap: wrap;">
                        ${t.updatedAt ? `<span><i class="fa-regular fa-clock"></i> Updated: ${t.updatedAt}</span>` : ''}
                        ${t.lastEmailedAt ? `<span style="color: #86efac;"><i class="fa-solid fa-envelope-circle-check"></i> Last Emailed: ${t.lastEmailedAt}</span>` : ''}
                        ${t.lastWhatsappAt ? `<span style="color: #4ade80;"><i class="fa-brands fa-whatsapp"></i> Last WhatsApp: ${t.lastWhatsappAt}</span>` : ''}
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" class="btn-admin-outline btn-sm" onclick="sendOrderTrackingQuick('email', this)" style="color: var(--gold-light); border-color: rgba(197,160,89,0.5); padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px;" title="Send Current Tracking Update via Email">
                        <i class="fa-solid fa-paper-plane"></i> Email Tracking
                    </button>
                    <button type="button" class="btn-admin-outline btn-sm" onclick="sendOrderTrackingQuick('whatsapp', this)" style="color: #25D366; border-color: rgba(37,211,102,0.5); padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px;" title="Send Current Tracking Update via WhatsApp">
                        <i class="fa-brands fa-whatsapp"></i> WhatsApp Tracking
                    </button>
                </div>
            </div>

            <!-- 5-STEP VISUAL TRACKING BAR -->
            <div style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 16px;">
                ${steps.map(s => {
                    const done = s.num <= activeStep;
                    const isCurrent = s.num === activeStep;
                    return `
                        <div style="padding: 9px 8px; border-radius: 8px; text-align: center; background: ${done ? 'rgba(197,160,89,0.18)' : 'rgba(255,255,255,0.03)'}; border: 1px solid ${isCurrent ? 'var(--gold)' : (done ? 'rgba(197,160,89,0.4)' : 'rgba(255,255,255,0.08)')};">
                            <div style="font-size: 0.9rem; color: ${done ? 'var(--gold-light)' : 'var(--admin-muted)'}; margin-bottom: 3px;">
                                <i class="fa-solid ${s.icon}"></i>
                            </div>
                            <div style="font-size: 0.7rem; font-weight: 700; color: ${done ? '#fff' : 'var(--admin-muted)'};">${s.label}</div>
                        </div>
                    `;
                }).join('')}
            </div>

            <!-- TRACKING UPDATE INPUT GRID -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 10px; margin-bottom: 10px;">
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Tracking Stage</label>
                    <select id="adminTrackStageSelect" class="admin-select" style="width: 100%; padding: 8px 10px; font-size: 0.84rem;">
                        ${stageOptions.map(opt => `<option value="${opt}" ${stage === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Courier / Logistics Partner</label>
                    <select id="adminTrackCourierSelect" class="admin-select" onchange="autoFillAdminTrackingUrl()" style="width: 100%; padding: 8px 10px; font-size: 0.84rem;">
                        ${courierOptions.map(c => `<option value="${c}" ${(t.courierPartner || '') === c ? 'selected' : ''}>${c || '— Select Courier Partner —'}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">AWB / Tracking Number</label>
                    <input type="text" id="adminTrackAwbInput" class="admin-input" oninput="autoFillAdminTrackingUrl()" value="${(t.awbNumber || '').replace(/"/g, '&quot;')}" placeholder="e.g. BD839201948" style="width: 100%; padding: 8px 10px; font-family: monospace; font-size: 0.84rem;">
                </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 10px; margin-bottom: 10px;">
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Current Hub / Location</label>
                    <input type="text" id="adminTrackLocationInput" class="admin-input" value="${(t.currentLocation || 'Sorèva Atelier, Bengaluru').replace(/"/g, '&quot;')}" placeholder="e.g. Mumbai Sorting Hub" style="width: 100%; padding: 8px 10px; font-size: 0.84rem;">
                </div>
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Estimated Delivery Date (ETA)</label>
                    <input type="text" id="adminTrackEtaInput" class="admin-input" value="${(t.estimatedDelivery || '').replace(/"/g, '&quot;')}" placeholder="e.g. 04 Nov 2026 (3-5 Days)" style="width: 100%; padding: 8px 10px; font-size: 0.84rem;">
                </div>
                <div>
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Live Tracking URL (Auto-generated or Custom)</label>
                    <div style="display: flex; gap: 6px;">
                        <input type="text" id="adminTrackUrlInput" class="admin-input" value="${(t.trackingUrl || '').replace(/"/g, '&quot;')}" placeholder="https://..." style="flex: 1; padding: 8px 10px; font-size: 0.82rem;">
                        ${t.trackingUrl ? `<a href="${t.trackingUrl}" target="_blank" class="btn-admin-outline btn-sm" style="padding: 7px 10px; text-decoration: none; display: inline-flex; align-items: center;" title="Test Tracking Link"><i class="fa-solid fa-up-right-from-square"></i></a>` : ''}
                    </div>
                </div>
            </div>

            <div style="margin-bottom: 12px;">
                <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Customer Tracking Update Note (Included in Email &amp; WhatsApp)</label>
                <input type="text" id="adminTrackNoteInput" class="admin-input" value="${(t.trackingNote || '').replace(/"/g, '&quot;')}" placeholder="e.g. Your Sorèva luxury jewellery parcel has been dispatched via Blue Dart and is in transit." style="width: 100%; padding: 8px 10px; font-size: 0.84rem;">
            </div>

            <!-- ACTION BUTTONS: SAVE / EMAIL / WHATSAPP / BOTH -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 8px; border-top: 1px dashed rgba(197,160,89,0.28);">
                <button type="button" class="btn-admin-outline btn-sm" onclick="saveOrderTrackingUpdate(false, false, this)" style="padding: 8px 14px; color: #fff; border-color: rgba(255,255,255,0.3);">
                    <i class="fa-solid fa-floppy-disk"></i> Save Tracking Update Only
                </button>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" class="btn-admin-outline btn-sm" onclick="saveOrderTrackingUpdate(true, false, this)" style="padding: 8px 14px; color: var(--gold-light); border-color: rgba(197,160,89,0.6); font-weight: 600;">
                        <i class="fa-solid fa-envelope"></i> Save &amp; Send Email
                    </button>
                    <button type="button" class="btn-admin-outline btn-sm" onclick="saveOrderTrackingUpdate(false, true, this)" style="padding: 8px 14px; color: #4ade80; border-color: rgba(37,211,102,0.55); font-weight: 600;">
                        <i class="fa-brands fa-whatsapp"></i> Save &amp; Send WhatsApp
                    </button>
                    <button type="button" class="btn-admin-primary btn-sm" onclick="saveOrderTrackingUpdate(true, true, this)" style="padding: 8px 16px; font-weight: 700;">
                        <i class="fa-solid fa-paper-plane"></i> Save &amp; Notify Customer (Email + WhatsApp)
                    </button>
                </div>
            </div>

            ${historyArr.length > 0 ? `
                <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.08);">
                    <div style="font-size: 0.73rem; text-transform: uppercase; letter-spacing: 0.8px; color: var(--gold); font-weight: 700; margin-bottom: 8px;">
                        <i class="fa-solid fa-clock-rotate-left"></i> Order Tracking Timeline Log (${historyArr.length})
                    </div>
                    <div style="max-height: 145px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px;">
                        ${historyArr.map(h => `
                            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 0.78rem; padding: 6px 10px; border-radius: 6px; background: rgba(0,0,0,0.28); border-left: 3px solid var(--gold);">
                                <div>
                                    <strong style="color: var(--gold-light);">${h.stage || 'Update'}</strong>
                                    ${h.location ? `<span style="color: #93c5fd;"> • ${h.location}</span>` : ''}
                                    ${h.note ? `<div style="color: var(--admin-text-muted); font-size: 0.75rem; margin-top: 1px;">${h.note}</div>` : ''}
                                </div>
                                <span style="font-size: 0.72rem; color: var(--admin-muted); white-space: nowrap;">${h.timestamp || ''}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
        </div>
    `;
}

window.autoFillAdminTrackingUrl = function() {
    const courier = (document.getElementById('adminTrackCourierSelect')?.value || '').trim().toLowerCase();
    const awb = (document.getElementById('adminTrackAwbInput')?.value || '').trim();
    const urlInput = document.getElementById('adminTrackUrlInput');
    if (!urlInput || !awb) return;

    const enc = encodeURIComponent(awb);
    let url = '';
    if (courier.includes('blue dart') || courier.includes('bluedart')) {
        url = `https://www.bluedart.com/web/guest/trackdartresultthirdparty?trackFor=0&trackNo=${enc}`;
    } else if (courier.includes('delhivery')) {
        url = `https://www.delhivery.com/track/package/${enc}`;
    } else if (courier.includes('dtdc')) {
        url = `https://www.dtdc.in/trace.asp?strCnno=${enc}`;
    } else if (courier.includes('xpressbees')) {
        url = `https://www.xpressbees.com/shipment/tracking?awbNo=${enc}`;
    } else if (courier.includes('ecom')) {
        url = `https://ecomexpress.in/tracking/?awb_field=${enc}`;
    } else if (courier.includes('shadowfax')) {
        url = `https://tracker.shadowfax.in/#/track/${enc}`;
    } else if (courier.includes('shiprocket')) {
        url = `https://shiprocket.co/tracking/${enc}`;
    } else if (courier.includes('india post')) {
        url = `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx`;
    }
    if (url) {
        urlInput.value = url;
    }
};

window.saveOrderTrackingUpdate = async function(sendEmail = false, sendWhatsapp = false, btnEl = null) {
    if (!currentModalOrder) return;

    const trackingStage = (document.getElementById('adminTrackStageSelect')?.value || 'Order Confirmed').trim();
    const courierPartner = (document.getElementById('adminTrackCourierSelect')?.value || '').trim();
    const awbNumber = (document.getElementById('adminTrackAwbInput')?.value || '').trim();
    const currentLocation = (document.getElementById('adminTrackLocationInput')?.value || '').trim();
    const estimatedDelivery = (document.getElementById('adminTrackEtaInput')?.value || '').trim();
    const trackingUrl = (document.getElementById('adminTrackUrlInput')?.value || '').trim();
    const trackingNote = (document.getElementById('adminTrackNoteInput')?.value || '').trim();

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
    }

    try {
        const resp = await fetch('/api/orders/tracking/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                trackingStage,
                courierPartner,
                awbNumber,
                currentLocation,
                estimatedDelivery,
                trackingUrl,
                trackingNote,
                syncOrderStatus: true,
                sendEmail,
                sendWhatsapp
            })
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            currentModalOrder.orderTracking = data.orderTracking;
            if (data.orderStatus) {
                currentModalOrder.status = data.orderStatus;
                const sel = document.getElementById('inspectStatusSelect');
                if (sel) sel.value = data.orderStatus;
                const badge = document.getElementById('inspectOrderStatusBadge');
                if (badge) {
                    badge.className = `order-status-badge ${data.orderStatus.toLowerCase()}`;
                    badge.textContent = data.orderStatus;
                }
            }
            renderModalOrderTrackingDesk(currentModalOrder);
            renderOrders();

            if (sendWhatsapp && data.whatsappUrl) {
                window.open(data.whatsappUrl, '_blank', 'noopener');
            }
            if (typeof showToast === 'function') {
                showToast(data.message || 'Order tracking updated!', 'success');
            }
        } else {
            throw new Error(data.error || 'Failed to update order tracking');
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast('Tracking Error: ' + err.message, 'error');
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = origHtml;
        }
    }
};

window.sendOrderTrackingQuick = async function(channel = 'email', btnEl = null) {
    if (!currentModalOrder) return;
    const isEmail = channel === 'email';
    const isWa = channel === 'whatsapp';
    await window.saveOrderTrackingUpdate(isEmail, isWa, btnEl);
};

function renderAdminReturnClaimsDesk() {
    const container = document.getElementById('adminReturnClaimsSection');
    if (!container || !Array.isArray(ordersData)) return;

    const claimedOrders = ordersData.filter(o => o && o.returnClaim);
    const openCount = claimedOrders.filter(o => !['Refund Processed', 'Rejected'].includes(o.returnClaim.status)).length;
    const awaitingProductCount = claimedOrders.filter(o => o.returnClaim.status === 'Return Approved' && !o.returnClaim.productReceived).length;
    const readyForRefundCount = claimedOrders.filter(o => (o.returnClaim.status === 'Product Received' || o.returnClaim.productReceived) && o.returnClaim.refundStatus !== 'Processed').length;
    const totalRefundedINR = claimedOrders
        .filter(o => o.returnClaim.refundStatus === 'Processed')
        .reduce((acc, o) => acc + Number(o.returnClaim.refundAmount || o.totalAmount || 0), 0);

    container.innerHTML = `
        <div style="background: linear-gradient(145deg, rgba(30,23,21,0.95), rgba(18,14,13,0.95)); border: 1px solid rgba(197,160,89,0.38); border-radius: 14px; padding: 18px 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px;">
                <div>
                    <div style="font-size: 0.74rem; text-transform: uppercase; letter-spacing: 1px; color: var(--gold); font-weight: 700;">
                        <i class="fa-solid fa-rotate-left"></i> Sorèva Care • Damaged Product Return Claims &amp; Finance Refund Desk
                    </div>
                    <h4 style="margin: 4px 0 0; font-size: 1.08rem; color: #fff;">Customer Return Requests, Unboxing Media Verification &amp; Finance Refunds</h4>
                </div>
                <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                    <div style="padding: 8px 14px; border-radius: 8px; background: rgba(248,113,113,0.12); border: 1px solid rgba(248,113,113,0.35); font-size: 0.8rem; color: #fca5a5;">
                        Open Claims: <strong>${openCount}</strong>
                    </div>
                    <div style="padding: 8px 14px; border-radius: 8px; background: rgba(251,191,36,0.12); border: 1px solid rgba(251,191,36,0.35); font-size: 0.8rem; color: #fde68a;">
                        Awaiting Parcel Receipt: <strong>${awaitingProductCount}</strong>
                    </div>
                    <div style="padding: 8px 14px; border-radius: 8px; background: rgba(59,130,246,0.14); border: 1px solid rgba(59,130,246,0.4); font-size: 0.8rem; color: #93c5fd;">
                        Ready for Finance Refund: <strong>${readyForRefundCount}</strong>
                    </div>
                    <div style="padding: 8px 14px; border-radius: 8px; background: rgba(74,222,128,0.14); border: 1px solid rgba(74,222,128,0.4); font-size: 0.8rem; color: #86efac;">
                        Total Refunds Processed: <strong>₹${totalRefundedINR.toLocaleString('en-IN')}</strong>
                    </div>
                </div>
            </div>

            ${claimedOrders.length === 0 ? `
                <div style="padding: 12px 16px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px dashed rgba(255,255,255,0.1); color: var(--admin-muted); font-size: 0.84rem;">
                    <i class="fa-solid fa-circle-check" style="color: #4ade80;"></i> No customer return claims currently open. When a customer raises a damaged product return request with photos/unboxing video from their Order Details, it will appear here and inside the order's <strong>Inspect</strong> dossier for approval, parcel receipt confirmation, and finance refund settlement.
                </div>
            ` : `
                <div style="overflow-x: auto;">
                    <table class="admin-table" style="margin: 0;">
                        <thead>
                            <tr>
                                <th>Claim # &amp; Order</th>
                                <th>Customer</th>
                                <th>Reason &amp; Resolution</th>
                                <th>Photos &amp; Unboxing Video</th>
                                <th>Claim &amp; Parcel Status</th>
                                <th>Finance Refund</th>
                                <th style="text-align: right;">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${claimedOrders.map(o => {
                                const c = o.returnClaim;
                                const imgCount = (c.images || []).length;
                                const vidCount = (c.videos || []).length;
                                const isRefunded = c.refundStatus === 'Processed' || c.status === 'Refund Processed';
                                return `
                                    <tr>
                                        <td>
                                            <strong style="color: var(--gold-light); font-family: monospace;">${c.claimId || 'CLM'}</strong>
                                            <div style="font-size: 0.78rem; color: #fff;">Order: ${o.orderNumber}</div>
                                            <div style="font-size: 0.72rem; color: var(--admin-muted);">${c.createdAt || ''}</div>
                                        </td>
                                        <td>
                                            <strong style="color: #fff;">${o.customerName}</strong>
                                            <div style="font-size: 0.76rem; color: var(--admin-muted);">${o.customerEmail || ''}</div>
                                            ${c.customerUpiOrBank ? `<div style="font-size: 0.74rem; color: #93c5fd;">UPI/Bank: ${c.customerUpiOrBank}</div>` : ''}
                                        </td>
                                        <td>
                                            <div style="font-weight: 600; color: #fca5a5; font-size: 0.84rem;">${c.reason || 'Damaged Product'}</div>
                                            <div style="font-size: 0.76rem; color: var(--admin-muted);">${c.resolutionPreference || 'Full Finance Refund'}</div>
                                        </td>
                                        <td>
                                            <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                                                ${(c.images || []).slice(0, 3).map(u => `<a href="${u}" target="_blank"><img src="${u}" style="width: 34px; height: 34px; object-fit: cover; border-radius: 4px; border: 1px solid var(--gold);"></a>`).join('')}
                                                ${vidCount > 0 ? `<a href="${c.videos[0]}" target="_blank" style="font-size: 0.74rem; padding: 3px 8px; border-radius: 4px; background: rgba(197,160,89,0.2); color: var(--gold-light); text-decoration: none;"><i class="fa-solid fa-film"></i> ${vidCount} Video</a>` : `<span style="font-size:0.74rem;color:var(--admin-muted);">${imgCount} Photo(s)</span>`}
                                            </div>
                                        </td>
                                        <td>
                                            <span style="display: inline-block; padding: 3px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; background: ${isRefunded ? 'rgba(74,222,128,0.18)' : 'rgba(197,160,89,0.2)'}; color: ${isRefunded ? '#4ade80' : '#dfbd7c'};">
                                                ${c.status || 'Claim Submitted'}
                                            </span>
                                            <div style="font-size: 0.73rem; margin-top: 4px; color: ${c.productReceived ? '#4ade80' : '#fde68a'};">
                                                ${c.productReceived ? `<i class="fa-solid fa-box-Check"></i> Parcel Received (${c.productReceivedAt || 'Verified'})` : '<i class="fa-regular fa-clock"></i> Awaiting Returned Parcel'}
                                            </div>
                                        </td>
                                        <td>
                                            <strong style="color: ${isRefunded ? '#4ade80' : 'var(--gold)'};">₹${Number(c.refundAmount || o.totalAmount || 0).toLocaleString('en-IN')}</strong>
                                            <div style="font-size: 0.73rem; color: ${isRefunded ? '#86efac' : 'var(--admin-muted)'};">
                                                ${isRefunded ? `Settled (${c.refundReference || 'Ref'})` : 'Pending Settlement'}
                                            </div>
                                        </td>
                                        <td style="text-align: right;">
                                            <button class="btn-admin-primary btn-sm" onclick="openOrderModal('${o.id}')">
                                                <i class="fa-solid fa-money-bill-transfer"></i> Review &amp; Refund
                                            </button>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;
}

function renderModalReturnClaimDesk(o) {
    const container = document.getElementById('inspectReturnClaimContainer');
    if (!container) return;

    const payId = String(o.paymentId || '').trim();
    const isRzpPaid = payId.startsWith('pay_');
    const orderTotal = Number(o.totalAmount || 0);
    const alreadyRefunded = Number(o.refundAmount || 0);
    const remaining = Math.max(0, Number((orderTotal - alreadyRefunded).toFixed(2)));
    const refundIds = String(o.refundId || o.refundReference || '').trim();
    const refundedAt = String(o.refundedAt || '').trim();
    const isFullyRefunded = (remaining <= 0.01 && alreadyRefunded > 0) || o.refundStatus === 'Refunded' || o.status === 'Refunded';
    const isPartiallyRefunded = alreadyRefunded > 0 && remaining > 0.01;

    const rzpRefundPanelHtml = `
        <div style="background: rgba(229, 174, 184, 0.08); border: 1px solid rgba(229, 174, 184, 0.42); border-radius: 12px; padding: 16px 18px; margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08); margin-bottom: 12px;">
                <div>
                    <div style="font-size: 0.72rem; text-transform: uppercase; letter-spacing: 1px; color: #f4cdd5; font-weight: 700;">
                        <i class="fa-solid fa-rotate-left"></i> Razorpay Direct Refund API
                    </div>
                    <div style="font-size: 0.82rem; color: var(--admin-muted); margin-top: 2px;">
                        Refunds return automatically to the customer&rsquo;s original UPI, Card, or NetBanking source.
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    ${isFullyRefunded ? `<span style="padding: 4px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; background: rgba(74,222,128,0.18); color: #4ade80; border: 1px solid rgba(74,222,128,0.4);"><i class="fa-solid fa-check-double"></i> Fully Refunded</span>` : ''}
                    ${isPartiallyRefunded ? `<span style="padding: 4px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; background: rgba(251,191,36,0.18); color: #fbbf24; border: 1px solid rgba(251,191,36,0.4);">Partially Refunded</span>` : ''}
                    ${isRzpPaid ? `<button type="button" class="btn-admin-outline btn-sm" id="btnCheckRzpRefunds" onclick="checkAdminRazorpayRefundStatus('${payId}')" style="font-size: 0.75rem; padding: 5px 10px; color: #f4cdd5; border-color: rgba(229,174,184,0.45);"><i class="fa-solid fa-arrows-rotate"></i> Check Live Status</button>` : ''}
                </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 12px; font-size: 0.82rem;">
                <div>
                    <span style="color: var(--admin-muted); display: block; font-size: 0.72rem; text-transform: uppercase;">Razorpay Payment ID</span>
                    <strong style="font-family: monospace; color: ${isRzpPaid ? '#81c784' : '#fca5a5'};">${payId || 'None'}</strong>
                </div>
                <div>
                    <span style="color: var(--admin-muted); display: block; font-size: 0.72rem; text-transform: uppercase;">Order Paid</span>
                    <strong style="color: #fff;">₹${orderTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
                <div>
                    <span style="color: var(--admin-muted); display: block; font-size: 0.72rem; text-transform: uppercase;">Already Refunded</span>
                    <strong style="color: ${alreadyRefunded > 0 ? '#4ade80' : '#fff'};">₹${alreadyRefunded.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
                <div>
                    <span style="color: var(--admin-muted); display: block; font-size: 0.72rem; text-transform: uppercase;">Remaining Refundable</span>
                    <strong style="color: #f4cdd5;">₹${remaining.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
            </div>

            ${refundIds ? `
                <div style="background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.35); border-radius: 8px; padding: 9px 12px; margin-bottom: 12px; font-size: 0.8rem; color: #86efac;">
                    <strong><i class="fa-solid fa-receipt"></i> Razorpay Refund ID(s):</strong> <code style="color: #fff; font-weight: 700;">${refundIds}</code>
                    ${refundedAt ? ` &bull; <span style="color: var(--admin-muted);">Processed: ${refundedAt}</span>` : ''}
                </div>
            ` : ''}

            <div id="adminRzpLiveRefundStatusBox" style="display: none; margin-bottom: 12px; font-size: 0.8rem; padding: 9px 12px; border-radius: 8px; background: rgba(0,0,0,0.28); border: 1px solid rgba(229,174,184,0.3);"></div>

            ${!isRzpPaid ? `
                <div style="font-size: 0.8rem; color: var(--admin-muted); padding: 8px 10px; background: rgba(0,0,0,0.22); border-radius: 8px;">
                    <i class="fa-solid fa-circle-info" style="color: #f4cdd5;"></i> Direct Razorpay API refunds are available for Razorpay-paid orders (with a <code>pay_...</code> Transaction ID).
                </div>
            ` : (isFullyRefunded ? `
                <div style="font-size: 0.8rem; color: #86efac; padding: 8px 10px; background: rgba(16,185,129,0.08); border-radius: 8px;">
                    <i class="fa-solid fa-circle-check"></i> Full order amount has been refunded via Razorpay.
                </div>
            ` : `
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 10px;">
                    <div>
                        <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Refund Amount (INR) — Full or Partial</label>
                        <input type="number" id="adminDirectRzpRefundAmt" class="admin-input" value="${remaining}" min="1" max="${remaining}" step="0.01" style="padding: 8px 10px; font-size: 0.88rem; font-weight: 700; color: #f4cdd5;">
                    </div>
                    <div>
                        <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Refund Speed</label>
                        <select id="adminDirectRzpRefundSpeed" class="admin-select" style="padding: 8px 10px; font-size: 0.84rem;">
                            <option value="normal" selected>Normal (5–7 business days · Standard)</option>
                            <option value="optimum">Optimum (Instant where enabled)</option>
                        </select>
                    </div>
                </div>
                <div style="margin-bottom: 12px;">
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 4px;">Refund Reason / Customer Note</label>
                    <input type="text" id="adminDirectRzpRefundReason" class="admin-input" value="${(o.refundNotes || '').replace(/"/g, '&quot;')}" placeholder="e.g. Approved return / defective piece / order cancelled by customer" style="padding: 8px 10px; font-size: 0.84rem;">
                </div>
                <div style="display: flex; justify-content: flex-end;">
                    <button type="button" id="btnTriggerRzpRefund" class="btn-admin-primary" onclick="triggerAdminRazorpayRefund(this)" style="background: linear-gradient(135deg, #e5aeb8, #c97f8f); color: #111111; font-weight: 700; padding: 9px 18px; display: inline-flex; align-items: center; gap: 7px;">
                        <i class="fa-solid fa-money-bill-transfer"></i> Issue Razorpay Refund
                    </button>
                </div>
            `)}
        </div>
    `;

    const c = o.returnClaim;
    if (!c) {
        container.innerHTML = rzpRefundPanelHtml;
        return;
    }

    const isApproved = ['Return Approved', 'Product Received', 'Refund Processed'].includes(c.status);
    const isReceived = Boolean(c.productReceived) || ['Product Received', 'Refund Processed'].includes(c.status);
    const isRefunded = c.refundStatus === 'Processed' || c.status === 'Refund Processed';
    const defaultRefundAmt = Number(c.refundAmount || o.totalAmount || 0);

    const imgsHtml = (c.images || []).map(u => `
        <a href="${u}" target="_blank" style="display: inline-block;">
            <img src="${u}" alt="Damage Photo" style="width: 76px; height: 76px; object-fit: cover; border-radius: 8px; border: 1px solid var(--gold);">
        </a>
    `).join('');

    const vidsHtml = (c.videos || []).map((v, i) => `
        <div style="display: flex; flex-direction: column; gap: 4px;">
            <video src="${v}" controls style="width: 210px; max-height: 120px; border-radius: 8px; border: 1px solid var(--gold); background: #000;"></video>
            <a href="${v}" target="_blank" style="font-size: 0.74rem; color: var(--gold-light); text-decoration: underline;"><i class="fa-solid fa-up-right-from-square"></i> Open Unboxing Video #${i + 1}</a>
        </div>
    `).join('');

    container.innerHTML = rzpRefundPanelHtml + `
        <div style="background: linear-gradient(145deg, rgba(248,113,113,0.08), rgba(18,14,13,0.92)); border: 1px solid rgba(248,113,113,0.45); border-radius: 12px; padding: 18px 20px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 14px;">
                <div>
                    <div style="font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.8px; color: #fca5a5; font-weight: 700;">
                        <i class="fa-solid fa-rotate-left"></i> Customer Return Claim &amp; Finance Refund Dossier
                    </div>
                    <div style="font-size: 1.05rem; font-weight: 700; color: #fff; margin-top: 3px;">
                        ${c.claimId || 'CLM'} &bull; <span style="color: var(--gold-light);">${c.reason || 'Damaged Product'}</span>
                    </div>
                    <div style="font-size: 0.78rem; color: var(--admin-muted); margin-top: 2px;">
                        Submitted: ${c.createdAt || 'Recent'} &bull; Preferred Resolution: <strong>${c.resolutionPreference || 'Full Finance Refund'}</strong>
                        ${c.customerUpiOrBank ? ` &bull; Client UPI/Bank: <strong style="color:#93c5fd;">${c.customerUpiOrBank}</strong>` : ''}
                    </div>
                </div>
                <span style="padding: 5px 12px; border-radius: 20px; font-size: 0.78rem; font-weight: 700; background: ${isRefunded ? 'rgba(74,222,128,0.2)' : 'rgba(248,113,113,0.2)'}; color: ${isRefunded ? '#4ade80' : '#fca5a5'}; border: 1px solid ${isRefunded ? 'rgba(74,222,128,0.45)' : 'rgba(248,113,113,0.45)'};">
                    ${c.status || 'Claim Submitted'}
                </span>
            </div>

            ${c.description ? `
                <div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; font-size: 0.85rem; color: #f5f2eb;">
                    <strong style="color: var(--gold-light);">Customer Damage Report:</strong> "${c.description}"
                </div>
            ` : ''}

            <div style="margin-bottom: 16px;">
                <div style="font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.6px; color: var(--gold); font-weight: 700; margin-bottom: 8px;">
                    <i class="fa-solid fa-photo-film"></i> Uploaded Damage Photographs &amp; Unboxing Video Proof
                </div>
                <div style="display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-start;">
                    ${imgsHtml || '<span style="font-size:0.8rem;color:var(--admin-muted);">No photos attached</span>'}
                    ${vidsHtml}
                </div>
            </div>

            <!-- STEP 1 & STEP 2: APPROVAL & PRODUCT RECEIPT VERIFICATION -->
            <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; padding-bottom: 14px; border-bottom: 1px dashed rgba(197,160,89,0.3);">
                <button type="button" class="btn-admin-outline btn-sm" onclick="updateAdminReturnClaimStatus('Return Approved', false)" style="border-color: ${isApproved ? '#4ade80' : 'var(--gold)'}; color: ${isApproved ? '#4ade80' : 'var(--gold-light)'};">
                    <i class="fa-solid ${isApproved ? 'fa-circle-check' : 'fa-thumbs-up'}"></i> 1. ${isApproved ? 'Return Claim Approved' : 'Approve Return Claim'}
                </button>
                <button type="button" class="btn-admin-outline btn-sm" onclick="updateAdminReturnClaimStatus('Product Received', true)" style="border-color: ${isReceived ? '#4ade80' : '#60a5fa'}; color: ${isReceived ? '#4ade80' : '#93c5fd'};">
                    <i class="fa-solid ${isReceived ? 'fa-box-open' : 'fa-truck-ramp-box'}"></i> 2. ${isReceived ? `Returned Product Received (${c.productReceivedAt || 'Verified'})` : 'Mark Returned Product Received at Atelier'}
                </button>
                <button type="button" class="btn-admin-outline btn-sm" onclick="updateAdminReturnClaimStatus('Rejected', false)" style="border-color: rgba(248,113,113,0.4); color: #f87171;">
                    <i class="fa-solid fa-ban"></i> Reject Claim
                </button>
            </div>

            <!-- STEP 3: FINANCE REFUND SETTLEMENT PANEL -->
            <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.38); border-radius: 10px; padding: 14px 16px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
                    <div style="font-size: 0.84rem; font-weight: 700; color: #6ee7b7;">
                        <i class="fa-solid fa-money-bill-transfer"></i> Step 3: Finance Refund Settlement (Once Return Approved &amp; Product Received)
                    </div>
                    ${isRefunded ? `<span style="font-size: 0.76rem; background: rgba(74,222,128,0.2); color: #4ade80; padding: 3px 10px; border-radius: 12px; font-weight: 700;"><i class="fa-solid fa-check-double"></i> Refund Settled (${c.refundProcessedAt || ''})</span>` : ''}
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 10px;">
                    <div>
                        <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 3px;">Refund Amount (INR)</label>
                        <input type="number" id="adminRefundAmountInput" class="admin-input" value="${defaultRefundAmt}" step="0.01" style="padding: 7px 10px; font-size: 0.86rem; font-weight: 700; color: #4ade80;">
                    </div>
                    <div>
                        <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 3px;">Refund Method</label>
                        <select id="adminRefundMethodSelect" class="admin-select" style="padding: 7px 10px; font-size: 0.84rem;">
                            <option value="Original Payment Source (Razorpay)" ${String(c.refundMethod || '').includes('Razorpay') ? 'selected' : ''}>Original Payment Source (Razorpay Instant Refund)</option>
                            <option value="UPI / IMPS Bank Transfer" ${String(c.refundMethod || '').includes('UPI') ? 'selected' : ''}>UPI / IMPS / NEFT Bank Transfer</option>
                            <option value="Store Credit / Replacement" ${String(c.refundMethod || '').includes('Credit') ? 'selected' : ''}>Store Credit / Replacement Dispatched</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 3px;">Refund Ref / UTR / Razorpay ID</label>
                        <input type="text" id="adminRefundRefInput" class="admin-input" value="${c.refundReference || ''}" placeholder="Auto-generated via Razorpay or enter UTR" style="padding: 7px 10px; font-size: 0.84rem; font-family: monospace;">
                    </div>
                </div>

                <div style="margin-bottom: 12px;">
                    <label style="font-size: 0.74rem; color: var(--admin-muted); display: block; margin-bottom: 3px;">Concierge / Finance Note to Customer</label>
                    <input type="text" id="adminRefundNotesInput" class="admin-input" value="${c.adminNotes || ''}" placeholder="e.g. Returned piece inspected at atelier; full refund credited to your original payment method." style="padding: 7px 10px; font-size: 0.84rem;">
                </div>

                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div style="font-size: 0.76rem; color: ${isReceived ? '#86efac' : '#fde68a'};">
                        ${isReceived ? '<i class="fa-solid fa-circle-check"></i> Returned product verified at atelier — ready for finance refund.' : '<i class="fa-solid fa-circle-info"></i> Clicking "Process Finance Refund" will also mark the returned product as received and email the customer.'}
                    </div>
                    <button type="button" class="btn-admin-primary" onclick="processAdminReturnFinanceRefund(this)" style="background: linear-gradient(135deg, #10b981, #059669); color: #fff; font-weight: 700; padding: 9px 18px; display: inline-flex; align-items: center; gap: 6px;">
                        <i class="fa-solid fa-money-bill-transfer"></i> ${isRefunded ? 'Update Finance Refund & Re-Notify' : 'Process Finance Refund to Customer'}
                    </button>
                </div>
            </div>
        </div>
    `;
}

window.triggerAdminRazorpayRefund = async function(btnEl) {
    if (!currentModalOrder) return;
    const amtInput = document.getElementById('adminDirectRzpRefundAmt');
    const speedSel = document.getElementById('adminDirectRzpRefundSpeed');
    const reasonInput = document.getElementById('adminDirectRzpRefundReason');

    const refundAmount = parseFloat(amtInput?.value || '0');
    const speed = speedSel?.value || 'normal';
    const reason = (reasonInput?.value || 'Sorèva Admin Approved Refund').trim();

    if (!refundAmount || refundAmount <= 0) {
        if (typeof showToast === 'function') showToast('Please enter a valid refund amount greater than ₹0.');
        return;
    }

    const orderNum = currentModalOrder.orderNumber || currentModalOrder.id;
    const ok = window.confirm(
        `Confirm Live Razorpay Refund:\n\n` +
        `• Order: ${orderNum}\n` +
        `• Payment ID: ${currentModalOrder.paymentId}\n` +
        `• Refund Amount: ₹${refundAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n` +
        `• Speed: ${speed}\n\n` +
        `This immediately calls the Razorpay Refunds API to credit the customer's original payment method. Proceed?`
    );
    if (!ok) return;

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing via Razorpay...';
    }

    try {
        const resp = await fetch('/api/admin/orders/razorpay-refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                orderId: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                refundAmount: refundAmount,
                speed: speed,
                reason: reason,
                employeeName: (typeof currentEmployeeName !== 'undefined' && currentEmployeeName) ? currentEmployeeName : 'Admin'
            })
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
            throw new Error(data.error || 'Razorpay refund failed');
        }
        currentModalOrder.refundId = data.allRefundIds || data.refundId;
        currentModalOrder.refundAmount = data.totalRefunded;
        currentModalOrder.refundStatus = data.refundStatus;
        currentModalOrder.refundedAt = data.refundedAt;
        currentModalOrder.refundNotes = reason;
        currentModalOrder.status = data.orderStatus;

        const statusSel = document.getElementById('inspectStatusSelect');
        if (statusSel) statusSel.value = data.orderStatus;

        renderModalReturnClaimDesk(currentModalOrder);
        if (typeof renderOrders === 'function') renderOrders();
        if (typeof showToast === 'function') showToast(data.message || `Razorpay refund ${data.refundId} initiated!`);
    } catch (err) {
        if (typeof showToast === 'function') showToast('Refund Error: ' + err.message);
        else alert('Refund Error: ' + err.message);
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = origHtml;
        }
    }
};

window.checkAdminRazorpayRefundStatus = async function(paymentId) {
    const box = document.getElementById('adminRzpLiveRefundStatusBox');
    const btn = document.getElementById('btnCheckRzpRefunds');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Checking...';
    }
    try {
        const resp = await fetch(`/api/admin/orders/razorpay-refunds?paymentId=${encodeURIComponent(paymentId)}`);
        const data = await resp.json();
        if (box) {
            box.style.display = 'block';
            if (resp.ok && data.success) {
                const list = data.refunds || [];
                if (!list.length) {
                    box.innerHTML = `<span style="color: var(--admin-muted);"><i class="fa-solid fa-circle-info"></i> Razorpay reports 0 refunds on payment <code>${paymentId}</code> so far.</span>`;
                } else {
                    box.innerHTML = `<strong style="color: #f4cdd5; display: block; margin-bottom: 6px;">Live Razorpay Refund Records (${list.length}):</strong>` + list.map(r => `
                        <div style="display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-top: 1px solid rgba(255,255,255,0.06);">
                            <code style="color: #fff;">${r.id}</code>
                            <span style="color: #4ade80; font-weight: 700;">₹${Number(r.amountINR || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            <span style="text-transform: uppercase; font-size: 0.72rem; color: #f4cdd5;">${r.status || 'pending'} (${r.speedProcessed || 'normal'})</span>
                            <span style="color: var(--admin-muted); font-size: 0.72rem;">${r.createdAt || ''}</span>
                        </div>
                    `).join('');
                }
            } else {
                box.innerHTML = `<span style="color: #fca5a5;"><i class="fa-solid fa-triangle-exclamation"></i> ${data.message || data.error || 'Could not query Razorpay.'}</span>`;
            }
        }
    } catch (err) {
        if (box) {
            box.style.display = 'block';
            box.innerHTML = `<span style="color: #fca5a5;">Error querying Razorpay: ${err.message}</span>`;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> Check Live Status';
        }
    }
};

window.updateAdminReturnClaimStatus = async function(newStatus, productReceived = null) {
    if (!currentModalOrder || !currentModalOrder.returnClaim) return;
    const adminNotes = (document.getElementById('adminRefundNotesInput')?.value || '').trim();
    try {
        const resp = await fetch('/api/admin/returns/update-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                claimId: currentModalOrder.returnClaim.claimId,
                orderId: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                status: newStatus,
                productReceived: productReceived,
                adminNotes: adminNotes
            })
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            currentModalOrder.returnClaim = data.claim;
            renderModalReturnClaimDesk(currentModalOrder);
            renderOrders();
            if (typeof showToast === 'function') {
                showToast(data.message || `Claim updated to ${newStatus}`);
            }
        } else {
            throw new Error(data.error || 'Failed to update claim status');
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast('Error: ' + err.message);
        }
    }
};

window.processAdminReturnFinanceRefund = async function(btnEl) {
    if (!currentModalOrder || !currentModalOrder.returnClaim) return;
    const refundAmount = parseFloat(document.getElementById('adminRefundAmountInput')?.value || currentModalOrder.totalAmount || '0');
    const refundMethod = document.getElementById('adminRefundMethodSelect')?.value || 'Original Payment Source (Razorpay)';
    const refundReference = (document.getElementById('adminRefundRefInput')?.value || '').trim();
    const adminNotes = (document.getElementById('adminRefundNotesInput')?.value || '').trim();

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing Refund...';
    }

    try {
        const resp = await fetch('/api/admin/returns/process-refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                claimId: currentModalOrder.returnClaim.claimId,
                orderId: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                refundAmount,
                refundMethod,
                refundReference,
                adminNotes,
                triggerRazorpayApi: refundMethod.toLowerCase().includes('razorpay')
            })
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            currentModalOrder.returnClaim = data.claim;
            renderModalReturnClaimDesk(currentModalOrder);
            renderOrders();
            if (typeof showToast === 'function') {
                showToast(data.message || 'Finance refund processed!');
            }
        } else {
            throw new Error(data.error || 'Refund processing failed');
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast('Refund Error: ' + err.message);
        }
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = origHtml;
        }
    }
};

function closeOrderModal() {
    const backdrop = document.getElementById('orderModalBackdrop');
    if (backdrop) {
        backdrop.classList.remove('active');
        backdrop.style.display = '';
    }
}

window.toggleInvoiceEditDrawer = function() {
    const drawer = document.getElementById('invoiceEditDrawer');
    if (!drawer) return;
    drawer.style.display = (drawer.style.display === 'none' || !drawer.style.display) ? 'block' : 'none';
};

window.saveAndRegenerateInvoice = async function(sendEmail = false) {
    if (!currentModalOrder) return;
    const btn = document.getElementById(sendEmail ? 'btnSaveEmailInvoice' : 'btnSaveRegenInvoice');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${sendEmail ? 'Saving & Emailing...' : 'Regenerating...'}`;
    }

    const invoiceNumber = (document.getElementById('editInvNumber')?.value || '').trim();
    const invoiceStatus = (document.getElementById('editInvStatus')?.value || 'Issued').trim();
    const customerGstin = (document.getElementById('editInvGstin')?.value || '').trim().toUpperCase();
    const billingAddress = (document.getElementById('editInvBillingAddress')?.value || '').trim();
    const email = (document.getElementById('editInvEmail')?.value || currentModalOrder.customerEmail || '').trim();

    try {
        const resp = await fetch('/api/orders/update-invoice', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                invoiceNumber,
                invoiceStatus,
                customerGstin,
                billingAddress,
                email,
                sendEmail
            })
        });
        const res = await resp.json();
        if (res.success) {
            currentModalOrder.invoiceNumber = res.invoiceNumber || invoiceNumber;
            currentModalOrder.invoiceStatus = res.invoiceStatus || invoiceStatus;
            currentModalOrder.customerGstin = res.customerGstin;
            currentModalOrder.billingAddress = res.billingAddress;
            if (res.invoiceSentAt) currentModalOrder.invoiceSentAt = res.invoiceSentAt;

            const elInvNum = document.getElementById('inspectInvoiceNum');
            if (elInvNum) elInvNum.textContent = currentModalOrder.invoiceNumber;
            const elInvStatusBadge = document.getElementById('inspectInvoiceStatusBadge');
            if (elInvStatusBadge) elInvStatusBadge.textContent = currentModalOrder.invoiceStatus;
            const elInvSentAt = document.getElementById('inspectInvoiceSentAt');
            if (elInvSentAt && currentModalOrder.invoiceSentAt) {
                elInvSentAt.textContent = `✉️ Last Emailed: ${currentModalOrder.invoiceSentAt}`;
            }

            const drawer = document.getElementById('invoiceEditDrawer');
            if (drawer) drawer.style.display = 'none';

            showToast(res.message || `Tax Invoice ${currentModalOrder.invoiceNumber} saved in database!`, 'success');
            fetchOrders();
        } else {
            showToast(`Error updating invoice: ${res.error || 'Unknown error'}`, 'error');
        }
    } catch (err) {
        showToast(`Server error updating invoice: ${err.message}`, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
};

window.sendInvoiceForOrderId = async function(orderId, btnEl = null) {
    const orig = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    }
    try {
        const resp = await fetch('/api/orders/send-invoice', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: orderId })
        });
        const res = await resp.json();
        if (res.success) {
            showToast(`Tax invoice ${res.invoiceNumber || ''} dispatched to ${res.recipient}!`, 'success');
            fetchOrders();
        } else {
            showToast(`Invoice dispatch status: ${res.message || 'Queued in outbox'}`, 'info');
        }
    } catch (err) {
        showToast(`Failed to dispatch invoice: ${err.message}`, 'error');
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = orig;
        }
    }
};

async function saveOrderStatusFromModal() {
    const id = document.getElementById('inspectOrderId').value;
    const newStatus = document.getElementById('inspectStatusSelect').value;

    try {
        const resp = await fetch('/api/orders/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, status: newStatus })
        });
        const res = await resp.json();
        if (res.success) {
            closeOrderModal();
            showToast(`Order status updated to "${newStatus}"!`);
            fetchOrders();
        } else {
            alert("Error: " + (res.error || "Failed to update order status"));
        }
    } catch (err) {
        alert("Server error: " + err.message);
    }
}

window.viewDigitalInvoice = function(orderId) {
    window.open(`/api/orders/invoice?id=${orderId}`, '_blank');
};

window.copyCzmText = function(text, label) {
    if (!text) return;
    const msg = `${label || 'Value'} copied: ${text}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
            if (typeof showToast === 'function') showToast(msg);
        }).catch(() => {
            window.prompt(`Copy ${label || 'Value'}:`, text);
        });
    } else {
        window.prompt(`Copy ${label || 'Value'}:`, text);
    }
};

window.copyCzmOrderDetailsFromModal = function() {
    const o = currentModalOrder;
    if (!o) return;
    let items = Array.isArray(o.manufacturerItems) && o.manufacturerItems.length > 0 ? o.manufacturerItems : [];
    if (!items.length && o.itemsJson) {
        try {
            items = typeof o.itemsJson === 'string' ? JSON.parse(o.itemsJson) : o.itemsJson;
        } catch (e) { items = []; }
    }
    const invNum = o.invoiceNumber || ('INV-' + String(o.orderNumber || '').replace('SRV-', ''));
    const lines = [
        'Sorèva Wholesale Order Request (CZ Makers)',
        `Order Ref: ${o.orderNumber || ''} | Invoice: ${invNum}`,
        '----------------------------------------'
    ];
    let totalQty = 0;
    items.forEach((it, i) => {
        const qty = Number(it.qty || 1);
        totalQty += qty;
        const rawPid = String(it.productId || it.id || '').trim();
        const cid = String(it.czmProductId || it.czmId || (rawPid.startsWith('czm_') ? rawPid.slice(4) : '')).trim();
        const mdl = String(it.czmModelNo || it.modelNo || '').trim();
        const parts = [`${i + 1}. ${it.name || it.productName || 'Item'} (Qty: ${qty})`];
        if (cid) parts.push(`CZM Product ID: ${cid}`);
        if (mdl) parts.push(`CZM Model/Code: ${mdl}`);
        if (it.finish) parts.push(`Finish: ${it.finish}`);
        if (it.stoneColor) parts.push(`Stone: ${it.stoneColor}`);
        if (it.czmUrl || /^\d+$/.test(cid)) parts.push(`Link: ${it.czmUrl || `https://czmakers.com/product/${cid}`}`);
        lines.push(parts.join(' | '));
    });
    lines.push('----------------------------------------');
    lines.push(`Total Pieces: ${totalQty}`);
    const shipParts = [
        o.shippingAddress,
        o.addressLine2,
        [o.city, o.state, o.pincode ? `PIN: ${o.pincode}` : ''].filter(Boolean).join(', '),
        o.country || 'India'
    ].filter(Boolean);
    lines.push('');
    lines.push('Ship To (Delivery Address):');
    if (o.customerName) lines.push(`Recipient: ${o.customerName}`);
    if (o.customerPhone) lines.push(`Phone: ${o.customerPhone}`);
    if (shipParts.length) lines.push(shipParts.join(', '));
    if (o.orderNotes && String(o.orderNotes).trim() && String(o.orderNotes).trim().toLowerCase() !== 'none') {
        lines.push(`Delivery Notes: ${String(o.orderNotes).trim()}`);
    }
    const payload = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(payload).then(() => {
            if (typeof showToast === 'function') showToast('CZ Makers order details copied — ready to paste in WhatsApp or Email!');
        }).catch(() => {
            window.prompt('Copy order details for CZ Makers:', payload);
        });
    } else {
        window.prompt('Copy order details for CZ Makers:', payload);
    }
};

window.sendInvoiceEmailFromModal = async function() {
    if (!currentModalOrder) return;
    const btn = document.getElementById('inspectInvoiceEmailBtn');
    const orig = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Dispatching...';
    }
    const customEmail = (document.getElementById('editInvEmail')?.value || '').trim();
    try {
        const resp = await fetch('/api/orders/send-invoice', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: currentModalOrder.id,
                orderNumber: currentModalOrder.orderNumber,
                email: customEmail || currentModalOrder.customerEmail
            })
        });
        const res = await resp.json();
        if (res.success) {
            if (res.invoiceSentAt) {
                currentModalOrder.invoiceSentAt = res.invoiceSentAt;
                const elInvSentAt = document.getElementById('inspectInvoiceSentAt');
                if (elInvSentAt) elInvSentAt.textContent = `✉️ Last Emailed: ${res.invoiceSentAt}`;
            }
            showToast(`Tax invoice dispatched to ${res.recipient || currentModalOrder.customerEmail}!`, 'success');
            fetchOrders();
        } else {
            showToast(`Invoice dispatch status: ${res.message || 'Queued in outbox'}`, 'info');
        }
    } catch (err) {
        showToast(`Failed to dispatch invoice: ${err.message}`, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = orig;
        }
    }
};

// --- DATABASE HUB CONTROLLER ---
async function fetchDatabaseInfo() {
    try {
        const resp = await fetch('/api/database/info');
        if (resp.ok) {
            databaseInfo = await resp.json();
            renderDatabaseHub(databaseInfo);
        }
    } catch (err) {
        console.warn("Could not fetch database info:", err);
    }
}

function renderDatabaseHub(info) {
    if (!info || !info.counts) return;

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setVal('dbProdCount', `${info.counts.products} Records`);
    setVal('dbInvCount', `${info.counts.inventory} Records (${info.counts.totalUnits} units)`);
    setVal('dbCustCount', `${info.counts.customers} Records`);
    setVal('dbOrdCount', `${info.counts.orders} Records`);
    setVal('dbSizeLabel', info.dbSizeFormatted || '72.0 KB');
}

async function launchSyncAgent() {
    showToast("Connecting to https://czmakers.com to sync catalog & inventory...", "info");
    const syncBtn = document.querySelector('button[onclick="launchSyncAgent()"]');
    const origHtml = syncBtn ? syncBtn.innerHTML : '';
    if (syncBtn) {
        syncBtn.disabled = true;
        syncBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Syncing CZM Catalog...`;
    }

    try {
        const selectedCat = document.getElementById('inventoryCategoryFilter')?.value || document.getElementById('productCategoryFilter')?.value || 'all';
        const res = await fetch('/api/inventory/refresh', { 
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ limit: 40, scanCategories: true, category: selectedCat })
        });
        const data = await res.json();
        if (data.success) {
            if (Array.isArray(data.inventory)) inventoryData = data.inventory;
            handleInventoryFilter(false);
            updateBadgeCounts();
            showToast(data.message || "✓ Catalog and stock successfully synced from czmakers.com!");
            if (typeof loadStoreData === 'function') loadStoreData();
        } else {
            showToast("Failed to sync catalog: " + (data.error || "Unknown error"));
        }
    } catch (e) {
        showToast("Error syncing catalog: " + e.message);
    } finally {
        if (syncBtn) {
            syncBtn.disabled = false;
            syncBtn.innerHTML = origHtml || `<i class="fa-solid fa-rotate"></i> Sync CZM Catalog`;
        }
    }
}


// ==========================================
// RAZORPAY PAYMENT GATEWAY SETTINGS
// ==========================================
async function loadRazorpaySettings(showFeedback = false) {
    try {
        const resp = await fetch('/api/admin/razorpay/config');
        if (!resp.ok) return;
        const cfg = await resp.json();

        // Dedicated panel elements
        const dedChk = document.getElementById('rzpDedicatedEnabled');
        const dedKeyInp = document.getElementById('rzpDedicatedKeyId');
        const dedSecInp = document.getElementById('rzpDedicatedKeySecret');
        const dedMerchInp = document.getElementById('rzpDedicatedMerchantName');
        const dedColorInp = document.getElementById('rzpDedicatedThemeColor');
        const dedColorHex = document.getElementById('rzpDedicatedThemeColorHex');
        const dedBadge = document.getElementById('rzpDedicatedStatusBadge');
        const dedCardMode = document.getElementById('rzpCardModeLabel');
        const testRadio = document.getElementById('rzpRadioTest');
        const liveRadio = document.getElementById('rzpRadioLive');

        // Settings panel legacy elements
        const chk = document.getElementById('rzpEnabledCheckbox');
        const keyInp = document.getElementById('rzpKeyIdInput');
        const secInp = document.getElementById('rzpKeySecretInput');
        const merchInp = document.getElementById('rzpMerchantNameInput');
        const badge = document.getElementById('rzpStatusBadge');

        const isEnabled = !!cfg.enabled;
        const keyId = cfg.keyId || '';
        const merchantName = cfg.merchantName || 'Sorèva Luxury Jewellery';
        const themeColor = cfg.themeColor || '#38302e';
        const isLive = keyId.startsWith('rzp_live');
        const isTest = keyId.startsWith('rzp_test') && !keyId.startsWith('rzp_test_soreva_demo');

        if (dedChk) dedChk.checked = isEnabled;
        if (chk) chk.checked = isEnabled;

        if (dedKeyInp) dedKeyInp.value = keyId;
        if (keyInp) keyInp.value = keyId;

        if (dedSecInp && cfg.hasSecret && !dedSecInp.value) {
            dedSecInp.placeholder = cfg.keySecretMasked || '•••••••••••••••• (Saved)';
        }
        if (secInp && cfg.hasSecret && !secInp.value) {
            secInp.placeholder = cfg.keySecretMasked || '•••••••••••••••• (Saved)';
        }

        if (dedMerchInp) dedMerchInp.value = merchantName;
        if (merchInp) merchInp.value = merchantName;

        if (dedColorInp) dedColorInp.value = themeColor;
        if (dedColorHex) dedColorHex.value = themeColor;

        if (testRadio && liveRadio) {
            if (isLive) {
                liveRadio.checked = true;
                selectRzpMode('live', false);
            } else {
                testRadio.checked = true;
                selectRzpMode('test', false);
            }
        }

        const updateStatusText = (el) => {
            if (!el) return;
            if (!isEnabled) {
                el.innerHTML = '<i class="fa-solid fa-ban"></i> Gateway Disabled';
                el.style.background = 'rgba(255,255,255,0.1)';
                el.style.color = '#aaa';
            } else if (isLive) {
                el.innerHTML = '<i class="fa-solid fa-circle-check"></i> 🟢 Live Production Active';
                el.style.background = 'rgba(46,125,50,0.25)';
                el.style.color = '#81c784';
            } else if (isTest) {
                el.innerHTML = '<i class="fa-solid fa-flask"></i> 🟡 Test Mode Active';
                el.style.background = 'rgba(255,152,0,0.25)';
                el.style.color = '#ffb74d';
            } else {
                el.innerHTML = '<i class="fa-solid fa-vial"></i> ⚪ Sandbox Demo Mode';
                el.style.background = 'rgba(197,160,89,0.25)';
                el.style.color = '#c5a059';
            }
        };

        updateStatusText(dedBadge);
        updateStatusText(badge);

        if (dedCardMode) {
            dedCardMode.textContent = !isEnabled ? 'Disabled' : (isLive ? 'Live Production' : (isTest ? 'Test Mode' : 'Sandbox Demo'));
            dedCardMode.style.color = !isEnabled ? '#aaa' : (isLive ? '#81c784' : '#ffb74d');
        }

        if (showFeedback) showToast("Razorpay gateway status refreshed!");
    } catch (err) {
        console.warn("Could not load Razorpay settings:", err);
    }
}

async function saveRazorpaySettings(showFeedback = true) {
    const dedChk = document.getElementById('rzpDedicatedEnabled');
    const chk = document.getElementById('rzpEnabledCheckbox');
    const enabled = dedChk ? dedChk.checked : (chk ? chk.checked : true);

    const dedKey = document.getElementById('rzpDedicatedKeyId');
    const keyInp = document.getElementById('rzpKeyIdInput');
    const keyId = (dedKey && dedKey.value.trim() !== '') ? dedKey.value.trim() : (keyInp ? keyInp.value.trim() : '');

    const dedSec = document.getElementById('rzpDedicatedKeySecret');
    const secInp = document.getElementById('rzpKeySecretInput');
    const keySecret = (dedSec && dedSec.value.trim() !== '') ? dedSec.value.trim() : (secInp ? secInp.value.trim() : '');

    const dedMerch = document.getElementById('rzpDedicatedMerchantName');
    const merchInp = document.getElementById('rzpMerchantNameInput');
    const merchantName = (dedMerch && dedMerch.value.trim() !== '') ? dedMerch.value.trim() : (merchInp ? merchInp.value.trim() : 'Sorèva Luxury Jewellery');

    const dedColor = document.getElementById('rzpDedicatedThemeColor');
    const themeColor = dedColor ? dedColor.value : '#38302e';

    const payload = {
        enabled: enabled,
        keyId: keyId,
        merchantName: merchantName,
        themeColor: themeColor
    };
    if (keySecret) {
        payload.keySecret = keySecret;
    }

    try {
        const resp = await fetch('/api/admin/razorpay/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const res = await resp.json();
        if (res.success) {
            showToast("Razorpay configuration saved successfully!");
            if (dedSec) dedSec.value = '';
            if (secInp) secInp.value = '';
            loadRazorpaySettings();
        } else {
            showToast("Error saving settings: " + (res.error || "Unknown error"), true);
        }
    } catch (err) {
        showToast("Network error: " + err.message, true);
    }
}

async function testRazorpayConnection() {
    const btn = document.getElementById('btnTestRzp');
    const resultBox = document.getElementById('rzpTestResultBox');
    const origHtml = btn ? btn.innerHTML : '';

    const dedKey = document.getElementById('rzpDedicatedKeyId');
    const dedSec = document.getElementById('rzpDedicatedKeySecret');
    const keyId = dedKey ? dedKey.value.trim() : '';
    const keySecret = dedSec ? dedSec.value.trim() : '';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting to Razorpay...';
    }
    if (resultBox) {
        resultBox.style.display = 'none';
    }

    try {
        const resp = await fetch('/api/admin/razorpay/test-connection', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId, keySecret })
        });
        const res = await resp.json();
        if (resultBox) {
            resultBox.style.display = 'flex';
            if (res.success) {
                resultBox.style.background = 'rgba(46,125,50,0.18)';
                resultBox.style.border = '1px solid #81c784';
                resultBox.style.color = '#81c784';
                resultBox.innerHTML = `<i class="fa-solid fa-circle-check" style="font-size: 1.2rem; flex-shrink: 0;"></i> <div><strong>Connection Successful:</strong> ${res.message}</div>`;
                showToast("Razorpay credentials verified!");
            } else {
                resultBox.style.background = 'rgba(198,40,40,0.18)';
                resultBox.style.border = '1px solid #e57373';
                resultBox.style.color = '#ef9a9a';
                resultBox.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="font-size: 1.2rem; flex-shrink: 0;"></i> <div><strong>Connection Failed:</strong> ${res.message}</div>`;
                showToast("Verification failed: Check Key ID & Secret", true);
            }
        }
    } catch (err) {
        if (resultBox) {
            resultBox.style.display = 'flex';
            resultBox.style.background = 'rgba(198,40,40,0.18)';
            resultBox.style.border = '1px solid #e57373';
            resultBox.style.color = '#ef9a9a';
            resultBox.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <div><strong>Error:</strong> ${err.message}</div>`;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

function selectRzpMode(mode, notify = true) {
    const lblTest = document.getElementById('lblModeTest');
    const lblLive = document.getElementById('lblModeLive');
    const radioTest = document.getElementById('rzpRadioTest');
    const radioLive = document.getElementById('rzpRadioLive');
    const keyInp = document.getElementById('rzpDedicatedKeyId');

    if (mode === 'live') {
        if (lblLive) {
            lblLive.style.background = 'rgba(46,125,50,0.12)';
            lblLive.style.border = '1px solid #81c784';
        }
        if (lblTest) {
            lblTest.style.background = 'rgba(255,255,255,0.02)';
            lblTest.style.border = '1px solid var(--admin-border)';
        }
        if (radioLive) radioLive.checked = true;
        if (notify && keyInp && keyInp.value.startsWith('rzp_test')) {
            showToast("Switched to Live Mode: Please enter your rzp_live_... Key ID & Secret.");
        }
    } else {
        if (lblTest) {
            lblTest.style.background = 'rgba(255,152,0,0.08)';
            lblTest.style.border = '1px solid #ffb74d';
        }
        if (lblLive) {
            lblLive.style.background = 'rgba(255,255,255,0.02)';
            lblLive.style.border = '1px solid var(--admin-border)';
        }
        if (radioTest) radioTest.checked = true;
    }
}

function toggleSecretVisibility(inputId, btn) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    if (inp.type === 'password') {
        inp.type = 'text';
        btn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
    } else {
        inp.type = 'password';
        btn.innerHTML = '<i class="fa-solid fa-eye"></i>';
    }
}

window.loadRazorpaySettings = loadRazorpaySettings;
window.saveRazorpaySettings = saveRazorpaySettings;
window.testRazorpayConnection = testRazorpayConnection;
window.selectRzpMode = selectRzpMode;
window.toggleSecretVisibility = toggleSecretVisibility;


// ==========================================
// NOTIFICATIONS & MESSAGING CONCIERGE CONTROLLERS
// (Email alerts to support@soreva.in & WhatsApp to customers)
// ==========================================

let activeNotificationsConfig = null;

async function loadNotificationSettings(isRefresh = false) {
    try {
        const resp = await fetch('/api/admin/notifications/config');
        if (!resp.ok) throw new Error('Failed to fetch notifications settings');
        const data = await resp.json();
        activeNotificationsConfig = data;

        const email = data.email || {};
        const wa = data.whatsapp || {};

        // Email Form Fields
        const chkEmail = document.getElementById('notifEmailEnabled');
        if (chkEmail) chkEmail.checked = email.enabled !== false;

        const chkCustEmail = document.getElementById('notifCustomerEmailEnabled');
        if (chkCustEmail) chkCustEmail.checked = email.customerEmailEnabled !== false;

        const chkCustAttachInv = document.getElementById('notifCustomerAttachInvoice');
        if (chkCustAttachInv) chkCustAttachInv.checked = email.attachTaxInvoice !== false;

        const chkSupportEmail = document.getElementById('notifSupportEmailEnabled');
        if (chkSupportEmail) chkSupportEmail.checked = email.supportEmailEnabled !== false;

        const chkSupportAttachInv = document.getElementById('notifSupportAttachInvoice');
        if (chkSupportAttachInv) chkSupportAttachInv.checked = email.supportAttachInvoice !== false;

        const elSupportEmail = document.getElementById('notifSupportEmail');
        if (elSupportEmail) elSupportEmail.value = email.supportEmail || 'support@soreva.in';

        const elFromName = document.getElementById('notifFromName');
        if (elFromName) elFromName.value = email.fromName || 'Sorèva Luxury Jewellery';

        const elFromEmail = document.getElementById('notifFromEmail');
        if (elFromEmail) elFromEmail.value = email.fromEmail || 'support@soreva.in';

        const elSmtpHost = document.getElementById('notifSmtpHost');
        if (elSmtpHost) elSmtpHost.value = email.smtpHost || 'smtpout.secureserver.net';

        const elSmtpPort = document.getElementById('notifSmtpPort');
        if (elSmtpPort) elSmtpPort.value = email.smtpPort || 465;

        const elSmtpUser = document.getElementById('notifSmtpUser');
        if (elSmtpUser) elSmtpUser.value = email.smtpUser || 'support@soreva.in';

        const elSmtpPass = document.getElementById('notifSmtpPassword');
        if (elSmtpPass) {
            elSmtpPass.value = '';
            elSmtpPass.placeholder = email.hasPassword ? '•••••••••••• (Password configured — leave blank to keep)' : 'Enter your support@soreva.in password';
        }

        const elCustSubj = document.getElementById('notifCustomerEmailSubject');
        if (elCustSubj) elCustSubj.value = email.customerSubjectTemplate || '✨ Order Confirmed: {order_number} (Tax Invoice {invoice_number}) — Sorèva Luxury Jewellery';

        const elCustHead = document.getElementById('notifCustomerEmailHeading');
        if (elCustHead) elCustHead.value = email.customerHeadingTemplate || 'Thank you for your order, {customer_name}!';

        const elCustBody = document.getElementById('notifCustomerEmailBody');
        if (elCustBody) elCustBody.value = email.customerBodyTemplate || '';

        const elEmailSubj = document.getElementById('notifEmailSubject');
        if (elEmailSubj) elEmailSubj.value = email.subjectTemplate || '💎 [Order Acknowledgement] New Order {order_number} — ₹{total_amount} ({customer_name})';

        const elEmailBody = document.getElementById('notifEmailBody');
        if (elEmailBody) elEmailBody.value = email.bodyTemplate || '';

        // WhatsApp Form Fields
        const chkWa = document.getElementById('notifWaEnabled');
        if (chkWa) chkWa.checked = wa.enabled !== false;

        const elWaProv = document.getElementById('notifWaProvider');
        if (elWaProv) elWaProv.value = wa.provider || 'meta';

        const elWaCountry = document.getElementById('notifWaCountry');
        if (elWaCountry) elWaCountry.value = wa.defaultCountryCode || '91';

        const elWaPhoneId = document.getElementById('notifWaPhoneId');
        if (elWaPhoneId) elWaPhoneId.value = wa.metaPhoneNumberId || wa.businessPhone || '9741118940';

        const elWaToken = document.getElementById('notifWaToken');
        if (elWaToken) {
            elWaToken.value = '';
            elWaToken.placeholder = wa.hasToken ? '•••••••••••• (Token configured — leave blank to keep)' : 'Paste Meta System User Access Token (EAAB...)';
        }

        const elWaWebhook = document.getElementById('notifWaWebhook');
        if (elWaWebhook) elWaWebhook.value = wa.customWebhookUrl || '';

        const elWaMsgType = document.getElementById('notifWaMessageType');
        if (elWaMsgType) elWaMsgType.value = wa.messageType || 'template';

        const elWaTmplName = document.getElementById('notifWaTemplateName');
        if (elWaTmplName) elWaTmplName.value = wa.templateName || 'hello_world';

        const elWaTmpl = document.getElementById('notifWaTemplate');
        if (elWaTmpl) elWaTmpl.value = wa.messageTemplate || '';

        const chkWaAdmin = document.getElementById('notifWaAdminAlertEnabled');
        if (chkWaAdmin) chkWaAdmin.checked = wa.adminAlertEnabled !== false;

        const elWaAdminPhone = document.getElementById('notifWaAdminAlertPhone');
        if (elWaAdminPhone) elWaAdminPhone.value = wa.adminAlertPhone || '919741118940';

        toggleWaProviderFields();

        if (isRefresh && typeof showToast === 'function') {
            showToast('Notification settings & templates reloaded from server.');
        }
    } catch (err) {
        console.error('Error loading notification settings:', err);
        if (typeof showToast === 'function') {
            showToast('Failed to load notification settings', 'error');
        }
    }
}

function toggleWaProviderFields() {
    const provSelect = document.getElementById('notifWaProvider');
    if (!provSelect) return;
    const prov = provSelect.value;

    const metaBox = document.getElementById('metaProviderFields');
    const webhookBox = document.getElementById('webhookProviderFields');

    if (metaBox) metaBox.style.display = (prov === 'meta') ? 'block' : 'none';
    if (webhookBox) webhookBox.style.display = (prov === 'webhook') ? 'block' : 'none';
}

function copyVariableTag(tag) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(tag).then(() => {
            if (typeof showToast === 'function') showToast(`Copied ${tag} to clipboard!`);
        }).catch(() => {
            prompt('Copy variable placeholder:', tag);
        });
    } else {
        prompt('Copy variable placeholder:', tag);
    }
}

function togglePasswordVisibility(inputId, btn) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    if (inp.type === 'password') {
        inp.type = 'text';
        if (btn) btn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
    } else {
        inp.type = 'password';
        if (btn) btn.innerHTML = '<i class="fa-solid fa-eye"></i>';
    }
}

async function saveNotificationSettings() {
    const chkEmail = document.getElementById('notifEmailEnabled');
    const chkCustEmail = document.getElementById('notifCustomerEmailEnabled');
    const chkCustAttachInv = document.getElementById('notifCustomerAttachInvoice');
    const chkSupportEmail = document.getElementById('notifSupportEmailEnabled');
    const chkSupportAttachInv = document.getElementById('notifSupportAttachInvoice');
    const elSupportEmail = document.getElementById('notifSupportEmail');
    const elFromName = document.getElementById('notifFromName');
    const elFromEmail = document.getElementById('notifFromEmail');
    const elSmtpHost = document.getElementById('notifSmtpHost');
    const elSmtpPort = document.getElementById('notifSmtpPort');
    const elSmtpUser = document.getElementById('notifSmtpUser');
    const elSmtpPass = document.getElementById('notifSmtpPassword');
    const elCustSubj = document.getElementById('notifCustomerEmailSubject');
    const elCustHead = document.getElementById('notifCustomerEmailHeading');
    const elCustBody = document.getElementById('notifCustomerEmailBody');
    const elEmailSubj = document.getElementById('notifEmailSubject');
    const elEmailBody = document.getElementById('notifEmailBody');

    const chkWa = document.getElementById('notifWaEnabled');
    const elWaProv = document.getElementById('notifWaProvider');
    const elWaCountry = document.getElementById('notifWaCountry');
    const elWaPhoneId = document.getElementById('notifWaPhoneId');
    const elWaToken = document.getElementById('notifWaToken');
    const elWaWebhook = document.getElementById('notifWaWebhook');
    const elWaMsgType = document.getElementById('notifWaMessageType');
    const elWaTmplName = document.getElementById('notifWaTemplateName');
    const elWaTmpl = document.getElementById('notifWaTemplate');
    const chkWaAdmin = document.getElementById('notifWaAdminAlertEnabled');
    const elWaAdminPhone = document.getElementById('notifWaAdminAlertPhone');

    const payload = {
        email: {
            enabled: chkEmail ? chkEmail.checked : true,
            customerEmailEnabled: chkCustEmail ? chkCustEmail.checked : true,
            attachTaxInvoice: chkCustAttachInv ? chkCustAttachInv.checked : true,
            supportEmailEnabled: chkSupportEmail ? chkSupportEmail.checked : true,
            supportAttachInvoice: chkSupportAttachInv ? chkSupportAttachInv.checked : true,
            supportEmail: elSupportEmail ? (elSupportEmail.value.trim() || 'support@soreva.in') : 'support@soreva.in',
            fromName: elFromName ? (elFromName.value.trim() || 'Sorèva Luxury Jewellery') : 'Sorèva Luxury Jewellery',
            fromEmail: elFromEmail ? (elFromEmail.value.trim() || 'support@soreva.in') : 'support@soreva.in',
            replyToEmail: elSupportEmail ? (elSupportEmail.value.trim() || 'support@soreva.in') : 'support@soreva.in',
            smtpHost: elSmtpHost ? elSmtpHost.value.trim() : 'smtp.gmail.com',
            smtpPort: elSmtpPort ? parseInt(elSmtpPort.value) || 587 : 587,
            smtpUser: elSmtpUser ? elSmtpUser.value.trim() : '',
            customerSubjectTemplate: elCustSubj ? elCustSubj.value.trim() : '',
            customerHeadingTemplate: elCustHead ? elCustHead.value.trim() : '',
            customerBodyTemplate: elCustBody ? elCustBody.value : '',
            subjectTemplate: elEmailSubj ? elEmailSubj.value.trim() : '',
            bodyTemplate: elEmailBody ? elEmailBody.value : ''
        },
        whatsapp: {
            enabled: chkWa ? chkWa.checked : true,
            provider: elWaProv ? elWaProv.value : 'meta',
            defaultCountryCode: elWaCountry ? elWaCountry.value.trim() : '91',
            metaPhoneNumberId: elWaPhoneId ? (elWaPhoneId.value.trim() || '9741118940') : '9741118940',
            businessPhone: elWaPhoneId ? (elWaPhoneId.value.trim() || '9741118940') : '9741118940',
            customWebhookUrl: elWaWebhook ? elWaWebhook.value.trim() : '',
            messageType: elWaMsgType ? elWaMsgType.value : 'template',
            templateName: elWaTmplName ? elWaTmplName.value.trim() || 'hello_world' : 'hello_world',
            messageTemplate: elWaTmpl ? elWaTmpl.value : '',
            adminAlertEnabled: chkWaAdmin ? chkWaAdmin.checked : true,
            adminAlertPhone: elWaAdminPhone ? (elWaAdminPhone.value.trim() || '919741118940') : '919741118940'
        }
    };

    if (elSmtpPass && elSmtpPass.value.trim()) {
        payload.email.smtpPassword = elSmtpPass.value.trim();
    }
    if (elWaToken && elWaToken.value.trim()) {
        payload.whatsapp.metaApiToken = elWaToken.value.trim();
    }

    try {
        const resp = await fetch('/api/admin/notifications/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const res = await resp.json();
        if (res.success) {
            const fb = document.getElementById('notifSaveFeedback');
            if (fb) {
                fb.style.display = 'inline';
                fb.style.color = '#81c784';
                fb.textContent = '✓ Saved successfully!';
                setTimeout(() => { fb.style.display = 'none'; }, 4000);
            }
            if (typeof showToast === 'function') {
                showToast('Notification settings & message templates saved!');
            }
            loadNotificationSettings(false);
        } else {
            throw new Error(res.message || 'Failed to save');
        }
    } catch (err) {
        console.error('Save notification error:', err);
        if (typeof showToast === 'function') {
            showToast('Failed to save settings: ' + err.message, 'error');
        }
    }
}

function collectCurrentEmailFormOverrides() {
    const elSupportEmail = document.getElementById('notifSupportEmail');
    const elFromName = document.getElementById('notifFromName');
    const elFromEmail = document.getElementById('notifFromEmail');
    const elSmtpHost = document.getElementById('notifSmtpHost');
    const elSmtpPort = document.getElementById('notifSmtpPort');
    const elSmtpUser = document.getElementById('notifSmtpUser');
    const elSmtpPass = document.getElementById('notifSmtpPassword');
    const chkCustAttachInv = document.getElementById('notifCustomerAttachInvoice');
    const chkSupportAttachInv = document.getElementById('notifSupportAttachInvoice');
    const elCustSubj = document.getElementById('notifCustomerEmailSubject');
    const elCustHead = document.getElementById('notifCustomerEmailHeading');
    const elCustBody = document.getElementById('notifCustomerEmailBody');
    const elEmailSubj = document.getElementById('notifEmailSubject');
    const elEmailBody = document.getElementById('notifEmailBody');

    const overrides = {
        supportEmail: elSupportEmail ? (elSupportEmail.value.trim() || 'support@soreva.in') : 'support@soreva.in',
        fromName: elFromName ? elFromName.value.trim() : 'Sorèva Luxury Jewellery',
        fromEmail: elFromEmail ? elFromEmail.value.trim() : 'support@soreva.in',
        smtpHost: elSmtpHost ? elSmtpHost.value.trim() : 'smtp.gmail.com',
        smtpPort: elSmtpPort ? parseInt(elSmtpPort.value) || 587 : 587,
        smtpUser: elSmtpUser ? elSmtpUser.value.trim() : '',
        attachTaxInvoice: chkCustAttachInv ? chkCustAttachInv.checked : true,
        supportAttachInvoice: chkSupportAttachInv ? chkSupportAttachInv.checked : true,
        customerSubjectTemplate: elCustSubj ? elCustSubj.value.trim() : '',
        customerHeadingTemplate: elCustHead ? elCustHead.value.trim() : '',
        customerBodyTemplate: elCustBody ? elCustBody.value : '',
        subjectTemplate: elEmailSubj ? elEmailSubj.value.trim() : '',
        bodyTemplate: elEmailBody ? elEmailBody.value : ''
    };
    if (elSmtpPass && elSmtpPass.value.trim()) {
        overrides.smtpPassword = elSmtpPass.value.trim();
    }
    return overrides;
}

async function sendTestCustomerEmail() {
    const btn = document.getElementById('btnTestCustomerEmail');
    const statusBox = document.getElementById('testCustomerEmailStatus');
    const targetInput = document.getElementById('testCustomerEmailTarget');
    const targetEmail = targetInput ? targetInput.value.trim() : 'support@soreva.in';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    if (statusBox) {
        statusBox.style.display = 'block';
        statusBox.style.background = 'rgba(197, 160, 89, 0.15)';
        statusBox.style.color = '#e5c483';
        statusBox.style.border = '1px solid rgba(197, 160, 89, 0.35)';
        statusBox.textContent = `Dispatching Customer Order Confirmation & Tax Invoice to ${targetEmail}...`;
    }

    try {
        const reqBody = Object.assign({ email: targetEmail, targetType: 'customer' }, collectCurrentEmailFormOverrides());
        const resp = await fetch('/api/admin/notifications/test-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        const res = await resp.json();
        if (statusBox) {
            if (res.success) {
                statusBox.style.background = 'rgba(37, 211, 102, 0.15)';
                statusBox.style.color = '#81c784';
                statusBox.style.border = '1px solid rgba(37, 211, 102, 0.3)';
                statusBox.innerHTML = `<strong>✓ Customer Email Dispatched:</strong> ${res.message}`;
            } else {
                statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
                statusBox.style.color = '#fca5a5';
                statusBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                statusBox.innerHTML = `<strong>✗ Dispatch Notice:</strong> ${res.message}`;
            }
        }
        if (typeof showToast === 'function') {
            showToast(res.message);
        }
    } catch (err) {
        if (statusBox) {
            statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
            statusBox.style.color = '#fca5a5';
            statusBox.textContent = 'Network error sending test customer email: ' + err.message;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Test Customer Email';
        }
    }
}

async function sendTestSupportEmail() {
    const btn = document.getElementById('btnTestEmail');
    const statusBox = document.getElementById('testEmailStatus');
    const targetInput = document.getElementById('testEmailTarget');
    const targetEmail = targetInput ? targetInput.value.trim() : 'support@soreva.in';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    if (statusBox) {
        statusBox.style.display = 'block';
        statusBox.style.background = 'rgba(59, 130, 246, 0.15)';
        statusBox.style.color = '#93c5fd';
        statusBox.style.border = '1px solid rgba(59, 130, 246, 0.3)';
        statusBox.textContent = `Dispatching Official Sorèva Support Acknowledgement to ${targetEmail}...`;
    }

    try {
        const reqBody = Object.assign({ email: targetEmail, targetType: 'support' }, collectCurrentEmailFormOverrides());
        const resp = await fetch('/api/admin/notifications/test-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        const res = await resp.json();
        if (statusBox) {
            if (res.success) {
                statusBox.style.background = 'rgba(37, 211, 102, 0.15)';
                statusBox.style.color = '#81c784';
                statusBox.style.border = '1px solid rgba(37, 211, 102, 0.3)';
                statusBox.innerHTML = `<strong>✓ Support Acknowledgement Dispatched:</strong> ${res.message}`;
            } else {
                statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
                statusBox.style.color = '#fca5a5';
                statusBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                statusBox.innerHTML = `<strong>✗ Dispatch Notice:</strong> ${res.message}`;
            }
        }
        if (typeof showToast === 'function') {
            showToast(res.message);
        }
    } catch (err) {
        if (statusBox) {
            statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
            statusBox.style.color = '#fca5a5';
            statusBox.textContent = 'Network error sending test email: ' + err.message;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Test Support Email';
        }
    }
}

async function sendTestCustomerWhatsApp() {
    const btn = document.getElementById('btnTestWa');
    const statusBox = document.getElementById('testWaStatus');
    const targetInput = document.getElementById('testWaTargetPhone');
    const phone = targetInput ? targetInput.value.trim() : '9741118940';

    const elWaProv = document.getElementById('notifWaProvider');
    const elWaCountry = document.getElementById('notifWaCountry');
    const elWaPhoneId = document.getElementById('notifWaPhoneId');
    const elWaToken = document.getElementById('notifWaToken');
    const elWaWebhook = document.getElementById('notifWaWebhook');
    const elWaMsgType = document.getElementById('notifWaMessageType');
    const elWaTmplName = document.getElementById('notifWaTemplateName');
    const elWaTmpl = document.getElementById('notifWaTemplate');
    const chkWaAdmin = document.getElementById('notifWaAdminAlertEnabled');
    const elWaAdminPhone = document.getElementById('notifWaAdminAlertPhone');

    const reqBody = {
        phone: phone,
        provider: elWaProv ? elWaProv.value : 'meta',
        defaultCountryCode: elWaCountry ? elWaCountry.value.trim() : '91',
        metaPhoneNumberId: elWaPhoneId ? (elWaPhoneId.value.trim() || '9741118940') : '9741118940',
        customWebhookUrl: elWaWebhook ? elWaWebhook.value.trim() : '',
        messageType: elWaMsgType ? elWaMsgType.value : 'template',
        templateName: elWaTmplName ? elWaTmplName.value.trim() : 'hello_world',
        messageTemplate: elWaTmpl ? elWaTmpl.value : ''
    };
    if (elWaToken && elWaToken.value.trim()) {
        reqBody.metaApiToken = elWaToken.value.trim();
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Dispatching...';
    }
    if (statusBox) {
        statusBox.style.display = 'block';
        statusBox.style.background = 'rgba(37, 211, 102, 0.12)';
        statusBox.style.color = '#81c784';
        statusBox.style.border = '1px solid rgba(37, 211, 102, 0.3)';
        statusBox.textContent = `Dispatching Customer WhatsApp Confirmation to ${phone}...`;
    }

    try {
        const resp = await fetch('/api/admin/notifications/test-whatsapp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        const res = await resp.json();
        if (statusBox) {
            const directLinkHtml = res.whatsappUrl
                ? `<div style="margin-top: 8px;"><a href="${res.whatsappUrl}" target="_blank" rel="noopener" style="display: inline-flex; align-items: center; gap: 6px; background: #25D366; color: #0b141a; font-weight: 700; padding: 5px 12px; border-radius: 6px; text-decoration: none; font-size: 0.78rem;"><i class="fa-brands fa-whatsapp"></i> Open & Send in WhatsApp</a></div>`
                : '';
            if (res.success) {
                statusBox.style.background = 'rgba(37, 211, 102, 0.15)';
                statusBox.style.color = '#81c784';
                statusBox.style.border = '1px solid rgba(37, 211, 102, 0.3)';
                statusBox.innerHTML = `<strong>✓ WhatsApp Confirmation Ready:</strong> ${res.message}${directLinkHtml}`;
                if (reqBody.provider === 'direct' && res.whatsappUrl) {
                    window.open(res.whatsappUrl, '_blank', 'noopener');
                }
            } else {
                statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
                statusBox.style.color = '#fca5a5';
                statusBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                statusBox.innerHTML = `<strong>✗ Gateway Notice:</strong> ${res.message}${directLinkHtml}`;
            }
        }
        if (typeof showToast === 'function') {
            showToast(res.message);
        }
    } catch (err) {
        if (statusBox) {
            statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
            statusBox.style.color = '#fca5a5';
            statusBox.textContent = 'Error sending test WhatsApp: ' + err.message;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-brands fa-whatsapp"></i> Send Test';
        }
    }
}

async function sendTestAdminWhatsApp() {
    const btn = document.getElementById('btnTestAdminWa');
    const statusBox = document.getElementById('testAdminWaStatus');
    const phoneInput = document.getElementById('notifWaAdminAlertPhone');
    const phone = phoneInput ? (phoneInput.value.trim() || '919741118940') : '919741118940';

    const elWaProv = document.getElementById('notifWaProvider');
    const elWaCountry = document.getElementById('notifWaCountry');
    const elWaPhoneId = document.getElementById('notifWaPhoneId');
    const elWaToken = document.getElementById('notifWaToken');
    const elWaWebhook = document.getElementById('notifWaWebhook');
    const elWaMsgType = document.getElementById('notifWaMessageType');
    const elWaTmplName = document.getElementById('notifWaTemplateName');

    const reqBody = {
        targetType: 'admin',
        phone: phone,
        adminAlertPhone: phone,
        adminAlertEnabled: true,
        provider: elWaProv ? elWaProv.value : 'meta',
        defaultCountryCode: elWaCountry ? elWaCountry.value.trim() : '91',
        metaPhoneNumberId: elWaPhoneId ? (elWaPhoneId.value.trim() || '9741118940') : '9741118940',
        customWebhookUrl: elWaWebhook ? elWaWebhook.value.trim() : '',
        messageType: elWaMsgType ? elWaMsgType.value : 'template',
        templateName: elWaTmplName ? elWaTmplName.value.trim() : 'hello_world'
    };
    if (elWaToken && elWaToken.value.trim()) {
        reqBody.metaApiToken = elWaToken.value.trim();
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    if (statusBox) {
        statusBox.style.display = 'block';
        statusBox.style.background = 'rgba(229, 174, 184, 0.12)';
        statusBox.style.color = '#f4cdd5';
        statusBox.style.border = '1px solid rgba(229, 174, 184, 0.35)';
        statusBox.textContent = `Sending test Admin New-Order WhatsApp alert to ${phone}...`;
    }

    try {
        const resp = await fetch('/api/admin/notifications/test-whatsapp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        const res = await resp.json();
        if (statusBox) {
            const linkHtml = res.whatsappUrl
                ? `<div style="margin-top: 8px;"><a href="${res.whatsappUrl}" target="_blank" rel="noopener" style="display: inline-flex; align-items: center; gap: 6px; background: #25D366; color: #0b141a; font-weight: 700; padding: 5px 12px; border-radius: 6px; text-decoration: none; font-size: 0.78rem;"><i class="fa-brands fa-whatsapp"></i> Preview Alert in WhatsApp</a></div>`
                : '';
            statusBox.style.background = res.success ? 'rgba(37, 211, 102, 0.15)' : 'rgba(239, 68, 68, 0.15)';
            statusBox.style.color = res.success ? '#81c784' : '#fca5a5';
            statusBox.style.border = res.success ? '1px solid rgba(37, 211, 102, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)';
            statusBox.innerHTML = `<strong>${res.success ? '✓ Admin Alert Dispatched:' : '✗ Notice:'}</strong> ${res.message}${linkHtml}`;
        }
        if (typeof showToast === 'function') showToast(res.message);
    } catch (err) {
        if (statusBox) {
            statusBox.style.background = 'rgba(239, 68, 68, 0.15)';
            statusBox.style.color = '#fca5a5';
            statusBox.textContent = 'Error sending test Admin alert: ' + err.message;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-brands fa-whatsapp"></i> Test Admin Alert';
        }
    }
}

window.loadNotificationSettings = loadNotificationSettings;
window.saveNotificationSettings = saveNotificationSettings;
window.sendTestCustomerEmail = sendTestCustomerEmail;
window.sendTestSupportEmail = sendTestSupportEmail;
window.sendTestCustomerWhatsApp = sendTestCustomerWhatsApp;
window.sendTestAdminWhatsApp = sendTestAdminWhatsApp;
window.toggleWaProviderFields = toggleWaProviderFields;
window.copyVariableTag = copyVariableTag;
window.togglePasswordVisibility = togglePasswordVisibility;

// ==========================================================================
// META PIXEL, ADS CAMPAIGN & GOOGLE SEO ENGINE CONTROLLERS
// Supports Dev/Prod switcher, telemetry card updates, ₹500/day budget cap,
// full Funnel Analytics, Campaign Ledger, Event Audit, and Google Search Console.
// ==========================================================================

let activeMetaPixelConfig = null;
let currentMetaReportData = null;

function switchMetaSubTab(subTabId) {
    const tabs = ['reports', 'campaigns', 'events', 'settings'];
    tabs.forEach(tab => {
        const btn = document.getElementById(`btnMetaSubTab-${tab}`);
        const panel = document.getElementById(`metaSubPanel-${tab}`);
        if (btn) {
            if (tab === subTabId) {
                btn.classList.add('active');
                btn.style.borderColor = '#1877F2';
                btn.style.background = 'rgba(24,119,242,0.15)';
                btn.style.color = '#fff';
            } else {
                btn.classList.remove('active');
                btn.style.borderColor = '';
                btn.style.background = '';
                btn.style.color = '';
            }
        }
        if (panel) {
            panel.style.display = (tab === subTabId) ? 'block' : 'none';
        }
    });

    if (subTabId === 'campaigns' || subTabId === 'events' || subTabId === 'reports') {
        if (!currentMetaReportData) {
            loadMetaEcommerceReports();
        }
    }
}

function selectMetaEnvironment(env) {
    const radioDev = document.getElementById('metaRadioDev');
    const radioProd = document.getElementById('metaRadioProd');
    const lblDev = document.getElementById('lblMetaModeDev');
    const lblProd = document.getElementById('lblMetaModeProd');

    if (env === 'production') {
        if (radioProd) radioProd.checked = true;
        if (lblProd) {
            lblProd.style.background = 'rgba(129,199,132,0.12)';
            lblProd.style.border = '1px solid #81c784';
        }
        if (lblDev) {
            lblDev.style.background = 'rgba(255,255,255,0.02)';
            lblDev.style.border = '1px solid var(--admin-border)';
        }
    } else {
        if (radioDev) radioDev.checked = true;
        if (lblDev) {
            lblDev.style.background = 'rgba(255,152,0,0.10)';
            lblDev.style.border = '1px solid #ffb74d';
        }
        if (lblProd) {
            lblProd.style.background = 'rgba(255,255,255,0.02)';
            lblProd.style.border = '1px solid var(--admin-border)';
        }
    }
}

async function loadMetaPixelSettings(isRefresh = false) {
    const feedback = document.getElementById('metaSaveFeedback');
    if (isRefresh && feedback) {
        feedback.style.display = 'inline';
        feedback.style.color = 'var(--gold-light)';
        feedback.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Refreshing Meta & SEO config...';
    }

    try {
        const resp = await fetch('/api/admin/meta-pixel/config');
        if (!resp.ok) throw new Error('Failed to load Meta Pixel configuration');
        const data = await resp.json();
        if (!data) throw new Error('Invalid config response');

        activeMetaPixelConfig = data.config || data;
        const cfg = activeMetaPixelConfig;

        // Enabled master toggle
        const chkEnabled = document.getElementById('metaEnabled');
        if (chkEnabled) chkEnabled.checked = cfg.enabled !== false;

        // Environment mode
        selectMetaEnvironment(cfg.environment || 'development');

        // Domains
        const domDevEl = document.getElementById('metaDomainDev');
        const domProdEl = document.getElementById('metaDomainProd');
        if (domDevEl) domDevEl.value = cfg.domainDev || 'https://dev.soreva.in';
        if (domProdEl) domProdEl.value = cfg.domainProd || 'https://soreva.in';

        // Identifiers & Caps
        const devIdEl = document.getElementById('metaPixelIdDev');
        const prodIdEl = document.getElementById('metaPixelIdProd');
        const adAccEl = document.getElementById('metaAdAccountId');
        const budgetCapEl = document.getElementById('metaDailyBudgetCap');
        const testCodeEl = document.getElementById('metaTestEventCode');
        const tokenEl = document.getElementById('metaAccessToken');
        const tokenHint = document.getElementById('metaAccessTokenHint');

        if (devIdEl) devIdEl.value = cfg.pixelIdDev || '1388392636055405';
        if (prodIdEl) prodIdEl.value = cfg.pixelIdProd || '1388392636055405';
        if (adAccEl) adAccEl.value = cfg.adAccountId || 'act_1445135684093464';
        if (budgetCapEl) budgetCapEl.value = cfg.dailyBudgetCapINR || 500;
        if (testCodeEl) testCodeEl.value = cfg.testEventCode || 'TEST91283';

        if (tokenEl) {
            if (cfg.accessToken) {
                tokenEl.placeholder = cfg.accessToken;
                if (tokenHint) tokenHint.innerHTML = `<span style="color:#81c784;"><i class="fa-solid fa-circle-check"></i> System User Token is securely saved on server (${cfg.accessToken.slice(0, 10)}...). Leave blank to keep existing.</span>`;
            } else {
                tokenEl.placeholder = 'Enter System User Token (EAA...)';
                if (tokenHint) tokenHint.textContent = 'Enables server-side event tracking (CAPI) immune to ad blockers.';
            }
            tokenEl.value = '';
        }

        // Event checkboxes
        const events = cfg.events || {};
        const chkPv = document.getElementById('metaTrackPageViews');
        const chkVc = document.getElementById('metaTrackViewContent');
        const chkSrch = document.getElementById('metaTrackSearch');
        const chkWish = document.getElementById('metaTrackAddToWishlist');
        const chkAtc = document.getElementById('metaTrackAddToCart');
        const chkIc = document.getElementById('metaTrackInitiateCheckout');
        const chkPay = document.getElementById('metaTrackAddPaymentInfo');
        const chkPur = document.getElementById('metaTrackPurchase');
        const chkLead = document.getElementById('metaTrackLead');
        const chkReg = document.getElementById('metaTrackCompleteRegistration');
        const chkCapi = document.getElementById('metaEnableCapi');
        const chkDebug = document.getElementById('metaDebugLogging');

        if (chkPv) chkPv.checked = cfg.trackPageViews !== false && events.pageView !== false;
        if (chkVc) chkVc.checked = cfg.trackViewContent !== false && events.viewContent !== false;
        if (chkSrch) chkSrch.checked = cfg.trackSearch !== false && events.search !== false;
        if (chkWish) chkWish.checked = events.addToWishlist !== false;
        if (chkAtc) chkAtc.checked = cfg.trackAddToCart !== false && events.addToCart !== false;
        if (chkIc) chkIc.checked = cfg.trackInitiateCheckout !== false && events.initiateCheckout !== false;
        if (chkPay) chkPay.checked = events.addPaymentInfo !== false;
        if (chkPur) chkPur.checked = cfg.trackPurchase !== false && events.purchase !== false;
        if (chkLead) chkLead.checked = events.lead !== false;
        if (chkReg) chkReg.checked = events.completeRegistration !== false;
        if (chkCapi) chkCapi.checked = cfg.enableCapi !== false;
        if (chkDebug) chkDebug.checked = cfg.debugLogging !== false;

        // Google Search & SEO Fields
        const fbDomEl = document.getElementById('metaFacebookDomainVerification');
        const gscEl = document.getElementById('metaGoogleSiteVerification');
        const ga4El = document.getElementById('metaGa4MeasurementId');
        const titleEl = document.getElementById('metaSeoTitle');
        const descEl = document.getElementById('metaSeoDescription');
        const kwEl = document.getElementById('metaSeoKeywords');
        const chkSchema = document.getElementById('metaEnableJsonLdSchema');
        const chkSitemap = document.getElementById('metaEnableSitemap');
        const chkRobots = document.getElementById('metaRobotsAllowIndexing');

        if (fbDomEl) fbDomEl.value = cfg.facebookDomainVerification || '';
        if (gscEl) gscEl.value = cfg.googleSiteVerification || '';
        if (ga4El) ga4El.value = cfg.ga4MeasurementId || '';
        if (titleEl) titleEl.value = cfg.seoTitle || 'Sorèva | Demi-Fine Jewellery & 18K Gold Vermeil Luxury';
        if (descEl) descEl.value = cfg.seoDescription || 'Handcrafted luxury demi-fine jewellery, 18K gold vermeil, kundan chokers, temple jhumkas & bridal sets with nationwide insured shipping across India.';
        if (kwEl) kwEl.value = cfg.seoKeywords || 'soreva jewellery, demi-fine jewellery, 18k gold vermeil, kundan choker set, temple jhumkas, buy bridal jewellery online india';
        if (chkSchema) chkSchema.checked = cfg.enableJsonLdSchema !== false;
        if (chkSitemap) chkSitemap.checked = cfg.enableSitemap !== false;
        if (chkRobots) chkRobots.checked = cfg.robotsAllowIndexing !== false;

        if (typeof populateGoogleSeoFormFromConfig === 'function') {
            populateGoogleSeoFormFromConfig(cfg);
        }

        // Update Header Badge and Upgrade Button
        updateMetaStatusBadge(cfg.environment);

        // Update Quick Widgets in Settings and Overview
        const isProd = (cfg.environment === 'production');
        const envBadge = document.getElementById('settingsPanelEnvBadge');
        const qDomain = document.getElementById('quickInfoActiveDomain');
        const qPixel = document.getElementById('quickInfoPixelId');
        const metaStat = document.getElementById('statMetaOverview');
        const countBadge = document.getElementById('countBadgeMeta');

        if (envBadge) {
            envBadge.style.color = isProd ? '#81c784' : '#ffb74d';
            envBadge.textContent = isProd ? 'Live Production Mode (https://soreva.in)' : 'Development Mode (https://dev.soreva.in)';
        }
        if (qDomain) qDomain.textContent = isProd ? (cfg.domainProd || 'https://soreva.in') : (cfg.domainDev || 'https://dev.soreva.in');
        if (qPixel) qPixel.textContent = isProd ? (cfg.pixelIdProd || '1388392636055405') : (cfg.pixelIdDev || '1388392636055405');
        if (countBadge) {
            countBadge.textContent = isProd ? 'PROD' : 'DEV';
            countBadge.style.background = isProd ? 'rgba(34,197,94,0.25)' : 'rgba(255,152,0,0.25)';
            countBadge.style.color = isProd ? '#4ade80' : '#ffb74d';
        }
        if (metaStat) {
            metaStat.textContent = `₹385 / ₹${Number(cfg.dailyBudgetCapINR || 500).toFixed(0)}`;
        }

        // Load complete ecommerce reports
        const selPeriod = document.getElementById('metaReportPeriodSelect')?.value || 'all';
        await loadMetaEcommerceReports(selPeriod);

        if (isRefresh && feedback) {
            feedback.style.color = '#81c784';
            feedback.innerHTML = '<i class="fa-solid fa-check"></i> Meta & SEO settings refreshed';
            setTimeout(() => { feedback.style.display = 'none'; }, 2500);
        }
    } catch (err) {
        console.error('[loadMetaPixelSettings] Error:', err);
        if (feedback) {
            feedback.style.display = 'inline';
            feedback.style.color = '#e57373';
            feedback.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Error loading settings`;
        }
    }
}

function updateMetaStatusBadge(environment) {
    const badge = document.getElementById('metaDedicatedStatusBadge');
    const upgradeBtn = document.getElementById('btnMetaUpgradeToProd');
    const notice = document.getElementById('metaTelemetryNoticeText');
    const isProd = environment === 'production';

    if (badge) {
        if (isProd) {
            badge.style.background = 'rgba(76,175,80,0.18)';
            badge.style.color = '#81c784';
            badge.style.border = '1px solid rgba(76,175,80,0.4)';
            badge.innerHTML = '<i class="fa-solid fa-circle-check"></i> LIVE PRODUCTION (soreva.in)';
        } else {
            badge.style.background = 'rgba(255,152,0,0.18)';
            badge.style.color = '#ffb74d';
            badge.style.border = '1px solid rgba(255,152,0,0.4)';
            badge.innerHTML = '<i class="fa-solid fa-vial"></i> DEVELOPMENT MODE (dev.soreva.in)';
        }
    }

    if (upgradeBtn) {
        if (isProd) {
            upgradeBtn.style.background = 'rgba(255,255,255,0.06)';
            upgradeBtn.style.border = '1px solid var(--admin-border)';
            upgradeBtn.style.color = 'var(--admin-muted)';
            upgradeBtn.innerHTML = '<i class="fa-solid fa-rotate-left"></i> Downgrade to Dev';
            upgradeBtn.onclick = downgradeMetaPixelToDev;
        } else {
            upgradeBtn.style.background = 'linear-gradient(135deg, #1877F2, #0056b3)';
            upgradeBtn.style.border = 'none';
            upgradeBtn.style.color = '#fff';
            upgradeBtn.innerHTML = '<i class="fa-solid fa-rocket"></i> Upgrade to Production';
            upgradeBtn.onclick = upgradeMetaPixelToProduction;
        }
    }

    if (notice) {
        if (isProd) {
            notice.innerHTML = '<strong>Live Production Mode Active:</strong> Tracking real visits & conversions on <code>https://soreva.in</code>. Ad spend is governed by the ₹500/day INR guardrail.';
        } else {
            notice.innerHTML = '<strong>Development Mode Active:</strong> Events and visits are tracked on <code>https://dev.soreva.in</code> using sandbox test pixel credentials.';
        }
    }
}

async function loadMetaEcommerceReports(period = 'all') {
    try {
        const resp = await fetch(`/api/admin/meta-pixel/reports?period=${encodeURIComponent(period)}`);
        if (!resp.ok) return;
        const data = await resp.json();
        if (!data || !data.success) return;

        currentMetaReportData = data;
        renderMetaTelemetryAndFunnel(data);
    } catch (err) {
        console.warn('[loadMetaEcommerceReports] Error:', err);
    }
}

function renderMetaTelemetryAndFunnel(data) {
    const f = data.funnel || {};
    const s = data.spendSummary || {};

    // 1. Budget & Spend Card
    const spendINR = Number(s.todaySpendINR !== undefined ? s.todaySpendINR : s.spendINR) || 0;
    const cap = Number(s.dailyBudgetCapINR) || 500;
    const pct = Math.min(100, Math.max(0, (spendINR / cap) * 100));

    const spendEl = document.getElementById('metaSpendToday');
    const capLabelEl = document.getElementById('metaDailyCapLabel');
    const barEl = document.getElementById('metaBudgetProgressBar');
    const pctEl = document.getElementById('metaBudgetUsedPct');
    const badgeEl = document.getElementById('metaCapBadge');

    if (spendEl) spendEl.textContent = `₹${spendINR.toFixed(2)}`;
    if (capLabelEl) capLabelEl.textContent = `/ ₹${cap.toFixed(2)}`;
    if (barEl) {
        barEl.style.width = `${pct.toFixed(1)}%`;
        barEl.style.background = pct >= 90 ? 'linear-gradient(90deg, #ff9800, #f44336)' : (pct >= 70 ? 'linear-gradient(90deg, #81c784, #ffb74d)' : 'linear-gradient(90deg, #81c784, #4caf50)');
    }
    if (pctEl) {
        const remaining = Math.max(0, cap - spendINR);
        pctEl.textContent = `${pct.toFixed(1)}% utilized (₹${remaining.toFixed(2)} remaining)`;
    }
    if (badgeEl) {
        if (pct >= 100) {
            badgeEl.style.background = 'rgba(244,67,54,0.18)';
            badgeEl.style.color = '#ef5350';
            badgeEl.textContent = 'CAP REACHED';
        } else if (pct >= 85) {
            badgeEl.style.background = 'rgba(255,152,0,0.18)';
            badgeEl.style.color = '#ffb74d';
            badgeEl.textContent = 'APPROACHING CAP';
        } else {
            badgeEl.style.background = 'rgba(129,199,132,0.15)';
            badgeEl.style.color = '#81c784';
            badgeEl.textContent = 'NORMAL';
        }
    }

    // 2. Visits & Funnel KPIs
    const pvEl = document.getElementById('metaTotalPageViews');
    const uvEl = document.getElementById('metaUniqueVisitors');
    const vcEl = document.getElementById('metaTotalProductViews');
    const v2vEl = document.getElementById('metaViewToVisitPct');
    const atcEl = document.getElementById('metaTotalAddToCart');
    const abanEl = document.getElementById('metaCartAbandonmentPct');
    const icEl = document.getElementById('metaTotalInitiateCheckout');
    const c2cEl = document.getElementById('metaCheckoutToCartPct');
    const purEl = document.getElementById('metaTotalPurchases');
    const revEl = document.getElementById('metaTrackedRevenue');
    const convEl = document.getElementById('metaOverallConversionRate');
    const aovEl = document.getElementById('metaAvgOrderValue');
    const roasEl = document.getElementById('metaRoas');
    const cpaEl = document.getElementById('metaCpaLabel');

    if (pvEl) pvEl.textContent = Number(f.pageViews || 0).toLocaleString();
    if (uvEl) uvEl.textContent = `${Number(f.uniqueVisitors || 0)} visitors`;
    if (vcEl) vcEl.textContent = Number(f.viewContent || 0).toLocaleString();
    if (v2vEl) v2vEl.textContent = `${Number(f.viewToVisitPct || 0).toFixed(1)}%`;
    if (atcEl) atcEl.textContent = Number(f.addToCart || 0).toLocaleString();
    if (abanEl) abanEl.textContent = `${Number(f.cartAbandonmentRatePct || 0).toFixed(1)}%`;
    if (icEl) icEl.textContent = Number(f.initiateCheckout || 0).toLocaleString();
    if (c2cEl) c2cEl.textContent = `${Number(f.checkoutToCartPct || 0).toFixed(1)}%`;
    if (purEl) purEl.textContent = Number(f.purchases || 0).toLocaleString();
    if (revEl) revEl.textContent = `₹${Number(f.attributedRevenueINR || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}`;
    if (convEl) convEl.textContent = `${Number(f.overallConversionRatePct || 0).toFixed(1)}%`;
    if (aovEl) aovEl.textContent = `₹${Number(f.avgOrderValueINR || 0).toFixed(0)}`;
    if (roasEl) roasEl.textContent = `${Number(s.roas || 0).toFixed(2)}x ROAS`;
    if (cpaEl) cpaEl.textContent = `₹${Number(s.cpaINR || 0).toFixed(2)}`;

    // Match Score
    const matchEl = document.getElementById('metaMatchQualityScore');
    if (matchEl) matchEl.textContent = `${Number(f.eventMatchQualityScore || 8.8).toFixed(1)} / 10`;

    // Ads Manager Link
    const linkEl = document.getElementById('metaAdsManagerLink');
    const cleanAccId = (s.adAccountId || '1445135684093464').replace(/^act_/, '');
    if (linkEl) {
        linkEl.href = `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${cleanAccId}`;
    }

    // 3. Render Visual Conversion Funnel
    renderFunnelBars(f);

    // 4. Render Top Products Table
    renderTopProductsTable(data.productPerformance || []);

    // 5. Render Channel & UTM Table
    renderTrafficChannelTable(data.channelAttribution || []);

    // 6. Render Campaign Ledger Table
    renderCampaignLedgerTable(data.campaignLedger || []);

    // 7. Render Live Event Audit Table
    renderEventAuditTable(data.eventAuditLog || []);
}

function renderFunnelBars(f) {
    const container = document.getElementById('metaFunnelBarsContainer');
    if (!container) return;

    const pv = Number(f.pageViews || 0);
    const vc = Number(f.viewContent || 0);
    const atc = Number(f.addToCart || 0);
    const ic = Number(f.initiateCheckout || 0);
    const pur = Number(f.purchases || 0);

    const maxVal = Math.max(pv, vc, atc, ic, pur, 1);

    const steps = [
        { label: '1. Store Visits (PageView)', count: pv, pct: ((pv / maxVal) * 100), color: '#3b82f6', drop: null },
        { label: '2. Product Views (ViewContent)', count: vc, pct: ((vc / maxVal) * 100), color: '#c5a059', drop: pv > 0 ? `${((vc / pv) * 100).toFixed(1)}% of visits` : '0%' },
        { label: '3. Added to Bag (AddToCart)', count: atc, pct: ((atc / maxVal) * 100), color: '#f59e0b', drop: vc > 0 ? `${((atc / vc) * 100).toFixed(1)}% of views` : '0%' },
        { label: '4. Initiated Checkout', count: ic, pct: ((ic / maxVal) * 100), color: '#a855f7', drop: atc > 0 ? `${((ic / atc) * 100).toFixed(1)}% of carts` : '0%' },
        { label: '5. Completed Purchase', count: pur, pct: ((pur / maxVal) * 100), color: '#22c55e', drop: ic > 0 ? `${((pur / ic) * 100).toFixed(1)}% of checkouts` : '0%' }
    ];

    container.innerHTML = steps.map(s => `
        <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--admin-border); border-radius: var(--radius-sm); padding: 12px 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-size: 0.85rem;">
                <span style="font-weight: 600; color: #fff;">${s.label}</span>
                <div style="display: flex; align-items: center; gap: 12px;">
                    ${s.drop ? `<span style="font-size: 0.74rem; color: var(--gold-light);">${s.drop}</span>` : ''}
                    <strong style="color: ${s.color}; font-size: 0.95rem;">${s.count.toLocaleString()}</strong>
                </div>
            </div>
            <div style="height: 8px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden;">
                <div style="width: ${Math.max(2, s.pct)}%; height: 100%; background: ${s.color}; border-radius: 4px; transition: width 0.4s ease;"></div>
            </div>
        </div>
    `).join('');
}

function renderTopProductsTable(products) {
    const tbody = document.getElementById('metaTopProductsTableBody');
    if (!tbody) return;

    if (!products.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--admin-muted); padding: 18px;">No product views recorded yet.</td></tr>';
        return;
    }

    tbody.innerHTML = products.slice(0, 10).map(p => `
        <tr>
            <td>
                <div style="font-weight: 600; color: #fff;">${escapeHtml(p.productName)}</div>
                <div style="font-size: 0.72rem; color: var(--admin-muted);">${escapeHtml(p.category || 'Jewellery')} &bull; ₹${Number(p.priceINR || 0).toLocaleString()}</div>
            </td>
            <td style="text-align: right; color: #fff;">${p.views || 0}</td>
            <td style="text-align: right; color: #f59e0b;">${p.cartAdds || 0}</td>
            <td style="text-align: right; color: #22c55e; font-weight: 700;">${p.purchases || 0}</td>
            <td style="text-align: right; color: var(--gold-light); font-weight: 600;">₹${Number(p.revenueINR || 0).toLocaleString()}</td>
            <td style="text-align: right; color: #a855f7; font-weight: 600;">${Number(p.conversionPct || 0).toFixed(1)}%</td>
        </tr>
    `).join('');
}

function renderTrafficChannelTable(channels) {
    const tbody = document.getElementById('metaChannelTableBody');
    if (!tbody) return;

    if (!channels.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--admin-muted); padding: 18px;">No channel traffic logged yet.</td></tr>';
        return;
    }

    tbody.innerHTML = channels.map(c => `
        <tr>
            <td>
                <div style="font-weight: 600; color: #fff;">
                    ${c.channel.includes('Meta') ? '<i class="fa-brands fa-meta" style="color: #1877F2; margin-right: 6px;"></i>' : (c.channel.includes('Google') ? '<i class="fa-brands fa-google" style="color: #ea4335; margin-right: 6px;"></i>' : '<i class="fa-solid fa-globe" style="color: var(--gold); margin-right: 6px;"></i>')}
                    ${escapeHtml(c.channel)}
                </div>
            </td>
            <td style="text-align: right; color: #fff;">${c.visits || 0}</td>
            <td style="text-align: right; color: var(--admin-muted);">${c.productViews || 0}</td>
            <td style="text-align: right; color: #22c55e; font-weight: 700;">${c.purchases || 0}</td>
            <td style="text-align: right; color: var(--gold-light); font-weight: 600;">₹${Number(c.revenueINR || 0).toLocaleString()}</td>
            <td style="text-align: right; color: #60a5fa; font-weight: 600;">${Number(c.conversionRatePct || 0).toFixed(1)}%</td>
        </tr>
    `).join('');
}

function renderCampaignLedgerTable(campaigns) {
    const tbody = document.getElementById('metaCampaignLedgerTableBody');
    if (!tbody) return;

    if (!campaigns.length) {
        tbody.innerHTML = '<tr><td colspan="12" style="text-align: center; color: var(--admin-muted); padding: 22px;">No campaign records found. Click "+ Add Campaign Spend Entry" above.</td></tr>';
        return;
    }

    tbody.innerHTML = campaigns.map(c => `
        <tr>
            <td style="white-space: nowrap; font-size: 0.78rem; color: var(--admin-muted);">${escapeHtml(c.date || '')}</td>
            <td>
                <strong style="color: #fff; font-size: 0.85rem;">${escapeHtml(c.campaignName || '')}</strong>
            </td>
            <td><code style="font-size: 0.74rem; background: rgba(0,0,0,0.3); padding: 2px 6px; border-radius: 4px;">${escapeHtml(c.utmCampaign || '—')}</code></td>
            <td>
                <span class="badge" style="font-size: 0.7rem; padding: 2px 8px; border-radius: 8px; background: ${c.status === 'ACTIVE' ? 'rgba(34,197,94,0.15)' : 'rgba(255,255,255,0.08)'}; color: ${c.status === 'ACTIVE' ? '#4ade80' : 'var(--admin-muted)'};">
                    ${escapeHtml(c.status || 'ACTIVE')}
                </span>
            </td>
            <td style="text-align: right; color: var(--admin-muted);">₹${Number(c.budgetDailyINR || 500).toFixed(0)}</td>
            <td style="text-align: right; font-weight: 700; color: #fff;">₹${Number(c.spendINR || 0).toFixed(2)}</td>
            <td style="text-align: right; color: var(--admin-muted);">${Number(c.impressions || 0).toLocaleString()}</td>
            <td style="text-align: right; color: var(--admin-muted);">${Number(c.clicks || 0).toLocaleString()}</td>
            <td style="text-align: right; color: #22c55e; font-weight: 700;">${c.orders || 0}</td>
            <td style="text-align: right; color: var(--gold-light); font-weight: 600;">₹${Number(c.revenueINR || 0).toLocaleString()}</td>
            <td style="text-align: right; color: #c5a059; font-weight: 700;">${Number(c.roas || 0).toFixed(2)}x</td>
            <td style="text-align: center; white-space: nowrap;">
                <button type="button" class="btn-admin-outline btn-sm" onclick='editMetaCampaign(${JSON.stringify(c).replace(/'/g, "&#39;")})' title="Edit" style="padding: 4px 8px; margin-right: 4px;">
                    <i class="fa-solid fa-pen-to-square"></i>
                </button>
                <button type="button" class="btn-admin-outline btn-sm" onclick="deleteMetaCampaign('${c.id}')" title="Delete" style="padding: 4px 8px; color: #ef4444; border-color: rgba(239,68,68,0.4);">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

function renderEventAuditTable(events) {
    const tbody = document.getElementById('metaEventAuditTableBody');
    if (!tbody) return;

    if (!events.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--admin-muted); padding: 22px;">No events recorded in this period.</td></tr>';
        return;
    }

    tbody.innerHTML = events.map(e => `
        <tr>
            <td style="white-space: nowrap; font-size: 0.74rem; color: var(--admin-muted);">${escapeHtml(e.timestamp || '')}</td>
            <td>
                <span class="badge" style="font-size: 0.72rem; font-weight: 700; padding: 2px 8px; border-radius: 6px; background: rgba(24,119,242,0.15); color: #60a5fa;">
                    ${escapeHtml(e.eventName || '')}
                </span>
            </td>
            <td>
                <div style="font-size: 0.76rem; color: #fff;">${escapeHtml(e.visitorId || 'vis_anon')}</div>
                <div style="font-size: 0.7rem; color: var(--admin-muted);">${escapeHtml(e.deviceType || 'Mobile')} &bull; ${escapeHtml(e.pagePath || '/')}</div>
            </td>
            <td>
                <div style="font-size: 0.78rem; color: #fff;">${escapeHtml(e.trafficChannel || 'Direct')}</div>
                <div style="font-size: 0.7rem; color: var(--admin-muted);">${escapeHtml(e.utmCampaign || '—')}</div>
            </td>
            <td>
                ${e.productName ? `<div style="font-size: 0.78rem; color: #fff; max-width: 200px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(e.productName)}</div>` : ''}
                ${e.searchString ? `<div style="font-size: 0.75rem; color: #ffb74d;">Search: "${escapeHtml(e.searchString)}"</div>` : ''}
                ${Number(e.valueINR || 0) > 0 ? `<div style="font-size: 0.74rem; color: #22c55e; font-weight: 600;">₹${Number(e.valueINR).toFixed(2)}</div>` : ''}
                ${e.notes ? `<div style="font-size: 0.7rem; color: var(--gold-light); font-style: italic;">${escapeHtml(e.notes)}</div>` : ''}
            </td>
            <td>
                <span style="font-size: 0.72rem; color: ${e.capiStatus === 'synced' ? '#81c784' : '#60a5fa'}; display: inline-flex; align-items: center; gap: 4px;">
                    <i class="fa-solid fa-circle-check"></i> ${escapeHtml(e.capiStatus || 'browser_pixel')}
                </span>
            </td>
            <td style="text-align: center; white-space: nowrap;">
                <button type="button" class="btn-admin-outline btn-sm" onclick="editMetaTrackedEventNotes('${e.id}', '${escapeHtml(e.notes || '')}')" title="Annotate note" style="padding: 4px 6px;">
                    <i class="fa-solid fa-comment-dots"></i>
                </button>
                <button type="button" class="btn-admin-outline btn-sm" onclick="deleteMetaTrackedEvent('${e.id}')" title="Delete event" style="padding: 4px 6px; color: #ef4444; border-color: rgba(239,68,68,0.4);">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

function filterMetaEventsLog() {
    if (!currentMetaReportData || !currentMetaReportData.eventAuditLog) return;
    const filter = document.getElementById('metaEventFilterSelect')?.value || 'all';
    const filtered = filter === 'all'
        ? currentMetaReportData.eventAuditLog
        : currentMetaReportData.eventAuditLog.filter(e => e.eventName === filter);
    renderEventAuditTable(filtered);
}

function openMetaCampaignModal() {
    const modal = document.getElementById('metaCampaignModal');
    const title = document.getElementById('metaCampaignModalTitle');
    const form = document.getElementById('metaCampaignForm');
    if (form) form.reset();
    document.getElementById('modalCampaignId').value = '';
    document.getElementById('modalCampaignDate').value = new Date().toISOString().split('T')[0];
    document.getElementById('modalCampaignBudget').value = '500.00';
    document.getElementById('modalCampaignSpend').value = '385.50';
    if (title) title.textContent = 'Add Campaign Spend Entry';
    if (modal) modal.style.display = 'flex';
}

function editMetaCampaign(c) {
    openMetaCampaignModal();
    const title = document.getElementById('metaCampaignModalTitle');
    if (title) title.textContent = 'Edit Campaign Spend Entry';
    document.getElementById('modalCampaignId').value = c.id || '';
    document.getElementById('modalCampaignDate').value = c.date || '';
    document.getElementById('modalCampaignStatus').value = c.status || 'ACTIVE';
    document.getElementById('modalCampaignName').value = c.campaignName || '';
    document.getElementById('modalCampaignUtm').value = c.utmCampaign || '';
    document.getElementById('modalCampaignBudget').value = c.budgetDailyINR || 500;
    document.getElementById('modalCampaignSpend').value = c.spendINR || 0;
    document.getElementById('modalCampaignImpressions').value = c.impressions || 0;
    document.getElementById('modalCampaignClicks').value = c.clicks || 0;
    document.getElementById('modalCampaignOrders').value = c.orders || 0;
    document.getElementById('modalCampaignRevenue').value = c.revenueINR || 0;
}

function closeMetaCampaignModal() {
    const modal = document.getElementById('metaCampaignModal');
    if (modal) modal.style.display = 'none';
}

async function handleMetaCampaignSubmit(e) {
    e.preventDefault();
    const payload = {
        id: document.getElementById('modalCampaignId').value.trim() || undefined,
        date: document.getElementById('modalCampaignDate').value.trim(),
        campaignName: document.getElementById('modalCampaignName').value.trim(),
        utmCampaign: document.getElementById('modalCampaignUtm').value.trim(),
        status: document.getElementById('modalCampaignStatus').value,
        budgetDailyINR: parseFloat(document.getElementById('modalCampaignBudget').value) || 500,
        spendINR: parseFloat(document.getElementById('modalCampaignSpend').value) || 0,
        impressions: parseInt(document.getElementById('modalCampaignImpressions').value, 10) || 0,
        clicks: parseInt(document.getElementById('modalCampaignClicks').value, 10) || 0,
        orders: parseInt(document.getElementById('modalCampaignOrders').value, 10) || 0,
        revenueINR: parseFloat(document.getElementById('modalCampaignRevenue').value) || 0
    };

    try {
        const resp = await fetch('/api/admin/meta-pixel/campaigns', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Failed to save campaign');

        closeMetaCampaignModal();
        if (typeof showToast === 'function') showToast('Campaign spend entry saved successfully', 'success');
        await loadMetaEcommerceReports();
    } catch (err) {
        alert('Could not save campaign: ' + (err.message || 'Server error'));
    }
}

async function deleteMetaCampaign(id) {
    if (!confirm('Are you sure you want to delete this campaign spend entry?')) return;
    try {
        const resp = await fetch('/api/admin/meta-pixel/campaigns/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Failed to delete');
        if (typeof showToast === 'function') showToast('Campaign entry deleted');
        await loadMetaEcommerceReports();
    } catch (err) {
        alert('Delete failed: ' + (err.message || 'Server error'));
    }
}

async function editMetaTrackedEventNotes(id, currentNote) {
    const updated = prompt('Edit or add internal notes for this tracked event:', currentNote || '');
    if (updated === null) return;
    try {
        const resp = await fetch('/api/admin/meta-pixel/events/edit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'edit_notes', id, notes: updated.trim() })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Failed to update note');
        if (typeof showToast === 'function') showToast('Event note saved');
        await loadMetaEcommerceReports();
    } catch (err) {
        alert('Could not update note: ' + (err.message || 'Server error'));
    }
}

async function deleteMetaTrackedEvent(id) {
    if (!confirm('Delete this event from the audit ledger?')) return;
    try {
        const resp = await fetch('/api/admin/meta-pixel/events/edit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete', id })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Failed to delete');
        if (typeof showToast === 'function') showToast('Event removed from audit log');
        await loadMetaEcommerceReports();
    } catch (err) {
        alert('Could not delete event: ' + (err.message || 'Server error'));
    }
}

async function clearMetaTestEvents() {
    if (!confirm('Clear all test events generated during development? Real customer purchases and visitors will be preserved.')) return;
    try {
        const resp = await fetch('/api/admin/meta-pixel/events/edit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'clear_test_events' })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Failed to clear');
        if (typeof showToast === 'function') showToast(`Cleared ${res.clearedCount || 0} test events!`);
        await loadMetaEcommerceReports();
    } catch (err) {
        alert('Failed to clear test events: ' + (err.message || 'Server error'));
    }
}

function exportMetaEventsCsv() {
    if (!currentMetaReportData || !currentMetaReportData.eventAuditLog || !currentMetaReportData.eventAuditLog.length) {
        alert('No events available to export.');
        return;
    }
    const events = currentMetaReportData.eventAuditLog;
    const headers = ['Timestamp', 'Event', 'Visitor ID', 'Session ID', 'Channel', 'UTM Campaign', 'Page', 'Item/Query', 'Value (INR)', 'CAPI Status', 'Notes'];
    const rows = events.map(e => [
        `"${e.timestamp || ''}"`,
        `"${e.eventName || ''}"`,
        `"${e.visitorId || ''}"`,
        `"${e.sessionId || ''}"`,
        `"${e.trafficChannel || ''}"`,
        `"${e.utmCampaign || ''}"`,
        `"${e.pagePath || ''}"`,
        `"${(e.productName || e.searchString || '').replace(/"/g, '""')}"`,
        Number(e.valueINR || 0).toFixed(2),
        `"${e.capiStatus || ''}"`,
        `"${(e.notes || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `soreva_pixel_events_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

async function saveMetaPixelSettings(showAlert = true) {
    const feedback = document.getElementById('metaSaveFeedback');
    if (feedback) {
        feedback.style.display = 'inline';
        feedback.style.color = 'var(--gold-light)';
        feedback.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving Meta & SEO configuration...';
    }

    try {
        const radioProd = document.getElementById('metaRadioProd');
        const isProd = radioProd ? radioProd.checked : false;

        const payload = {
            enabled: document.getElementById('metaEnabled')?.checked !== false,
            environment: isProd ? 'production' : 'development',
            domainDev: (document.getElementById('metaDomainDev')?.value || 'https://dev.soreva.in').trim(),
            domainProd: (document.getElementById('metaDomainProd')?.value || 'https://soreva.in').trim(),
            pixelIdDev: (document.getElementById('metaPixelIdDev')?.value || '1388392636055405').trim(),
            pixelIdProd: (document.getElementById('metaPixelIdProd')?.value || '1388392636055405').trim(),
            adAccountId: (document.getElementById('metaAdAccountId')?.value || 'act_1445135684093464').trim(),
            dailyBudgetCapINR: parseFloat(document.getElementById('metaDailyBudgetCap')?.value || '500') || 500,
            testEventCode: (document.getElementById('metaTestEventCode')?.value || '').trim(),
            enableCapi: document.getElementById('metaEnableCapi')?.checked !== false,
            debugLogging: document.getElementById('metaDebugLogging')?.checked !== false,
            trackPageViews: document.getElementById('metaTrackPageViews')?.checked !== false,
            trackViewContent: document.getElementById('metaTrackViewContent')?.checked !== false,
            trackAddToCart: document.getElementById('metaTrackAddToCart')?.checked !== false,
            trackInitiateCheckout: document.getElementById('metaTrackInitiateCheckout')?.checked !== false,
            trackPurchase: document.getElementById('metaTrackPurchase')?.checked !== false,
            trackSearch: document.getElementById('metaTrackSearch')?.checked !== false,
            events: {
                pageView: document.getElementById('metaTrackPageViews')?.checked !== false,
                viewContent: document.getElementById('metaTrackViewContent')?.checked !== false,
                search: document.getElementById('metaTrackSearch')?.checked !== false,
                addToWishlist: document.getElementById('metaTrackAddToWishlist')?.checked !== false,
                addToCart: document.getElementById('metaTrackAddToCart')?.checked !== false,
                initiateCheckout: document.getElementById('metaTrackInitiateCheckout')?.checked !== false,
                addPaymentInfo: document.getElementById('metaTrackAddPaymentInfo')?.checked !== false,
                purchase: document.getElementById('metaTrackPurchase')?.checked !== false,
                lead: document.getElementById('metaTrackLead')?.checked !== false,
                completeRegistration: document.getElementById('metaTrackCompleteRegistration')?.checked !== false
            },
            facebookDomainVerification: (document.getElementById('metaFacebookDomainVerification')?.value || '').trim(),
            googleSiteVerification: (document.getElementById('metaGoogleSiteVerification')?.value || '').trim(),
            ga4MeasurementId: (document.getElementById('metaGa4MeasurementId')?.value || '').trim(),
            seoTitle: (document.getElementById('metaSeoTitle')?.value || '').trim(),
            seoDescription: (document.getElementById('metaSeoDescription')?.value || '').trim(),
            seoKeywords: (document.getElementById('metaSeoKeywords')?.value || '').trim(),
            enableJsonLdSchema: document.getElementById('metaEnableJsonLdSchema')?.checked !== false,
            enableSitemap: document.getElementById('metaEnableSitemap')?.checked !== false,
            robotsAllowIndexing: document.getElementById('metaRobotsAllowIndexing')?.checked !== false
        };

        const tokenVal = document.getElementById('metaAccessToken')?.value?.trim();
        if (tokenVal) {
            payload.accessToken = tokenVal;
        }

        const resp = await fetch('/api/admin/meta-pixel/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Failed to save configuration');
        }

        updateMetaStatusBadge(payload.environment);

        if (feedback) {
            feedback.style.color = '#81c784';
            feedback.innerHTML = '<i class="fa-solid fa-check"></i> Meta & SEO configuration saved!';
            setTimeout(() => { feedback.style.display = 'none'; }, 3000);
        }

        if (showAlert && typeof showToast === 'function') {
            showToast('Meta Pixel, Ad Spend & SEO settings saved successfully', 'success');
        }
        if (res.config && typeof populateGoogleSeoFormFromConfig === 'function') {
            activeMetaPixelConfig = res.config;
            populateGoogleSeoFormFromConfig(res.config);
        }
        return true;
    } catch (err) {
        console.error('[saveMetaPixelSettings] Error:', err);
        if (feedback) {
            feedback.style.color = '#e57373';
            feedback.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${err.message || 'Save failed'}`;
        }
        if (showAlert && typeof showToast === 'function') {
            showToast('Failed to save Meta settings: ' + (err.message || 'Server error'), 'error');
        }
        return false;
    }
}

// ==========================================
// DEDICATED GOOGLE SEO, SEARCH CONSOLE & INDEXING WORKSPACE
// ==========================================
let _latestSeoDiagnostics = null;

function normalizeGoogleSiteVerificationClient(raw) {
    let v = String(raw || '').trim();
    if (!v) return '';
    const m = v.match(/content=["']([^"']+)["']/i);
    if (m) v = m[1].trim();
    v = v.replace(/^google-site-verification\s*[:=]\s*/i, '').trim().replace(/^["']|["']$/g, '');
    return v;
}

function populateGoogleSeoFormFromConfig(cfg) {
    if (!cfg) return;
    const defaultTitle = 'Sorèva Luxury Jewellery | Handcrafted 24K Gold Plated, Kundan & Cubic Zirconia Jewellery India';
    const defaultDesc = 'Shop Sorèva Luxury Jewellery online — exquisite handcrafted Kundan bridal sets, 24K gold plated necklaces, temple jhumka earrings, solitaire rings, bangles & mangalsutras. Pan-India express insured delivery.';
    const defaultKw = 'Soreva, Sorèva Jewellery, luxury artificial jewellery India, 24K gold plated jewellery, kundan bridal choker set, cubic zirconia jewellery online, temple jhumka earrings, solitaire rings';

    const verifEl = document.getElementById('gseoGoogleSiteVerification');
    const ga4El = document.getElementById('gseoGa4MeasurementId');
    const gtmEl = document.getElementById('gseoGtmContainerId');
    const brandEl = document.getElementById('gseoCatalogBrand');
    const titleEl = document.getElementById('gseoTitle');
    const descEl = document.getElementById('gseoDescription');
    const kwEl = document.getElementById('gseoKeywords');
    const chkSchema = document.getElementById('gseoEnableJsonLdSchema');
    const chkSitemap = document.getElementById('gseoEnableSitemap');
    const chkRobots = document.getElementById('gseoRobotsAllowIndexing');

    if (verifEl) verifEl.value = cfg.googleSiteVerification || '';
    if (ga4El) ga4El.value = cfg.ga4MeasurementId || '';
    if (gtmEl) gtmEl.value = cfg.gtmContainerId || '';
    if (brandEl) brandEl.value = cfg.catalogBrand || 'Sorèva Luxury Jewellery';
    if (titleEl) titleEl.value = cfg.seoTitle || defaultTitle;
    if (descEl) descEl.value = cfg.seoDescription || defaultDesc;
    if (kwEl) kwEl.value = cfg.seoKeywords || defaultKw;
    if (chkSchema) chkSchema.checked = cfg.enableJsonLdSchema !== false;
    if (chkSitemap) chkSitemap.checked = cfg.enableSitemap !== false;
    if (chkRobots) chkRobots.checked = cfg.robotsAllowIndexing !== false;

    const verifStatus = document.getElementById('gseoVerifStatusLabel');
    if (verifStatus) {
        if (cfg.googleSiteVerification) {
            verifStatus.style.color = '#4ade80';
            verifStatus.innerHTML = '<i class="fa-solid fa-circle-check"></i> Active in &lt;head&gt;';
        } else {
            verifStatus.style.color = '#ffb74d';
            verifStatus.textContent = 'Paste Search Console Code';
        }
    }

    updateGoogleSerpPreview();
}

function updateGoogleSerpPreview() {
    const titleVal = (document.getElementById('gseoTitle')?.value || 'Sorèva Luxury Jewellery | Handcrafted 24K Gold Plated, Kundan & Cubic Zirconia Jewellery India').trim();
    const descVal = (document.getElementById('gseoDescription')?.value || 'Shop Sorèva Luxury Jewellery online — exquisite handcrafted Kundan bridal sets, 24K gold plated necklaces, temple jhumka earrings, solitaire rings, bangles & mangalsutras.').trim();
    const brandVal = (document.getElementById('gseoCatalogBrand')?.value || 'Sorèva Luxury Jewellery').trim();
    const domainVal = (_latestSeoDiagnostics && _latestSeoDiagnostics.activeDomain) || (activeMetaPixelConfig && activeMetaPixelConfig.activeDomain) || window.location.origin;

    const prevTitle = document.getElementById('gseoPreviewTitle');
    const prevDesc = document.getElementById('gseoPreviewDesc');
    const prevBrand = document.getElementById('gseoPreviewBrand');
    const prevUrl = document.getElementById('gseoPreviewUrl');
    const tCount = document.getElementById('gseoTitleCharCount');
    const dCount = document.getElementById('gseoDescCharCount');

    if (prevTitle) prevTitle.textContent = titleVal.length > 68 ? (titleVal.slice(0, 66) + '…') : titleVal;
    if (prevDesc) prevDesc.textContent = descVal.length > 168 ? (descVal.slice(0, 165) + '…') : descVal;
    if (prevBrand) prevBrand.textContent = brandVal;
    if (prevUrl) prevUrl.textContent = domainVal;

    if (tCount) {
        tCount.textContent = `${titleVal.length} / 60 chars`;
        tCount.style.color = (titleVal.length >= 30 && titleVal.length <= 68) ? '#4ade80' : '#ffb74d';
    }
    if (dCount) {
        dCount.textContent = `${descVal.length} / 160 chars`;
        dCount.style.color = (descVal.length >= 90 && descVal.length <= 170) ? '#4ade80' : '#ffb74d';
    }
}
window.updateGoogleSerpPreview = updateGoogleSerpPreview;

async function loadGoogleSeoWorkspace() {
    try {
        if (!activeMetaPixelConfig) {
            const resp = await fetch('/api/admin/meta-pixel/config');
            if (resp.ok) {
                const d = await resp.json();
                activeMetaPixelConfig = d.config || d;
            }
        }
        if (activeMetaPixelConfig) {
            populateGoogleSeoFormFromConfig(activeMetaPixelConfig);
        }
    } catch (e) {
        console.warn('[loadGoogleSeoWorkspace] Config load warning:', e);
    }
    await loadGoogleSeoDiagnostics(false);
}
window.loadGoogleSeoWorkspace = loadGoogleSeoWorkspace;

async function loadGoogleSeoDiagnostics(showToastMsg = false) {
    const checklistEl = document.getElementById('gseoChecklistContainer');
    try {
        const resp = await fetch('/api/admin/seo/diagnostics');
        if (!resp.ok) throw new Error('Failed to run SEO diagnostics');
        const diag = await resp.json();
        _latestSeoDiagnostics = diag;

        const isProd = diag.environment === 'production';
        const envBadge = document.getElementById('gseoEnvBadge');
        if (envBadge) {
            envBadge.style.background = isProd ? 'rgba(34,197,94,0.18)' : 'rgba(255,152,0,0.18)';
            envBadge.style.color = isProd ? '#4ade80' : '#ffb74d';
            envBadge.style.border = isProd ? '1px solid rgba(34,197,94,0.4)' : '1px solid rgba(255,152,0,0.4)';
            envBadge.innerHTML = isProd
                ? `<i class="fa-solid fa-circle-check"></i> LIVE: ${escapeHtml(diag.activeDomain || 'https://soreva.in')}`
                : `<i class="fa-solid fa-vial"></i> STAGING: ${escapeHtml(diag.activeDomain || 'https://dev.soreva.in')}`;
        }

        const smEl = document.getElementById('gseoStatSitemapUrls');
        if (smEl) {
            smEl.textContent = diag.enableSitemap
                ? `${Number(diag.totalSitemapUrls || 0).toLocaleString('en-IN')} URLs`
                : 'Disabled';
            smEl.style.color = diag.enableSitemap ? '#4ade80' : '#f87171';
        }

        const shopEl = document.getElementById('gseoStatShoppingCount');
        if (shopEl) {
            shopEl.textContent = `${Number(diag.productCount || 0).toLocaleString('en-IN')} Products`;
        }

        const robEl = document.getElementById('gseoStatRobots');
        if (robEl) {
            if (diag.robotsAllowIndexing) {
                robEl.textContent = isProd ? 'Allowed (Indexing ON)' : 'Allowed on Dev (Warn)';
                robEl.style.color = isProd ? '#4ade80' : '#ffb74d';
            } else {
                robEl.textContent = isProd ? 'Blocked (NoIndex)' : 'Staging Protected (NoIndex)';
                robEl.style.color = isProd ? '#f87171' : '#60a5fa';
            }
        }

        const jldEl = document.getElementById('gseoStatJsonLd');
        if (jldEl) {
            jldEl.textContent = diag.enableJsonLdSchema ? 'Active (SSR)' : 'Disabled';
            jldEl.style.color = diag.enableJsonLdSchema ? 'var(--gold-light)' : '#f87171';
        }

        if (checklistEl && Array.isArray(diag.checks)) {
            const statusPalette = {
                healthy: { icon: 'fa-circle-check', color: '#4ade80', bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.28)', label: 'HEALTHY' },
                action_needed: { icon: 'fa-circle-exclamation', color: '#ffb74d', bg: 'rgba(255,152,0,0.08)', border: 'rgba(255,152,0,0.32)', label: 'ACTION NEEDED' },
                optional: { icon: 'fa-circle-info', color: '#60a5fa', bg: 'rgba(96,165,250,0.08)', border: 'rgba(96,165,250,0.28)', label: 'OPTIONAL' },
                warning: { icon: 'fa-triangle-exclamation', color: '#fbbf24', bg: 'rgba(251,191,36,0.08)', border: 'rgba(251,191,36,0.3)', label: 'CHECK' },
                disabled: { icon: 'fa-ban', color: '#f87171', bg: 'rgba(248,113,113,0.08)', border: 'rgba(248,113,113,0.28)', label: 'DISABLED' }
            };
            checklistEl.innerHTML = diag.checks.map(chk => {
                const st = statusPalette[chk.status] || statusPalette.healthy;
                return `
                    <div style="padding: 12px 14px; border-radius: 8px; background: ${st.bg}; border: 1px solid ${st.border};">
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px;">
                            <span style="font-weight: 700; font-size: 0.84rem; color: #fff; display: inline-flex; align-items: center; gap: 6px;">
                                <i class="fa-solid ${st.icon}" style="color: ${st.color};"></i> ${escapeHtml(chk.title || '')}
                            </span>
                            <span style="font-size: 0.68rem; font-weight: 700; color: ${st.color}; letter-spacing: 0.4px;">${st.label}</span>
                        </div>
                        <div style="font-size: 0.76rem; color: var(--admin-muted); line-height: 1.4;">${escapeHtml(chk.detail || '')}</div>
                    </div>
                `;
            }).join('');
        }

        updateGoogleSerpPreview();
        if (showToastMsg && typeof showToast === 'function') {
            showToast('Live Google SEO health check completed!', 'success');
        }
    } catch (err) {
        console.error('[loadGoogleSeoDiagnostics] Error:', err);
        if (checklistEl) {
            checklistEl.innerHTML = `<div style="color: #f87171; font-size: 0.84rem;">Could not load SEO diagnostics: ${escapeHtml(err.message || 'Error')}</div>`;
        }
    }
}
window.loadGoogleSeoDiagnostics = loadGoogleSeoDiagnostics;

function copySeoEndpointUrl(kind) {
    const base = ((_latestSeoDiagnostics && _latestSeoDiagnostics.activeDomain) || window.location.origin).replace(/\/$/, '');
    const url = kind === 'shopping' ? `${base}/api/seo/google-shopping.xml` : `${base}/sitemap.xml`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
            if (typeof showToast === 'function') showToast(`Copied ${url} to clipboard!`, 'success');
        });
    } else {
        prompt('Copy URL:', url);
    }
}
window.copySeoEndpointUrl = copySeoEndpointUrl;

async function saveGoogleSeoSettings(showAlert = true) {
    const fb = document.getElementById('gseoSaveFeedback');
    if (fb) {
        fb.style.display = 'inline';
        fb.style.color = 'var(--gold-light)';
        fb.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving Google SEO configuration...';
    }

    try {
        const cleanVerif = normalizeGoogleSiteVerificationClient(document.getElementById('gseoGoogleSiteVerification')?.value || '');
        const cleanGa4 = (document.getElementById('gseoGa4MeasurementId')?.value || '').trim().toUpperCase();
        const cleanGtm = (document.getElementById('gseoGtmContainerId')?.value || '').trim().toUpperCase();
        const cleanBrand = (document.getElementById('gseoCatalogBrand')?.value || 'Sorèva Luxury Jewellery').trim();
        const seoTitle = (document.getElementById('gseoTitle')?.value || '').trim();
        const seoDescription = (document.getElementById('gseoDescription')?.value || '').trim();
        const seoKeywords = (document.getElementById('gseoKeywords')?.value || '').trim();
        const enableJsonLdSchema = document.getElementById('gseoEnableJsonLdSchema')?.checked !== false;
        const enableSitemap = document.getElementById('gseoEnableSitemap')?.checked !== false;
        const robotsAllowIndexing = document.getElementById('gseoRobotsAllowIndexing')?.checked !== false;

        if (cleanGa4 && !/^G-[A-Z0-9]{4,20}$/.test(cleanGa4)) {
            throw new Error('GA4 Measurement ID must start with G- (e.g. G-XXXXXXXXXX)');
        }
        if (cleanGtm && !/^GTM-[A-Z0-9]{4,16}$/.test(cleanGtm)) {
            throw new Error('GTM Container ID must start with GTM- (e.g. GTM-XXXXXXX)');
        }

        const verifInput = document.getElementById('gseoGoogleSiteVerification');
        if (verifInput) verifInput.value = cleanVerif;

        // Sync matching inputs inside Meta Pixel subtab so both views remain identical
        const syncMap = {
            metaGoogleSiteVerification: cleanVerif,
            metaGa4MeasurementId: cleanGa4,
            metaSeoTitle: seoTitle,
            metaSeoDescription: seoDescription,
            metaSeoKeywords: seoKeywords
        };
        Object.entries(syncMap).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) el.value = val;
        });
        const mSchema = document.getElementById('metaEnableJsonLdSchema');
        const mSitemap = document.getElementById('metaEnableSitemap');
        const mRobots = document.getElementById('metaRobotsAllowIndexing');
        if (mSchema) mSchema.checked = enableJsonLdSchema;
        if (mSitemap) mSitemap.checked = enableSitemap;
        if (mRobots) mRobots.checked = robotsAllowIndexing;

        const resp = await fetch('/api/admin/meta-pixel/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                googleSiteVerification: cleanVerif,
                ga4MeasurementId: cleanGa4,
                gtmContainerId: cleanGtm,
                catalogBrand: cleanBrand,
                seoTitle,
                seoDescription,
                seoKeywords,
                enableJsonLdSchema,
                enableSitemap,
                robotsAllowIndexing
            })
        });

        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Failed to save Google SEO configuration');
        }

        activeMetaPixelConfig = res.config || activeMetaPixelConfig;
        populateGoogleSeoFormFromConfig(activeMetaPixelConfig);
        await loadGoogleSeoDiagnostics(false);

        if (fb) {
            fb.style.color = '#4ade80';
            fb.innerHTML = '<i class="fa-solid fa-circle-check"></i> Google SEO settings saved & live!';
            setTimeout(() => { fb.style.display = 'none'; }, 3500);
        }
        if (showAlert && typeof showToast === 'function') {
            showToast('Google SEO, Sitemap & Search Console configuration saved!', 'success');
        }
        return true;
    } catch (err) {
        console.error('[saveGoogleSeoSettings] Error:', err);
        if (fb) {
            fb.style.color = '#f87171';
            fb.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(err.message || 'Save failed')}`;
        }
        if (showAlert && typeof showToast === 'function') {
            showToast('SEO save error: ' + (err.message || 'Server error'), 'error');
        }
        return false;
    }
}
window.saveGoogleSeoSettings = saveGoogleSeoSettings;

// ==========================================
// ABANDONED CARTS & OFFER RECOVERY WORKSPACE
// ==========================================
let abandonedCartsData = [];
let abandonedCartCoupons = [];
let abandonedCartActiveDomain = window.location.origin;

function formatRelativeTimeAgo(isoStr) {
    if (!isoStr) return 'Recently';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr).slice(0, 16);
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hr ago`;
    const days = Math.floor(diffSec / 86400);
    if (days === 1) return 'Yesterday';
    if (days < 30) return `${days} days ago`;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

async function loadAbandonedCarts(showToastMsg = false, badgeOnly = false) {
    try {
        const resp = await fetch('/api/admin/abandoned-carts');
        if (!resp.ok) throw new Error('Failed to load abandoned carts');
        const data = await resp.json();
        if (!data || !data.success) throw new Error(data?.error || 'Invalid response');

        abandonedCartsData = Array.isArray(data.carts) ? data.carts : [];
        abandonedCartCoupons = Array.isArray(data.coupons) ? data.coupons : [];
        if (data.activeDomain) abandonedCartActiveDomain = data.activeDomain;

        const st = data.stats || {};
        const badgeEl = document.getElementById('countBadgeAbandonedCarts');
        if (badgeEl) {
            badgeEl.textContent = String(st.activeCount || 0);
        }

        if (badgeOnly) return;

        const elActive = document.getElementById('acStatActiveCount');
        const elContactSub = document.getElementById('acStatContactableSub');
        const elVal = document.getElementById('acStatRecoverableVal');
        const elOffers = document.getElementById('acStatOffersSent');
        const elRecRev = document.getElementById('acStatRecoveredRev');
        const elRecSub = document.getElementById('acStatRecoveredSub');

        if (elActive) elActive.textContent = Number(st.activeCount || 0).toLocaleString('en-IN');
        if (elContactSub) elContactSub.textContent = `${Number(st.contactableCount || 0)} with Email / Phone`;
        if (elVal) elVal.textContent = `₹${Math.round(Number(st.recoverableValueINR || 0)).toLocaleString('en-IN')}`;
        if (elOffers) elOffers.textContent = Number(st.offersSentCount || 0).toLocaleString('en-IN');
        if (elRecRev) elRecRev.textContent = `₹${Math.round(Number(st.recoveredRevenueINR || 0)).toLocaleString('en-IN')}`;
        if (elRecSub) elRecSub.textContent = `${Number(st.recoveredCount || 0)} cart(s) converted`;

        renderAbandonedCartsList();
        if (showToastMsg && typeof showToast === 'function') {
            showToast(`Loaded ${abandonedCartsData.length} customer cart record(s)`, 'success');
        }
    } catch (err) {
        console.error('[loadAbandonedCarts] Error:', err);
        if (!badgeOnly) {
            const box = document.getElementById('abandonedCartsListContainer');
            if (box) {
                box.innerHTML = `<div class="admin-card" style="color: #f87171; padding: 24px; text-align: center;">Could not load abandoned carts: ${escapeHtml(err.message || 'Server error')}</div>`;
            }
        }
    }
}
window.loadAbandonedCarts = loadAbandonedCarts;

function renderAbandonedCartsList() {
    const container = document.getElementById('abandonedCartsListContainer');
    const countLabel = document.getElementById('acListCountLabel');
    if (!container) return;

    const q = (document.getElementById('acSearchInput')?.value || '').trim().toLowerCase();
    const filter = document.getElementById('acStatusFilter')?.value || 'pending';

    const filtered = (abandonedCartsData || []).filter(c => {
        if (filter === 'pending' && c.status !== 'active' && c.status !== 'offer_sent') return false;
        if (filter === 'contactable' && !((c.status === 'active' || c.status === 'offer_sent') && c.hasContact)) return false;
        if (filter === 'offer_sent' && c.status !== 'offer_sent') return false;
        if (filter === 'recovered' && c.status !== 'recovered') return false;
        if (filter === 'dismissed' && c.status !== 'dismissed') return false;

        if (q) {
            const itemNames = (c.items || []).map(i => i.name || '').join(' ');
            const hay = `${c.customerName} ${c.customerEmail} ${c.customerPhone} ${c.couponCodeSent} ${itemNames}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (countLabel) {
        countLabel.textContent = `Showing ${filtered.length} of ${abandonedCartsData.length} cart(s)`;
    }

    if (!filtered.length) {
        container.innerHTML = `
            <div class="admin-card" style="text-align: center; padding: 40px 24px; color: var(--admin-muted);">
                <i class="fa-solid fa-bag-shopping" style="font-size: 2rem; color: rgba(197,160,89,0.45); margin-bottom: 10px; display: block;"></i>
                <div style="font-size: 1rem; color: #fff; font-weight: 600; margin-bottom: 4px;">No matching abandoned carts</div>
                <div style="font-size: 0.84rem;">When logged-in shoppers or checkout guests add jewellery without completing purchase, they will appear here automatically.</div>
            </div>
        `;
        return;
    }

    const statusBadgeMap = {
        active: { label: 'NOT SHOPPED YET', bg: 'rgba(251,191,36,0.16)', color: '#fbbf24', border: 'rgba(251,191,36,0.38)' },
        offer_sent: { label: 'OFFER SENT', bg: 'rgba(96,165,250,0.16)', color: '#60a5fa', border: 'rgba(96,165,250,0.38)' },
        recovered: { label: 'RECOVERED ORDER', bg: 'rgba(34,197,94,0.16)', color: '#4ade80', border: 'rgba(34,197,94,0.38)' },
        dismissed: { label: 'DISMISSED', bg: 'rgba(148,163,184,0.14)', color: '#94a3b8', border: 'rgba(148,163,184,0.3)' }
    };

    const sourceLabelMap = {
        logged_in_cart: 'Logged-In Customer',
        checkout_dropoff: 'Checkout Drop-Off',
        guest_cart: 'Guest Browser Bag'
    };

    container.innerHTML = filtered.map(c => {
        const sb = statusBadgeMap[c.status] || statusBadgeMap.active;
        const srcLabel = sourceLabelMap[c.source] || 'Storefront Bag';
        const safeKey = escapeHtml(c.cartKey).replace(/'/g, '&#39;');
        const itemsHtml = (c.items || []).map(it => {
            const thumb = it.primaryImg || 'assets/placeholder-jewelry.svg';
            const lineTotal = Math.round((Number(it.priceINR) || 0) * (Number(it.qty) || 1));
            return `
                <div style="display: flex; align-items: center; gap: 10px; padding: 8px 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); border-radius: 8px; min-width: 220px; flex: 1 1 240px;">
                    <img src="${escapeHtml(thumb)}" alt="${escapeHtml(it.name || '')}" style="width: 46px; height: 46px; border-radius: 6px; object-fit: cover; border: 1px solid rgba(197,160,89,0.25); flex-shrink: 0;" onerror="this.src='assets/placeholder-jewelry.svg'">
                    <div style="min-width: 0; flex: 1;">
                        <div style="font-size: 0.82rem; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(it.name || '')}">${escapeHtml(it.name || '')}</div>
                        <div style="font-size: 0.72rem; color: var(--admin-muted);">${escapeHtml(it.finish || '24K Gold')} &bull; Qty ${Number(it.qty) || 1}</div>
                    </div>
                    <div style="font-size: 0.82rem; font-weight: 700; color: var(--gold-light); white-space: nowrap;">₹${lineTotal.toLocaleString('en-IN')}</div>
                </div>
            `;
        }).join('');

        const offerBanner = c.couponCodeSent ? `
            <div style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.74rem; padding: 4px 10px; border-radius: 999px; background: rgba(96,165,250,0.12); color: #93c5fd; border: 1px solid rgba(96,165,250,0.28);">
                <i class="fa-solid fa-ticket"></i>
                Sent <strong>${escapeHtml(c.couponCodeSent)}</strong> via ${escapeHtml((c.offerChannel || 'email').toUpperCase())} (${c.offerCount || 1}x &bull; ${formatRelativeTimeAgo(c.offerSentAt)})
            </div>
        ` : '';

        const recoveredBanner = c.recoveredOrderId ? `
            <div style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.74rem; padding: 4px 10px; border-radius: 999px; background: rgba(34,197,94,0.14); color: #4ade80; border: 1px solid rgba(34,197,94,0.3);">
                <i class="fa-solid fa-circle-check"></i> Converted to Order <strong>${escapeHtml(c.recoveredOrderId)}</strong>
            </div>
        ` : '';

        return `
            <div class="admin-card" style="margin-bottom: 0; border: 1px solid rgba(255,255,255,0.09);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; border-bottom: 1px solid var(--admin-border); padding-bottom: 12px; margin-bottom: 12px;">
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <span style="font-size: 1rem; font-weight: 700; color: #fff;">${escapeHtml(c.customerName || 'Guest Shopper')}</span>
                            <span style="font-size: 0.68rem; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: ${sb.bg}; color: ${sb.color}; border: 1px solid ${sb.border};">${sb.label}</span>
                            <span style="font-size: 0.7rem; padding: 2px 8px; border-radius: 6px; background: rgba(255,255,255,0.06); color: var(--admin-muted);">${srcLabel}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-top: 6px; font-size: 0.8rem; color: var(--admin-muted);">
                            ${c.customerEmail ? `<span><i class="fa-regular fa-envelope" style="color: #60a5fa; margin-right: 4px;"></i>${escapeHtml(c.customerEmail)}</span>` : '<span style="color: #94a3b8;"><i class="fa-regular fa-envelope"></i> No email captured</span>'}
                            ${c.customerPhone ? `<span><i class="fa-brands fa-whatsapp" style="color: #25D366; margin-right: 4px;"></i>${escapeHtml(c.customerPhone)}</span>` : ''}
                            <span><i class="fa-regular fa-clock" style="margin-right: 4px;"></i>Active ${formatRelativeTimeAgo(c.updatedAt)}</span>
                        </div>
                    </div>
                    <div style="text-align: right;">
                        <div style="font-size: 0.72rem; color: var(--admin-muted); text-transform: uppercase;">Bag Value (${c.itemCount} ${c.itemCount === 1 ? 'item' : 'items'})</div>
                        <div style="font-size: 1.3rem; font-weight: 800; color: var(--gold-light);">₹${Math.round(Number(c.subtotalINR || 0)).toLocaleString('en-IN')}</div>
                    </div>
                </div>

                <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px;">
                    ${itemsHtml}
                </div>

                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        ${offerBanner}
                        ${recoveredBanner}
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto;">
                        ${c.status !== 'recovered' ? `
                            <button type="button" class="btn-admin-primary btn-sm" onclick="openAbandonedOfferModal('${safeKey}', 'email')" style="padding: 7px 14px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                                <i class="fa-solid fa-envelope-open-text"></i> Send Offer Email
                            </button>
                            <button type="button" class="btn-admin-outline btn-sm" onclick="openAbandonedOfferModal('${safeKey}', 'whatsapp')" style="padding: 7px 14px; color: #25D366; border-color: rgba(37,211,102,0.45); display: inline-flex; align-items: center; gap: 6px;">
                                <i class="fa-brands fa-whatsapp"></i> Send via WhatsApp
                            </button>
                        ` : ''}
                        ${c.status === 'dismissed' ? `
                            <button type="button" class="btn-admin-outline btn-sm" onclick="updateAbandonedCartStatus('${safeKey}', 'restore')" style="padding: 7px 12px;">
                                <i class="fa-solid fa-rotate-left"></i> Restore
                            </button>
                        ` : (c.status !== 'recovered' ? `
                            <button type="button" class="btn-admin-outline btn-sm" onclick="updateAbandonedCartStatus('${safeKey}', 'dismiss')" title="Dismiss cart" style="padding: 7px 12px; color: #94a3b8;">
                                <i class="fa-solid fa-xmark"></i> Dismiss
                            </button>
                        ` : '')}
                    </div>
                </div>
            </div>
        `;
    }).join('');
}
window.renderAbandonedCartsList = renderAbandonedCartsList;

function openAbandonedOfferModal(cartKey, defaultChannel = 'email') {
    const cartObj = (abandonedCartsData || []).find(c => c.cartKey === cartKey);
    if (!cartObj) return;

    document.getElementById('acOfferCartKey').value = cartObj.cartKey;
    document.getElementById('acOfferCustomerName').value = cartObj.customerName || '';
    document.getElementById('acOfferEmail').value = cartObj.customerEmail || '';
    document.getElementById('acOfferPhone').value = cartObj.customerPhone || '';
    document.getElementById('acOfferChannel').value = defaultChannel;
    document.getElementById('acOfferMessage').value = '';
    const fb = document.getElementById('acOfferModalFeedback');
    if (fb) fb.style.display = 'none';

    const summaryEl = document.getElementById('acOfferCartSummary');
    if (summaryEl) {
        const names = (cartObj.items || []).slice(0, 3).map(i => `${escapeHtml(i.name)} (×${i.qty})`).join(', ');
        const extra = (cartObj.items || []).length > 3 ? ` +${cartObj.items.length - 3} more` : '';
        summaryEl.innerHTML = `<strong>${escapeHtml(cartObj.customerName)}</strong> &bull; ${cartObj.itemCount} item(s) worth <strong>₹${Math.round(Number(cartObj.subtotalINR || 0)).toLocaleString('en-IN')}</strong><div style="font-size: 0.76rem; color: var(--admin-muted); margin-top: 3px;">${names}${extra}</div>`;
    }

    const sel = document.getElementById('acOfferCouponSelect');
    const cpnList = (abandonedCartCoupons && abandonedCartCoupons.length)
        ? abandonedCartCoupons
        : ((typeof storeData !== 'undefined' && storeData && Array.isArray(storeData.coupons)) ? storeData.coupons.filter(c => c.active !== false) : []);

    if (sel) {
        if (cpnList.length) {
            sel.innerHTML = cpnList.map(cp => {
                const discLbl = cp.discountPercent ? `${cp.discountPercent}% OFF` : (cp.discountAmountINR ? `₹${cp.discountAmountINR} OFF` : 'Special Offer');
                return `<option value="${escapeHtml(cp.code)}" data-pct="${cp.discountPercent || 0}" data-desc="${escapeHtml(cp.description || discLbl)}">${escapeHtml(cp.code)} — ${escapeHtml(discLbl)} ${cp.description ? '(' + escapeHtml(cp.description) + ')' : ''}</option>`;
            }).join('');
            document.getElementById('acOfferCreateNewToggle').checked = false;
        } else {
            sel.innerHTML = '<option value="COMEBACK10" data-pct="10" data-desc="Flat 10% OFF">COMEBACK10 — Flat 10% OFF</option>';
            document.getElementById('acOfferCreateNewToggle').checked = true;
        }
    }

    toggleAbandonedNewCouponFields();
    toggleAbandonedOfferChannelUI();
    onAbandonedCouponSelectChange();

    const modal = document.getElementById('abandonedOfferModal');
    if (modal) modal.style.display = 'flex';
}
window.openAbandonedOfferModal = openAbandonedOfferModal;

function closeAbandonedOfferModal() {
    const modal = document.getElementById('abandonedOfferModal');
    if (modal) modal.style.display = 'none';
}
window.closeAbandonedOfferModal = closeAbandonedOfferModal;

function toggleAbandonedOfferChannelUI() {
    const ch = document.getElementById('acOfferChannel')?.value || 'email';
    const subjGroup = document.getElementById('acOfferSubjectGroup');
    const btn = document.getElementById('acOfferSubmitBtn');
    if (subjGroup) subjGroup.style.display = (ch === 'email') ? 'block' : 'none';
    if (btn) {
        btn.innerHTML = (ch === 'whatsapp')
            ? '<i class="fa-brands fa-whatsapp"></i> Open WhatsApp &amp; Record Offer'
            : '<i class="fa-solid fa-paper-plane"></i> Send Recovery Email';
    }
}
window.toggleAbandonedOfferChannelUI = toggleAbandonedOfferChannelUI;

function toggleAbandonedNewCouponFields() {
    const createNew = document.getElementById('acOfferCreateNewToggle')?.checked;
    const existWrap = document.getElementById('acOfferExistingWrap');
    const newWrap = document.getElementById('acOfferNewWrap');
    if (existWrap) existWrap.style.display = createNew ? 'none' : 'block';
    if (newWrap) newWrap.style.display = createNew ? 'block' : 'none';
    onAbandonedCouponSelectChange();
}
window.toggleAbandonedNewCouponFields = toggleAbandonedNewCouponFields;

function onAbandonedCouponSelectChange() {
    const createNew = document.getElementById('acOfferCreateNewToggle')?.checked;
    let code = '';
    let disc = '';
    if (createNew) {
        code = (document.getElementById('acOfferNewCode')?.value || 'COMEBACK10').trim().toUpperCase();
        const pct = parseInt(document.getElementById('acOfferNewPct')?.value || '10', 10) || 10;
        disc = `Flat ${pct}% Off`;
    } else {
        const sel = document.getElementById('acOfferCouponSelect');
        const opt = sel && sel.options[sel.selectedIndex];
        code = opt ? opt.value : 'WELCOME10';
        const pct = opt ? parseInt(opt.getAttribute('data-pct') || '0', 10) : 0;
        disc = pct > 0 ? `Flat ${pct}% Off` : (opt?.getAttribute('data-desc') || 'Exclusive Offer');
    }
    const custName = (document.getElementById('acOfferCustomerName')?.value || 'Valued Patron').trim().split(' ')[0];
    const subjEl = document.getElementById('acOfferSubject');
    if (subjEl) {
        subjEl.value = `✨ ${custName}, your Sorèva jewellery is waiting — Enjoy ${disc} (${code})`;
    }
}
window.onAbandonedCouponSelectChange = onAbandonedCouponSelectChange;

async function submitAbandonedCartOffer() {
    const fb = document.getElementById('acOfferModalFeedback');
    const btn = document.getElementById('acOfferSubmitBtn');
    const cartKey = document.getElementById('acOfferCartKey')?.value || '';
    const channel = document.getElementById('acOfferChannel')?.value || 'email';
    const email = (document.getElementById('acOfferEmail')?.value || '').trim();
    const phone = (document.getElementById('acOfferPhone')?.value || '').trim();
    const customerName = (document.getElementById('acOfferCustomerName')?.value || '').trim();
    const createNew = Boolean(document.getElementById('acOfferCreateNewToggle')?.checked);

    let couponCode = '';
    let discountPercent = 0;
    let discountText = '';

    if (createNew) {
        couponCode = (document.getElementById('acOfferNewCode')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        discountPercent = parseInt(document.getElementById('acOfferNewPct')?.value || '10', 10) || 10;
        discountText = `Flat ${discountPercent}% Off Your Order`;
    } else {
        const sel = document.getElementById('acOfferCouponSelect');
        const opt = sel && sel.options[sel.selectedIndex];
        couponCode = opt ? opt.value.trim().toUpperCase() : '';
        discountPercent = opt ? parseInt(opt.getAttribute('data-pct') || '0', 10) : 0;
        discountText = discountPercent > 0 ? `Flat ${discountPercent}% Off Your Order` : (opt?.getAttribute('data-desc') || 'Exclusive Offer');
    }

    if (!couponCode) {
        if (fb) { fb.style.display = 'block'; fb.style.color = '#f87171'; fb.textContent = 'Please select or enter a valid coupon code.'; }
        return;
    }

    if (btn) btn.disabled = true;
    if (fb) {
        fb.style.display = 'block';
        fb.style.color = 'var(--gold-light)';
        fb.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Dispatching recovery offer...';
    }

    try {
        const resp = await fetch('/api/admin/abandoned-carts/send-offer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                cartKey,
                channel,
                email,
                phone,
                customerName,
                couponCode,
                discountPercent,
                discountText,
                createNewCoupon: createNew,
                customSubject: (document.getElementById('acOfferSubject')?.value || '').trim(),
                customBody: (document.getElementById('acOfferMessage')?.value || '').trim()
            })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Could not send recovery offer');
        }

        if (channel === 'whatsapp' && res.whatsappUrl) {
            window.open(res.whatsappUrl, '_blank', 'noopener');
        }
        if (typeof showToast === 'function') {
            showToast(res.message || `Offer ${couponCode} dispatched!`, 'success');
        }
        closeAbandonedOfferModal();
        await loadAbandonedCarts(false);
        if (createNew && typeof renderCouponsGrid === 'function') {
            try {
                const sdResp = await fetch('/api/store-data?slim=1');
                if (sdResp.ok) {
                    const sdJ = await sdResp.json();
                    if (sdJ && Array.isArray(sdJ.coupons) && storeData) {
                        storeData.coupons = sdJ.coupons;
                        renderCouponsGrid();
                    }
                }
            } catch (e) {}
        }
    } catch (err) {
        if (fb) {
            fb.style.display = 'block';
            fb.style.color = '#f87171';
            fb.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(err.message || 'Send failed')}`;
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}
window.submitAbandonedCartOffer = submitAbandonedCartOffer;

async function updateAbandonedCartStatus(cartKey, action) {
    try {
        const resp = await fetch('/api/admin/abandoned-carts/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cartKey, action })
        });
        const res = await resp.json();
        if (!resp.ok || !res.success) throw new Error(res.error || 'Update failed');
        if (typeof showToast === 'function') {
            showToast(action === 'restore' ? 'Abandoned cart restored' : 'Abandoned cart dismissed');
        }
        await loadAbandonedCarts(false);
    } catch (err) {
        alert('Could not update cart status: ' + (err.message || 'Server error'));
    }
}
window.updateAbandonedCartStatus = updateAbandonedCartStatus;

async function upgradeMetaPixelToProduction() {
    if (!confirm('Are you ready to upgrade to Live Production mode?\n\nThis will activate:\n1. Verified Meta Pixel ID (1388392636055405)\n2. Live Storefront Domain: https://soreva.in\n3. Live CAPI Server Conversions feeding Meta Ads Manager.')) {
        return;
    }

    const btn = document.getElementById('btnMetaUpgradeToProd');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Upgrading to Production...';
    }

    try {
        const resp = await fetch('/api/admin/meta-pixel/upgrade-to-production', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });

        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Upgrade failed');
        }

        selectMetaEnvironment('production');
        updateMetaStatusBadge('production');

        if (typeof showToast === 'function') {
            showToast('Meta Pixel successfully upgraded to LIVE PRODUCTION mode (soreva.in)!', 'success');
        }
        await loadMetaPixelSettings();
    } catch (err) {
        console.error('[upgradeMetaPixelToProduction] Error:', err);
        alert('Could not upgrade to production: ' + (err.message || 'Server error'));
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function downgradeMetaPixelToDev() {
    if (!confirm('Switch back to Development Mode?\n\nThis switches active domain to https://dev.soreva.in and isolates analytics to test pixel DEV_PIXEL_SOREVA_TEST.')) {
        return;
    }

    try {
        const resp = await fetch('/api/admin/meta-pixel/downgrade-to-development', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });

        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Downgrade failed');
        }

        selectMetaEnvironment('development');
        updateMetaStatusBadge('development');

        if (typeof showToast === 'function') {
            showToast('Switched to Development & Sandbox mode (dev.soreva.in)');
        }
        await loadMetaPixelSettings();
    } catch (err) {
        console.error('[downgradeMetaPixelToDev] Error:', err);
        alert('Could not switch to development: ' + (err.message || 'Server error'));
    }
}

async function testMetaPixelCapiEvent() {
    const feedback = document.getElementById('metaTestFeedback');
    if (feedback) {
        feedback.style.display = 'inline';
        feedback.style.color = 'var(--gold-light)';
        feedback.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending test event...';
    }

    try {
        const resp = await fetch('/api/admin/meta-pixel/test-event', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                eventName: 'Purchase',
                customData: {
                    value: 2999.00,
                    currency: 'INR',
                    content_name: 'Sorèva Royal Kundan Choker'
                }
            })
        });

        const res = await resp.json();
        if (!resp.ok || !res.success) {
            throw new Error(res.error || 'Failed to dispatch test event');
        }

        if (feedback) {
            feedback.style.color = '#81c784';
            feedback.innerHTML = `<i class="fa-solid fa-check"></i> Test ${res.eventName || 'Event'} dispatched! (${res.status || 'OK'})`;
            setTimeout(() => { feedback.style.display = 'none'; }, 4000);
        }

        if (typeof showToast === 'function') {
            showToast(`CAPI Test Event (${res.eventName}) dispatched successfully!`);
        }
        await loadMetaEcommerceReports();
    } catch (err) {
        console.error('[testMetaPixelCapiEvent] Error:', err);
        if (feedback) {
            feedback.style.color = '#e57373';
            feedback.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${err.message || 'Test failed'}`;
        }
    }
}

window.switchMetaSubTab = switchMetaSubTab;
window.selectMetaEnvironment = selectMetaEnvironment;
window.loadMetaPixelSettings = loadMetaPixelSettings;
window.loadMetaEcommerceReports = loadMetaEcommerceReports;
window.saveMetaPixelSettings = saveMetaPixelSettings;
window.openMetaCampaignModal = openMetaCampaignModal;
window.editMetaCampaign = editMetaCampaign;
window.closeMetaCampaignModal = closeMetaCampaignModal;
window.handleMetaCampaignSubmit = handleMetaCampaignSubmit;
window.deleteMetaCampaign = deleteMetaCampaign;
window.filterMetaEventsLog = filterMetaEventsLog;
window.editMetaTrackedEventNotes = editMetaTrackedEventNotes;
window.deleteMetaTrackedEvent = deleteMetaTrackedEvent;
window.clearMetaTestEvents = clearMetaTestEvents;
window.exportMetaEventsCsv = exportMetaEventsCsv;
window.upgradeMetaPixelToProduction = upgradeMetaPixelToProduction;
window.downgradeMetaPixelToDev = downgradeMetaPixelToDev;
window.testMetaPixelCapiEvent = testMetaPixelCapiEvent;


// ==========================================================================
// FESTIVE OFFER POP-UP & DISCOUNT EMAIL ADMIN ENGINE
// ==========================================================================
function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[m]);
}

let activePopupConfig = null;

async function loadPopupOfferSettings(isRefresh = false) {
    try {
        const resp = await fetch('/api/admin/popup/config');
        if (!resp.ok) throw new Error('Failed to fetch pop-up settings');
        const data = await resp.json();
        const cfg = data.config || {};
        activePopupConfig = cfg;

        const chkEnabled = document.getElementById('popupConfigEnabled');
        if (chkEnabled) chkEnabled.checked = cfg.enabled !== false;

        const inpDelay = document.getElementById('popupConfigDelay');
        if (inpDelay) inpDelay.value = cfg.delaySeconds !== undefined ? cfg.delaySeconds : 2;

        const inpOffer = document.getElementById('popupConfigOfferCode');
        if (inpOffer) inpOffer.value = cfg.offerCode || 'DIWALI20';

        const inpH1 = document.getElementById('popupConfigHeadline1');
        if (inpH1) inpH1.value = cfg.headline1 || 'Big Diwali Sale 🪔';

        const inpH2 = document.getElementById('popupConfigHeadline2');
        if (inpH2) inpH2.value = cfg.headline2 || 'Flat 20% Off Everything!';

        const inpDesc = document.getElementById('popupConfigDesc');
        if (inpDesc) inpDesc.value = cfg.description || 'Sign up & be the first to shop 500+ new festive-ready styles with ready to ship.';

        const inpDisc = document.getElementById('popupConfigDiscountText');
        if (inpDisc) inpDisc.value = cfg.discountText || 'Flat 20% Off Everything!';

        const inpImg = document.getElementById('popupConfigImageUrl');
        if (inpImg) inpImg.value = cfg.imageUrl || 'assets/festive-offer-banner.webp';

        const inpSubj = document.getElementById('popupEmailSubject');
        if (inpSubj) inpSubj.value = cfg.emailSubject || '✨ Your Exclusive 20% OFF Diwali Discount Code — Sorèva';

        const inpHd = document.getElementById('popupEmailHeading');
        if (inpHd) inpHd.value = cfg.emailHeading || 'Your Exclusive Festive Offer Has Arrived! 🪔';

        const inpBody = document.getElementById('popupEmailBody');
        if (inpBody) inpBody.value = cfg.emailBody || 'Thank you for joining the Sorèva family! To celebrate this grand festive season, here is your exclusive VIP discount voucher for Flat 20% Off across our entire collection of handcrafted luxury jewellery.';

        const badge = document.getElementById('popupSubscribersBadge');
        if (badge) badge.textContent = `${data.subscribersCount || 0} Leads`;

        const subList = document.getElementById('popupSubscribersList');
        if (subList) {
            const subs = data.recentSubscribers || [];
            if (subs.length === 0) {
                subList.innerHTML = '<div style="padding: 12px; text-align: center; color: var(--text-muted);">No subscribers yet. Leads will appear here automatically.</div>';
            } else {
                subList.innerHTML = subs.slice().reverse().map(s => `
                    <div style="padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <div style="font-weight: 600; color: #fff;">${escapeHtml(s.email)}</div>
                            <div style="font-size: 0.72rem; color: var(--text-muted);">${s.dateFormatted || s.timestamp || ''}</div>
                        </div>
                        <span style="font-size: 0.72rem; background: rgba(197,160,89,0.2); color: var(--gold-light); padding: 2px 6px; border-radius: 4px; font-weight: 700;">
                            ${escapeHtml(s.offerCode || 'DIWALI20')}
                        </span>
                    </div>
                `).join('');
            }
        }

        updatePopupPreview();

        if (isRefresh && typeof showToast === 'function') {
            showToast('Pop-up offer settings refreshed!');
        }
    } catch (err) {
        console.error('[loadPopupOfferSettings Error]', err);
        if (typeof showToast === 'function') showToast('Failed to load pop-up settings: ' + err.message);
    }
}

function syncPopupStatusBadge(enabled) {
    const isOn = enabled !== false;
    const badge = document.getElementById('popupStatusBadge');
    if (badge) {
        if (isOn) {
            badge.textContent = 'LIVE ON STOREFRONT';
            badge.style.background = 'rgba(46, 125, 50, 0.25)';
            badge.style.color = '#81c784';
            badge.style.border = '1px solid rgba(129, 199, 132, 0.45)';
        } else {
            badge.textContent = 'DISABLED';
            badge.style.background = 'rgba(239, 68, 68, 0.16)';
            badge.style.color = '#fca5a5';
            badge.style.border = '1px solid rgba(248, 113, 113, 0.4)';
        }
    }
    const navBadge = document.getElementById('countBadgePopup');
    if (navBadge) {
        if (isOn) {
            navBadge.textContent = 'Sale';
            navBadge.style.background = 'rgba(225,29,72,0.25)';
            navBadge.style.color = '#f43f5e';
        } else {
            navBadge.textContent = 'Off';
            navBadge.style.background = 'rgba(255,255,255,0.08)';
            navBadge.style.color = '#9ca3af';
        }
    }
}

async function togglePopupOfferEnabled(checked) {
    const isOn = !!checked;
    syncPopupStatusBadge(isOn);
    updatePopupPreview();
    await savePopupOfferSettings(true);
    if (typeof showToast === 'function') {
        showToast(isOn ? '✨ Festive Offer Pop-Up enabled on storefront!' : 'Festive Offer Pop-Up disabled on storefront.');
    }
}

function updatePopupPreview() {
    const h1 = document.getElementById('popupConfigHeadline1')?.value || 'Big Diwali Sale 🪔';
    const h2 = document.getElementById('popupConfigHeadline2')?.value || 'Flat 20% Off Everything!';
    const desc = document.getElementById('popupConfigDesc')?.value || 'Sign up & be the first to shop 500+ new festive-ready styles with ready to ship.';
    const imgUrl = document.getElementById('popupConfigImageUrl')?.value || 'assets/festive-offer-banner.webp';
    const enabled = !!(document.getElementById('popupConfigEnabled') && document.getElementById('popupConfigEnabled').checked);
    syncPopupStatusBadge(enabled);

    const prevCard = document.getElementById('adminPopupPreviewCard');
    if (prevCard) {
        prevCard.style.opacity = enabled ? '1' : '0.4';
    }

    const prevH1 = document.getElementById('previewHeadline1');
    if (prevH1) prevH1.textContent = h1;

    const prevH2 = document.getElementById('previewHeadline2');
    if (prevH2) {
        if (h2.includes('<strong>') || h2.includes('<b>')) {
            prevH2.innerHTML = h2;
        } else {
            prevH2.innerHTML = h2.replace(/(20% Off Everything!|[0-9]+% Off[^<]*)/gi, '<strong style="font-weight: 800;">$1</strong>');
        }
    }

    const prevImg = document.getElementById('previewImage');
    if (prevImg) prevImg.src = imgUrl;

    const prevDesc = document.getElementById('previewDesc');
    if (prevDesc) prevDesc.textContent = desc;
}

async function savePopupOfferSettings(silent = false) {
    const chkEl = document.getElementById('popupConfigEnabled');
    const enabled = chkEl ? !!chkEl.checked : false;
    const delaySeconds = parseFloat(document.getElementById('popupConfigDelay')?.value || '2');
    const offerCode = (document.getElementById('popupConfigOfferCode')?.value || 'DIWALI20').trim().toUpperCase();
    const headline1 = (document.getElementById('popupConfigHeadline1')?.value || '').trim();
    const headline2 = (document.getElementById('popupConfigHeadline2')?.value || '').trim();
    const description = (document.getElementById('popupConfigDesc')?.value || '').trim();
    const discountText = (document.getElementById('popupConfigDiscountText')?.value || '').trim();
    const imageUrl = (document.getElementById('popupConfigImageUrl')?.value || '').trim();
    const emailSubject = (document.getElementById('popupEmailSubject')?.value || '').trim();
    const emailHeading = (document.getElementById('popupEmailHeading')?.value || '').trim();
    const emailBody = (document.getElementById('popupEmailBody')?.value || '').trim();

    const payload = {
        enabled,
        delaySeconds,
        offerCode,
        headline1,
        headline2,
        description,
        discountText,
        imageUrl,
        emailSubject,
        emailHeading,
        emailBody
    };

    try {
        const resp = await fetch('/api/admin/popup/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            activePopupConfig = data.config;
            syncPopupStatusBadge(data.config ? data.config.enabled : enabled);
            if (!silent && typeof showToast === 'function') {
                showToast('✨ Pop-Up Offer & Email settings saved successfully!');
            }
        } else {
            throw new Error(data.error || 'Save failed');
        }
    } catch (err) {
        console.error('[savePopupOfferSettings Error]', err);
        if (typeof showToast === 'function') {
            showToast('Error saving pop-up settings: ' + err.message);
        }
    }
}

async function handlePopupImageFile(fileInput) {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    const statusEl = document.getElementById('popupImageUploadStatus');
    if (statusEl) {
        statusEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading banner image...';
        statusEl.style.color = 'var(--gold-light)';
    }

    try {
        const uploadedUrl = await uploadImageFile(file, 'popup');
        if (uploadedUrl) {
            const inp = document.getElementById('popupConfigImageUrl');
            if (inp) inp.value = uploadedUrl;
            updatePopupPreview();
            await savePopupOfferSettings();
            if (statusEl) {
                statusEl.innerHTML = '<i class="fa-solid fa-circle-check"></i> Image uploaded, applied & saved!';
                statusEl.style.color = '#34d399';
            }
        } else {
            throw new Error('Upload returned no URL');
        }
    } catch (err) {
        console.error('[Upload Error]', err);
        if (statusEl) {
            statusEl.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Upload failed: ' + err.message;
            statusEl.style.color = '#f87171';
        }
    } finally {
        fileInput.value = '';
    }
}

async function sendPopupTestEmail() {
    const recipient = document.getElementById('popupTestEmailRecipient')?.value?.trim() || 'support@soreva.in';
    const emailSubject = document.getElementById('popupEmailSubject')?.value?.trim();
    const emailBody = document.getElementById('popupEmailBody')?.value?.trim();
    const btn = document.getElementById('btnSendPopupTestEmail');
    const statusBox = document.getElementById('popupTestEmailStatus');

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    if (statusBox) {
        statusBox.innerHTML = 'Sending coupon email from support@soreva.in...';
        statusBox.style.color = 'var(--text-muted)';
    }

    try {
        const resp = await fetch('/api/admin/popup/test-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: recipient, emailSubject, emailBody })
        });
        const data = await resp.json();

        if (resp.ok && data.success) {
            if (statusBox) {
                statusBox.innerHTML = `<span style="color: #34d399;"><i class="fa-solid fa-check"></i> ${data.message}</span>`;
            }
            if (typeof showToast === 'function') showToast(data.message);
        } else {
            if (statusBox) {
                statusBox.innerHTML = `<span style="color: #f87171;"><i class="fa-solid fa-triangle-exclamation"></i> ${data.error || 'Failed to dispatch email'}</span>`;
            }
        }
    } catch (err) {
        if (statusBox) {
            statusBox.innerHTML = `<span style="color: #f87171;">Error: ${err.message}</span>`;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-vial"></i> Send Test';
        }
    }
}

window.loadPopupOfferSettings = loadPopupOfferSettings;
window.updatePopupPreview = updatePopupPreview;
window.savePopupOfferSettings = savePopupOfferSettings;
window.handlePopupImageFile = handlePopupImageFile;
window.sendPopupTestEmail = sendPopupTestEmail;

/* ==========================================================================
   SORÈVA CIRCLE NEWSLETTER & WELCOME OFFER CONTROLLER
   ========================================================================== */

let activeNewsletterConfig = null;
let currentNewsletterSubscribers = [];

async function loadNewsletterSettings(isRefresh = false) {
    try {
        const resp = await fetch('/api/admin/newsletter/config');
        if (!resp.ok) throw new Error('Failed to fetch newsletter settings');
        const data = await resp.json();
        const cfg = data.config || {};
        activeNewsletterConfig = cfg;
        currentNewsletterSubscribers = data.recentSubscribers || [];

        const chkEnabled = document.getElementById('newsletterConfigEnabled');
        if (chkEnabled) chkEnabled.checked = cfg.enabled !== false;

        const inpTitle = document.getElementById('newsletterConfigTitle');
        if (inpTitle) inpTitle.value = cfg.title || 'Join The Sorèva Circle';

        const inpDesc = document.getElementById('newsletterConfigDesc');
        if (inpDesc) inpDesc.value = cfg.description || 'Join The Sorèva Circle to receive an exclusive voucher, early access to new drops, and private atelier offers.';

        const inpCoupon = document.getElementById('newsletterConfigCouponCode');
        if (inpCoupon) inpCoupon.value = cfg.couponCode || 'SRV-EXCLUSIVE';

        const inpPct = document.getElementById('newsletterConfigDiscountPercent');
        if (inpPct) inpPct.value = cfg.discountPercent !== undefined ? cfg.discountPercent : 10;

        const inpDiscText = document.getElementById('newsletterConfigDiscountText');
        if (inpDiscText) inpDiscText.value = cfg.discountText || 'Exclusive Welcome Voucher';

        const chkAutoApply = document.getElementById('newsletterConfigAutoApply');
        if (chkAutoApply) chkAutoApply.checked = cfg.autoApply !== false;

        const inpSubj = document.getElementById('newsletterEmailSubject');
        if (inpSubj) inpSubj.value = cfg.emailSubject || '✨ Welcome to The Sorèva Circle — Your Exclusive Voucher';

        const inpHd = document.getElementById('newsletterEmailHeading');
        if (inpHd) inpHd.value = cfg.emailHeading || 'Welcome to The Sorèva Circle';

        const inpBody = document.getElementById('newsletterEmailBody');
        if (inpBody) inpBody.value = cfg.emailBody || 'Thank you for joining our private inner circle. As a valued member, enjoy your exclusive welcome voucher on handcrafted luxury jewellery.';

        const badge = document.getElementById('newsletterSubscribersBadge');
        if (badge) badge.textContent = `${data.subscribersCount || 0} Subscribers`;

        const subList = document.getElementById('newsletterSubscribersList');
        if (subList) {
            const subs = data.recentSubscribers || [];
            if (subs.length === 0) {
                subList.innerHTML = '<div style="padding: 12px; text-align: center; color: var(--text-muted);">No subscribers yet. Leads from \'Join The Sorèva Circle\' will appear here.</div>';
            } else {
                subList.innerHTML = subs.slice().reverse().map(s => `
                    <div style="padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <div style="font-weight: 600; color: #fff;">${escapeHtml(s.email)}</div>
                            <div style="font-size: 0.72rem; color: var(--text-muted);">${s.dateFormatted || s.timestamp || ''} • Source: Footer</div>
                        </div>
                        <span style="font-size: 0.72rem; background: rgba(197,160,89,0.2); color: var(--gold-light); padding: 3px 8px; border-radius: 4px; font-weight: 700;">
                            ${escapeHtml(s.offerCode || 'WELCOME10')}
                        </span>
                    </div>
                `).join('');
            }
        }

        updateNewsletterPreview();

        if (isRefresh && typeof showToast === 'function') {
            showToast('Sorèva Circle settings refreshed!');
        }
    } catch (err) {
        console.error('[loadNewsletterSettings Error]', err);
        if (typeof showToast === 'function') showToast('Failed to load newsletter settings: ' + err.message);
    }
}

function updateNewsletterPreview() {
    const title = document.getElementById('newsletterConfigTitle')?.value || 'Join The Sorèva Circle';
    const desc = document.getElementById('newsletterConfigDesc')?.value || 'Join The Sorèva Circle to receive an exclusive voucher, early access to new drops, and private atelier offers.';
    const enabled = document.getElementById('newsletterConfigEnabled')?.checked;

    const prevCard = document.getElementById('adminNewsletterPreviewCard');
    if (prevCard) {
        prevCard.style.opacity = enabled ? '1' : '0.4';
    }

    const prevTitle = document.getElementById('previewNewsletterTitle');
    if (prevTitle) prevTitle.textContent = title;

    const prevDesc = document.getElementById('previewNewsletterDesc');
    if (prevDesc) {
        if (desc.includes('<strong>') || desc.includes('<b>')) {
            prevDesc.innerHTML = desc;
        } else {
            prevDesc.innerHTML = desc.replace(/([0-9]+%\s*OFF)/gi, '<strong style="color: #fff; font-weight: 700;">$1</strong>');
        }
    }
}

async function saveNewsletterSettings() {
    const enabled = document.getElementById('newsletterConfigEnabled')?.checked ?? true;
    const title = (document.getElementById('newsletterConfigTitle')?.value || '').trim();
    const description = (document.getElementById('newsletterConfigDesc')?.value || '').trim();
    const couponCode = (document.getElementById('newsletterConfigCouponCode')?.value || 'SRV-EXCLUSIVE').trim().toUpperCase();
    const discountPercent = parseInt(document.getElementById('newsletterConfigDiscountPercent')?.value || '10', 10);
    const discountText = (document.getElementById('newsletterConfigDiscountText')?.value || 'Exclusive Welcome Voucher').trim();
    const autoApply = document.getElementById('newsletterConfigAutoApply')?.checked ?? true;
    const emailSubject = (document.getElementById('newsletterEmailSubject')?.value || '').trim();
    const emailHeading = (document.getElementById('newsletterEmailHeading')?.value || '').trim();
    const emailBody = (document.getElementById('newsletterEmailBody')?.value || '').trim();

    const payload = {
        enabled,
        title,
        description,
        couponCode,
        discountPercent,
        discountText,
        autoApply,
        emailSubject,
        emailHeading,
        emailBody
    };

    try {
        const resp = await fetch('/api/admin/newsletter/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
            activeNewsletterConfig = data.config;
            if (typeof showToast === 'function') {
                showToast('✨ Sorèva Circle Newsletter settings saved successfully!');
            }
        } else {
            throw new Error(data.error || 'Save failed');
        }
    } catch (err) {
        console.error('[saveNewsletterSettings Error]', err);
        if (typeof showToast === 'function') {
            showToast('Error saving newsletter settings: ' + err.message);
        }
    }
}

async function sendNewsletterTestEmail() {
    const recipient = document.getElementById('newsletterTestEmailRecipient')?.value?.trim() || 'support@soreva.in';
    const emailSubject = document.getElementById('newsletterEmailSubject')?.value?.trim();
    const emailBody = document.getElementById('newsletterEmailBody')?.value?.trim();
    const btn = document.getElementById('btnSendNewsletterTestEmail');
    const statusBox = document.getElementById('newsletterTestEmailStatus');

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
    }
    if (statusBox) {
        statusBox.innerHTML = 'Sending welcome email from support@soreva.in...';
        statusBox.style.color = 'var(--text-muted)';
    }

    try {
        const resp = await fetch('/api/admin/newsletter/test-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: recipient, emailSubject, emailBody })
        });
        const data = await resp.json();

        if (resp.ok && data.success) {
            if (statusBox) {
                statusBox.innerHTML = `<span style="color: #34d399;"><i class="fa-solid fa-check"></i> ${data.message}</span>`;
            }
            if (typeof showToast === 'function') showToast(data.message);
        } else {
            if (statusBox) {
                statusBox.innerHTML = `<span style="color: #f87171;"><i class="fa-solid fa-triangle-exclamation"></i> ${data.error || 'Failed to dispatch email'}</span>`;
            }
        }
    } catch (err) {
        if (statusBox) {
            statusBox.innerHTML = `<span style="color: #f87171;">Error: ${err.message}</span>`;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send Test';
        }
    }
}

function exportNewsletterSubscribers() {
    if (!currentNewsletterSubscribers || currentNewsletterSubscribers.length === 0) {
        if (typeof showToast === 'function') showToast('No subscribers available to export.');
        return;
    }

    let csvContent = 'data:text/csv;charset=utf-8,Email,Coupon Code,Source,Date Subscribed,Email Delivered\r\n';
    currentNewsletterSubscribers.forEach(sub => {
        const row = [
            `"${sub.email || ''}"`,
            `"${sub.offerCode || 'WELCOME10'}"`,
            `"${sub.source || 'footer_newsletter'}"`,
            `"${sub.dateFormatted || sub.timestamp || ''}"`,
            `"${sub.emailDelivered ? 'Yes' : 'No'}"`
        ].join(',');
        csvContent += row + '\r\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `soreva_circle_subscribers_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

window.loadNewsletterSettings = loadNewsletterSettings;
window.updateNewsletterPreview = updateNewsletterPreview;
window.saveNewsletterSettings = saveNewsletterSettings;
window.sendNewsletterTestEmail = sendNewsletterTestEmail;
window.exportNewsletterSubscribers = exportNewsletterSubscribers;


async function resendAlertForModalOrder(channel) {
    if (!currentModalOrder) return;
    if (channel === 'email') {
        const targetEmail = activeNotificationsConfig?.email?.supportEmail || 'support@soreva.in';
        try {
            const resp = await fetch('/api/orders/send-invoice', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: currentModalOrder.id,
                    orderNumber: currentModalOrder.orderNumber,
                    email: targetEmail,
                    targetType: 'support'
                })
            });
            const res = await resp.json();
            if (typeof showToast === 'function') showToast(res.message || 'Official order acknowledgement dispatched to support@soreva.in');
        } catch (err) {
            if (typeof showToast === 'function') showToast('Failed to dispatch alert: ' + err.message, 'error');
        }
    } else if (channel === 'whatsapp') {
        const phone = (currentModalOrder.customerPhone || '').trim();
        try {
            const resp = await fetch('/api/orders/send-whatsapp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: currentModalOrder.id,
                    orderNumber: currentModalOrder.orderNumber,
                    phone: phone || '9741118940'
                })
            });
            const res = await resp.json();
            if (typeof showToast === 'function') {
                showToast(res.message || 'WhatsApp confirmation dispatched');
            }
            if (res.whatsappUrl && (res.deliveryMode !== 'api' || res.provider === 'direct' || (res.message && res.message.includes('Direct')))) {
                window.open(res.whatsappUrl, '_blank', 'noopener');
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast('Failed to dispatch WhatsApp: ' + err.message, 'error');
        }
    }
}
window.resendAlertForModalOrder = resendAlertForModalOrder;

// ==========================================
// BULK DELETE OUT OF STOCK PRODUCTS CONTROLLER
// (Strictly preserves all Sorèva customer records & orders)
// ==========================================
async function confirmDeleteOutOfStockProducts() {
    const oosList = (storeData?.products || []).filter(p => 
        p.disabled == 1 || p.active === false || p.active === 0 || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0)
    );
    const count = oosList.length;

    if (count === 0) {
        showToast('No out-of-stock products found to delete.');
        return;
    }

    const confirmed = confirm(
        `Are you sure you want to permanently delete all ${count} out-of-stock products from the catalog?\n\n` +
        `🛡️ EXCLUSIVE DATA GUARANTEE:\n` +
        `All customer accounts, contact details, and past order sales histories are 100% exclusive to Sorèva and will remain completely preserved.`
    );

    if (!confirmed) return;

    const btn = document.getElementById('btnDeleteOutOfStock');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Deleting...';
    }

    try {
        const resp = await fetch('/api/admin/products/delete-out-of-stock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const res = await resp.json();

        if (res.success) {
            showToast(res.message || `Deleted ${res.deletedCount} out-of-stock pieces.`);
            await loadStoreData();
            fetchInventory();
            fetchDatabaseInfo();
        } else {
            showToast('Delete error: ' + (res.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Failed to delete out of stock products: ' + err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Delete Out of Stock (<span id="oosProductBadge">0</span>)';
        }
        updateBadgeCounts();
    }
}

window.confirmDeleteOutOfStockProducts = confirmDeleteOutOfStockProducts;

async function confirmResetAllStock() {
    const confirmed = confirm(
        "Are you sure you want to reset all catalog stock to 0 (Out of Stock)?\n\n" +
        "🛡️ EXCLUSIVE DATA GUARANTEE:\n" +
        "All customer accounts, contact details, and past order records will remain 100% intact and protected.\n" +
        "Products will be refreshed live when you run the CZMakers catalog sync."
    );
    if (!confirmed) return;

    showToast("Resetting all stock to 0 across the database...", "info");
    try {
        const resp = await fetch('/api/admin/inventory/reset-all-stock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const res = await resp.json();
        if (res.success) {
            showToast(res.message || "All stock successfully reset to 0!");
            await loadStoreData();
            fetchInventory();
            fetchDatabaseInfo();
        } else {
            showToast("Reset error: " + (res.error || "Server error"), "error");
        }
    } catch (err) {
        showToast("Failed to reset stock: " + err.message, "error");
    }
}

window.confirmResetAllStock = confirmResetAllStock;


async function diagnoseMetaWhatsApp() {
    const btn = document.getElementById('btnDiagnoseWa');
    const resultBox = document.getElementById('waDiagnosticResult');
    const tokenInp = document.getElementById('notifWaToken');
    const phoneInp = document.getElementById('notifWaPhoneId');

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Diagnosing Meta Credentials...';
    }
    if (resultBox) {
        resultBox.style.display = 'block';
        resultBox.style.background = 'rgba(0, 0, 0, 0.4)';
        resultBox.style.border = '1px solid var(--admin-border)';
        resultBox.style.color = '#fff';
        resultBox.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" style="color: var(--gold);"></i> Connecting to Meta Graph API to inspect token scopes and Phone ID...';
    }

    try {
        const payload = {};
        if (tokenInp && tokenInp.value.trim()) payload.metaApiToken = tokenInp.value.trim();
        if (phoneInp && phoneInp.value.trim()) payload.metaPhoneNumberId = phoneInp.value.trim();

        const resp = await fetch('/api/admin/notifications/diagnose-whatsapp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const res = await resp.json();

        if (!res.success) {
            resultBox.style.background = 'rgba(239, 68, 68, 0.15)';
            resultBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
            resultBox.style.color = '#fca5a5';
            resultBox.innerHTML = `<strong>Diagnosis Error:</strong> ${res.error || 'Failed to inspect credentials'}`;
            return;
        }

        const d = res.diagnostic;
        let html = '';

        // Token status
        if (d.tokenValid) {
            html += `<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                <span style="font-weight: 600; color: #4ade80;"><i class="fa-solid fa-check-circle"></i> Meta Token is Valid (${d.tokenDetails.appName || 'Meta App'})</span>
                <span style="font-size: 0.75rem; background: rgba(255,255,255,0.1); padding: 2px 8px; border-radius: 4px;">User: ${d.tokenDetails.userType || 'SYSTEM_USER'}</span>
            </div>`;
        } else {
            html += `<div style="font-weight: 600; color: #f87171; margin-bottom: 8px;"><i class="fa-solid fa-circle-xmark"></i> Meta Token is Invalid or Expired</div>`;
        }

        // WhatsApp permission badge
        if (d.hasMessagingPermission) {
            html += `<div style="color: #4ade80; font-size: 0.8rem; margin-bottom: 6px;"><i class="fa-solid fa-shield-halved"></i> <code>whatsapp_business_messaging</code> permission: <strong>GRANTED</strong></div>`;
        } else {
            html += `<div style="color: #f87171; font-size: 0.82rem; margin-bottom: 6px; background: rgba(239,68,68,0.15); padding: 6px 10px; border-radius: 6px; border: 1px solid rgba(239,68,68,0.3);">
                <i class="fa-solid fa-triangle-exclamation"></i> <strong>MISSING PERMISSION:</strong> <code>whatsapp_business_messaging</code> is NOT granted to this token. Meta will reject all dispatch requests until this permission is added.
            </div>`;
        }

        // Phone Number status badge
        if (d.phoneStatus === 'verified' && d.phoneDetails) {
            html += `<div style="color: #4ade80; font-size: 0.82rem; margin-bottom: 6px;"><i class="fa-brands fa-whatsapp"></i> WhatsApp Business Number: <strong>${d.phoneDetails.display_phone_number || '+91 97411 18940'}</strong> (${d.phoneDetails.verified_name || 'Sorèva Luxury Jewellery'}) — <strong>${d.phoneDetails.code_verification_status || 'VERIFIED'} & ACTIVE</strong></div>`;
        }

        // Issues list
        if (d.issues && d.issues.length > 0) {
            html += `<div style="margin: 10px 0; padding: 10px; background: rgba(239, 68, 68, 0.1); border-left: 3px solid #ef4444; border-radius: 4px;">
                <div style="font-weight: 600; color: #fca5a5; margin-bottom: 4px;"><i class="fa-solid fa-bug"></i> Identified Root Causes:</div>
                <ul style="margin: 0; padding-left: 18px; color: #fca5a5;">
                    ${d.issues.map(iss => `<li>${iss}</li>`).join('')}
                </ul>
            </div>`;
        }

        // Actionable Remedy Steps
        if (d.remedySteps && d.remedySteps.length > 0) {
            html += `<div style="margin-top: 10px; padding: 10px; background: rgba(200, 162, 77, 0.1); border-left: 3px solid var(--gold); border-radius: 4px;">
                <div style="font-weight: 600; color: var(--gold); margin-bottom: 6px;"><i class="fa-solid fa-wrench"></i> How to Fix in Meta Business Manager:</div>
                <ol style="margin: 0; padding-left: 18px; color: #ddd; font-size: 0.8rem;">
                    ${d.remedySteps.map(step => `<li>${step.replace(/^\d+\.\s*/, '')}</li>`).join('')}
                </ol>
            </div>`;
        }

        resultBox.style.background = d.hasMessagingPermission ? 'rgba(74, 222, 128, 0.1)' : 'rgba(239, 68, 68, 0.08)';
        resultBox.style.border = d.hasMessagingPermission ? '1px solid rgba(74, 222, 128, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)';
        resultBox.innerHTML = html;

    } catch (err) {
        resultBox.style.background = 'rgba(239, 68, 68, 0.15)';
        resultBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
        resultBox.style.color = '#fca5a5';
        resultBox.innerHTML = `<strong>Network Error:</strong> ${err.message}`;
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-stethoscope"></i> Diagnose Meta Token & Phone ID';
        }
    }
}
window.diagnoseMetaWhatsApp = diagnoseMetaWhatsApp;


// ==========================================


// ==========================================
// STOREFRONT IMAGE & MEDIA EDITING HELPERS
// (Directly embedded in respective sections)
// ==========================================

// Upload file directly from computer via FileReader + /api/admin/upload-image
async function uploadImageFile(file, section = 'general', extraPayload = {}) {
    return new Promise((resolve, reject) => {
        if (!file) return reject(new Error("No file selected"));

        const reader = new FileReader();
        reader.onload = async function(e) {
            const base64Data = e.target.result;
            try {
                showToast("Uploading image to server...");
                const resp = await fetch('/api/admin/upload-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        filename: file.name,
                        section: section,
                        data: base64Data,
                        ...extraPayload
                    })
                });
                const res = await resp.json();
                if (res.success && res.url) {
                    if (Array.isArray(res.heroSlides) && storeData) {
                        storeData.heroSlides = res.heroSlides;
                    }
                    showToast("Image uploaded and applied!");
                    resolve(res.url);
                } else {
                    showToast("Upload failed: " + (res.error || "Unknown error"));
                    reject(new Error(res.error || "Upload failed"));
                }
            } catch (err) {
                showToast("Network upload error: " + err.message);
                reject(err);
            }
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// Helper to preview category modal showcase image
function previewCategoryModalImg(url) {
    const imgEl = document.getElementById('catModalPreview');
    const placeholder = document.getElementById('catModalPlaceholder');
    const metaContainer = document.getElementById('meta_catModalPreview');
    const cleanUrl = (url || '').trim();

    if (!cleanUrl) {
        if (imgEl) { imgEl.src = ''; imgEl.style.display = 'none'; }
        if (placeholder) placeholder.style.display = 'flex';
        if (metaContainer) metaContainer.innerHTML = '';
        return;
    }

    if (imgEl) {
        imgEl.style.display = 'block';
        imgEl.src = cleanUrl;
        imgEl.onerror = () => {
            imgEl.style.display = 'none';
            if (placeholder) {
                placeholder.style.display = 'flex';
                placeholder.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="font-size: 2rem; color: #ff6b6b;"></i><span style="color: #ff6b6b; font-size: 0.8rem;">Image not found / Invalid URL</span>`;
            }
            if (metaContainer) metaContainer.innerHTML = '<span class="img-meta-tag tag-poor"><i class="fa-solid fa-circle-exclamation"></i> Error</span>';
        };
        imgEl.onload = () => {
            imgEl.style.display = 'block';
            if (placeholder) placeholder.style.display = 'none';
            if (metaContainer) {
                metaContainer.innerHTML = `<span class="img-meta-tag tag-good"><i class="fa-solid fa-check"></i> OK</span> <span class="img-meta-tag">${imgEl.naturalWidth}×${imgEl.naturalHeight}px</span>`;
            }
        };
    }
}

// Upload direct helper for generic input fields (Categories, Hero, Spotlight, Logos, Banners)
async function uploadDirectToInput(fileInput, targetInputId, previewImgId) {
    if (!fileInput.files || !fileInput.files[0]) return;
    const file = fileInput.files[0];
    try {
        let section = 'boutique';
        if (targetInputId === 'catModalImage') section = 'category';
        else if (targetInputId === 'heroImageInput') section = 'hero';
        else if (targetInputId.includes('spotlight')) section = 'spotlight';
        else if (targetInputId.includes('logo') || targetInputId.includes('Logo')) section = 'branding';
        else if (targetInputId.includes('Banner') || targetInputId.includes('banner')) section = 'banners';

        let extraPayload = {};
        if (section === 'hero') {
            const editHeroId = (document.getElementById('editHeroSlideId')?.value || '').trim();
            if (editHeroId) {
                extraPayload.slideId = parseInt(editHeroId, 10);
            }
        }

        const url = await uploadImageFile(file, section, extraPayload);
        const input = document.getElementById(targetInputId);
        if (input) {
            input.value = url;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (previewImgId === 'catModalPreview') {
            previewCategoryModalImg(url);
        } else if (previewImgId) {
            previewImg(url, previewImgId);
        }

        // Immediately persist Hero Slide image to server so closing modal or clicking topbar Save All never loses it
        if (targetInputId === 'heroImageInput' && storeData) {
            if (!Array.isArray(storeData.heroSlides)) storeData.heroSlides = [];
            const editIdEl = document.getElementById('editHeroSlideId');
            let editIdVal = (editIdEl?.value || '').trim();
            let targetSlide = null;
            if (editIdVal) {
                targetSlide = storeData.heroSlides.find(s => Number(s.id) === parseInt(editIdVal, 10));
                if (targetSlide) {
                    targetSlide.image = url;
                    targetSlide.updatedAt = Date.now();
                }
            } else {
                const newId = storeData.heroSlides.length ? Math.max(...storeData.heroSlides.map(s => Number(s.id) || 0)) + 1 : 1;
                targetSlide = {
                    id: newId,
                    tag: (document.getElementById('heroSlideTag')?.value || '').trim() || `0${newId} / 08 • SIGNATURE EDIT`,
                    headline: (document.getElementById('heroHeadlineInput')?.value || '').trim() || 'Timeless Luxury',
                    subtitle: (document.getElementById('heroSubtitleInput')?.value || '').trim() || '',
                    image: url,
                    linkUrl: (document.getElementById('heroSlideLinkUrl')?.value || '').trim() || 'catalog.html',
                    ctaLink: (document.getElementById('heroSlideLinkUrl')?.value || '').trim() || 'catalog.html',
                    ctaText: (document.getElementById('heroCtaText')?.value || '').trim() || 'Explore Collection',
                    name: (document.getElementById('heroPieceName')?.value || '').trim() || 'Featured Look',
                    finish: (document.getElementById('heroPieceFinish')?.value || '').trim() || '',
                    productId: (document.getElementById('heroPieceProductId')?.value || '').trim() || '',
                    updatedAt: Date.now()
                };
                storeData.heroSlides.push(targetSlide);
                if (editIdEl) editIdEl.value = String(newId);
            }
            if (targetSlide) {
                renderHeroSlides();
                try {
                    const saveResp = await fetch('/api/admin/hero-slides/save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ slide: targetSlide })
                    });
                    const saveRes = await saveResp.json().catch(() => null);
                    if (saveResp.ok && saveRes && Array.isArray(saveRes.heroSlides)) {
                        storeData.heroSlides = saveRes.heroSlides;
                        renderHeroSlides();
                        setSaveStatus(true, "Hero Image Saved");
                    }
                } catch (err) {
                    console.warn("[HeroUpload] Immediate save warning:", err);
                }
            }
            showToast("Hero image uploaded & saved!");
        } else {
            showToast("Image uploaded and applied!");
        }
    } catch (e) {
        console.error("uploadDirectToInput error:", e);
        showToast("Upload failed: " + (e.message || "Unknown error"));
    } finally {
        fileInput.value = ''; // Always clear file input so user can pick the same file again if desired
    }
}

// CATEGORY MODAL LOGIC (Clean modal editor with real-time preview & direct upload)
function openCategoryEditModal(idx = null) {
    const isEdit = (idx !== null && idx !== undefined && idx !== '' && idx >= 0 && storeData.categories && storeData.categories[idx]);
    const titleEl = document.getElementById('categoryModalTitle');
    const deleteBtn = document.getElementById('btnDeleteCategoryModal');

    if (isEdit) {
        const cat = storeData.categories[idx];
        if (titleEl) titleEl.textContent = `Edit Category: ${cat.name}`;
        if (deleteBtn) deleteBtn.style.display = 'inline-flex';
        document.getElementById('editCategoryIdx').value = idx;
        document.getElementById('editCategoryId').value = cat.id || '';
        document.getElementById('catModalName').value = cat.name || '';
        document.getElementById('catModalCountLabel').value = cat.countLabel || '';
        document.getElementById('catModalImage').value = cat.image || '';
        previewCategoryModalImg(cat.image);
    } else {
        if (titleEl) titleEl.textContent = "Add New Category";
        if (deleteBtn) deleteBtn.style.display = 'none';
        document.getElementById('editCategoryIdx').value = '-1';
        document.getElementById('editCategoryId').value = '';
        document.getElementById('catModalName').value = '';
        document.getElementById('catModalCountLabel').value = '';
        document.getElementById('catModalImage').value = '';
        previewCategoryModalImg('');
    }

    const backdrop = document.getElementById('categoryEditModalBackdrop');
    if (backdrop) {
        backdrop.classList.add('active');
    }
}

function openCategoryModal() {
    openCategoryEditModal(null);
}

function closeCategoryEditModal() {
    const backdrop = document.getElementById('categoryEditModalBackdrop');
    if (backdrop) {
        backdrop.classList.remove('active');
    }
    const fileInput = document.getElementById('catModalFileInput');
    if (fileInput) fileInput.value = '';
}

async function handleSaveCategoryForm(e) {
    e.preventDefault();
    const idxVal = document.getElementById('editCategoryIdx').value;
    const catIdVal = document.getElementById('editCategoryId').value;
    const name = document.getElementById('catModalName').value.trim();
    const countLabel = document.getElementById('catModalCountLabel').value.trim();
    const image = document.getElementById('catModalImage').value.trim();

    if (!name) {
        showToast("Category name is required");
        return;
    }

    const isNew = (idxVal === '' || idxVal === '-1' || isNaN(parseInt(idxVal, 10)));
    let catObj;

    if (!storeData.categories) storeData.categories = [];

    if (isNew) {
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        const maxId = storeData.categories.reduce((m, c) => Math.max(m, Number(c.id) || 0), 0);
        catObj = {
            id: maxId + 1,
            name,
            countLabel: countLabel || "Signature Collection",
            slug,
            image: image || "assets/categories/wristwear.jpg"
        };
        storeData.categories.push(catObj);
    } else {
        const idx = parseInt(idxVal, 10);
        catObj = storeData.categories[idx];
        if (!catObj) return;
        catObj.name = name;
        catObj.countLabel = countLabel;
        if (image) catObj.image = image;
    }

    closeCategoryEditModal();
    renderCategoriesGrid();

    // 1. Direct server save for instant persistence
    try {
        const resp = await fetch('/api/admin/category/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(catObj)
        });
        const res = await resp.json();
        if (res.success) {
            showToast(`Category "${catObj.name}" saved successfully to store!`);
        } else {
            showToast("Warning: " + (res.error || "Server save failed"));
        }
    } catch (err) {
        console.warn("Direct category save error:", err);
    }

    // 2. Safely sync storeData
    saveAllStoreData(true);
}

async function deleteCategoryItem(idx) {
    if (!storeData.categories || !storeData.categories[idx]) return;
    const cat = storeData.categories[idx];
    if (!confirm(`Are you sure you want to delete the category "${cat.name}"?`)) return;

    storeData.categories.splice(idx, 1);
    renderCategoriesGrid();

    try {
        await fetch('/api/admin/category/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: cat.id, slug: cat.slug })
        });
        showToast(`Category "${cat.name}" deleted.`);
    } catch (e) {
        console.warn("Error deleting category:", e);
    }
    saveAllStoreData(true);
}

function handleDeleteCategoryFromModal() {
    const idxVal = document.getElementById('editCategoryIdx').value;
    if (idxVal !== '' && idxVal !== '-1' && !isNaN(parseInt(idxVal, 10))) {
        closeCategoryEditModal();
        deleteCategoryItem(parseInt(idxVal, 10));
    }
}

// Image Inspector Modal helpers
function openImageInspector(url, targetId = '') {
    const backdrop = document.getElementById('imageInspectorModalBackdrop');
    if (!backdrop) return;
    const imgEl = document.getElementById('inspectorImageEl');
    const slotEl = document.getElementById('inspectorSlotName');
    const cleanUrl = (url || '').trim();

    if (imgEl) imgEl.src = cleanUrl;
    if (slotEl) slotEl.textContent = targetId || 'Image Asset';
    backdrop.classList.add('active');
}

function closeImageInspector() {
    const backdrop = document.getElementById('imageInspectorModalBackdrop');
    if (backdrop) backdrop.classList.remove('active');
}

// LOAD & SAVE STOREFRONT PAGE BANNERS IN SETTINGS
function loadPageBannersSettings() {
    if (!storeData.sectionImages) {
        storeData.sectionImages = {
            packagingBanner: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1200&q=80',
            catalogHeroBanner: 'https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?auto=format&fit=crop&w=1600&q=80',
            aboutUsHero: 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=1200&q=80',
            contactUsHero: 'https://images.unsplash.com/photo-1576053139778-7e32f2ae3cfd?auto=format&fit=crop&w=1200&q=80'
        };
    }

    const si = storeData.sectionImages;
    const pkgInp = document.getElementById('settingPackagingBanner');
    const catInp = document.getElementById('settingCatalogBanner');
    const abtInp = document.getElementById('settingAboutUsBanner');
    const cntInp = document.getElementById('settingContactUsBanner');

    if (pkgInp) { pkgInp.value = si.packagingBanner || ''; previewImg(pkgInp.value, 'packagingBannerPreview'); }
    if (catInp) { catInp.value = si.catalogHeroBanner || ''; previewImg(catInp.value, 'catalogBannerPreview'); }
    if (abtInp) { abtInp.value = si.aboutUsHero || ''; previewImg(abtInp.value, 'aboutUsBannerPreview'); }
    if (cntInp) { cntInp.value = si.contactUsHero || ''; previewImg(cntInp.value, 'contactUsBannerPreview'); }
}

function savePageBannersSettings() {
    if (!storeData.sectionImages) storeData.sectionImages = {};

    const pkgVal = document.getElementById('settingPackagingBanner')?.value.trim();
    const catVal = document.getElementById('settingCatalogBanner')?.value.trim();
    const abtVal = document.getElementById('settingAboutUsBanner')?.value.trim();
    const cntVal = document.getElementById('settingContactUsBanner')?.value.trim();

    if (pkgVal) storeData.sectionImages.packagingBanner = pkgVal;
    if (catVal) storeData.sectionImages.catalogHeroBanner = catVal;
    if (abtVal) storeData.sectionImages.aboutUsHero = abtVal;
    if (cntVal) storeData.sectionImages.contactUsHero = cntVal;

    saveAllStoreData(false);
    showToast("Storefront page banners saved successfully!");
}

// Window global exports
window.uploadImageFile = uploadImageFile;
window.uploadDirectToInput = uploadDirectToInput;
window.openCategoryEditModal = openCategoryEditModal;
window.openCategoryModal = openCategoryModal;
window.closeCategoryEditModal = closeCategoryEditModal;
window.handleSaveCategoryForm = handleSaveCategoryForm;
window.deleteCategoryItem = deleteCategoryItem;
window.handleDeleteCategoryFromModal = handleDeleteCategoryFromModal;
window.previewCategoryModalImg = previewCategoryModalImg;
window.openImageInspector = openImageInspector;
window.closeImageInspector = closeImageInspector;
window.loadPageBannersSettings = loadPageBannersSettings;
window.savePageBannersSettings = savePageBannersSettings;

window.handleInventoryFilter = handleInventoryFilter;
window.filterInventoryByStatus = filterInventoryByStatus;
window.onProductCategoryChange = onProductCategoryChange;
window.onInventoryCategoryChange = onInventoryCategoryChange;
window.updateProductSubCategoryOptions = updateProductSubCategoryOptions;
window.updateInventorySubCategoryOptions = updateInventorySubCategoryOptions;
window.changeInventoryPage = changeInventoryPage;
window.adjustStock = adjustStock;
window.openStockModal = openStockModal;
window.closeStockModal = closeStockModal;
window.updateModalStockPreview = updateModalStockPreview;
window.modalStockQuickAdd = modalStockQuickAdd;
window.modalStockQuickSet = modalStockQuickSet;
window.handleSaveStock = handleSaveStock;
window.fetchInventory = fetchInventory;

// ==========================================
// CZMakers Live Stock / Inventory Sync
// ==========================================
async function syncInventoryFromCZM() {
    const btn = document.getElementById('btnRefreshStock');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Syncing from CZMakers...`;
    }
    showToast("Connecting to https://czmakers.com to sync live inventory...", "info");

    try {
        const selectedCat = document.getElementById('inventoryCategoryFilter')?.value || 'all';
        const resp = await fetch('/api/inventory/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ limit: 30, scanCategories: true, category: selectedCat })
        });
        const data = await resp.json();
        if (data.success) {
            if (Array.isArray(data.inventory)) {
                inventoryData = data.inventory;
            } else {
                await fetchInventory();
            }
            if (typeof updateInventorySubCategoryOptions === 'function') {
                updateInventorySubCategoryOptions();
            }
            handleInventoryFilter(false);
            updateBadgeCounts();

            // Reload store-data to sync product catalog & sub-categories
            if (typeof loadStoreData === 'function') {
                await loadStoreData();
            }
            if (typeof updateProductSubCategoryOptions === 'function') {
                updateProductSubCategoryOptions();
            }
            if (typeof renderProductsTable === 'function') {
                renderProductsTable();
            }
            
            const sum = data.summary || {};
            const details = `Checked ${sum.totalChecked || 0} pieces: ${sum.inStock || 0} In Stock, ${sum.outOfStock || 0} Out of Stock${sum.newDiscovered ? `, ${sum.newDiscovered} new arrivals` : ''}.`;
            showToast(`✓ Stock Synced from CZMakers! ${details}`);
        } else {
            showToast("Failed to sync inventory: " + (data.error || "Unknown error"));
        }
    } catch (err) {
        console.error("Inventory sync error:", err);
        showToast("Error syncing inventory from CZMakers: " + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml || `<i class="fa-solid fa-rotate"></i> Refresh Stock`;
        }
    }
}
window.syncInventoryFromCZM = syncInventoryFromCZM;

// ==========================================
// CZMakers Authentication Modal
// ==========================================
function openCzmLoginModal() {
    document.getElementById('czmLoginModalBackdrop').classList.add('active');
}
window.openCzmLoginModal = openCzmLoginModal;

function closeCzmLoginModal() {
    document.getElementById('czmLoginModalBackdrop').classList.remove('active');
    document.getElementById('czmLoginForm').reset();
}
window.closeCzmLoginModal = closeCzmLoginModal;

async function handleCzmLogin(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSubmitCzmLogin');
    if(btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...';
    }
    
    const email = document.getElementById('czmEmail').value;
    const password = document.getElementById('czmPassword').value;
    
    try {
        const res = await fetch('/api/admin/czm-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        
        if(data.success) {
            showToast("✓ " + data.message);
            closeCzmLoginModal();
        } else {
            showToast("Login Failed: " + (data.error || "Unknown error"));
            alert("Login Failed: " + (data.error || "Unknown error"));
        }
    } catch(err) {
        console.error(err);
        showToast("Error during login attempt");
    } finally {
        if(btn) {
            btn.disabled = false;
            btn.innerHTML = 'Login';
        }
    }
}
window.handleCzmLogin = handleCzmLogin;

// ==========================================
// CZMakers Stock & Pricing Co-Worker Agent
// ==========================================
let coworkerPollInterval = null;

function openCzmCoworkerModal() {
    const modal = document.getElementById('czmCoworkerModalBackdrop');
    if (modal) modal.classList.add('active');
    const toastContainer = document.getElementById('adminToastContainer');
    if (toastContainer) toastContainer.innerHTML = '';
    fetchCoworkerStatus();
    if (!coworkerPollInterval) {
        coworkerPollInterval = setInterval(fetchCoworkerStatus, 2000);
    }
}
window.openCzmCoworkerModal = openCzmCoworkerModal;

function closeCzmCoworkerModal() {
    const modal = document.getElementById('czmCoworkerModalBackdrop');
    if (modal) modal.classList.remove('active');
    fetch('/api/admin/czm-agent/status')
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'running' && coworkerPollInterval) {
                clearInterval(coworkerPollInterval);
                coworkerPollInterval = null;
            }
        })
        .catch(() => {});
}
window.closeCzmCoworkerModal = closeCzmCoworkerModal;

function updateCoworkerButtonText() {
    const btnStart = document.getElementById('btnStartCoworker');
    if (!btnStart || btnStart.style.display === 'none') return;
    const mode = document.querySelector('input[name="coworkerSyncMode"]:checked')?.value || 'full_discovery';
    const catSelect = document.getElementById('coworkerCategory');
    const catVal = catSelect ? catSelect.value : 'all';
    const catText = (catSelect && catSelect.selectedIndex >= 0) ? catSelect.options[catSelect.selectedIndex].text : '';
    
    let cleanCatName = '';
    if (catVal && catVal !== 'all') {
        cleanCatName = catText.split('(')[0].replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
    }

    if (mode === 'complete_refresh') {
        btnStart.style.background = 'linear-gradient(135deg, #dc2626, #991b1b)';
        btnStart.style.borderColor = '#ef4444';
        if (cleanCatName) {
            btnStart.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> Start Complete Refresh (${cleanCatName})`;
        } else {
            btnStart.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> Start Complete Refresh';
        }
    } else {
        btnStart.style.background = '';
        btnStart.style.borderColor = '';
        if (cleanCatName) {
            btnStart.innerHTML = `<i class="fa-solid fa-play"></i> Start Refresh (${cleanCatName})`;
        } else {
            btnStart.innerHTML = '<i class="fa-solid fa-play"></i> Start Co-Worker';
        }
    }
}
window.updateCoworkerButtonText = updateCoworkerButtonText;

function handleCompleteRefreshCategoryDirectChange(val) {
    const radComplete = document.querySelector('input[name="coworkerSyncMode"][value="complete_refresh"]');
    if (radComplete) {
        radComplete.checked = true;
    }
    const coworkerCat = document.getElementById('coworkerCategory');
    if (coworkerCat) coworkerCat.value = val;
    const bannerCat = document.getElementById('bannerCompleteRefreshCat');
    if (bannerCat) bannerCat.value = val;
    handleCoworkerModeChange();
    handleCoworkerCategoryChange();
}
window.handleCompleteRefreshCategoryDirectChange = handleCompleteRefreshCategoryDirectChange;

function handleCoworkerCategoryChange() {
    updateCoworkerButtonText();
    const catSelect = document.getElementById('coworkerCategory');
    const directSelect = document.getElementById('completeRefreshCategoryDirect');
    const bannerCat = document.getElementById('bannerCompleteRefreshCat');
    const notice = document.getElementById('coworkerCategoryNotice');
    const subText = document.getElementById('lblCompleteRefreshSubText');
    const badge = document.getElementById('badgeCompleteRefreshModal');

    if (catSelect) {
        const catVal = catSelect.value;
        if (directSelect && directSelect.value !== catVal) {
            directSelect.value = catVal;
        }
        if (bannerCat && bannerCat.value !== catVal) {
            bannerCat.value = catVal;
            if (typeof handleBannerCategoryChange === 'function') handleBannerCategoryChange();
        }
        const catText = (catSelect.selectedIndex >= 0) ? catSelect.options[catSelect.selectedIndex].text.split('(')[0].replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim() : '';

        if (catVal && catVal !== 'all') {
            if (notice) {
                notice.innerHTML = `<i class="fa-solid fa-filter" style="color: #c5a059;"></i> <span>Targeting: <strong>${catText}</strong>. Other categories are 100% protected.</span>`;
                notice.style.borderColor = 'rgba(197,160,89,0.35)';
                notice.style.background = 'rgba(197,160,89,0.12)';
                notice.style.color = '#fef08a';
            }
            if (subText && badge) {
                badge.textContent = `CATEGORY WIPE & RELOAD: ${catText.toUpperCase()}`;
                badge.style.background = 'rgba(239,68,68,0.25)';
                badge.style.color = '#fca5a5';
                subText.innerHTML = `Wipes and performs a complete fresh reload for pieces belonging to <strong>${catText}</strong> from CZMakers. <strong>All other categories, past customer orders, and customer accounts remain 100% untouched.</strong>`;
            }
        } else {
            if (notice) {
                notice.innerHTML = `<i class="fa-solid fa-shield-check" style="color: #34d399;"></i> <span>Zero Duplication: Existing stock updated, only new arrivals added.</span>`;
                notice.style.borderColor = 'rgba(34,197,94,0.25)';
                notice.style.background = 'rgba(34,197,94,0.12)';
                notice.style.color = '#a7f3d0';
            }
            if (subText && badge) {
                badge.textContent = 'ENTIRE CATALOG WIPE & RELOAD';
                badge.style.background = 'rgba(239,68,68,0.2)';
                badge.style.color = '#fca5a5';
                subText.innerHTML = 'Performs a complete wipe & fresh reload from czmakers.com across all 32 categories. Customer accounts & past orders remain 100% untouched.';
            }
        }
    }
}
window.handleCoworkerCategoryChange = handleCoworkerCategoryChange;

function openCategoryStockRefresh(catValue) {
    openCzmCoworkerModal();
    const catSelect = document.getElementById('coworkerCategory');
    if (catSelect && catValue) {
        catSelect.value = catValue;
        if (catSelect.value !== catValue) {
            for (let i = 0; i < catSelect.options.length; i++) {
                if (catSelect.options[i].value.toLowerCase() === String(catValue).toLowerCase()) {
                    catSelect.selectedIndex = i;
                    break;
                }
            }
        }
    }
    const directSelect = document.getElementById('completeRefreshCategoryDirect');
    if (directSelect && catValue) {
        directSelect.value = catValue;
    }
    handleCoworkerCategoryChange();
}
window.openCategoryStockRefresh = openCategoryStockRefresh;

function handleCoworkerModeChange() {
    const selectedMode = document.querySelector('input[name="coworkerSyncMode"]:checked')?.value || 'full_discovery';
    const lblRefresh = document.getElementById('lblModeRefresh');
    const lblDiscovery = document.getElementById('lblModeDiscovery');
    const lblComplete = document.getElementById('lblModeCompleteRefresh');
    
    [lblRefresh, lblDiscovery, lblComplete].forEach(l => {
        if (l) {
            l.style.borderColor = 'rgba(255,255,255,0.1)';
            l.style.background = 'rgba(255,255,255,0.02)';
        }
    });

    if (selectedMode === 'complete_refresh') {
        if (lblComplete) {
            lblComplete.style.borderColor = 'rgba(239,68,68,0.55)';
            lblComplete.style.background = 'rgba(239,68,68,0.1)';
        }
    } else if (selectedMode === 'refresh_stock') {
        if (lblRefresh) {
            lblRefresh.style.borderColor = 'rgba(197,160,89,0.35)';
            lblRefresh.style.background = 'rgba(197,160,89,0.06)';
        }
    } else {
        if (lblDiscovery) {
            lblDiscovery.style.borderColor = 'rgba(197,160,89,0.35)';
            lblDiscovery.style.background = 'rgba(197,160,89,0.06)';
        }
    }
    updateCoworkerButtonText();
}
window.handleCoworkerModeChange = handleCoworkerModeChange;

function openCategoryCompleteRefreshModal(cat = 'all') {
    openCzmCoworkerModal();
    const radComplete = document.querySelector('input[name="coworkerSyncMode"][value="complete_refresh"]');
    if (radComplete) {
        radComplete.checked = true;
    }
    const coworkerCat = document.getElementById('coworkerCategory');
    if (coworkerCat && cat) {
        coworkerCat.value = cat;
        if (coworkerCat.value !== cat) {
            for (let i = 0; i < coworkerCat.options.length; i++) {
                if (coworkerCat.options[i].value.toLowerCase() === String(cat).toLowerCase()) {
                    coworkerCat.selectedIndex = i;
                    break;
                }
            }
        }
    }
    const directSelect = document.getElementById('completeRefreshCategoryDirect');
    if (directSelect && cat) {
        directSelect.value = cat;
    }
    handleCoworkerModeChange();
    handleCoworkerCategoryChange();
}
window.openCategoryCompleteRefreshModal = openCategoryCompleteRefreshModal;

function handleBannerCategoryChange() {
    const bannerCat = document.getElementById('bannerCompleteRefreshCat')?.value || 'all';
    const catSelect = document.getElementById('bannerCompleteRefreshCat');
    const catText = (catSelect && catSelect.selectedIndex >= 0) ? catSelect.options[catSelect.selectedIndex].text.split('(')[0].replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim() : '';
    const btnText = document.getElementById('btnBannerCompleteRefreshText');
    const desc = document.getElementById('bannerRefreshDescription');
    const badge = document.getElementById('bannerRefreshModeBadge');

    if (bannerCat && bannerCat !== 'all') {
        if (btnText) btnText.textContent = `Start Complete Refresh (${catText})`;
        if (badge) {
            badge.textContent = `CATEGORY WIPE & RELOAD: ${catText.toUpperCase()}`;
            badge.style.background = 'rgba(239,68,68,0.25)';
            badge.style.color = '#fca5a5';
        }
        if (desc) {
            desc.innerHTML = `Wipes and replaces only pieces belonging to <strong>${catText}</strong> from CZMakers with fresh wholesale pricing (2.2x markup), photos, and videos. <strong>All other categories, past customer orders, and customer accounts remain 100% untouched.</strong>`;
        }
    } else {
        if (btnText) btnText.textContent = 'Start Complete Refresh (All Products)';
        if (badge) {
            badge.textContent = 'ENTIRE CATALOG WIPE & RELOAD';
            badge.style.background = 'rgba(239,68,68,0.3)';
            badge.style.color = '#fca5a5';
        }
        if (desc) {
            desc.innerHTML = 'Wipes all existing products from catalog & inventory, then performs a complete fresh reload of all pieces from czmakers.com across all 32 categories. Customer accounts & past orders remain 100% untouched.';
        }
    }
}
window.handleBannerCategoryChange = handleBannerCategoryChange;

function confirmCompleteStockRefresh(targetCategory = null) {
    const bannerCat = document.getElementById('bannerCompleteRefreshCat')?.value;
    const modalCat = document.getElementById('coworkerCategory')?.value;
    const cat = targetCategory || bannerCat || modalCat || 'all';
    
    let catDisplayName = 'All Categories';
    const catSelect = document.getElementById('bannerCompleteRefreshCat') || document.getElementById('coworkerCategory');
    if (catSelect && cat && cat !== 'all') {
        for (let i = 0; i < catSelect.options.length; i++) {
            if (catSelect.options[i].value === cat) {
                catDisplayName = catSelect.options[i].text.split('(')[0].replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
                break;
            }
        }
        if (catDisplayName === 'All Categories') catDisplayName = cat.toUpperCase();
    }

    let confirmMsg = '';
    if (cat && cat !== 'all') {
        confirmMsg = 
            `⚠️ CATEGORY COMPLETE STOCK REFRESH CONFIRMATION\n\n` +
            `This action will:\n` +
            `1. Delete only existing products in '${catDisplayName}' from the database.\n` +
            `2. Perform a complete, fresh loading of '${catDisplayName}' pieces directly from CZMakers.\n` +
            `3. Accurately assign sub-categories, photos, videos, and apply 2.2x retail pricing.\n\n` +
            `🛡️ ZERO DATA LOSS GUARANTEE:\n` +
            `All other categories, customer accounts, and past orders are 100% PRESERVED.\n\n` +
            `Do you want to proceed with Complete Refresh for '${catDisplayName}'?`;
    } else {
        confirmMsg = 
            `⚠️ COMPLETE STOCK REFRESH CONFIRMATION (ALL PRODUCTS)\n\n` +
            `This action will:\n` +
            `1. DELETE ALL current products from the catalog and inventory database.\n` +
            `2. Perform a complete, fresh loading of all products directly from CZMakers across all 32 categories.\n` +
            `3. Accurately place every piece under its appropriate Category, Sub-Category, and price mappings.\n\n` +
            `🛡️ EXCLUSIVE DATA GUARANTEE:\n` +
            `All customer accounts and past order records will remain 100% preserved.\n\n` +
            `Do you want to proceed with the Complete Stock Refresh for ALL categories?`;
    }

    const confirmed = confirm(confirmMsg);
    if (!confirmed) return;

    openCzmCoworkerModal();
    const radComplete = document.querySelector('input[name="coworkerSyncMode"][value="complete_refresh"]');
    if (radComplete) {
        radComplete.checked = true;
    }
    const coworkerCat = document.getElementById('coworkerCategory');
    if (coworkerCat) {
        coworkerCat.value = cat;
    }
    handleCoworkerModeChange();
    handleCoworkerCategoryChange();
    startCzmCoworkerAgent(true);
}
window.confirmCompleteStockRefresh = confirmCompleteStockRefresh;

async function startCzmCoworkerAgent(skipConfirm = false) {
    const mode = document.querySelector('input[name="coworkerSyncMode"]:checked')?.value || 'full_discovery';
    const category = (mode === 'complete_refresh' && document.getElementById('completeRefreshCategoryDirect')?.value)
        ? document.getElementById('completeRefreshCategoryDirect').value
        : (document.getElementById('coworkerCategory')?.value || 'all');
    const catSelect = (mode === 'complete_refresh' && document.getElementById('completeRefreshCategoryDirect'))
        ? document.getElementById('completeRefreshCategoryDirect')
        : document.getElementById('coworkerCategory');
    const catText = (catSelect && catSelect.selectedIndex >= 0) ? catSelect.options[catSelect.selectedIndex].text.split('(')[0].replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim() : category;
    const maxPages = parseInt(document.getElementById('coworkerMaxPages')?.value || '0', 10);
    const removeMissing = false; // Always preserve existing stock; unmatched pieces marked Out of Stock

    if (mode === 'complete_refresh' && !skipConfirm) {
        let confirmMsg = '';
        if (category && category !== 'all') {
            confirmMsg = `⚠️ CATEGORY COMPLETE STOCK REFRESH CONFIRMATION\n\nThis will wipe and fresh-reload pieces in '${catText}' from CZMakers without touching other categories.\nAll other categories, past customer orders, and accounts are 100% preserved.\n\nDo you want to continue?`;
        } else {
            confirmMsg = "⚠️ COMPLETE STOCK REFRESH CONFIRMATION\n\nThis will delete ALL existing products in the store and perform a fresh, full loading from CZMakers across all 32 categories.\nAll customer accounts and past order records are 100% safe.\n\nDo you want to continue?";
        }
        const confirmed = confirm(confirmMsg);
        if (!confirmed) return;
    }

    const btnStart = document.getElementById('btnStartCoworker');
    const btnStop = document.getElementById('btnStopCoworker');

    if (btnStart) {
        btnStart.disabled = true;
        btnStart.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Launching...';
    }

    try {
        const markUnmatchedOos = document.getElementById('coworkerMarkOos') ? document.getElementById('coworkerMarkOos').checked : true;
        const res = await fetch('/api/admin/czm-agent/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                mode,
                category,
                maxPages,
                removeMissing,
                verifyUnseen: (mode === 'full_discovery'),
                wipeProducts: (mode === 'complete_refresh'),
                markUnmatchedOos: markUnmatchedOos
            })
        });
        const data = await res.json();
        if (data.success) {
            showToast(data.message || "🤖 CZMakers Stock & Pricing Co-Worker started!", "info");
            if (btnStart) btnStart.style.display = 'none';
            if (btnStop) btnStop.style.display = 'inline-flex';

            if (!coworkerPollInterval) {
                coworkerPollInterval = setInterval(fetchCoworkerStatus, 1500);
            }
            setTimeout(fetchCoworkerStatus, 300);
        } else {
            showToast("Error starting agent: " + (data.error || "Unknown error"));
            if (btnStart) {
                btnStart.disabled = false;
                updateCoworkerButtonText();
            }
        }
    } catch (err) {
        showToast("Failed to connect to server: " + err.message);
        if (btnStart) {
            btnStart.disabled = false;
            updateCoworkerButtonText();
        }
    }
}
window.startCzmCoworkerAgent = startCzmCoworkerAgent;

async function stopCzmCoworkerAgent() {
    const btnStop = document.getElementById('btnStopCoworker');
    if (btnStop) {
        btnStop.disabled = true;
        btnStop.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Stopping...';
    }

    try {
        const res = await fetch('/api/admin/czm-agent/stop', { method: 'POST' });
        const data = await res.json();
        showToast(data.message || "Stop signal sent to co-worker agent.");
    } catch (err) {
        showToast("Error stopping agent: " + err.message);
    } finally {
        if (btnStop) {
            btnStop.disabled = false;
            btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> Stop Agent';
        }
    }
}
window.stopCzmCoworkerAgent = stopCzmCoworkerAgent;

async function fetchCoworkerStatus() {
    try {
        const res = await fetch('/api/admin/czm-agent/status');
        const data = await res.json();

        const badge = document.getElementById('coworkerStatusBadge');
        const stepText = document.getElementById('coworkerCurrentStepText');
        const pctText = document.getElementById('coworkerProgressPercent');
        const pBar = document.getElementById('coworkerProgressBar');
        const durationText = document.getElementById('coworkerDurationText');
        const terminal = document.getElementById('coworkerTerminalLogs');
        const lastSync = document.getElementById('coworkerLastSyncTime');
        const authEmailEl = document.getElementById('coworkerAuthEmail');

        if (authEmailEl) {
            authEmailEl.textContent = data.authenticatedUser || (data.stats && data.stats.authenticatedUser) || 'sonal.belchada@gmail.com';
        }
        if (data.schedule && typeof populateCzmScheduleUi === 'function') {
            populateCzmScheduleUi(data.schedule);
        }

        const mScanned = document.getElementById('metricScanned');
        const mUpdated = document.getElementById('metricUpdated');
        const mAdded = document.getElementById('metricAdded');
        const mOOS = document.getElementById('metricOutOfStock');

        const btnStart = document.getElementById('btnStartCoworker');
        const btnStop = document.getElementById('btnStopCoworker');

        const stats = data.stats || {};
        if (mScanned) mScanned.textContent = stats.scanned || 0;
        if (mUpdated) mUpdated.textContent = stats.updated || 0;
        if (mAdded) mAdded.textContent = stats.added || 0;
        if (mOOS) mOOS.textContent = stats.outOfStock || 0;


        if (durationText && data.durationSeconds !== undefined) {
            durationText.textContent = `Duration: ${data.durationSeconds}s`;
        }

        if (data.updatedAt && lastSync) {
            try {
                lastSync.textContent = new Date(data.updatedAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit', minute: '2-digit', second: '2-digit'
                });
            } catch (e) {
                lastSync.textContent = data.updatedAt;
            }
        }

        // Terminal logs
        if (terminal && Array.isArray(data.recentLogs) && data.recentLogs.length) {
            terminal.innerHTML = data.recentLogs.map(line => {
                let color = '#d4d4d8';
                if (line.includes('✓') || line.includes('🎉')) color = '#86efac';
                else if (line.includes('⚠') || line.includes('🔴')) color = '#fca5a5';
                else if (line.includes('📂') || line.includes('🤖')) color = '#fef08a';
                const safeLine = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                return `<div style="margin-bottom: 2px; color: ${color};">${safeLine}</div>`;
            }).join('');
            terminal.scrollTop = terminal.scrollHeight;
        }

        if (stepText) stepText.textContent = data.step || 'Idle';

        // Status & buttons
        if (data.status === 'running') {
            window._coworkerJustCompleted = false;
            window._coworkerJustFailed = false;
            if (pBar) pBar.style.background = '';
            if (badge) {
                badge.style.background = 'rgba(234,179,8,0.15)';
                badge.style.color = '#facc15';
                badge.style.borderColor = 'rgba(234,179,8,0.3)';
                badge.innerHTML = `<i class="fa-solid fa-spinner fa-spin" style="margin-right: 4px;"></i> Syncing (${data.currentCategory || 'Starting'})...`;
            }
            if (btnStart) btnStart.style.display = 'none';
            if (btnStop) {
                btnStop.style.display = 'inline-flex';
                btnStop.disabled = false;
                btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> Stop Agent';
            }

            // Calculate progress estimate
            let progress = 10;
            if (data.currentCategory && data.totalCategories) {
                const catIdx = ['necklaces', 'choker-necklaces', 'traditional-necklaces', 'earrings', 'jhumka-earrings', 'finger-rings', 'pendants', 'wristwear'].findIndex(k => k.toLowerCase() === (data.currentCategory || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''));
                const curIdx = catIdx >= 0 ? catIdx : Math.min(8, Math.floor(stats.scanned / 80));
                progress = Math.min(95, Math.max(10, Math.round(((curIdx + 1) / 10) * 90)));
            }
            if (pBar) pBar.style.width = `${progress}%`;
            if (pctText) pctText.textContent = `${progress}%`;
        } else {
            // Completed, stopped, failed, or idle
            if (btnStart) {
                btnStart.style.display = 'inline-flex';
                btnStart.disabled = false;
                updateCoworkerButtonText();
            }
            if (btnStop) btnStop.style.display = 'none';

            if (data.status === 'completed') {
                if (pBar) pBar.style.background = '';
                if (badge) {
                    badge.style.background = 'rgba(34,197,94,0.15)';
                    badge.style.color = '#4ade80';
                    badge.style.borderColor = 'rgba(34,197,94,0.3)';
                    badge.innerHTML = `<i class="fa-solid fa-circle-check" style="margin-right: 4px;"></i> Completed`;
                }
                if (pBar) pBar.style.width = '100%';
                if (pctText) pctText.textContent = '100%';
                if (!window._coworkerJustCompleted) {
                    window._coworkerJustCompleted = true;
                    (async () => {
                        if (typeof fetchInventory === 'function') await fetchInventory();
                        if (typeof loadStoreData === 'function') await loadStoreData();
                        if (typeof updateProductSubCategoryOptions === 'function') updateProductSubCategoryOptions();
                        if (typeof renderProductsTable === 'function') renderProductsTable();
                        if (typeof updateInventorySubCategoryOptions === 'function') updateInventorySubCategoryOptions();
                        if (typeof handleInventoryFilter === 'function') handleInventoryFilter(false);
                        if (typeof showToast === 'function') {
                            showToast("✓ Stock & Sub-Categories Refreshed! Inventory and Product Catalog updated with live data.", "success");
                        }
                    })();
                }
            } else if (data.status === 'stopped') {
                if (pBar) pBar.style.background = '';
                if (badge) {
                    badge.style.background = 'rgba(239,68,68,0.15)';
                    badge.style.color = '#f87171';
                    badge.style.borderColor = 'rgba(239,68,68,0.3)';
                    badge.innerHTML = `<i class="fa-solid fa-circle-stop" style="margin-right: 4px;"></i> Stopped`;
                }
            } else if (data.status === 'failed') {
                if (badge) {
                    badge.style.background = 'rgba(239,68,68,0.2)';
                    badge.style.color = '#ef4444';
                    badge.style.borderColor = 'rgba(239,68,68,0.4)';
                    badge.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="margin-right: 4px;"></i> Failed (Catalog Preserved)`;
                }
                if (pBar) {
                    pBar.style.width = '100%';
                    pBar.style.background = '#ef4444';
                }
                if (pctText) pctText.textContent = 'Aborted';
                if (!window._coworkerJustFailed) {
                    window._coworkerJustFailed = true;
                    if (typeof showToast === 'function') {
                        showToast(data.message || "Sync aborted: 0 products retrieved from supplier. Existing catalog was 100% preserved.", "error");
                    }
                }
            } else {
                if (badge) {
                    badge.style.background = 'rgba(34,197,94,0.15)';
                    badge.style.color = '#4ade80';
                    badge.style.borderColor = 'rgba(34,197,94,0.3)';
                    badge.innerHTML = `<i class="fa-solid fa-circle" style="font-size: 0.5rem; margin-right: 4px;"></i> Ready`;
                }
                if (pBar) {
                    pBar.style.width = '0%';
                    pBar.style.background = '';
                }
                if (pctText) pctText.textContent = '0%';
            }
        }
    } catch (e) {
        console.warn("Error fetching coworker status:", e);
    }
}

function populateCzmScheduleUi(sched) {
    if (!sched) return;
    if (!storeData.settings) storeData.settings = {};
    storeData.settings.czmStockSchedule = sched;

    const enabledEl = document.getElementById('czmSchedEnabled');
    const modalEnabledEl = document.getElementById('modalCzmSchedEnabled');
    const modeEl = document.getElementById('czmSchedMode');
    const dailyTimeEl = document.getElementById('czmSchedDailyTime');
    const modalDailyTimeEl = document.getElementById('modalCzmSchedDailyTime');
    const intervalEl = document.getElementById('czmSchedIntervalHours');
    const syncModeEl = document.getElementById('czmSchedSyncMode');
    const catEl = document.getElementById('czmSchedCategory');
    const lastRunLabel = document.getElementById('czmSchedLastRunLabel');
    const lastSourceBadge = document.getElementById('czmSchedLastSourceBadge');
    const nextLabel = document.getElementById('czmSchedNextLabel');
    const modalNextLabel = document.getElementById('modalCzmSchedNextLabel');

    const isEn = sched.autoRefreshEnabled !== false;
    if (enabledEl) enabledEl.checked = isEn;
    if (modalEnabledEl) modalEnabledEl.checked = isEn;
    if (modeEl) modeEl.value = sched.scheduleMode || 'daily_time';
    if (dailyTimeEl) dailyTimeEl.value = sched.dailyTime || '00:00';
    if (modalDailyTimeEl) modalDailyTimeEl.value = sched.dailyTime || '00:00';
    if (intervalEl) intervalEl.value = String(sched.intervalHours || 24);
    if (syncModeEl) syncModeEl.value = sched.syncMode || 'full_discovery';
    if (catEl) catEl.value = sched.category || 'all';

    onCzmScheduleUiChange('sync');

    if (sched.nextScheduledRunLabel && isEn) {
        if (nextLabel) nextLabel.textContent = `Next Auto-Refresh: ${sched.nextScheduledRunLabel}`;
        if (modalNextLabel) modalNextLabel.textContent = `Next: ${sched.nextScheduledRunLabel}`;
    }

    if (lastRunLabel) {
        if (sched.lastRunIST) {
            lastRunLabel.textContent = `Last stock refresh: ${sched.lastRunIST}`;
        } else if (sched.lastRunAt) {
            lastRunLabel.textContent = `Last stock refresh: ${new Date(sched.lastRunAt).toLocaleString('en-IN')}`;
        } else {
            lastRunLabel.textContent = 'Last stock refresh: Scheduled for 12:00 AM Midnight IST';
        }
    }

    if (lastSourceBadge) {
        if (sched.lastRunSource) {
            lastSourceBadge.style.display = 'inline-block';
            lastSourceBadge.textContent = sched.lastRunSource;
        } else {
            lastSourceBadge.style.display = 'none';
        }
    }
}

function onCzmScheduleUiChange(source) {
    const pageEnEl = document.getElementById('czmSchedEnabled');
    const modalEnEl = document.getElementById('modalCzmSchedEnabled');
    const pageTimeEl = document.getElementById('czmSchedDailyTime');
    const modalTimeEl = document.getElementById('modalCzmSchedDailyTime');

    if (source === 'modal') {
        if (pageEnEl && modalEnEl) pageEnEl.checked = modalEnEl.checked;
        if (pageTimeEl && modalTimeEl) pageTimeEl.value = modalTimeEl.value;
    } else if (source === 'page') {
        if (modalEnEl && pageEnEl) modalEnEl.checked = pageEnEl.checked;
        if (modalTimeEl && pageTimeEl) modalTimeEl.value = pageTimeEl.value;
    }

    const enabled = pageEnEl ? pageEnEl.checked : (modalEnEl ? modalEnEl.checked : true);
    const mode = document.getElementById('czmSchedMode')?.value || 'daily_time';
    const dailyTimeVal = pageTimeEl?.value || modalTimeEl?.value || '00:00';
    const intervalVal = document.getElementById('czmSchedIntervalHours')?.value || '24';

    const fieldsWrap = document.getElementById('czmSchedFieldsWrap');
    const dailyGroup = document.getElementById('czmSchedDailyTimeGroup');
    const intervalGroup = document.getElementById('czmSchedIntervalGroup');
    const nextBadge = document.getElementById('czmSchedNextBadge');
    const nextLabel = document.getElementById('czmSchedNextLabel');
    const modalNextLabel = document.getElementById('modalCzmSchedNextLabel');

    if (fieldsWrap) {
        fieldsWrap.style.opacity = enabled ? '1' : '0.45';
        fieldsWrap.style.pointerEvents = enabled ? 'auto' : 'none';
    }
    if (dailyGroup) dailyGroup.style.display = mode === 'daily_time' ? '' : 'none';
    if (intervalGroup) intervalGroup.style.display = mode === 'interval' ? '' : 'none';

    if (!enabled) {
        if (nextBadge) {
            nextBadge.style.background = 'rgba(245, 158, 11, 0.14)';
            nextBadge.style.color = '#fbbf24';
            nextBadge.style.borderColor = 'rgba(245, 158, 11, 0.35)';
        }
        if (nextLabel) nextLabel.textContent = 'Auto-Refresh Paused (Manual Only)';
        if (modalNextLabel) modalNextLabel.textContent = 'Auto-Refresh Paused';
    } else {
        if (nextBadge) {
            nextBadge.style.background = 'rgba(16, 185, 129, 0.16)';
            nextBadge.style.color = '#34d399';
            nextBadge.style.borderColor = 'rgba(16, 185, 129, 0.35)';
        }
        if (mode === 'daily_time') {
            const [hh, mm] = dailyTimeVal.split(':').map(n => parseInt(n || '0', 10));
            const suffix = hh >= 12 ? 'PM' : 'AM';
            const h12 = String(hh % 12 || 12).padStart(2, '0');
            const mStr = String(mm || 0).padStart(2, '0');
            const midnightTag = (hh === 0 && mm === 0) ? ' Midnight' : '';
            const txt = `Daily at ${h12}:${mStr} ${suffix}${midnightTag} IST`;
            if (nextLabel) nextLabel.textContent = `Next Auto-Refresh: ${txt}`;
            if (modalNextLabel) modalNextLabel.textContent = `Next: ${txt}`;
        } else {
            if (nextLabel) nextLabel.textContent = `Next Auto-Refresh: Every ${intervalVal} Hours`;
            if (modalNextLabel) modalNextLabel.textContent = `Next: Every ${intervalVal} Hours`;
        }
    }
}

async function loadCzmStockSchedule() {
    try {
        const res = await fetch('/api/admin/czm-agent/schedule');
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.schedule) {
            populateCzmScheduleUi(data.schedule);
        }
    } catch (e) {
        console.warn("Could not load CZM stock schedule:", e);
    }
}

async function saveCzmStockSchedule(source) {
    if (source === 'modal') {
        onCzmScheduleUiChange('modal');
    } else {
        onCzmScheduleUiChange('page');
    }
    const autoRefreshEnabled = document.getElementById('czmSchedEnabled')?.checked ?? true;
    const scheduleMode = document.getElementById('czmSchedMode')?.value || 'daily_time';
    const dailyTime = document.getElementById('czmSchedDailyTime')?.value || '00:00';
    const intervalHours = parseInt(document.getElementById('czmSchedIntervalHours')?.value || '24', 10) || 24;
    const syncMode = document.getElementById('czmSchedSyncMode')?.value || 'full_discovery';
    const category = document.getElementById('czmSchedCategory')?.value || 'all';

    try {
        const res = await fetch('/api/admin/czm-agent/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                autoRefreshEnabled,
                scheduleMode,
                dailyTime,
                timezone: 'Asia/Kolkata',
                intervalHours,
                syncMode,
                category,
                maxPages: 0,
                markUnmatchedOos: true
            })
        });
        const data = await res.json();
        if (data && data.success) {
            if (data.schedule) populateCzmScheduleUi(data.schedule);
            showToast(data.message || `Inventory daily ${dailyTime} IST auto-refresh schedule saved!`);
        } else {
            showToast(data.error || "Failed to save schedule", "error");
        }
    } catch (e) {
        showToast("Error saving schedule", "error");
    }
}

window.onCzmScheduleUiChange = onCzmScheduleUiChange;
window.loadCzmStockSchedule = loadCzmStockSchedule;
window.saveCzmStockSchedule = saveCzmStockSchedule;
window.fetchCoworkerStatus = fetchCoworkerStatus;
window.renderSubCategoryOptionsForSelect = renderSubCategoryOptionsForSelect;
window.changeProductCategory = changeProductCategory;
window.changeProductSubCategory = changeProductSubCategory;
window.quickEditSubCategoryCustom = quickEditSubCategoryCustom;
window.onBulkCategoryChange = onBulkCategoryChange;
window.applyBulkCategoryChange = applyBulkCategoryChange;
window.populateModalSubCategory = populateModalSubCategory;
window.handleModalCategoryChange = handleModalCategoryChange;
window.handleModalSubCategorySelectChange = handleModalSubCategorySelectChange;

// ============================================================================
// AI MODEL & MULTI-ANGLE PHOTOSHOOT STUDIO AGENT CONTROLLER
// ============================================================================
let aiStudioSelectedIds = new Set();
let aiStudioActiveProdId = null;
let aiStudioGeneratedByProduct = {}; // { [prodId]: Array<{angle, angleLabel, description, url, persona, lighting}> }
let aiStudioIsGenerating = false;

async function initAiStudioPanel() {
    loadAiStudioConfig();
    const prods = storeData?.products || [];
    if (aiStudioSelectedIds.size === 0 && prods.length > 0) {
        const firstInStock = prods.find(p => !(p.disabled == 1 || p.active === false || p.stockStatus === 'Out of Stock')) || prods[0];
        if (firstInStock && firstInStock.id) {
            aiStudioSelectedIds.add(String(firstInStock.id));
            aiStudioActiveProdId = String(firstInStock.id);
        }
    }
    renderAiStudioProductPicker();
    renderAiStudioSelectedQueue();
    renderAiStudioActiveWorkspace();
}

function toggleAiStudioConfigDrawer() {
    const drawer = document.getElementById('aiStudioConfigDrawer');
    if (!drawer) return;
    drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
}

async function loadAiStudioConfig() {
    try {
        const res = await fetch('/api/admin/ai-studio/config');
        if (!res.ok) return;
        const data = await res.json();
        const engSel = document.getElementById('aiStudioEngineSelect');
        if (engSel && data.engine) engSel.value = data.engine;
        const gemInput = document.getElementById('aiStudioGeminiKey');
        if (gemInput && data.geminiKeyMasked) gemInput.value = data.geminiKeyMasked;
        const oaiInput = document.getElementById('aiStudioOpenaiKey');
        if (oaiInput && data.openaiKeyMasked) oaiInput.value = data.openaiKeyMasked;
    } catch (e) {
        console.warn("Could not load AI Studio config:", e);
    }
}

async function saveAiStudioConfig() {
    const engSel = document.getElementById('aiStudioEngineSelect');
    const gemInput = document.getElementById('aiStudioGeminiKey');
    const oaiInput = document.getElementById('aiStudioOpenaiKey');
    const payload = {
        engine: engSel ? engSel.value : 'hybrid_studio',
        geminiKey: gemInput ? gemInput.value.trim() : '',
        openaiKey: oaiInput ? oaiInput.value.trim() : ''
    };
    try {
        const res = await fetch('/api/admin/ai-studio/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
            showToast(data.message || "AI Studio configuration saved!");
            loadAiStudioConfig();
        } else {
            showToast(data.error || "Failed to save AI Studio config", "error");
        }
    } catch (e) {
        showToast("Error saving AI Studio settings", "error");
    }
}

function renderAiStudioProductPicker() {
    const container = document.getElementById('aiStudioProductPickerList');
    if (!container) return;
    const searchVal = (document.getElementById('aiStudioProdSearch')?.value || '').trim().toLowerCase();
    const catVal = (document.getElementById('aiStudioCatFilter')?.value || 'all').toLowerCase();

    let list = [...(storeData?.products || [])];
    if (catVal !== 'all') {
        list = list.filter(p => (p.category || '').toLowerCase() === catVal);
    }
    if (searchVal) {
        list = list.filter(p =>
            (p.name && p.name.toLowerCase().includes(searchVal)) ||
            (p.sku && p.sku.toLowerCase().includes(searchVal)) ||
            (p.id && String(p.id).toLowerCase().includes(searchVal)) ||
            (p.subCategory && p.subCategory.toLowerCase().includes(searchVal))
        );
    }

    // Show top 60 matching items for snappy scrolling
    const slice = list.slice(0, 60);
    if (slice.length === 0) {
        container.innerHTML = `<div style="padding: 18px; text-align: center; color: var(--admin-text-muted); font-size: 0.82rem;">No matching pieces found.</div>`;
        return;
    }

    container.innerHTML = slice.map(p => {
        const pid = String(p.id);
        const isSel = aiStudioSelectedIds.has(pid);
        const isAct = aiStudioActiveProdId === pid;
        const thumb = getOptimizedImgUrl(p.primaryImg || (p.images && p.images[0]?.url) || '');
        const hasGen = (aiStudioGeneratedByProduct[pid] && aiStudioGeneratedByProduct[pid].length > 0);
        return `
        <div onclick="toggleAiStudioProduct('${pid}')" style="display: flex; align-items: center; gap: 10px; padding: 7px 9px; border-radius: 7px; cursor: pointer; background: ${isAct ? 'rgba(197, 160, 89, 0.22)' : (isSel ? 'rgba(197, 160, 89, 0.1)' : 'rgba(255,255,255,0.02)')}; border: 1px solid ${isSel ? 'rgba(197, 160, 89, 0.5)' : 'rgba(255,255,255,0.05)'}; transition: all 0.15s;">
            <input type="checkbox" ${isSel ? 'checked' : ''} onclick="event.stopPropagation(); toggleAiStudioProduct('${pid}')" style="accent-color: var(--gold); cursor: pointer;">
            <img src="${thumb}" alt="" style="width: 36px; height: 36px; border-radius: 5px; object-fit: cover; border: 1px solid rgba(255,255,255,0.12); flex-shrink: 0;" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
            <div style="flex: 1; min-width: 0;">
                <div style="font-size: 0.82rem; font-weight: 600; color: #f4f4f5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${(p.name || '').replace(/</g, '&lt;')}</div>
                <div style="font-size: 0.72rem; color: var(--admin-text-muted); display: flex; gap: 6px; align-items: center;">
                    <span>${p.sku || p.id}</span>
                    <span>•</span>
                    <span style="text-transform: capitalize; color: var(--gold-light);">${p.category || 'Jewellery'}</span>
                    ${hasGen ? `<span style="color: #4ade80; font-weight: 600;"><i class="fa-solid fa-check-circle"></i> ${aiStudioGeneratedByProduct[pid].length} Angles</span>` : ''}
                </div>
            </div>
        </div>
        `;
    }).join('');

}

function renderAiStudioSelectedQueue() {
    const queueBox = document.getElementById('aiStudioSelectedQueue');
    const countEl = document.getElementById('aiStudioSelectedCount');
    if (countEl) countEl.textContent = aiStudioSelectedIds.size;
    if (!queueBox) return;

    if (aiStudioSelectedIds.size === 0) {
        queueBox.innerHTML = `<span style="font-size: 0.78rem; color: var(--admin-text-muted);">Click products below or use "Generate Model Angles" from Product Catalog.</span>`;
        return;
    }

    const prods = storeData?.products || [];
    const html = Array.from(aiStudioSelectedIds).map(pid => {
        const p = prods.find(item => String(item.id) === String(pid));
        if (!p) return '';
        const isAct = String(aiStudioActiveProdId) === String(pid);
        const thumb = getOptimizedImgUrl(p.primaryImg || '');
        return `
        <div onclick="setActiveAiStudioProduct('${pid}')" style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; cursor: pointer; font-size: 0.76rem; background: ${isAct ? 'rgba(197, 160, 89, 0.28)' : 'rgba(255,255,255,0.06)'}; border: 1px solid ${isAct ? 'var(--gold)' : 'rgba(255,255,255,0.12)'}; color: #fff;">
            <img src="${thumb}" style="width: 20px; height: 20px; border-radius: 3px; object-fit: cover;" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
            <span style="max-width: 115px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: ${isAct ? '700' : '500'};">${(p.name || p.id).replace(/</g, '&lt;')}</span>
            <i class="fa-solid fa-xmark" onclick="event.stopPropagation(); removeAiStudioProduct('${pid}')" style="color: #f87171; font-size: 0.72rem; padding-left: 2px;" title="Remove from queue"></i>
        </div>
        `;
    }).join('');
    queueBox.innerHTML = html;
}

function toggleAiStudioProduct(prodId) {
    const pid = String(prodId);
    if (aiStudioSelectedIds.has(pid)) {
        if (aiStudioActiveProdId !== pid) {
            aiStudioActiveProdId = pid;
        } else {
            aiStudioSelectedIds.delete(pid);
            const remaining = Array.from(aiStudioSelectedIds);
            aiStudioActiveProdId = remaining.length > 0 ? remaining[0] : null;
        }
    } else {
        aiStudioSelectedIds.add(pid);
        aiStudioActiveProdId = pid;
    }
    renderAiStudioProductPicker();
    renderAiStudioSelectedQueue();
    renderAiStudioActiveWorkspace();
}

function removeAiStudioProduct(prodId) {
    const pid = String(prodId);
    aiStudioSelectedIds.delete(pid);
    if (aiStudioActiveProdId === pid) {
        const remaining = Array.from(aiStudioSelectedIds);
        aiStudioActiveProdId = remaining.length > 0 ? remaining[0] : null;
    }
    renderAiStudioProductPicker();
    renderAiStudioSelectedQueue();
    renderAiStudioActiveWorkspace();
}

function clearAiStudioSelection() {
    aiStudioSelectedIds.clear();
    aiStudioActiveProdId = null;
    renderAiStudioProductPicker();
    renderAiStudioSelectedQueue();
    renderAiStudioActiveWorkspace();
}

function setActiveAiStudioProduct(prodId) {
    aiStudioActiveProdId = String(prodId);
    renderAiStudioProductPicker();
    renderAiStudioSelectedQueue();
    renderAiStudioActiveWorkspace();
}

function openAiStudioForProduct(prodId) {
    const pid = String(prodId);
    aiStudioSelectedIds.add(pid);
    aiStudioActiveProdId = pid;
    switchTab('ai-studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function launchAiStudioWithSelectedProducts() {
    if (typeof adminSelectedProductIds !== 'undefined' && adminSelectedProductIds.size > 0) {
        aiStudioSelectedIds = new Set(Array.from(adminSelectedProductIds).map(String));
        aiStudioActiveProdId = Array.from(aiStudioSelectedIds)[0];
    }
    switchTab('ai-studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleAllAiStudioAngles() {
    const boxes = document.querySelectorAll('.ai-angle-checkbox');
    const allChecked = Array.from(boxes).every(b => b.checked);
    boxes.forEach(b => { b.checked = !allChecked; });
}

function renderAiStudioActiveWorkspace() {
    const prods = storeData?.products || [];
    const activeProd = prods.find(p => String(p.id) === String(aiStudioActiveProdId));

    const refThumb = document.getElementById('aiStudioActiveRefThumb');
    const refName = document.getElementById('aiStudioActiveRefName');
    const refMeta = document.getElementById('aiStudioActiveRefMeta');
    const btnSaveAll = document.getElementById('btnAiSaveAllToGallery');
    const grid = document.getElementById('aiStudioResultsGrid');

    if (!activeProd) {
        if (refThumb) refThumb.src = 'assets/placeholder-jewelry.svg';
        if (refName) refName.textContent = 'Select a product from the left panel to begin';
        if (refMeta) refMeta.textContent = 'SKU: — • Category: — • Existing Gallery Photos: 0';
        if (btnSaveAll) btnSaveAll.style.display = 'none';
        if (grid) {
            grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 64px 24px; border: 1px dashed rgba(197, 160, 89, 0.25); border-radius: 12px; background: rgba(255,255,255,0.015);">
                <div style="width: 64px; height: 64px; border-radius: 50%; background: rgba(197, 160, 89, 0.12); border: 1px solid rgba(197, 160, 89, 0.35); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px auto;">
                    <i class="fa-solid fa-camera-retro" style="font-size: 1.6rem; color: var(--gold);"></i>
                </div>
                <h4 style="margin: 0 0 6px 0; color: #f4f4f5; font-size: 1.05rem;">Multi-Angle Model Photoshoot Canvas</h4>
                <p style="margin: 0 auto; max-width: 520px; color: var(--admin-text-muted); font-size: 0.85rem; line-height: 1.5;">
                    Select one or more jewellery pieces on the left, choose your preferred <strong>Model Persona</strong> and <strong>Camera Angles</strong> (Front 0°, 45° Three-Quarter, Macro Detail, 90° Side Profile), and click <strong>Generate Multi-Angle Model Photoshoot</strong>.
                </p>
            </div>`;
        }
        return;
    }

    const existingImgs = normalizeProductImages(activeProd);
    if (refThumb) refThumb.src = getOptimizedImgUrl(activeProd.primaryImg || (existingImgs[0]?.url || ''));
    if (refName) refName.textContent = activeProd.name || activeProd.id;
    if (refMeta) {
        refMeta.innerHTML = `SKU: <strong>${activeProd.sku || activeProd.id}</strong> • Category: <strong style="text-transform: capitalize; color: var(--gold-light);">${activeProd.category || 'Jewellery'}</strong> • Storefront Gallery: <strong>${existingImgs.length} photo(s)</strong>`;
    }

    const genList = aiStudioGeneratedByProduct[String(activeProd.id)] || [];
    if (btnSaveAll) {
        btnSaveAll.style.display = genList.length > 0 ? 'inline-flex' : 'none';
    }

    if (!grid) return;
    if (genList.length === 0) {
        grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 54px 24px; border: 1px dashed rgba(197, 160, 89, 0.3); border-radius: 12px; background: rgba(255,255,255,0.015);">
            <div style="width: 60px; height: 60px; border-radius: 50%; background: rgba(197, 160, 89, 0.14); border: 1px solid rgba(197, 160, 89, 0.4); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px auto;">
                <i class="fa-solid fa-wand-magic-sparkles" style="font-size: 1.5rem; color: var(--gold);"></i>
            </div>
            <h4 style="margin: 0 0 6px 0; color: #f4f4f5; font-size: 1.02rem;">Ready to Generate Model Angles for "${(activeProd.name || '').replace(/</g, '&lt;')}"</h4>
            <p style="margin: 0 auto 16px auto; max-width: 500px; color: var(--admin-text-muted); font-size: 0.84rem; line-height: 1.5;">
                Click <strong>Generate Multi-Angle Model Photoshoot</strong> on the left to synthesize Front (0°), Three-Quarter (45°), Close-Up Macro, and Side Silhouette (90°) model portraits wearing this piece.
            </p>
            <button type="button" class="btn-primary" onclick="runAiModelStudioAgent()" style="background: linear-gradient(135deg, #c5a059, #9a7332); color: #111; font-weight: 700; border: none; padding: 10px 20px;">
                <i class="fa-solid fa-wand-magic-sparkles"></i> Generate 4 Model Angles Now
            </button>
        </div>`;
        return;
    }

    grid.innerHTML = genList.map((item, idx) => {
        const alreadyInGallery = existingImgs.some(i => i.url === item.url);
        const isPrimary = activeProd.primaryImg === item.url;
        const isHover = activeProd.hoverImg === item.url;
        return `
        <div style="background: rgba(255,255,255,0.025); border: 1px solid ${alreadyInGallery ? 'rgba(34, 197, 94, 0.5)' : 'rgba(197, 160, 89, 0.3)'}; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 10px 28px rgba(0,0,0,0.28);">
            <div style="position: relative; aspect-ratio: 4 / 5; background: #141110; overflow: hidden;">
                <img src="${item.url}" alt="${(item.angleLabel || '').replace(/"/g, '&quot;')}" style="width: 100%; height: 100%; object-fit: cover; display: block; cursor: zoom-in;" onclick="window.open('${item.url}', '_blank')">
                <div style="position: absolute; top: 10px; left: 10px; background: rgba(15, 13, 12, 0.82); backdrop-filter: blur(6px); color: var(--gold-light); border: 1px solid rgba(197, 160, 89, 0.45); padding: 4px 10px; border-radius: 20px; font-size: 0.73rem; font-weight: 700; letter-spacing: 0.4px;">
                    <i class="fa-solid fa-camera" style="margin-right: 4px;"></i> ${item.angleLabel}
                </div>
                ${alreadyInGallery ? `
                <div style="position: absolute; top: 10px; right: 10px; background: rgba(22, 163, 74, 0.9); color: #fff; padding: 4px 9px; border-radius: 20px; font-size: 0.7rem; font-weight: 700;">
                    <i class="fa-solid fa-check"></i> ${isPrimary ? 'Primary Cover' : (isHover ? 'Hover Photo' : 'In Gallery')}
                </div>` : ''}
            </div>
            <div style="padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; flex: 1; justify-content: space-between;">
                <div>
                    <div style="font-size: 0.78rem; color: var(--admin-text-muted); line-height: 1.4;">${item.description || ''}</div>
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                    <button type="button" class="btn-secondary" onclick="addGeneratedAiImageToProduct('${activeProd.id}', '${item.url}', 'gallery')" style="flex: 1; font-size: 0.75rem; padding: 7px 10px; border-color: rgba(34, 197, 94, 0.5); color: #4ade80; background: rgba(34, 197, 94, 0.1);">
                        <i class="fa-solid fa-plus"></i> ${alreadyInGallery ? 'Added to Gallery' : 'Add to Gallery'}
                    </button>
                    <button type="button" class="btn-secondary" onclick="addGeneratedAiImageToProduct('${activeProd.id}', '${item.url}', 'hover')" style="font-size: 0.75rem; padding: 7px 10px; border-color: rgba(197, 160, 89, 0.45); color: var(--gold-light);" title="Set as Storefront Hover Flip Image">
                        <i class="fa-solid fa-wand-sparkles"></i> Set Hover
                    </button>
                    <button type="button" class="btn-secondary" onclick="addGeneratedAiImageToProduct('${activeProd.id}', '${item.url}', 'primary')" style="font-size: 0.75rem; padding: 7px 10px;" title="Set as Main Primary Product Image">
                        <i class="fa-solid fa-star"></i> Primary
                    </button>
                    <a href="${item.url}" download="soreva_${activeProd.id}_${item.angle}.jpg" class="btn-secondary" style="font-size: 0.75rem; padding: 7px 9px; text-decoration: none; display: inline-flex; align-items: center;" title="Download High-Res Studio Portrait">
                        <i class="fa-solid fa-download"></i>
                    </a>
                </div>
            </div>
        </div>
        `;
    }).join('');

}

async function runAiModelStudioAgent() {
    if (aiStudioIsGenerating) return;
    if (aiStudioSelectedIds.size === 0 && aiStudioActiveProdId) {
        aiStudioSelectedIds.add(String(aiStudioActiveProdId));
    }
    if (aiStudioSelectedIds.size === 0) {
        showToast("Please select at least one product from the left picker first", "error");
        return;
    }

    const checkedAngles = Array.from(document.querySelectorAll('.ai-angle-checkbox:checked')).map(cb => cb.value);
    if (checkedAngles.length === 0) {
        showToast("Please select at least one camera angle to generate", "error");
        return;
    }

    const persona = document.getElementById('aiStudioPersona')?.value || 'royal_bridal';
    const lighting = document.getElementById('aiStudioLighting')?.value || 'warm_gold';
    const customPrompt = document.getElementById('aiStudioCustomPrompt')?.value || '';

    const btnGen = document.getElementById('btnAiStudioGenerate');
    const statusBar = document.getElementById('aiStudioAgentStatusBar');
    const statusTitle = document.getElementById('aiStudioStatusTitle');
    const statusSub = document.getElementById('aiStudioStatusSub');
    const statusPct = document.getElementById('aiStudioStatusPct');
    const progressFill = document.getElementById('aiStudioProgressBar');

    aiStudioIsGenerating = true;
    if (btnGen) {
        btnGen.disabled = true;
        btnGen.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i> Synthesizing Studio Angles...`;
    }
    if (statusBar) statusBar.style.display = 'block';

    const queueIds = Array.from(aiStudioSelectedIds);
    const prods = storeData?.products || [];
    let completedCount = 0;

    try {
        for (let i = 0; i < queueIds.length; i++) {
            const pid = queueIds[i];
            const prodObj = prods.find(p => String(p.id) === String(pid));
            if (!prodObj) continue;

            aiStudioActiveProdId = pid;
            const pctStart = Math.round((i / queueIds.length) * 100);
            if (statusTitle) statusTitle.textContent = `AI Studio Agent: Rendering ${checkedAngles.length} Angles for "${prodObj.name}" (${i + 1}/${queueIds.length})...`;
            if (statusSub) statusSub.textContent = `Extracting faceted jewellery silhouette, perspective-warping across ${checkedAngles.join(', ')} angles & grading lighting...`;
            if (statusPct) statusPct.textContent = `${pctStart}%`;
            if (progressFill) progressFill.style.width = `${Math.max(12, pctStart)}%`;

            const res = await fetch('/api/admin/ai-studio/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    productId: pid,
                    product: prodObj,
                    angles: checkedAngles,
                    persona: persona,
                    lighting: lighting,
                    customPrompt: customPrompt
                })
            });
            const data = await res.json();
            if (res.ok && data.success && Array.isArray(data.generated)) {
                aiStudioGeneratedByProduct[pid] = data.generated;
                completedCount++;
                renderAiStudioActiveWorkspace();
                renderAiStudioProductPicker();
            } else {
                showToast(data.error || `Failed generating angles for ${prodObj.name}`, "error");
            }

            const pctDone = Math.round(((i + 1) / queueIds.length) * 100);
            if (statusPct) statusPct.textContent = `${pctDone}%`;
            if (progressFill) progressFill.style.width = `${pctDone}%`;
        }

        if (completedCount > 0) {
            showToast(`✨ Generated multi-angle model photos for ${completedCount} product(s)!`);
        }
    } catch (err) {
        console.error("AI Studio Agent error:", err);
        showToast("Error communicating with AI Studio Agent", "error");
    } finally {
        aiStudioIsGenerating = false;
        if (btnGen) {
            btnGen.disabled = false;
            btnGen.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Generate Multi-Angle Model Photoshoot</span>`;
        }
        setTimeout(() => {
            if (statusBar) statusBar.style.display = 'none';
        }, 1200);
    }
}

async function addGeneratedAiImageToProduct(prodId, imageUrl, mode = 'gallery') {
    const prods = storeData?.products || [];
    const p = prods.find(item => String(item.id) === String(prodId));
    if (!p) return;

    const list = normalizeProductImages(p);
    let existing = list.find(i => i.url === imageUrl);
    if (!existing) {
        existing = {
            id: 'img_ai_' + Math.random().toString(36).substr(2, 8),
            url: imageUrl,
            visible: true,
            isPrimary: false,
            isHover: false
        };
        list.push(existing);
    } else {
        existing.visible = true;
    }

    if (mode === 'primary') {
        list.forEach(i => { i.isPrimary = (i.url === imageUrl); });
    } else if (mode === 'hover') {
        list.forEach(i => {
            i.isHover = (i.url === imageUrl);
            if (i.url === imageUrl && i.isPrimary) i.isPrimary = false;
        });
    } else {
        // If product had no hover image or only 1 image before, set this first model angle as hover!
        if (!list.some(i => i.isHover && i.visible !== false) && list.length >= 2) {
            existing.isHover = true;
        }
    }

    applyImagesListToProductObject(p, list);
    await saveStoreData();
    try {
        await fetch('/api/db/products/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product: p, employeeName: 'AI Model Studio Agent' })
        });
    } catch (e) {
        console.warn("DB sync warning:", e);
    }

    renderAiStudioActiveWorkspace();
    renderProductsTable();
    const actionLabel = mode === 'primary' ? 'set as Primary Cover photo' : (mode === 'hover' ? 'set as Storefront Hover photo' : 'added to Storefront Gallery');
    showToast(`✓ Model photo ${actionLabel} for "${p.name}"!`);
}

async function saveAllGeneratedAiImagesToProduct() {
    if (!aiStudioActiveProdId) return;
    const genList = aiStudioGeneratedByProduct[String(aiStudioActiveProdId)] || [];
    if (genList.length === 0) return;

    const prods = storeData?.products || [];
    const p = prods.find(item => String(item.id) === String(aiStudioActiveProdId));
    if (!p) return;

    const list = normalizeProductImages(p);
    let addedCount = 0;
    genList.forEach((item, idx) => {
        if (!list.some(i => i.url === item.url)) {
            list.push({
                id: 'img_ai_' + Math.random().toString(36).substr(2, 8) + '_' + idx,
                url: item.url,
                visible: true,
                isPrimary: false,
                isHover: (idx === 0 && !list.some(i => i.isHover))
            });
            addedCount++;
        }
    });

    applyImagesListToProductObject(p, list);
    await saveStoreData();
    try {
        await fetch('/api/db/products/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product: p, employeeName: 'AI Model Studio Agent' })
        });
    } catch (e) {
        console.warn("DB sync warning:", e);
    }

    renderAiStudioActiveWorkspace();
    renderProductsTable();
    showToast(`✓ Added ${addedCount > 0 ? addedCount : genList.length} AI Model angle photo(s) to "${p.name}" gallery!`);
}

window.initAiStudioPanel = initAiStudioPanel;
window.toggleAiStudioConfigDrawer = toggleAiStudioConfigDrawer;
window.saveAiStudioConfig = saveAiStudioConfig;
window.renderAiStudioProductPicker = renderAiStudioProductPicker;
window.toggleAiStudioProduct = toggleAiStudioProduct;
window.removeAiStudioProduct = removeAiStudioProduct;
window.clearAiStudioSelection = clearAiStudioSelection;
window.setActiveAiStudioProduct = setActiveAiStudioProduct;
window.openAiStudioForProduct = openAiStudioForProduct;
window.launchAiStudioWithSelectedProducts = launchAiStudioWithSelectedProducts;
window.toggleAllAiStudioAngles = toggleAllAiStudioAngles;
window.runAiModelStudioAgent = runAiModelStudioAgent;
window.addGeneratedAiImageToProduct = addGeneratedAiImageToProduct;
window.saveAllGeneratedAiImagesToProduct = saveAllGeneratedAiImagesToProduct;


// ============================================================================
// JEWELLERY E-COMMERCE REPORTS & INDIA GST FILING ENGINE (GSTR-1 / GSTR-3B)
// ============================================================================
let adminReportsRawData = null;
let activeReportPeriod = 'all';
let activeReportSubTab = 'gst';
let filteredReportOrders = [];

function formatINRDecimal(val) {
    const num = Number(val) || 0;
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatINRWhole(val) {
    const num = Math.round(Number(val) || 0);
    return '₹' + num.toLocaleString('en-IN');
}

function parseOrderDateObj(dateStr) {
    if (!dateStr) return null;
    const raw = String(dateStr).trim();
    const d1 = new Date(raw);
    if (!isNaN(d1.getTime())) return d1;
    // Try parsing "29 Oct 2026, 03:45 PM"
    const cleaned = raw.replace(/,/g, '');
    const d2 = new Date(cleaned);
    if (!isNaN(d2.getTime())) return d2;
    return null;
}

async function loadAdminReportsData(forceRefresh = false) {
    try {
        const resp = await fetch('/api/admin/reports/summary?t=' + Date.now(), { cache: 'no-store' });
        if (resp.ok) {
            adminReportsRawData = await resp.json();
            if (adminReportsRawData && adminReportsRawData.caConfig) {
                const cfg = adminReportsRawData.caConfig;
                const emailEl = document.getElementById('caEmailInput');
                const ccEl = document.getElementById('caCcEmailInput');
                const nameEl = document.getElementById('caNameInput');
                const noteEl = document.getElementById('caCustomNoteInput');
                if (emailEl && !emailEl.value && cfg.caEmail) emailEl.value = cfg.caEmail;
                if (ccEl && cfg.ccEmail) ccEl.value = cfg.ccEmail;
                if (nameEl && !nameEl.value && cfg.caName) nameEl.value = cfg.caName + (cfg.firmName ? ` (${cfg.firmName})` : '');
                if (noteEl && cfg.customNote) noteEl.value = cfg.customNote;
            }
            applyReportFilters();
            if (forceRefresh) showToast("✓ Refreshed live GST & E-Commerce report metrics");
        }
    } catch (e) {
        console.error("[Reports Load Error]", e);
    }
}

function setReportPeriod(periodKey) {
    activeReportPeriod = periodKey || 'all';
    document.querySelectorAll('.report-period-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.period === activeReportPeriod);
    });
    const customWrap = document.getElementById('reportCustomDateWrap');
    if (customWrap) {
        customWrap.style.display = (activeReportPeriod === 'custom') ? 'flex' : 'none';
    }
    applyReportFilters();
}

function switchReportSubTab(subtabKey) {
    activeReportSubTab = subtabKey || 'gst';
    document.querySelectorAll('.report-subtab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.subtab === activeReportSubTab);
    });
    document.querySelectorAll('.report-subpanel').forEach(panel => {
        panel.style.display = (panel.id === `repSubPanel-${activeReportSubTab}`) ? 'block' : 'none';
    });
}

function toggleCaDispatchPanel() {
    const card = document.getElementById('caDispatchCard');
    if (!card) return;
    card.style.display = (card.style.display === 'none') ? 'block' : 'block';
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const emailInput = document.getElementById('caEmailInput');
    if (emailInput) emailInput.focus();
}

function getActivePeriodRangeAndLabel() {
    const now = new Date();
    let start = null;
    let end = null;
    let label = 'All Time';

    if (activeReportPeriod === 'this_month') {
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        label = start.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    } else if (activeReportPeriod === 'last_month') {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
        label = start.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    } else if (activeReportPeriod === 'this_quarter') {
        const qMonth = Math.floor(now.getMonth() / 3) * 3;
        start = new Date(now.getFullYear(), qMonth, 1, 0, 0, 0);
        end = new Date(now.getFullYear(), qMonth + 3, 0, 23, 59, 59);
        const qNum = Math.floor(now.getMonth() / 3) + 1;
        label = `Q${qNum} (${start.toLocaleString('en-IN', { month: 'short' })}–${end.toLocaleString('en-IN', { month: 'short', year: 'numeric' })})`;
    } else if (activeReportPeriod === 'fy_current') {
        const fyStartYear = (now.getMonth() >= 3) ? now.getFullYear() : (now.getFullYear() - 1);
        start = new Date(fyStartYear, 3, 1, 0, 0, 0);
        end = new Date(fyStartYear + 1, 2, 31, 23, 59, 59);
        label = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;
    } else if (activeReportPeriod === 'custom') {
        const sVal = document.getElementById('reportStartDate')?.value;
        const eVal = document.getElementById('reportEndDate')?.value;
        if (sVal) start = new Date(sVal + 'T00:00:00');
        if (eVal) end = new Date(eVal + 'T23:59:59');
        label = `${sVal || 'Start'} to ${eVal || 'Today'}`;
    }

    return { start, end, label };
}

function applyReportFilters() {
    if (!adminReportsRawData) return;
    const allOrders = adminReportsRawData.orders || [];
    const excludeCancelled = document.getElementById('reportExcludeCancelled') ? document.getElementById('reportExcludeCancelled').checked : true;
    const { start, end, label } = getActivePeriodRangeAndLabel();

    const badgeEl = document.getElementById('reportActivePeriodBadge');
    if (badgeEl) badgeEl.textContent = `Period: ${label}`;

    filteredReportOrders = allOrders.filter(o => {
        if (excludeCancelled && (String(o.status).toLowerCase() === 'cancelled' || String(o.invoiceStatus).toLowerCase() === 'cancelled')) {
            return false;
        }
        if (start || end) {
            const d = parseOrderDateObj(o.createdAt || o.invoiceCreatedAt);
            if (d) {
                if (start && d < start) return false;
                if (end && d > end) return false;
            }
        }
        return true;
    });

    renderAllReportTables(label);
}

function computeGstSummaryStats(ordersToSummarize) {
    let grossSales = 0;
    let subtotalSum = 0;
    let discountSum = 0;
    let taxableSum = 0;
    let cgstSum = 0;
    let sgstSum = 0;
    let igstSum = 0;
    let totalGstSum = 0;
    let b2bCount = 0;
    let b2cCount = 0;
    let totalUnitsSold = 0;

    let b2bTaxable = 0, b2bCgst = 0, b2bSgst = 0, b2bIgst = 0, b2bTotal = 0;
    let b2cIntraTaxable = 0, b2cIntraCgst = 0, b2cIntraSgst = 0, b2cIntraTotal = 0;
    let b2cInterTaxable = 0, b2cInterIgst = 0, b2cInterTotal = 0;

    const stateMap = {};
    const hsnCatMap = {};

    ordersToSummarize.forEach(o => {
        const total = Number(o.totalAmount) || 0;
        const sub = Number(o.subtotalAmount) || total;
        const disc = Number(o.discountAmount) || 0;
        const taxable = Number(o.taxableValue) || Number((total / 1.03).toFixed(2));
        const gst = Number(o.totalGstAmount) || Number((total - taxable).toFixed(2));
        const cgst = Number(o.cgstAmount) || 0;
        const sgst = Number(o.sgstAmount) || 0;
        const igst = Number(o.igstAmount) || 0;
        const units = Number(o.itemsCount) || 1;

        grossSales += total;
        subtotalSum += sub;
        discountSum += disc;
        taxableSum += taxable;
        cgstSum += cgst;
        sgstSum += sgst;
        igstSum += igst;
        totalGstSum += gst;
        totalUnitsSold += units;

        const isB2B = o.supplyType === 'B2B';
        if (isB2B) {
            b2bCount++;
            b2bTaxable += taxable;
            b2bCgst += cgst;
            b2bSgst += sgst;
            b2bIgst += igst;
            b2bTotal += total;
        } else {
            b2cCount++;
            if (o.isIntraState) {
                b2cIntraTaxable += taxable;
                b2cIntraCgst += cgst;
                b2cIntraSgst += sgst;
                b2cIntraTotal += total;
            } else {
                b2cInterTaxable += taxable;
                b2cInterIgst += igst;
                b2cInterTotal += total;
            }
        }

        // State-wise aggregation
        const stKey = o.placeOfSupply || 'Karnataka (Code: 29)';
        if (!stateMap[stKey]) {
            stateMap[stKey] = {
                placeOfSupply: stKey,
                type: o.isIntraState ? 'Intra-State (CGST+SGST)' : 'Inter-State (IGST)',
                count: 0,
                taxable: 0,
                cgst: 0,
                sgst: 0,
                igst: 0,
                totalGst: 0,
                gross: 0
            };
        }
        stateMap[stKey].count += 1;
        stateMap[stKey].taxable += taxable;
        stateMap[stKey].cgst += cgst;
        stateMap[stKey].sgst += sgst;
        stateMap[stKey].igst += igst;
        stateMap[stKey].totalGst += gst;
        stateMap[stKey].gross += total;

        // HSN-12 aggregation
        const itemsArr = (Array.isArray(o.items) && o.items.length)
            ? o.items
            : [{ name: o.itemsSummary || 'Demi-Fine CZ Jewellery', qty: units, lineTotal: total }];
        itemsArr.forEach(it => {
            const desc = 'HSN 711319 — Precious Metal Plated AAA+ CZ Jewellery';
            if (!hsnCatMap[desc]) {
                hsnCatMap[desc] = { hsn: '711319', desc, uqc: 'PCS', qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, gross: 0 };
            }
            const itemQty = Number(it.qty) || 1;
            const itemGross = Number(it.lineTotal) || (total / itemsArr.length);
            const itemTaxable = itemGross / 1.03;
            const itemGst = itemGross - itemTaxable;
            hsnCatMap[desc].qty += itemQty;
            hsnCatMap[desc].taxable += itemTaxable;
            hsnCatMap[desc].cgst += o.isIntraState ? (itemGst / 2) : 0;
            hsnCatMap[desc].sgst += o.isIntraState ? (itemGst / 2) : 0;
            hsnCatMap[desc].igst += o.isIntraState ? 0 : itemGst;
            hsnCatMap[desc].gross += itemGross;
        });
    });

    const aov = ordersToSummarize.length > 0 ? (grossSales / ordersToSummarize.length) : 0;

    return {
        invoiceCount: ordersToSummarize.length,
        grossSales,
        subtotalSum,
        discountSum,
        taxableSum,
        cgstSum,
        sgstSum,
        igstSum,
        totalGstSum,
        b2bCount,
        b2cCount,
        totalUnitsSold,
        aov,
        b2b: { taxable: b2bTaxable, cgst: b2bCgst, sgst: b2bSgst, igst: b2bIgst, total: b2bTotal },
        b2cIntra: { taxable: b2cIntraTaxable, cgst: b2cIntraCgst, sgst: b2cIntraSgst, total: b2cIntraTotal },
        b2cInter: { taxable: b2cInterTaxable, igst: b2cInterIgst, total: b2cInterTotal },
        stateRows: Object.values(stateMap).sort((a, b) => b.gross - a.gross),
        hsnRows: Object.values(hsnCatMap)
    };
}

function renderAllReportTables(periodLabel = 'All Time') {
    const stats = computeGstSummaryStats(filteredReportOrders);
    const invTotals = (adminReportsRawData && adminReportsRawData.inventoryTotals) || {};

    // 1. Update Top KPI Cards
    const elGross = document.getElementById('repKpiGrossSales');
    const elOrderCount = document.getElementById('repKpiOrderCount');
    const elTaxable = document.getElementById('repKpiTaxableValue');
    const elDiscounts = document.getElementById('repKpiDiscountsGiven');
    const elTotalGst = document.getElementById('repKpiTotalGst');
    const elGstSplit = document.getElementById('repKpiGstSplit');
    const elB2bSplit = document.getElementById('repKpiB2bSplit');
    const elAov = document.getElementById('repKpiAov');
    const elStockVal = document.getElementById('repKpiStockValuation');
    const elStockUnits = document.getElementById('repKpiStockUnits');

    if (elGross) elGross.textContent = formatINRDecimal(stats.grossSales);
    if (elOrderCount) elOrderCount.textContent = `${stats.invoiceCount} Valid Tax Invoice(s) (${periodLabel})`;
    if (elTaxable) elTaxable.textContent = formatINRDecimal(stats.taxableSum);
    if (elDiscounts) elDiscounts.textContent = `Coupon Discounts Given: ${formatINRDecimal(stats.discountSum)}`;
    if (elTotalGst) elTotalGst.textContent = formatINRDecimal(stats.totalGstSum);
    if (elGstSplit) elGstSplit.textContent = `CGST: ${formatINRDecimal(stats.cgstSum)} | SGST: ${formatINRDecimal(stats.sgstSum)} | IGST: ${formatINRDecimal(stats.igstSum)}`;
    if (elB2bSplit) elB2bSplit.textContent = `${stats.b2bCount} B2B / ${stats.b2cCount} B2CS`;
    if (elAov) elAov.textContent = `Avg Order Value: ${formatINRWhole(stats.aov)}`;
    if (elStockVal) elStockVal.textContent = formatINRWhole(invTotals.totalRetailValuationINR || 0);
    if (elStockUnits) elStockUnits.textContent = `${(invTotals.totalUnits || 0).toLocaleString('en-IN')} Units across ${(invTotals.totalSkus || 0).toLocaleString('en-IN')} Active SKUs`;

    // 2. Render GSTR-3B Table 3.1
    const gstr3bBody = document.getElementById('gstr3bTableBody');
    if (gstr3bBody) {
        gstr3bBody.innerHTML = `
            <tr>
                <td><strong>3.1(a) Outward Taxable Supplies — Intra-State (Karnataka 29)</strong></td>
                <td style="text-align: right;">${formatINRDecimal(stats.b2cIntra.taxable + stats.b2b.taxable)}</td>
                <td style="text-align: right;">${formatINRDecimal(stats.b2cIntra.cgst + stats.b2b.cgst)}</td>
                <td style="text-align: right;">${formatINRDecimal(stats.b2cIntra.sgst + stats.b2b.sgst)}</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right; font-weight: 700;">${formatINRDecimal(stats.b2cIntra.cgst + stats.b2cIntra.sgst + stats.b2b.cgst + stats.b2b.sgst)}</td>
            </tr>
            <tr>
                <td><strong>3.1(a) Outward Taxable Supplies — Inter-State (IGST 3%)</strong></td>
                <td style="text-align: right;">${formatINRDecimal(stats.b2cInter.taxable)}</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">${formatINRDecimal(stats.b2cInter.igst + stats.b2b.igst)}</td>
                <td style="text-align: right; font-weight: 700;">${formatINRDecimal(stats.b2cInter.igst + stats.b2b.igst)}</td>
            </tr>
            <tr>
                <td>3.1(c) Nil Rated / Exempted Outward Supplies</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">₹0.00</td>
                <td style="text-align: right;">₹0.00</td>
            </tr>
            <tr style="background: rgba(16,185,129,0.09); font-weight: 700;">
                <td style="color: #34d399;">TOTAL OUTWARD TAX LIABILITY (GSTR-3B)</td>
                <td style="text-align: right; color: #fff;">${formatINRDecimal(stats.taxableSum)}</td>
                <td style="text-align: right; color: #34d399;">${formatINRDecimal(stats.cgstSum)}</td>
                <td style="text-align: right; color: #34d399;">${formatINRDecimal(stats.sgstSum)}</td>
                <td style="text-align: right; color: #34d399;">${formatINRDecimal(stats.igstSum)}</td>
                <td style="text-align: right; color: #34d399; font-size: 0.92rem;">${formatINRDecimal(stats.totalGstSum)}</td>
            </tr>
        `;
    }

    // 3. Render GSTR-1 State-wise Place of Supply Table
    const stateBody = document.getElementById('gstrStateTableBody');
    if (stateBody) {
        if (!stats.stateRows.length) {
            stateBody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 18px; color: var(--text-muted);">No invoices recorded in the selected filing period.</td></tr>`;
        } else {
            stateBody.innerHTML = stats.stateRows.map(s => `
                <tr>
                    <td><strong>${escapeHtmlAdmin(s.placeOfSupply)}</strong></td>
                    <td><span style="font-size: 0.74rem; padding: 2px 8px; border-radius: 10px; background: rgba(197,160,89,0.15); color: var(--gold-light);">${escapeHtmlAdmin(s.type)}</span></td>
                    <td style="text-align: right;">${s.count}</td>
                    <td style="text-align: right;">${formatINRDecimal(s.taxable)}</td>
                    <td style="text-align: right;">${formatINRDecimal(s.totalGst)}</td>
                    <td style="text-align: right; font-weight: 700;">${formatINRDecimal(s.gross)}</td>
                </tr>
            `).join('');
        }
    }

    // 4. Render GSTR-1 Table 12 HSN Summary
    const hsnBody = document.getElementById('gstrHsnTableBody');
    if (hsnBody) {
        if (!stats.hsnRows.length) {
            hsnBody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding: 18px; color: var(--text-muted);">No outward HSN supplies in the selected period.</td></tr>`;
        } else {
            hsnBody.innerHTML = stats.hsnRows.map(h => `
                <tr>
                    <td><strong>${h.hsn}</strong></td>
                    <td>${escapeHtmlAdmin(h.desc)}</td>
                    <td>${h.uqc}</td>
                    <td style="text-align: right; font-weight: 600;">${h.qty}</td>
                    <td style="text-align: right;">${formatINRDecimal(h.taxable)}</td>
                    <td style="text-align: right;">3.0%</td>
                    <td style="text-align: right;">${formatINRDecimal(h.cgst)}</td>
                    <td style="text-align: right;">${formatINRDecimal(h.sgst)}</td>
                    <td style="text-align: right;">${formatINRDecimal(h.igst)}</td>
                    <td style="text-align: right; font-weight: 700; color: #34d399;">${formatINRDecimal(h.gross)}</td>
                </tr>
            `).join('');
        }
    }

    // 5. Render GSTR-1 Invoice-Wise Register Table
    const gstr1Body = document.getElementById('gstr1InvoiceTableBody');
    if (gstr1Body) {
        if (!filteredReportOrders.length) {
            gstr1Body.innerHTML = `<tr><td colspan="13" style="text-align:center; padding: 24px; color: var(--text-muted);">No tax invoices match the selected date range.</td></tr>`;
        } else {
            gstr1Body.innerHTML = filteredReportOrders.map(o => `
                <tr>
                    <td>
                        <div style="font-weight: 700; color: var(--gold-light);">${escapeHtmlAdmin(o.invoiceNumber)}</div>
                        <div style="font-size: 0.74rem; color: var(--text-muted);">${escapeHtmlAdmin(o.invoiceCreatedAt || o.createdAt)}</div>
                    </td>
                    <td><strong>${escapeHtmlAdmin(o.orderNumber)}</strong></td>
                    <td>
                        <div style="font-weight: 600;">${escapeHtmlAdmin(o.customerName)}</div>
                        <div style="font-size: 0.74rem; color: var(--text-muted);">${o.customerGstin ? ('GSTIN: ' + escapeHtmlAdmin(o.customerGstin)) : 'Unregistered (Consumer)'}</div>
                    </td>
                    <td><span style="padding: 2px 8px; border-radius: 6px; font-size: 0.72rem; font-weight: 700; background: ${o.supplyType === 'B2B' ? 'rgba(59,130,246,0.2)' : 'rgba(16,185,129,0.16)'}; color: ${o.supplyType === 'B2B' ? '#93c5fd' : '#6ee7b7'};">${escapeHtmlAdmin(o.supplyType)}</span></td>
                    <td>${escapeHtmlAdmin(o.placeOfSupply)}</td>
                    <td><code>${escapeHtmlAdmin(o.hsnCode || '711319')}</code></td>
                    <td style="text-align: right;">${formatINRDecimal(o.taxableValue)}</td>
                    <td style="text-align: right;">${formatINRDecimal(o.cgstAmount)}</td>
                    <td style="text-align: right;">${formatINRDecimal(o.sgstAmount)}</td>
                    <td style="text-align: right;">${formatINRDecimal(o.igstAmount)}</td>
                    <td style="text-align: right; font-weight: 700; color: #34d399;">${formatINRDecimal(o.totalAmount)}</td>
                    <td><span style="font-size: 0.74rem; font-weight: 600; color: ${String(o.status).toLowerCase() === 'cancelled' ? '#f87171' : '#34d399'};">${escapeHtmlAdmin(o.invoiceStatus || o.status)}</span></td>
                    <td style="text-align: right;">
                        <a href="${escapeHtmlAdmin(o.invoiceUrl)}" target="_blank" class="btn-admin-outline btn-sm" style="text-decoration: none; padding: 4px 9px; font-size: 0.74rem;">
                            <i class="fa-solid fa-file-invoice"></i> View PDF
                        </a>
                    </td>
                </tr>
            `).join('');
        }
    }

    // 6. Render Subtab 2: Sales, Discounts & Monthly Ledger
    const salesBody = document.getElementById('repSalesLedgerTableBody');
    if (salesBody) {
        const byDate = {};
        filteredReportOrders.forEach(o => {
            const dObj = parseOrderDateObj(o.createdAt || o.invoiceCreatedAt);
            const dayKey = dObj ? dObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : (o.createdAt || 'Recent');
            if (!byDate[dayKey]) {
                byDate[dayKey] = { date: dayKey, orders: 0, units: 0, subtotal: 0, discount: 0, taxable: 0, gst: 0, net: 0 };
            }
            byDate[dayKey].orders += 1;
            byDate[dayKey].units += (Number(o.itemsCount) || 1);
            byDate[dayKey].subtotal += (Number(o.subtotalAmount) || Number(o.totalAmount) || 0);
            byDate[dayKey].discount += (Number(o.discountAmount) || 0);
            byDate[dayKey].taxable += (Number(o.taxableValue) || 0);
            byDate[dayKey].gst += (Number(o.totalGstAmount) || 0);
            byDate[dayKey].net += (Number(o.totalAmount) || 0);
        });
        const rows = Object.values(byDate);
        if (!rows.length) {
            salesBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 20px; color: var(--text-muted);">No sales transactions in the selected period.</td></tr>`;
        } else {
            salesBody.innerHTML = rows.map(r => `
                <tr>
                    <td><strong>${escapeHtmlAdmin(r.date)}</strong></td>
                    <td style="text-align: right;">${r.orders}</td>
                    <td style="text-align: right;">${r.units}</td>
                    <td style="text-align: right;">${formatINRDecimal(r.subtotal)}</td>
                    <td style="text-align: right; color: #f87171;">-${formatINRDecimal(r.discount)}</td>
                    <td style="text-align: right;">${formatINRDecimal(r.taxable)}</td>
                    <td style="text-align: right;">${formatINRDecimal(r.gst)}</td>
                    <td style="text-align: right; font-weight: 700; color: #34d399;">${formatINRDecimal(r.net)}</td>
                    <td style="text-align: right;">${formatINRWhole(r.net / r.orders)}</td>
                </tr>
            `).join('');
        }
    }

    // 7. Render Subtab 3: Category & Subcategory Performance
    const catBody = document.getElementById('repCategoryTableBody');
    if (catBody && adminReportsRawData) {
        const catStats = adminReportsRawData.categoryStats || [];
        // Map sold units & revenue per subcategory or category
        const soldBySub = {};
        filteredReportOrders.forEach(o => {
            (o.items || []).forEach(it => {
                const nm = String(it.name || '').toLowerCase();
                catStats.forEach(cs => {
                    const subLow = String(cs.subCategory || '').toLowerCase();
                    if (subLow && nm.includes(subLow.split(' ')[0])) {
                        if (!soldBySub[cs.subCategory]) soldBySub[cs.subCategory] = { units: 0, rev: 0 };
                        soldBySub[cs.subCategory].units += (Number(it.qty) || 1);
                        soldBySub[cs.subCategory].rev += (Number(it.lineTotal) || 0);
                    }
                });
            });
        });

        catBody.innerHTML = catStats.map(c => {
            const sInfo = soldBySub[c.subCategory] || { units: 0, rev: 0 };
            return `
                <tr>
                    <td style="text-transform: capitalize; font-weight: 700; color: var(--gold-light);">${escapeHtmlAdmin(c.category)}</td>
                    <td><strong>${escapeHtmlAdmin(c.subCategory)}</strong></td>
                    <td style="text-align: right;">${Number(c.skuCount || 0).toLocaleString('en-IN')}</td>
                    <td style="text-align: right; color: #34d399;">${Number(c.inStockCount || 0).toLocaleString('en-IN')}</td>
                    <td style="text-align: right;">${formatINRWhole(c.avgPriceINR)}</td>
                    <td style="text-align: right;">${sInfo.units}</td>
                    <td style="text-align: right;">${formatINRWhole(sInfo.rev)}</td>
                    <td style="text-align: right;">${Number(c.totalUnits || 0).toLocaleString('en-IN')}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--gold-light);">${formatINRWhole(c.retailValuationINR)}</td>
                </tr>
            `;
        }).join('');
    }

    // 8. Render Subtab 4: Inventory Audit (Low / Out of Stock)
    const invAuditBody = document.getElementById('repInventoryAuditTableBody');
    if (invAuditBody && adminReportsRawData) {
        const lsItems = adminReportsRawData.lowStockItems || [];
        if (!lsItems.length) {
            invAuditBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 22px; color: #34d399;"><i class="fa-solid fa-circle-check"></i> All active catalog items are well-stocked above their reorder threshold (> 5 units)!</td></tr>`;
        } else {
            invAuditBody.innerHTML = lsItems.map(item => `
                <tr>
                    <td><code>${escapeHtmlAdmin(item.sku || item.id)}</code></td>
                    <td><strong>${escapeHtmlAdmin(item.name)}</strong></td>
                    <td>${escapeHtmlAdmin(item.category)} • ${escapeHtmlAdmin(item.subCategory)}</td>
                    <td style="text-align: right;">${formatINRWhole(item.priceINR)}</td>
                    <td style="text-align: right; font-weight: 700; color: ${Number(item.stockQty) <= 0 ? '#ef4444' : '#f59e0b'};">${item.stockQty}</td>
                    <td style="text-align: right;">${item.lowStockThreshold || 5}</td>
                    <td><span style="padding: 2px 8px; border-radius: 6px; font-size: 0.73rem; font-weight: 700; background: ${Number(item.stockQty) <= 0 ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.2)'}; color: ${Number(item.stockQty) <= 0 ? '#f87171' : '#fbbf24'};">${Number(item.stockQty) <= 0 ? 'Out of Stock' : 'Low Stock'}</span></td>
                </tr>
            `).join('');
        }
    }

    // 9. Render Subtab 5: Customer LTV & Repeat Buyers
    const custBody = document.getElementById('repCustomersTableBody');
    if (custBody && adminReportsRawData) {
        const custs = adminReportsRawData.customers || [];
        if (!custs.length) {
            custBody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 20px; color: var(--text-muted);">No customer records found.</td></tr>`;
        } else {
            custBody.innerHTML = custs.map(c => {
                const ordersCnt = Math.max(1, Number(c.ordersCount) || 1);
                const spend = Number(c.totalSpendINR) || 0;
                return `
                    <tr>
                        <td><strong>${escapeHtmlAdmin(c.name)}</strong></td>
                        <td>
                            <div>${escapeHtmlAdmin(c.email)}</div>
                            <div style="font-size: 0.74rem; color: var(--text-muted);">${escapeHtmlAdmin(c.phone)}</div>
                        </td>
                        <td>${escapeHtmlAdmin(c.city || 'India')}</td>
                        <td><span style="padding: 2px 8px; border-radius: 6px; font-size: 0.73rem; background: rgba(197,160,89,0.18); color: var(--gold-light);">${escapeHtmlAdmin(c.segment || 'Patron')}</span></td>
                        <td style="text-align: right; font-weight: 700;">${ordersCnt}</td>
                        <td style="text-align: right; font-weight: 700; color: #34d399;">${formatINRWhole(spend)}</td>
                        <td style="text-align: right;">${formatINRWhole(spend / ordersCnt)}</td>
                        <td>${escapeHtmlAdmin(c.lastOrderDate || '-')}</td>
                    </tr>
                `;
            }).join('');
        }
    }

    // 10. Render Subtab 6: Payment & Settlement Reconciliation
    const payBody = document.getElementById('repPaymentsTableBody');
    if (payBody) {
        if (!filteredReportOrders.length) {
            payBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 20px; color: var(--text-muted);">No payment records in the selected period.</td></tr>`;
        } else {
            payBody.innerHTML = filteredReportOrders.map(o => `
                <tr>
                    <td>${escapeHtmlAdmin(o.createdAt || o.invoiceCreatedAt)}</td>
                    <td>
                        <div><strong>${escapeHtmlAdmin(o.orderNumber)}</strong></div>
                        <div style="font-size: 0.73rem; color: var(--gold-light);">${escapeHtmlAdmin(o.invoiceNumber)}</div>
                    </td>
                    <td>${escapeHtmlAdmin(o.customerName)}</td>
                    <td><strong>${escapeHtmlAdmin(o.paymentMethod)}</strong></td>
                    <td><code>${escapeHtmlAdmin(o.paymentId || 'N/A')}</code></td>
                    <td style="text-align: right; font-weight: 700; color: #34d399;">${formatINRDecimal(o.totalAmount)}</td>
                    <td style="text-align: right;">${formatINRDecimal(o.totalGstAmount)}</td>
                    <td>${escapeHtmlAdmin(o.status)}</td>
                    <td><span style="color: #34d399; font-weight: 600;">${escapeHtmlAdmin(o.invoiceStatus)}</span></td>
                </tr>
            `).join('');
        }
    }
}

function escapeCsvCell(val) {
    const str = String(val === null || val === undefined ? '' : val).replace(/"/g, '""');
    return `"${str}"`;
}

function triggerBrowserFileDownload(filename, content, mimeType = 'text/csv;charset=utf-8;') {
    const blob = new Blob(['\uFEFF' + content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildGstr1InvoiceCsvString() {
    const { label } = getActivePeriodRangeAndLabel();
    const stats = computeGstSummaryStats(filteredReportOrders);
    const lines = [
        ['SOREVA LUXURY JEWELLERY — INDIA GST FILING REPORT (GSTR-1 OUTWARD SUPPLIES INVOICE REGISTER)'].map(escapeCsvCell).join(','),
        ['Seller GSTIN', '29AFZFS8289K1ZF', 'Legal Name', 'Soreva Luxury Jewellery', 'State', 'Karnataka (Code: 29)', 'Filing Period', label].map(escapeCsvCell).join(','),
        [],
        [
            'Invoice Number',
            'Invoice Date',
            'Order Number',
            'Supply Type (B2B/B2CS)',
            'Customer Name',
            'Customer GSTIN',
            'Place of Supply (State)',
            'HSN / SAC Code',
            'Item Description',
            'Quantity (PCS)',
            'Gross Subtotal (INR)',
            'Discount (INR)',
            'Taxable Value (INR)',
            'GST Rate (%)',
            'CGST Rate (%)',
            'CGST Amount (INR)',
            'SGST Rate (%)',
            'SGST Amount (INR)',
            'IGST Rate (%)',
            'IGST Amount (INR)',
            'Total GST (INR)',
            'Invoice Total (INR)',
            'Payment Method',
            'Payment Reference ID',
            'Invoice Status'
        ].map(escapeCsvCell).join(',')
    ];

    filteredReportOrders.forEach(o => {
        lines.push([
            o.invoiceNumber,
            o.invoiceCreatedAt || o.createdAt,
            o.orderNumber,
            o.supplyType,
            o.customerName,
            o.customerGstin || 'URP (Unregistered)',
            o.placeOfSupply,
            o.hsnCode || '711319',
            o.itemsSummary || 'Precious Metal Plated AAA+ CZ Jewellery',
            o.itemsCount || 1,
            Number(o.subtotalAmount || o.totalAmount || 0).toFixed(2),
            Number(o.discountAmount || 0).toFixed(2),
            Number(o.taxableValue || 0).toFixed(2),
            '3.00',
            o.isIntraState ? '1.50' : '0.00',
            Number(o.cgstAmount || 0).toFixed(2),
            o.isIntraState ? '1.50' : '0.00',
            Number(o.sgstAmount || 0).toFixed(2),
            o.isIntraState ? '0.00' : '3.00',
            Number(o.igstAmount || 0).toFixed(2),
            Number(o.totalGstAmount || 0).toFixed(2),
            Number(o.totalAmount || 0).toFixed(2),
            o.paymentMethod,
            o.paymentId || '',
            o.invoiceStatus || o.status
        ].map(escapeCsvCell).join(','));
    });

    lines.push([]);
    lines.push([
        'TOTAL SUMMARY',
        `${stats.invoiceCount} Invoices`,
        '',
        `B2B: ${stats.b2bCount} | B2CS: ${stats.b2cCount}`,
        '',
        '',
        '',
        '711319',
        '',
        stats.totalUnitsSold,
        stats.subtotalSum.toFixed(2),
        stats.discountSum.toFixed(2),
        stats.taxableSum.toFixed(2),
        '3.00%',
        '',
        stats.cgstSum.toFixed(2),
        '',
        stats.sgstSum.toFixed(2),
        '',
        stats.igstSum.toFixed(2),
        stats.totalGstSum.toFixed(2),
        stats.grossSales.toFixed(2),
        '',
        '',
        ''
    ].map(escapeCsvCell).join(','));

    return lines.join('\r\n');
}

function buildStateAndHsnCsvString() {
    const { label } = getActivePeriodRangeAndLabel();
    const stats = computeGstSummaryStats(filteredReportOrders);
    const lines = [
        ['SOREVA LUXURY JEWELLERY — GSTR-3B, STATE-WISE B2CS (TABLE 7) & HSN-12 SUMMARY'].map(escapeCsvCell).join(','),
        ['Seller GSTIN', '29AFZFS8289K1ZF', 'Filing Period', label].map(escapeCsvCell).join(','),
        [],
        ['SECTION A: GSTR-1 TABLE 7 — STATE-WISE PLACE OF SUPPLY SUMMARY'].map(escapeCsvCell).join(','),
        ['Place of Supply', 'Supply Nature', 'Invoice Count', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total GST (INR)', 'Gross Invoice Value (INR)'].map(escapeCsvCell).join(',')
    ];
    stats.stateRows.forEach(s => {
        lines.push([
            s.placeOfSupply,
            s.type,
            s.count,
            s.taxable.toFixed(2),
            s.cgst.toFixed(2),
            s.sgst.toFixed(2),
            s.igst.toFixed(2),
            s.totalGst.toFixed(2),
            s.gross.toFixed(2)
        ].map(escapeCsvCell).join(','));
    });
    lines.push([]);
    lines.push(['SECTION B: GSTR-1 TABLE 12 — HSN-WISE OUTWARD SUPPLIES SUMMARY'].map(escapeCsvCell).join(','));
    lines.push(['HSN Code', 'Description', 'UQC', 'Total Quantity', 'Taxable Value (INR)', 'Rate (%)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total Value (INR)'].map(escapeCsvCell).join(','));
    stats.hsnRows.forEach(h => {
        lines.push([
            h.hsn,
            h.desc,
            h.uqc,
            h.qty,
            h.taxable.toFixed(2),
            '3.00',
            h.cgst.toFixed(2),
            h.sgst.toFixed(2),
            h.igst.toFixed(2),
            h.gross.toFixed(2)
        ].map(escapeCsvCell).join(','));
    });
    return lines.join('\r\n');
}

function buildCaExcelWorkbookHtml() {
    const { label } = getActivePeriodRangeAndLabel();
    const stats = computeGstSummaryStats(filteredReportOrders);
    const catStats = (adminReportsRawData && adminReportsRawData.categoryStats) || [];

    const invRowsHtml = filteredReportOrders.map(o => `
        <tr>
            <td>${escapeHtmlAdmin(o.invoiceNumber)}</td>
            <td>${escapeHtmlAdmin(o.invoiceCreatedAt || o.createdAt)}</td>
            <td>${escapeHtmlAdmin(o.orderNumber)}</td>
            <td>${escapeHtmlAdmin(o.supplyType)}</td>
            <td>${escapeHtmlAdmin(o.customerName)}</td>
            <td>${escapeHtmlAdmin(o.customerGstin || 'URP')}</td>
            <td>${escapeHtmlAdmin(o.placeOfSupply)}</td>
            <td>${escapeHtmlAdmin(o.hsnCode || '711319')}</td>
            <td>${Number(o.itemsCount || 1)}</td>
            <td>${Number(o.taxableValue || 0).toFixed(2)}</td>
            <td>${Number(o.cgstAmount || 0).toFixed(2)}</td>
            <td>${Number(o.sgstAmount || 0).toFixed(2)}</td>
            <td>${Number(o.igstAmount || 0).toFixed(2)}</td>
            <td>${Number(o.totalGstAmount || 0).toFixed(2)}</td>
            <td><b>${Number(o.totalAmount || 0).toFixed(2)}</b></td>
            <td>${escapeHtmlAdmin(o.paymentMethod)}</td>
            <td>${escapeHtmlAdmin(o.paymentId || '')}</td>
            <td>${escapeHtmlAdmin(o.invoiceStatus || o.status)}</td>
        </tr>
    `).join('');

    const stateRowsHtml = stats.stateRows.map(s => `
        <tr>
            <td>${escapeHtmlAdmin(s.placeOfSupply)}</td>
            <td>${escapeHtmlAdmin(s.type)}</td>
            <td>${s.count}</td>
            <td>${s.taxable.toFixed(2)}</td>
            <td>${s.cgst.toFixed(2)}</td>
            <td>${s.sgst.toFixed(2)}</td>
            <td>${s.igst.toFixed(2)}</td>
            <td><b>${s.gross.toFixed(2)}</b></td>
        </tr>
    `).join('');

    const catRowsHtml = catStats.map(c => `
        <tr>
            <td>${escapeHtmlAdmin(c.category)}</td>
            <td>${escapeHtmlAdmin(c.subCategory)}</td>
            <td>${c.skuCount}</td>
            <td>${c.inStockCount}</td>
            <td>${c.totalUnits}</td>
            <td>${Number(c.retailValuationINR || 0).toFixed(2)}</td>
        </tr>
    `).join('');

    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><style>
  table { border-collapse: collapse; margin-bottom: 24px; font-family: Arial, sans-serif; font-size: 12px; }
  th { background: #181311; color: #dfbd7c; padding: 8px 10px; border: 1px solid #888; text-align: left; }
  td { padding: 6px 10px; border: 1px solid #ccc; }
  h2, h3 { font-family: Arial, sans-serif; color: #181311; }
</style></head>
<body>
  <h2>SOREVA LUXURY JEWELLERY — INDIA GST FILING &amp; CA AUDIT WORKBOOK</h2>
  <p><b>Seller GSTIN:</b> 29AFZFS8289K1ZF &nbsp;|&nbsp; <b>State:</b> Karnataka (29) &nbsp;|&nbsp; <b>HSN:</b> 711319 (3% GST) &nbsp;|&nbsp; <b>Period:</b> ${escapeHtmlAdmin(label)}</p>

  <h3>1. GSTR-3B Executive Tax Liability Summary</h3>
  <table>
    <tr><th>Metric</th><th>Value</th></tr>
    <tr><td>Total Valid Tax Invoices</td><td>${stats.invoiceCount} (B2B: ${stats.b2bCount} | B2CS: ${stats.b2cCount})</td></tr>
    <tr><td>Total Taxable Value (Excl. GST)</td><td>INR ${stats.taxableSum.toFixed(2)}</td></tr>
    <tr><td>Output CGST (1.5% Intra-State)</td><td>INR ${stats.cgstSum.toFixed(2)}</td></tr>
    <tr><td>Output SGST (1.5% Intra-State)</td><td>INR ${stats.sgstSum.toFixed(2)}</td></tr>
    <tr><td>Output IGST (3.0% Inter-State)</td><td>INR ${stats.igstSum.toFixed(2)}</td></tr>
    <tr><td><b>Total GST Liability (3%)</b></td><td><b>INR ${stats.totalGstSum.toFixed(2)}</b></td></tr>
    <tr><td><b>Gross Invoice Value (Incl. GST)</b></td><td><b>INR ${stats.grossSales.toFixed(2)}</b></td></tr>
  </table>

  <h3>2. GSTR-1 Table 7 — State-Wise Place of Supply Summary</h3>
  <table>
    <tr><th>Place of Supply</th><th>Supply Nature</th><th>Invoices</th><th>Taxable (INR)</th><th>CGST (INR)</th><th>SGST (INR)</th><th>IGST (INR)</th><th>Gross Total (INR)</th></tr>
    ${stateRowsHtml}
  </table>

  <h3>3. GSTR-1 Outward Supplies Tax Invoice Register</h3>
  <table>
    <tr>
      <th>Invoice No</th><th>Invoice Date</th><th>Order No</th><th>Type</th><th>Customer Name</th><th>Customer GSTIN</th>
      <th>Place of Supply</th><th>HSN</th><th>Qty</th><th>Taxable (INR)</th><th>CGST (1.5%)</th><th>SGST (1.5%)</th>
      <th>IGST (3.0%)</th><th>Total GST</th><th>Invoice Total (INR)</th><th>Payment Mode</th><th>Payment ID</th><th>Status</th>
    </tr>
    ${invRowsHtml}
  </table>

  <h3>4. Category &amp; Sub-Category Retail Inventory Valuation</h3>
  <table>
    <tr><th>Category</th><th>Sub-Category</th><th>Active SKUs</th><th>In-Stock SKUs</th><th>Total Stock Units</th><th>Retail Stock Valuation (INR)</th></tr>
    ${catRowsHtml}
  </table>
</body></html>`;
}

function downloadGstFilingCsv() {
    const { label } = getActivePeriodRangeAndLabel();
    const safePeriod = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const csv = buildGstr1InvoiceCsvString();
    triggerBrowserFileDownload(`Soreva_GSTR1_Invoice_Register_${safePeriod}.csv`, csv, 'text/csv;charset=utf-8;');
    showToast("✓ Downloaded GSTR-1 Outward Supplies CSV Register!");
}

function downloadCaExcelWorkbook() {
    const { label } = getActivePeriodRangeAndLabel();
    const safePeriod = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const xlsHtml = buildCaExcelWorkbookHtml();
    triggerBrowserFileDownload(`Soreva_CA_GST_Audit_Workbook_${safePeriod}.xls`, xlsHtml, 'application/vnd.ms-excel;charset=utf-8;');
    showToast("✓ Downloaded CA Multi-Table Excel Workbook (.xls)!");
}

function downloadActiveReportTableCsv(tableType) {
    const { label } = getActivePeriodRangeAndLabel();
    const safePeriod = label.replace(/[^a-zA-Z0-9_-]/g, '_');

    if (tableType === 'state_b2cs' || tableType === 'hsn_summary') {
        const csv = buildStateAndHsnCsvString();
        triggerBrowserFileDownload(`Soreva_GSTR_State_HSN_Summary_${safePeriod}.csv`, csv);
        showToast("✓ Exported State & HSN Summary CSV!");
        return;
    }

    if (tableType === 'inventory_audit' && adminReportsRawData) {
        const lines = [['SKU', 'Product Name', 'Category', 'Sub-Category', 'Retail Price (INR)', 'Current Stock', 'Reorder Threshold', 'Status'].map(escapeCsvCell).join(',')];
        (adminReportsRawData.lowStockItems || []).forEach(it => {
            lines.push([it.sku || it.id, it.name, it.category, it.subCategory, it.priceINR, it.stockQty, it.lowStockThreshold || 5, it.status].map(escapeCsvCell).join(','));
        });
        triggerBrowserFileDownload(`Soreva_Low_Stock_Reorder_Sheet_${safePeriod}.csv`, lines.join('\r\n'));
        showToast("✓ Exported Low-Stock Reorder Sheet CSV!");
        return;
    }

    if (tableType === 'category_performance' && adminReportsRawData) {
        const lines = [['Category', 'Sub-Category', 'Active SKUs', 'In-Stock SKUs', 'Avg Price (INR)', 'Total Stock Units', 'Retail Stock Valuation (INR)'].map(escapeCsvCell).join(',')];
        (adminReportsRawData.categoryStats || []).forEach(c => {
            lines.push([c.category, c.subCategory, c.skuCount, c.inStockCount, c.avgPriceINR, c.totalUnits, c.retailValuationINR].map(escapeCsvCell).join(','));
        });
        triggerBrowserFileDownload(`Soreva_Category_Performance_${safePeriod}.csv`, lines.join('\r\n'));
        showToast("✓ Exported Category & Sub-Category Performance CSV!");
        return;
    }

    if (tableType === 'customer_ltv' && adminReportsRawData) {
        const lines = [['Patron Name', 'Email', 'Phone', 'City', 'Segment', 'Orders Placed', 'Lifetime Spend (INR)', 'Last Order Date'].map(escapeCsvCell).join(',')];
        (adminReportsRawData.customers || []).forEach(c => {
            lines.push([c.name, c.email, c.phone, c.city, c.segment, c.ordersCount, c.totalSpendINR, c.lastOrderDate].map(escapeCsvCell).join(','));
        });
        triggerBrowserFileDownload(`Soreva_Customer_LTV_Report_${safePeriod}.csv`, lines.join('\r\n'));
        showToast("✓ Exported Customer LTV Report CSV!");
        return;
    }

    // Default to GSTR-1 / Sales / Payment Register CSV
    downloadGstFilingCsv();
}

function printOfficialGstReport() {
    const { label } = getActivePeriodRangeAndLabel();
    const htmlDoc = buildCaExcelWorkbookHtml();
    const win = window.open('', '_blank');
    if (!win) {
        showToast("Please allow pop-ups to print/save PDF report");
        return;
    }
    win.document.write(htmlDoc + `<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };<\/script>`);
    win.document.close();
}

async function saveCaConfigSettings() {
    const caEmail = document.getElementById('caEmailInput')?.value.trim() || '';
    const ccEmail = document.getElementById('caCcEmailInput')?.value.trim() || '';
    const caName = document.getElementById('caNameInput')?.value.trim() || '';
    const customNote = document.getElementById('caCustomNoteInput')?.value.trim() || '';
    try {
        const resp = await fetch('/api/admin/reports/ca-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ caEmail, ccEmail, caName, customNote })
        });
        const data = await resp.json();
        if (data && data.success) {
            showToast("✓ Saved Chartered Accountant (CA) contact details!");
        } else {
            showToast("Failed to save CA settings");
        }
    } catch (e) {
        showToast("Error saving CA settings");
    }
}

async function sendGstReportToCa() {
    const toEmail = document.getElementById('caEmailInput')?.value.trim() || '';
    const ccEmail = document.getElementById('caCcEmailInput')?.value.trim() || '';
    const caName = document.getElementById('caNameInput')?.value.trim() || 'Chartered Accountant';
    const reportPackage = document.getElementById('caReportPackageSelect')?.value || 'gst_full_pack';
    const customNote = document.getElementById('caCustomNoteInput')?.value.trim() || '';

    if (!toEmail || !toEmail.includes('@')) {
        showToast("⚠️ Please enter your CA / Accountant's email address");
        document.getElementById('caEmailInput')?.focus();
        return;
    }

    const btn = document.getElementById('btnSendCaEmail');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Packaging &amp; Sending to CA...`;
    }

    try {
        const { label } = getActivePeriodRangeAndLabel();
        const safePeriod = label.replace(/[^a-zA-Z0-9_-]/g, '_');
        const stats = computeGstSummaryStats(filteredReportOrders);

        const gstr1Csv = buildGstr1InvoiceCsvString();
        const stateHsnCsv = buildStateAndHsnCsvString();
        const caWorkbookXls = buildCaExcelWorkbookHtml();

        const attachments = [
            { filename: `Soreva_GSTR1_Invoice_Register_${safePeriod}.csv`, content: gstr1Csv },
            { filename: `Soreva_GSTR3B_State_HSN_Summary_${safePeriod}.csv`, content: stateHsnCsv },
            { filename: `Soreva_CA_GST_Audit_Workbook_${safePeriod}.xls`, content: caWorkbookXls }
        ];

        const resp = await fetch('/api/admin/reports/email-ca', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                toEmail,
                ccEmail,
                caName,
                periodLabel: label,
                reportPackage,
                customNote,
                summaryStats: {
                    invoiceCount: stats.invoiceCount,
                    b2bCount: stats.b2bCount,
                    b2cCount: stats.b2cCount,
                    grossSalesFormatted: formatINRDecimal(stats.grossSales),
                    taxableValueFormatted: formatINRDecimal(stats.taxableSum),
                    cgstFormatted: formatINRDecimal(stats.cgstSum),
                    sgstFormatted: formatINRDecimal(stats.sgstSum),
                    igstFormatted: formatINRDecimal(stats.igstSum),
                    totalGstFormatted: formatINRDecimal(stats.totalGstSum)
                },
                attachments
            })
        });
        const res = await resp.json();
        if (res && res.success) {
            const statusEl = document.getElementById('caLastSentStatus');
            if (statusEl) {
                statusEl.textContent = `✓ Sent to ${toEmail} (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
            }
            showToast(`✓ Dispatched GST & CA Audit Pack (3 attachments) to ${toEmail}!`);
        } else {
            showToast(`⚠️ ${res.error || 'Failed to email report to CA'}`);
        }
    } catch (e) {
        console.error("[Send CA Email Error]", e);
        showToast("⚠️ Network error while sending report to CA");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

window.loadAdminReportsData = loadAdminReportsData;
window.setReportPeriod = setReportPeriod;
window.switchReportSubTab = switchReportSubTab;
window.toggleCaDispatchPanel = toggleCaDispatchPanel;
window.applyReportFilters = applyReportFilters;
window.downloadGstFilingCsv = downloadGstFilingCsv;
window.downloadCaExcelWorkbook = downloadCaExcelWorkbook;
window.downloadActiveReportTableCsv = downloadActiveReportTableCsv;
window.printOfficialGstReport = printOfficialGstReport;
window.saveCaConfigSettings = saveCaConfigSettings;
window.sendGstReportToCa = sendGstReportToCa;

// =========================================================================
// WEBSITE VISITS & TRAFFIC ANALYTICS DASHBOARD
// =========================================================================
let _wvCurrentRange = '7d';
let _wvSearchTimer = null;

function setVisitsRange(rangeKey) {
    _wvCurrentRange = rangeKey || '7d';
    document.querySelectorAll('#wvRangePills .wv-range-btn').forEach(btn => {
        const isActive = btn.dataset.range === _wvCurrentRange;
        btn.classList.toggle('active', isActive);
        btn.style.background = isActive ? 'var(--gold-light)' : 'transparent';
        btn.style.color = isActive ? '#16110f' : 'var(--admin-text-muted)';
        btn.style.fontWeight = isActive ? '700' : '600';
    });
    loadWebsiteVisitsAnalytics(false);
}
window.setVisitsRange = setVisitsRange;

function debounceWebsiteVisitsSearch() {
    if (_wvSearchTimer) clearTimeout(_wvSearchTimer);
    _wvSearchTimer = setTimeout(() => loadWebsiteVisitsAnalytics(false), 320);
}
window.debounceWebsiteVisitsSearch = debounceWebsiteVisitsSearch;

function exportWebsiteVisitsCsv() {
    const url = `/api/admin/visits/export?range=${encodeURIComponent(_wvCurrentRange)}`;
    window.open(url, '_blank');
}
window.exportWebsiteVisitsCsv = exportWebsiteVisitsCsv;

async function loadWebsiteVisitsAnalytics(showFeedback = false, badgeOnly = false) {
    try {
        const device = document.getElementById('wvDeviceFilter')?.value || 'all';
        const search = (document.getElementById('wvSearchInput')?.value || '').trim();
        const qs = new URLSearchParams({
            range: badgeOnly ? 'today' : _wvCurrentRange,
            device: badgeOnly ? 'all' : device,
            search: badgeOnly ? '' : search
        });
        const resp = await fetch(`/api/admin/visits/analytics?${qs.toString()}&t=${Date.now()}`, { cache: 'no-store' });
        if (!resp.ok) throw new Error('Failed to load website visits');
        const data = await resp.json();
        if (!data || !data.success) throw new Error(data?.error || 'Invalid response');

        const s = data.summary || {};
        const navBadge = document.getElementById('countBadgeVisits');
        if (navBadge) navBadge.textContent = Number(s.todayViews || 0).toLocaleString('en-IN');

        if (badgeOnly) return;

        // 1. KPI Cards
        const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        setText('wvKpiLive', Number(s.liveVisitors30m || 0).toLocaleString('en-IN'));
        setText('wvKpiLiveSub', `${Number(s.liveViews30m || 0).toLocaleString('en-IN')} views in last 30m`);
        setText('wvKpiToday', Number(s.todayViews || 0).toLocaleString('en-IN'));
        setText('wvKpiTodaySub', `${Number(s.todayUnique || 0).toLocaleString('en-IN')} unique visitors today`);
        setText('wvKpiTotalViews', Number(s.totalViews || 0).toLocaleString('en-IN'));
        setText('wvKpiAvgPages', `${Number(s.avgPagesPerVisitor || 0).toFixed(1)} pages / visitor`);
        setText('wvKpiUnique', Number(s.uniqueVisitors || 0).toLocaleString('en-IN'));
        setText('wvKpiMobilePct', `${Number(s.mobilePercent || 0).toFixed(0)}%`);
        setText('wvKpiDeviceSub', `${Number(s.mobileViews || 0).toLocaleString('en-IN')} Mobile • ${Number(s.desktopViews || 0).toLocaleString('en-IN')} Desktop`);
        setText('wvKpiProductViews', Number(s.productViews || 0).toLocaleString('en-IN'));

        // 2. Daily Trend Bar Chart
        const chartEl = document.getElementById('wvDailyChart');
        if (chartEl) {
            const trend = data.dailyTrend || [];
            if (!trend.length) {
                chartEl.innerHTML = '<div style="color: var(--admin-text-muted); font-size: 0.85rem; margin: auto;">No visits recorded for this period yet — storefront visits appear here in real time.</div>';
            } else {
                const maxViews = Math.max(1, ...trend.map(d => d.views || 0));
                chartEl.innerHTML = trend.map(d => {
                    const hPct = Math.max(6, Math.round(((d.views || 0) / maxViews) * 100));
                    const shortDate = (d.date || '').slice(5);
                    return `
                        <div style="flex: 1; min-width: 44px; max-width: 72px; display: flex; flex-direction: column; align-items: center; gap: 5px; height: 100%; justify-content: flex-end;" title="${escapeHtml(d.date)}: ${d.views} page views (${d.uniqueVisitors} unique)">
                            <div style="font-size: 0.7rem; font-weight: 700; color: var(--gold-light);">${d.views}</div>
                            <div style="width: 100%; height: ${Math.max(10, Math.round(hPct * 1.15))}px; background: linear-gradient(180deg, #dfbd7c, #9b742c); border-radius: 6px 6px 2px 2px; box-shadow: 0 4px 12px rgba(197,160,89,0.22);"></div>
                            <div style="font-size: 0.68rem; color: var(--admin-text-muted); white-space: nowrap;">${escapeHtml(shortDate)}</div>
                        </div>`;
                }).join('');
            }
        }

        // 3. Traffic Sources
        const srcEl = document.getElementById('wvSourcesList');
        if (srcEl) {
            const sources = data.trafficSources || [];
            if (!sources.length) {
                srcEl.innerHTML = '<div style="color: var(--admin-text-muted); font-size: 0.82rem;">No traffic sources recorded yet.</div>';
            } else {
                srcEl.innerHTML = sources.map(src => `
                    <div>
                        <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 4px;">
                            <span style="color: #fff; font-weight: 600;">${escapeHtml(src.source)}</span>
                            <span style="color: var(--gold-light); font-weight: 700;">${src.views} <span style="color: var(--admin-text-muted); font-weight: 400;">(${src.percent}% • ${src.uniqueVisitors} uniq)</span></span>
                        </div>
                        <div style="height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden;">
                            <div style="width: ${Math.min(100, Math.max(3, src.percent))}%; height: 100%; background: linear-gradient(90deg, #c5a059, #f1d396);"></div>
                        </div>
                    </div>`).join('');
            }
        }

        // 4. OS Breakdown
        const osEl = document.getElementById('wvOsList');
        if (osEl) {
            const osList = data.osBreakdown || [];
            osEl.innerHTML = osList.length ? osList.map(o => `
                <span style="background: rgba(255,255,255,0.05); border: 1px solid rgba(197,160,89,0.28); border-radius: 999px; padding: 5px 11px; font-size: 0.76rem; color: #f5efe6;">
                    <strong>${escapeHtml(o.os)}</strong>: ${o.views} (${o.percent}%)
                </span>`).join('') : '<span style="color: var(--admin-text-muted); font-size: 0.8rem;">No device data yet.</span>';
        }

        // 5. Top Viewed Products
        const prodEl = document.getElementById('wvTopProductsList');
        if (prodEl) {
            const prods = data.topProducts || [];
            prodEl.innerHTML = prods.length ? prods.map((p, i) => `
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; font-size: 0.81rem;">
                    <div style="min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                        <span style="color: var(--gold-light); font-weight: 700; margin-right: 6px;">#${i + 1}</span>
                        <a href="product.html?id=${encodeURIComponent(p.productId)}" target="_blank" style="color: #fff; text-decoration: none; font-weight: 600;">${escapeHtml(p.productName || p.productId)}</a>
                    </div>
                    <span style="color: #7dd3fc; font-weight: 700; white-space: nowrap;">${p.views} views</span>
                </div>`).join('') : '<div style="color: var(--admin-text-muted); font-size: 0.82rem;">No product views recorded yet.</div>';
        }

        // 6. Top Pages
        const pagesEl = document.getElementById('wvTopPagesList');
        if (pagesEl) {
            const pages = data.topPages || [];
            pagesEl.innerHTML = pages.length ? pages.map(pg => `
                <div style="display: flex; justify-content: space-between; font-size: 0.8rem; padding: 4px 2px; border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <span style="color: #e5ddd5; font-family: ui-monospace, monospace;">${escapeHtml(pg.path)}</span>
                    <span style="color: var(--gold-light); font-weight: 600;">${pg.views} <span style="color: var(--admin-text-muted); font-weight: 400;">(${pg.uniqueVisitors} uniq)</span></span>
                </div>`).join('') : '<div style="color: var(--admin-text-muted); font-size: 0.82rem;">No pages recorded yet.</div>';
        }

        // 7. Recent Visits Table
        const tbody = document.getElementById('wvRecentTbody');
        if (tbody) {
            const rows = data.recentVisits || [];
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 24px; color: var(--admin-text-muted);">No matching visits recorded yet. Open the storefront to see live visits stream in!</td></tr>';
            } else {
                tbody.innerHTML = rows.map(v => {
                    const pageDisplay = v.productId
                        ? `<a href="product.html?id=${encodeURIComponent(v.productId)}" target="_blank" style="color: var(--gold-light); font-weight: 600; text-decoration: none;">${escapeHtml(v.productName || v.productId)}</a><div style="font-size: 0.72rem; color: var(--admin-text-muted);">${escapeHtml(v.path)}?id=${escapeHtml(v.productId)}</div>`
                        : `<span style="color: #fff; font-weight: 600;">${escapeHtml(v.path)}</span>${v.pageTitle ? `<div style="font-size: 0.72rem; color: var(--admin-text-muted); max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(v.pageTitle)}</div>` : ''}`;
                    const campHtml = v.utmCampaign
                        ? `<div style="font-size: 0.7rem; color: var(--admin-text-muted); margin-top: 2px;">Campaign: ${escapeHtml(v.utmCampaign)}</div>`
                        : '';
                    const devIcon = v.deviceType === 'Mobile' ? 'fa-mobile-screen' : (v.deviceType === 'Tablet' ? 'fa-tablet-screen-button' : 'fa-desktop');
                    return `
                        <tr>
                            <td style="white-space: nowrap; color: #e5ddd5;">${escapeHtml(v.createdAtIst || v.createdAt)}</td>
                            <td>${pageDisplay}</td>
                            <td>
                                <span style="display: inline-block; padding: 3px 8px; border-radius: 6px; font-size: 0.74rem; font-weight: 600; background: rgba(197,160,89,0.16); color: #f1d396; border: 1px solid rgba(197,160,89,0.35);">${escapeHtml(v.trafficSource)}</span>
                                ${campHtml}
                            </td>
                            <td style="white-space: nowrap;">
                                <i class="fa-solid ${devIcon}" style="color: #7dd3fc; margin-right: 5px;"></i>
                                <span>${escapeHtml(v.deviceType)} • ${escapeHtml(v.osName)} (${escapeHtml(v.browserName)})</span>
                            </td>
                            <td style="font-family: ui-monospace, monospace; font-size: 0.76rem; color: var(--admin-text-muted);">${escapeHtml(v.ipAddress || '-')}</td>
                        </tr>`;
                }).join('');
            }
        }

        if (showFeedback && typeof showToast === 'function') {
            showToast('Website visits analytics refreshed!');
        }
    } catch (err) {
        console.error('[loadWebsiteVisitsAnalytics Error]', err);
        if (showFeedback && typeof showToast === 'function') {
            showToast('Could not load website visits: ' + err.message);
        }
    }
}
window.loadWebsiteVisitsAnalytics = loadWebsiteVisitsAnalytics;


// ============================================================================
// PRODUCT IMAGE CROP & DISPLAY FRAMING STUDIO (v106)
// ============================================================================
let _cropStudioState = {
    productId: null,
    context: null,      // 'table' | 'modal' | 'quick'
    itemId: null,
    targetUrl: '',
    imgSrc: '',
    x: 50,
    y: 22,
    zoom: 1,
    fit: 'cover',
    aspect: '1/1',
    isDragging: false,
    startClientX: 0,
    startClientY: 0,
    startX: 50,
    startY: 22
};

function _findAdminProductById(pid) {
    if (!storeData || !Array.isArray(storeData.products)) return null;
    return storeData.products.find(p => String(p.id) === String(pid)) || null;
}

function _bindCropStudioDragOnce() {
    const vp = document.getElementById('cropStageViewport');
    if (!vp || vp.dataset.dragBound === '1') return;
    vp.dataset.dragBound = '1';

    vp.addEventListener('pointerdown', (e) => {
        if (_cropStudioState.fit === 'contain' && _cropStudioState.zoom <= 1.01) return;
        _cropStudioState.isDragging = true;
        _cropStudioState.startClientX = e.clientX;
        _cropStudioState.startClientY = e.clientY;
        _cropStudioState.startX = _cropStudioState.x;
        _cropStudioState.startY = _cropStudioState.y;
        try { vp.setPointerCapture(e.pointerId); } catch (_) {}
    });

    vp.addEventListener('pointermove', (e) => {
        if (!_cropStudioState.isDragging) return;
        const rect = vp.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dxPct = ((e.clientX - _cropStudioState.startClientX) / rect.width) * 100;
        const dyPct = ((e.clientY - _cropStudioState.startClientY) / rect.height) * 100;
        // Dragging photo right moves focal point left (natural image drag feel)
        const sensitivity = 1.25 / Math.max(1, _cropStudioState.zoom * 0.75);
        _cropStudioState.x = Math.max(0, Math.min(100, Math.round(_cropStudioState.startX - dxPct * sensitivity)));
        _cropStudioState.y = Math.max(0, Math.min(100, Math.round(_cropStudioState.startY - dyPct * sensitivity)));
        _syncCropStudioInputsAndPreview();
    });

    const endDrag = (e) => {
        if (!_cropStudioState.isDragging) return;
        _cropStudioState.isDragging = false;
        try { vp.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);
}

function _syncCropStudioInputsAndPreview() {
    const { x, y, zoom, fit, imgSrc } = _cropStudioState;
    const sx = document.getElementById('cropSliderX');
    const sy = document.getElementById('cropSliderY');
    const sz = document.getElementById('cropSliderZoom');
    const vx = document.getElementById('cropValX');
    const vy = document.getElementById('cropValY');
    const vz = document.getElementById('cropValZoom');

    if (sx) sx.value = String(x);
    if (sy) sy.value = String(y);
    if (sz) sz.value = String(zoom);
    if (vx) vx.textContent = `${Math.round(x)}%`;
    if (vy) vy.textContent = `${Math.round(y)}%`;
    if (vz) vz.textContent = `${Number(zoom).toFixed(2)}×`;

    const covBtn = document.getElementById('cropFitCoverBtn');
    const conBtn = document.getElementById('cropFitContainBtn');
    if (covBtn) covBtn.classList.toggle('active', fit === 'cover');
    if (conBtn) conBtn.classList.toggle('active', fit === 'contain');

    const imgIds = ['cropStageImg', 'cropMiniImg1', 'cropMiniImg2', 'cropMiniImg3'];
    imgIds.forEach(id => {
        const img = document.getElementById(id);
        if (!img) return;
        if (imgSrc && img.getAttribute('src') !== imgSrc) {
            img.src = imgSrc;
        }
        img.style.objectFit = fit;
        img.style.objectPosition = `${x}% ${y}%`;
        img.style.transformOrigin = `${x}% ${y}%`;
        img.style.transform = `scale(${zoom})`;
    });
}

function _openCropStudioInternal(prod, imgUrl, context, itemId) {
    const backdrop = document.getElementById('imageCropStudioBackdrop');
    if (!backdrop) return;

    const existing = (prod && prod.imageFrame && typeof prod.imageFrame === 'object') ? prod.imageFrame : null;
    const optSrc = getOptimizedImgUrl(imgUrl || (prod && prod.primaryImg) || '');

    _cropStudioState = {
        productId: prod ? String(prod.id) : null,
        context: context || 'table',
        itemId: itemId || null,
        targetUrl: imgUrl || (prod && prod.primaryImg) || '',
        imgSrc: optSrc || 'assets/placeholder-jewelry.svg',
        x: existing && Number.isFinite(Number(existing.x)) ? Number(existing.x) : 50,
        y: existing && Number.isFinite(Number(existing.y)) ? Number(existing.y) : 22,
        zoom: existing && Number.isFinite(Number(existing.zoom)) ? Number(existing.zoom) : 1,
        fit: (existing && existing.fit === 'contain') ? 'contain' : 'cover',
        aspect: '1/1',
        isDragging: false,
        startClientX: 0,
        startClientY: 0,
        startX: 50,
        startY: 22
    };

    const titleEl = document.getElementById('cropStudioTitle');
    if (titleEl) {
        const pname = prod && prod.name ? prod.name : 'Product Image';
        titleEl.innerHTML = `<i class="fa-solid fa-crop-simple" style="color: var(--gold-light);"></i> <span>Crop &amp; Reframe — ${escapeHtml(pname)}</span>`;
    }

    const statusEl = document.getElementById('cropStudioStatusMsg');
    if (statusEl) statusEl.style.display = 'none';

    const varRow = document.getElementById('cropApplyVariantsRow');
    const varChk = document.getElementById('cropApplyToDesignGroup');
    if (varChk) varChk.checked = false;
    if (varRow) {
        const hasGroup = prod && prod.designGroup;
        varRow.style.display = hasGroup ? 'flex' : 'none';
    }

    setCropStudioAspect('1/1', document.querySelector('#cropAspectTabs .crop-aspect-tab[data-aspect="1/1"]'));
    _bindCropStudioDragOnce();
    _syncCropStudioInputsAndPreview();
    backdrop.classList.add('active');
}

function openImageCropStudioForProduct(productId) {
    const prod = _findAdminProductById(productId);
    if (!prod) {
        showToast('Product not found.');
        return;
    }
    _openCropStudioInternal(prod, prod.primaryImg || (prod.gallery && prod.gallery[0]) || '', 'table', null);
}
window.openImageCropStudioForProduct = openImageCropStudioForProduct;

function openImageCropStudioForItem(imgId, context) {
    const list = context === 'modal' ? modalEditingProductImages : quickEditingProductImages;
    const item = (list || []).find(i => String(i.id) === String(imgId));
    const pid = context === 'modal'
        ? (document.getElementById('editProductId') ? document.getElementById('editProductId').value : '')
        : quickCurrentProductId;
    const prod = pid ? _findAdminProductById(pid) : null;
    if (!item && !prod) {
        showToast('Please save the product first or select an image.');
        return;
    }
    _openCropStudioInternal(prod, item ? item.url : (prod ? prod.primaryImg : ''), context, imgId);
}
window.openImageCropStudioForItem = openImageCropStudioForItem;

function closeImageCropStudio() {
    const backdrop = document.getElementById('imageCropStudioBackdrop');
    if (backdrop) backdrop.classList.remove('active');
}
window.closeImageCropStudio = closeImageCropStudio;

function setCropStudioAspect(aspect, btnEl) {
    _cropStudioState.aspect = aspect;
    const vp = document.getElementById('cropStageViewport');
    if (vp) {
        vp.classList.remove('aspect-1-1', 'aspect-4-5', 'aspect-5-4');
        if (aspect === '4/5') vp.classList.add('aspect-4-5');
        else if (aspect === '5/4') vp.classList.add('aspect-5-4');
        else vp.classList.add('aspect-1-1');
    }
    document.querySelectorAll('#cropAspectTabs .crop-aspect-tab').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');
}
window.setCropStudioAspect = setCropStudioAspect;

function setCropStudioFit(fit) {
    _cropStudioState.fit = (fit === 'contain') ? 'contain' : 'cover';
    if (_cropStudioState.fit === 'contain' && _cropStudioState.zoom === 1) {
        _cropStudioState.x = 50;
        _cropStudioState.y = 50;
    }
    _syncCropStudioInputsAndPreview();
}
window.setCropStudioFit = setCropStudioFit;

function onCropStudioSliderInput() {
    const sx = document.getElementById('cropSliderX');
    const sy = document.getElementById('cropSliderY');
    const sz = document.getElementById('cropSliderZoom');
    if (sx) _cropStudioState.x = parseFloat(sx.value) || 50;
    if (sy) _cropStudioState.y = parseFloat(sy.value) || 22;
    if (sz) _cropStudioState.zoom = parseFloat(sz.value) || 1;
    _syncCropStudioInputsAndPreview();
}
window.onCropStudioSliderInput = onCropStudioSliderInput;

function applyCropStudioPreset(x, y, zoom, fit) {
    _cropStudioState.x = x;
    _cropStudioState.y = y;
    _cropStudioState.zoom = zoom;
    _cropStudioState.fit = fit || 'cover';
    _syncCropStudioInputsAndPreview();
}
window.applyCropStudioPreset = applyCropStudioPreset;

function resetCropStudioDefaults() {
    applyCropStudioPreset(50, 22, 1, 'cover');
}
window.resetCropStudioDefaults = resetCropStudioDefaults;

async function _persistImageFrameToServer(payload) {
    const resp = await fetch('/api/admin/product/image-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (!resp.ok || !data.success) {
        throw new Error(data.error || 'Failed to save image framing');
    }
    return data;
}

async function saveImageCropStudioFraming() {
    const btn = document.getElementById('btnApplyDisplayFrame');
    const statusEl = document.getElementById('cropStudioStatusMsg');
    const pid = _cropStudioState.productId;
    if (!pid) {
        showToast('Save the new product first before applying display framing.');
        return;
    }

    const frame = {
        x: Math.round(_cropStudioState.x * 10) / 10,
        y: Math.round(_cropStudioState.y * 10) / 10,
        zoom: Math.round(_cropStudioState.zoom * 100) / 100,
        fit: _cropStudioState.fit
    };
    const applyGroup = !!(document.getElementById('cropApplyToDesignGroup') && document.getElementById('cropApplyToDesignGroup').checked);

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving Display Framing...';
    }
    try {
        const res = await _persistImageFrameToServer({
            productId: pid,
            imageFrame: frame,
            applyToDesignGroup: applyGroup
        });

        // Update local storeData in memory immediately
        const mainProd = _findAdminProductById(pid);
        if (mainProd) {
            mainProd.imageFrame = { ...frame };
            if (applyGroup && mainProd.designGroup && Array.isArray(storeData.products)) {
                storeData.products.forEach(pr => {
                    if (pr && pr.designGroup === mainProd.designGroup) pr.imageFrame = { ...frame };
                });
            }
        }
        if (typeof filterAdminProducts === 'function') filterAdminProducts();

        if (statusEl) {
            statusEl.textContent = `Display framing saved live (${res.updatedCount || 1} piece${(res.updatedCount || 1) > 1 ? 's' : ''} updated)!`;
            statusEl.style.display = 'block';
        }
        showToast(`Display framing saved live for ${res.updatedCount || 1} piece(s)!`);
    } catch (err) {
        showToast('Error: ' + (err.message || err));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-check"></i> Apply Display Framing (Instant &amp; Non-Destructive)';
        }
    }
}
window.saveImageCropStudioFraming = saveImageCropStudioFraming;

async function clearImageCropStudioFraming() {
    const pid = _cropStudioState.productId;
    if (!pid) return;
    const applyGroup = !!(document.getElementById('cropApplyToDesignGroup') && document.getElementById('cropApplyToDesignGroup').checked);
    try {
        await _persistImageFrameToServer({
            productId: pid,
            reset: true,
            applyToDesignGroup: applyGroup
        });
        const mainProd = _findAdminProductById(pid);
        if (mainProd) {
            delete mainProd.imageFrame;
            if (applyGroup && mainProd.designGroup && Array.isArray(storeData.products)) {
                storeData.products.forEach(pr => {
                    if (pr && pr.designGroup === mainProd.designGroup) delete pr.imageFrame;
                });
            }
        }
        resetCropStudioDefaults();
        if (typeof filterAdminProducts === 'function') filterAdminProducts();
        showToast('Custom framing cleared back to default.');
    } catch (err) {
        showToast('Could not clear framing: ' + (err.message || err));
    }
}
window.clearImageCropStudioFraming = clearImageCropStudioFraming;

async function saveImageCropStudioCroppedCopy() {
    const btn = document.getElementById('btnSaveCroppedCopy');
    const statusEl = document.getElementById('cropStudioStatusMsg');
    const pid = _cropStudioState.productId;
    const srcImg = document.getElementById('cropStageImg');
    if (!pid || !srcImg || !srcImg.naturalWidth) {
        showToast('Image is not fully loaded yet. Please wait a moment and try again.');
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Rendering &amp; Uploading Cropped Photo...';
    }

    try {
        // Compute exact output dimensions matching active preview aspect ratio
        let outW = 1000, outH = 1000;
        if (_cropStudioState.aspect === '4/5') { outW = 960; outH = 1200; }
        else if (_cropStudioState.aspect === '5/4') { outW = 1200; outH = 960; }

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outW, outH);

        // Load clean same-origin copy for canvas export
        const imgObj = await new Promise((resolve, reject) => {
            const im = new Image();
            im.crossOrigin = 'anonymous';
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('Could not load image for cropping'));
            im.src = _cropStudioState.imgSrc + (_cropStudioState.imgSrc.includes('?') ? '&' : '?') + '_crop=' + Date.now();
        });

        const iw = imgObj.naturalWidth;
        const ih = imgObj.naturalHeight;
        const scaleBase = _cropStudioState.fit === 'contain'
            ? Math.min(outW / iw, outH / ih)
            : Math.max(outW / iw, outH / ih);
        const drawW = iw * scaleBase;
        const drawH = ih * scaleBase;
        const fx = _cropStudioState.x / 100;
        const fy = _cropStudioState.y / 100;
        const baseX = (outW - drawW) * fx;
        const baseY = (outH - drawH) * fy;

        const z = _cropStudioState.zoom || 1;
        const origX = outW * fx;
        const origY = outH * fy;

        ctx.save();
        ctx.translate(origX, origY);
        ctx.scale(z, z);
        ctx.translate(-origX, -origY);
        ctx.drawImage(imgObj, baseX, baseY, drawW, drawH);
        ctx.restore();

        const blob = await new Promise(res => canvas.toBlob(res, 'image/webp', 0.92));
        if (!blob) throw new Error('Canvas export failed');

        const formData = new FormData();
        formData.append('file', blob, `cropped_${pid}_${Date.now()}.webp`);
        const upResp = await fetch('/api/upload', { method: 'POST', body: formData });
        const upData = await upResp.json();
        if (!upResp.ok || !upData.url) {
            throw new Error(upData.error || 'Upload failed');
        }

        // Persist the new cropped image URL & reset CSS offset to clean center (50/50, 1x)
        const saveRes = await _persistImageFrameToServer({
            productId: pid,
            croppedImageUrl: upData.url,
            targetImageUrl: _cropStudioState.targetUrl,
            imageFrame: { x: 50, y: 50, zoom: 1, fit: 'cover' }
        });

        // Update local memory + active modals cleanly
        const mainProd = _findAdminProductById(pid);
        if (mainProd) {
            if (!_cropStudioState.targetUrl || mainProd.primaryImg === _cropStudioState.targetUrl) {
                mainProd.primaryImg = upData.url;
            }
            mainProd.imageFrame = { x: 50, y: 50, zoom: 1, fit: 'cover' };
            if (Array.isArray(mainProd.gallery)) {
                const gi = mainProd.gallery.indexOf(_cropStudioState.targetUrl);
                if (gi >= 0) mainProd.gallery[gi] = upData.url;
                else mainProd.gallery.unshift(upData.url);
            }
            if (Array.isArray(mainProd.images)) {
                const im = mainProd.images.find(x => x && x.url === _cropStudioState.targetUrl);
                if (im) im.url = upData.url;
            }
        }

        if (_cropStudioState.context === 'modal' && _cropStudioState.itemId) {
            const it = (modalEditingProductImages || []).find(i => String(i.id) === String(_cropStudioState.itemId));
            if (it) it.url = upData.url;
            if (typeof renderProductImagesManagerGrid === 'function') renderProductImagesManagerGrid('modal');
        } else if (_cropStudioState.context === 'quick' && _cropStudioState.itemId) {
            const it = (quickEditingProductImages || []).find(i => String(i.id) === String(_cropStudioState.itemId));
            if (it) it.url = upData.url;
            if (typeof renderProductImagesManagerGrid === 'function') renderProductImagesManagerGrid('quick');
        }

        _cropStudioState.targetUrl = upData.url;
        _cropStudioState.imgSrc = upData.url;
        applyCropStudioPreset(50, 50, 1, 'cover');
        if (typeof filterAdminProducts === 'function') filterAdminProducts();

        if (statusEl) {
            statusEl.textContent = 'Permanently cropped image uploaded & applied live!';
            statusEl.style.display = 'block';
        }
        showToast('Cropped image saved & applied live!');
    } catch (err) {
        console.error('[Crop Studio Error]', err);
        showToast('Could not save cropped copy: ' + (err.message || err));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-scissors"></i> Save Permanently Cropped Image Copy';
        }
    }
}
window.saveImageCropStudioCroppedCopy = saveImageCropStudioCroppedCopy;


// ==========================================================================
// SHOP BY OCCASION — ADMIN CURATOR, PRODUCT PICKER & CARD MANAGER
// ==========================================================================
const DEFAULT_ADMIN_OCCASIONS = [
    {
        id: 1,
        slug: 'wedding-edit',
        name: 'The Wedding Edit',
        kicker: 'Bridal Couture',
        subtitle: 'Bridal jewellery, chokers & statement sets',
        description: 'Opulent bridal jewellery, royal chokers, and heirloom statement sets crafted for weddings, sangeets, and grand receptions.',
        image: 'assets/uploads/hero_IMG_1011_1793295629.webp',
        fallbackImage: 'assets/categories/necklaces.webp',
        active: true
    },
    {
        id: 2,
        slug: 'festive-edit',
        name: 'The Festive Edit',
        kicker: 'Celebrations',
        subtitle: 'Jewellery for celebrations & special occasions',
        description: 'Radiant festive silhouettes crafted for Diwali, pujas, family gatherings, and joyous celebrations.',
        image: 'assets/uploads/hero_892EBCFB-E4CE-4CD6-BDBE-47798CFE11CF_1793289393.webp',
        fallbackImage: 'assets/categories/earrings.webp',
        active: true
    },
    {
        id: 3,
        slug: 'everyday-elegance',
        name: 'Everyday Elegance',
        kicker: 'Daily Luxury',
        subtitle: 'Minimal, sophisticated daily wear',
        description: 'Effortless, minimal, and sophisticated daily wear designed to bring quiet luxury to every day.',
        image: 'assets/uploads/category_34560A54-F191-486A-8F70-F0E62330BE19_1793297326.webp',
        fallbackImage: 'assets/categories/pendants.webp',
        active: true
    },
    {
        id: 4,
        slug: 'evening-edit',
        name: 'The Evening Edit',
        kicker: 'After Hours',
        subtitle: 'Statement pieces for parties & evenings',
        description: 'Captivating statement pieces and luminous silhouettes designed for cocktail parties, soirées, and glamorous evenings.',
        image: 'assets/uploads/hero_51DDE93C-C31C-4457-B2D1-964786154BD7_1793298307.webp',
        fallbackImage: 'assets/categories/wristwear.webp',
        active: true
    }
];

let activeAdminOccasionSlug = 'wedding-edit';
let occasionPickerPage = 1;
const occasionPickerPageSize = 18;
let occasionPickerSelectedIds = new Set();

function _escOccHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getAdminOccasions() {
    if (storeData && Array.isArray(storeData.occasions) && storeData.occasions.length > 0) {
        return storeData.occasions;
    }
    if (storeData) {
        storeData.occasions = DEFAULT_ADMIN_OCCASIONS.map(o => ({ ...o }));
        return storeData.occasions;
    }
    return DEFAULT_ADMIN_OCCASIONS;
}
window.getAdminOccasions = getAdminOccasions;

function getProductOccasionsList(p) {
    if (!p || !p.occasions) return [];
    if (Array.isArray(p.occasions)) {
        return [...new Set(p.occasions.map(s => String(s || '').trim().toLowerCase()).filter(Boolean))];
    }
    if (typeof p.occasions === 'string') {
        const s = p.occasions.trim();
        if (!s) return [];
        if (s.startsWith('[')) {
            try {
                const parsed = JSON.parse(s);
                if (Array.isArray(parsed)) return [...new Set(parsed.map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
            } catch (e) {}
        }
        return [...new Set(s.split(',').map(x => x.trim().toLowerCase()).filter(Boolean))];
    }
    return [];
}
window.getProductOccasionsList = getProductOccasionsList;

function getOccasionDisplayName(slug) {
    const occ = getAdminOccasions().find(o => o.slug === slug);
    return occ ? occ.name : slug;
}

function formatAdminOccasionPillsHtml(p) {
    const occs = getProductOccasionsList(p);
    if (!occs.length) return '';
    return `<div class="admin-table-occasion-pills">${occs.map(slug => {
        const label = getOccasionDisplayName(slug);
        return `<span class="admin-occasion-chip" title="Listed in ${_escOccHtml(label)}">
            <i class="fa-solid fa-champagne-glasses" style="font-size:0.62rem;"></i>
            ${_escOccHtml(label)}
            <button type="button" onclick="event.stopPropagation(); removeProductFromOccasion('${_escOccHtml(p.id)}', '${_escOccHtml(slug)}')" title="Remove from ${_escOccHtml(label)}">&times;</button>
        </span>`;
    }).join('')}</div>`;
}
window.formatAdminOccasionPillsHtml = formatAdminOccasionPillsHtml;

function setModalOccasionCheckboxes(occList) {
    const wrap = document.getElementById('prodOccasionsCheckboxes');
    if (!wrap) return;
    const occasions = getAdminOccasions();
    const icons = {
        'wedding-edit': '💍',
        'festive-edit': '🪔',
        'everyday-elegance': '☀️',
        'evening-edit': '🌙'
    };
    const activeSet = new Set((occList || []).map(s => String(s).toLowerCase()));
    wrap.innerHTML = occasions.map(o => `
        <label class="occasion-modal-pill">
            <input type="checkbox" value="${_escOccHtml(o.slug)}" ${activeSet.has(o.slug) ? 'checked' : ''}>
            <span>${icons[o.slug] || '✨'} ${_escOccHtml(o.name)}</span>
        </label>
    `).join('');
}
window.setModalOccasionCheckboxes = setModalOccasionCheckboxes;

function getModalSelectedOccasions() {
    const wrap = document.getElementById('prodOccasionsCheckboxes');
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('input[type="checkbox"]:checked'))
        .map(cb => String(cb.value || '').trim().toLowerCase())
        .filter(Boolean);
}
window.getModalSelectedOccasions = getModalSelectedOccasions;

function syncAdminOccasionFilterOptions() {
    const occasions = getAdminOccasions();
    const icons = {
        'wedding-edit': '💍',
        'festive-edit': '🪔',
        'everyday-elegance': '☀️',
        'evening-edit': '🌙'
    };
    const filterSel = document.getElementById('productOccasionFilter');
    if (filterSel) {
        const prev = filterSel.value || 'all';
        filterSel.innerHTML = `
            <option value="all">✨ All Occasions</option>
            ${occasions.map(o => `<option value="${_escOccHtml(o.slug)}">${icons[o.slug] || '✨'} ${_escOccHtml(o.name)}</option>`).join('')}
            <option value="__any__">★ Any Occasion Assigned</option>
            <option value="__none__">— Not Assigned to Occasion</option>
        `;
        filterSel.value = prev;
    }
    const bulkSel = document.getElementById('bulkOccasionSelect');
    if (bulkSel) {
        const prevB = bulkSel.value || (occasions[0]?.slug || 'wedding-edit');
        bulkSel.innerHTML = occasions.map(o => `<option value="${_escOccHtml(o.slug)}">${icons[o.slug] || '✨'} ${_escOccHtml(o.name)}</option>`).join('');
        bulkSel.value = prevB;
    }
}

function getOccasionProductCountsMap() {
    const counts = {};
    const prods = storeData?.products || [];
    prods.forEach(p => {
        getProductOccasionsList(p).forEach(slug => {
            counts[slug] = (counts[slug] || 0) + 1;
        });
    });
    return counts;
}

function renderOccasionsAdmin() {
    const grid = document.getElementById('occasionsAdminGrid');
    const occasions = getAdminOccasions();
    syncAdminOccasionFilterOptions();
    if (!occasions.some(o => o.slug === activeAdminOccasionSlug) && occasions.length) {
        activeAdminOccasionSlug = occasions[0].slug;
    }
    const counts = getOccasionProductCountsMap();

    if (grid) {
        grid.innerHTML = occasions.map(o => {
            const cnt = counts[o.slug] || 0;
            const isActive = o.slug === activeAdminOccasionSlug;
            const imgUrl = getOptimizedImgUrl(o.image || o.fallbackImage || 'assets/categories/necklaces.webp');
            const fbUrl = o.fallbackImage || 'assets/categories/necklaces.webp';
            return `
                <div class="occasion-admin-card ${isActive ? 'is-active' : ''}" onclick="selectAdminOccasionCurator('${_escOccHtml(o.slug)}')">
                    <div class="occasion-admin-card-media">
                        <img src="${_escOccHtml(imgUrl)}" alt="${_escOccHtml(o.name)}" onerror="this.onerror=null; this.src='${_escOccHtml(fbUrl)}';">
                        <div class="occasion-admin-card-overlay"></div>
                        <span class="occasion-admin-kicker">${_escOccHtml(o.kicker || 'Curated Edit')}</span>
                        <span class="occasion-admin-count-pill ${cnt === 0 ? 'is-empty' : ''}">${cnt} ${cnt === 1 ? 'Piece' : 'Pieces'}</span>
                    </div>
                    <div class="occasion-admin-card-body">
                        <h4>${_escOccHtml(o.name)}</h4>
                        <p>${_escOccHtml(o.subtitle || o.description || '')}</p>
                        <div class="occasion-admin-card-actions">
                            <button type="button" class="btn-admin-primary btn-sm" onclick="event.stopPropagation(); selectAdminOccasionCurator('${_escOccHtml(o.slug)}', true)">
                                <i class="fa-solid fa-list-check"></i> Curate
                            </button>
                            <button type="button" class="btn-admin-outline btn-sm" onclick="event.stopPropagation(); openOccasionEditModal('${_escOccHtml(o.slug)}')">
                                <i class="fa-regular fa-pen-to-square"></i> Edit Card
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Render switcher pills
    const pillsEl = document.getElementById('occasionSwitcherPills');
    if (pillsEl) {
        pillsEl.innerHTML = occasions.map(o => {
            const cnt = counts[o.slug] || 0;
            const isActive = o.slug === activeAdminOccasionSlug;
            return `
                <button type="button" class="occasion-switch-pill ${isActive ? 'active' : ''}" onclick="selectAdminOccasionCurator('${_escOccHtml(o.slug)}')">
                    <span>${_escOccHtml(o.name)}</span>
                    <span class="pill-num">${cnt}</span>
                </button>
            `;
        }).join('');
    }

    // Update active workspace header
    const activeOcc = occasions.find(o => o.slug === activeAdminOccasionSlug) || occasions[0];
    if (activeOcc) {
        const titleEl = document.getElementById('activeOccasionCuratorTitle');
        const subEl = document.getElementById('activeOccasionCuratorSubtitle');
        const linkEl = document.getElementById('activeOccasionStorefrontLink');
        if (titleEl) titleEl.textContent = activeOcc.name;
        if (subEl) subEl.textContent = activeOcc.subtitle || activeOcc.description || '';
        if (linkEl) linkEl.href = `catalog.html?occasion=${encodeURIComponent(activeOcc.slug)}`;
    }

    renderOccasionAssignedList();
    renderOccasionPickerGrid();
}
window.renderOccasionsAdmin = renderOccasionsAdmin;

function selectAdminOccasionCurator(slug, scrollToWorkspace = false) {
    activeAdminOccasionSlug = slug;
    occasionPickerSelectedIds.clear();
    occasionPickerPage = 1;
    renderOccasionsAdmin();
    if (scrollToWorkspace) {
        const ws = document.getElementById('occasionCuratorWorkspace');
        if (ws) ws.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}
window.selectAdminOccasionCurator = selectAdminOccasionCurator;

function renderOccasionAssignedList() {
    const listEl = document.getElementById('occasionAssignedList');
    const countEl = document.getElementById('occasionAssignedCount');
    if (!listEl) return;

    const q = (document.getElementById('occasionAssignedSearch')?.value || '').trim().toLowerCase();
    const allAssigned = (storeData?.products || []).filter(p => getProductOccasionsList(p).includes(activeAdminOccasionSlug));
    if (countEl) countEl.textContent = allAssigned.length;

    const filtered = q ? allAssigned.filter(p =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && String(p.sku).toLowerCase().includes(q)) ||
        (p.subCategory && p.subCategory.toLowerCase().includes(q))
    ) : allAssigned;

    if (!filtered.length) {
        listEl.innerHTML = `
            <div style="text-align: center; padding: 38px 16px; color: var(--admin-text-muted); font-size: 0.84rem;">
                <i class="fa-solid fa-champagne-glasses" style="font-size: 1.8rem; color: rgba(197,160,89,0.45); display: block; margin-bottom: 10px;"></i>
                ${allAssigned.length === 0
                    ? `No products listed under <strong>${_escOccHtml(getOccasionDisplayName(activeAdminOccasionSlug))}</strong> yet.<br>Select pieces from the catalog picker on the right to add them.`
                    : 'No listed pieces match your filter.'}
            </div>
        `;
        return;
    }

    listEl.innerHTML = filtered.map(p => {
        const thumb = getOptimizedImgUrl(p.primaryImg || '');
        const price = Number(p.priceINR || 0).toLocaleString('en-IN');
        return `
            <div class="occasion-assigned-row">
                <img src="${_escOccHtml(thumb)}" alt="${_escOccHtml(p.name)}" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
                <div class="occasion-assigned-info">
                    <div class="occasion-assigned-name" title="${_escOccHtml(p.name)}">${_escOccHtml(p.name)}</div>
                    <div class="occasion-assigned-meta">SKU: ${_escOccHtml(p.sku || p.id)} • ${_escOccHtml(p.subCategory || p.category || '')} • <strong style="color: var(--gold-light);">₹${price}</strong></div>
                </div>
                <button type="button" class="btn-icon btn-delete" onclick="removeProductFromOccasion('${_escOccHtml(p.id)}', '${_escOccHtml(activeAdminOccasionSlug)}')" title="Remove from this occasion">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
        `;
    }).join('');
}
window.renderOccasionAssignedList = renderOccasionAssignedList;

function onOccasionPickerCategoryChange() {
    const cat = document.getElementById('occasionPickerCategory')?.value || 'all';
    const subSel = document.getElementById('occasionPickerSubCategory');
    if (subSel) {
        if (cat === 'all') {
            subSel.innerHTML = '<option value="all">All Sub-Categories</option>';
        } else {
            const subs = (typeof getDistinctSubCategories === 'function') ? getDistinctSubCategories(cat, 'products') : [];
            subSel.innerHTML = '<option value="all">All Sub-Categories</option>' + subs.map(s => `<option value="${_escOccHtml(s)}">${_escOccHtml(s)}</option>`).join('');
        }
    }
    onOccasionPickerFilterChange();
}
window.onOccasionPickerCategoryChange = onOccasionPickerCategoryChange;

function onOccasionPickerFilterChange() {
    occasionPickerPage = 1;
    renderOccasionPickerGrid();
}
window.onOccasionPickerFilterChange = onOccasionPickerFilterChange;

function updateOccasionPickerSelectedBtn() {
    const btn = document.getElementById('btnAddSelectedToOccasion');
    const span = document.getElementById('occasionPickerSelectedCount');
    if (span) span.textContent = occasionPickerSelectedIds.size;
    if (btn) btn.style.display = occasionPickerSelectedIds.size > 0 ? 'inline-flex' : 'none';
}

function toggleOccasionPickerSelect(prodId, checked) {
    const idStr = String(prodId);
    if (checked) occasionPickerSelectedIds.add(idStr);
    else occasionPickerSelectedIds.delete(idStr);
    updateOccasionPickerSelectedBtn();
    const card = document.querySelector(`.occasion-picker-card[data-picker-id="${CSS.escape(idStr)}"]`);
    if (card) card.classList.toggle('is-selected', checked);
}
window.toggleOccasionPickerSelect = toggleOccasionPickerSelect;

function renderOccasionPickerGrid() {
    const grid = document.getElementById('occasionPickerGrid');
    const pagEl = document.getElementById('occasionPickerPagination');
    if (!grid) return;

    const q = (document.getElementById('occasionPickerSearch')?.value || '').trim().toLowerCase();
    const cat = document.getElementById('occasionPickerCategory')?.value || 'all';
    const sub = document.getElementById('occasionPickerSubCategory')?.value || 'all';
    const stock = document.getElementById('occasionPickerStock')?.value || 'in_stock';

    let items = [...(storeData?.products || [])];
    if (stock === 'in_stock') {
        items = items.filter(p => !(p.disabled == 1 || p.active === false || p.active === 0 || p.stockStatus === 'Out of Stock' || (p.stockQty !== undefined && p.stockQty <= 0)));
    }
    if (cat !== 'all') {
        items = items.filter(p => (cat === 'wristwear' ? (p.category === 'wristwear' || p.category === 'bracelets') : p.category === cat));
    }
    if (sub !== 'all') {
        items = items.filter(p => String(p.subCategory || p.sub_category || '').toLowerCase() === sub.toLowerCase());
    }
    if (q) {
        const words = q.split(/\s+/).filter(Boolean);
        items = items.filter(p => {
            const hay = `${p.name || ''} ${p.sku || ''} ${p.id || ''} ${p.subCategory || ''} ${p.category || ''} ${p.stoneColor || ''}`.toLowerCase();
            return words.every(w => hay.includes(w));
        });
    }

    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / occasionPickerPageSize));
    if (occasionPickerPage > totalPages) occasionPickerPage = totalPages;
    const startIdx = (occasionPickerPage - 1) * occasionPickerPageSize;
    const pageItems = items.slice(startIdx, startIdx + occasionPickerPageSize);

    if (!pageItems.length) {
        grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 36px 12px; color: var(--admin-text-muted); font-size: 0.84rem;">No matching products found.</div>`;
        if (pagEl) pagEl.innerHTML = '';
        updateOccasionPickerSelectedBtn();
        return;
    }

    grid.innerHTML = pageItems.map(p => {
        const idStr = String(p.id);
        const isAssigned = getProductOccasionsList(p).includes(activeAdminOccasionSlug);
        const isSel = occasionPickerSelectedIds.has(idStr);
        const thumb = getOptimizedImgUrl(p.primaryImg || '');
        const price = Number(p.priceINR || 0).toLocaleString('en-IN');
        return `
            <div class="occasion-picker-card ${isAssigned ? 'is-assigned' : ''} ${isSel ? 'is-selected' : ''}" data-picker-id="${_escOccHtml(idStr)}">
                <div class="occasion-picker-card-top">
                    <input type="checkbox" ${isSel ? 'checked' : ''} ${isAssigned ? 'disabled' : ''} onchange="toggleOccasionPickerSelect('${_escOccHtml(idStr)}', this.checked)" style="margin-top: 3px; cursor: pointer;">
                    <img src="${_escOccHtml(thumb)}" alt="${_escOccHtml(p.name)}" onerror="this.onerror=null; this.src='assets/placeholder-jewelry.svg';">
                    <div style="min-width: 0; flex: 1;">
                        <div class="occasion-picker-card-title" title="${_escOccHtml(p.name)}">${_escOccHtml(p.name)}</div>
                        <div class="occasion-picker-card-sub">${_escOccHtml(p.subCategory || p.category || '')} • SKU ${_escOccHtml(p.sku || p.id)}</div>
                    </div>
                </div>
                <div class="occasion-picker-card-foot">
                    <strong style="color: var(--gold-light); font-size: 0.8rem;">₹${price}</strong>
                    ${isAssigned
                        ? `<button type="button" class="btn-admin-outline btn-sm" style="padding: 3px 9px; font-size: 0.72rem; border-color: rgba(74,222,128,0.45); color: #86efac;" onclick="removeProductFromOccasion('${_escOccHtml(idStr)}', '${_escOccHtml(activeAdminOccasionSlug)}')" title="Click to remove from this edit"><i class="fa-solid fa-check"></i> Added</button>`
                        : `<button type="button" class="btn-admin-primary btn-sm" style="padding: 3px 9px; font-size: 0.72rem;" onclick="addProductToOccasion('${_escOccHtml(idStr)}', '${_escOccHtml(activeAdminOccasionSlug)}')"><i class="fa-solid fa-plus"></i> Add</button>`
                    }
                </div>
            </div>
        `;
    }).join('');

    if (pagEl) {
        pagEl.innerHTML = `
            <span>Showing ${startIdx + 1}–${Math.min(startIdx + pageItems.length, total)} of ${total.toLocaleString('en-IN')} pieces</span>
            <div style="display: flex; gap: 6px; align-items: center;">
                <button type="button" class="btn-admin-outline btn-sm" ${occasionPickerPage <= 1 ? 'disabled' : ''} onclick="occasionPickerPage = Math.max(1, occasionPickerPage - 1); renderOccasionPickerGrid();">Prev</button>
                <span>Page ${occasionPickerPage} / ${totalPages}</span>
                <button type="button" class="btn-admin-outline btn-sm" ${occasionPickerPage >= totalPages ? 'disabled' : ''} onclick="occasionPickerPage = Math.min(${totalPages}, occasionPickerPage + 1); renderOccasionPickerGrid();">Next</button>
            </div>
        `;
    }
    updateOccasionPickerSelectedBtn();
}
window.renderOccasionPickerGrid = renderOccasionPickerGrid;

async function persistProductOccasionUpdate(ids, occasions, mode = 'add') {
    const cleanIds = (ids || []).map(String).filter(Boolean);
    if (!cleanIds.length) return false;
    try {
        const res = await fetch('/api/db/products/occasions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: cleanIds, occasions, mode, employeeName: 'Admin' })
        });
        const data = await res.json();
        if (!data.success) {
            showToast(data.error || 'Failed to update Shop by Occasion');
            return false;
        }
        const updatedMap = data.updatedMap || {};
        (storeData?.products || []).forEach(p => {
            const k1 = String(p.id);
            const k2 = p.dbId ? String(p.dbId) : '';
            if (updatedMap[k1] !== undefined) p.occasions = updatedMap[k1];
            else if (k2 && updatedMap[k2] !== undefined) p.occasions = updatedMap[k2];
        });
        renderOccasionsAdmin();
        filterAdminProducts();
        updateBadgeCounts();
        showToast(data.message || 'Shop by Occasion updated!');
        return true;
    } catch (err) {
        showToast('Error updating occasions: ' + (err.message || err));
        return false;
    }
}

async function addProductToOccasion(prodId, occSlug) {
    occasionPickerSelectedIds.delete(String(prodId));
    await persistProductOccasionUpdate([prodId], [occSlug], 'add');
}
window.addProductToOccasion = addProductToOccasion;

async function removeProductFromOccasion(prodId, occSlug) {
    await persistProductOccasionUpdate([prodId], [occSlug], 'remove');
}
window.removeProductFromOccasion = removeProductFromOccasion;

async function addSelectedPickerProductsToOccasion() {
    const ids = Array.from(occasionPickerSelectedIds);
    if (!ids.length) return;
    const ok = await persistProductOccasionUpdate(ids, [activeAdminOccasionSlug], 'add');
    if (ok) {
        occasionPickerSelectedIds.clear();
        updateOccasionPickerSelectedBtn();
    }
}
window.addSelectedPickerProductsToOccasion = addSelectedPickerProductsToOccasion;

async function applyBulkOccasionChange(mode = 'add') {
    const ids = Array.from(adminSelectedProductIds);
    if (!ids.length) {
        showToast('Please select at least one product first');
        return;
    }
    const sel = document.getElementById('bulkOccasionSelect');
    const occSlug = sel ? sel.value.trim() : '';
    if (!occSlug) {
        showToast('Please choose an occasion edit');
        return;
    }
    const ok = await persistProductOccasionUpdate(ids, [occSlug], mode);
    if (ok) {
        deselectAllProducts();
    }
}
window.applyBulkOccasionChange = applyBulkOccasionChange;

function openOccasionEditModal(slug) {
    const occ = getAdminOccasions().find(o => o.slug === slug);
    if (!occ) return;
    document.getElementById('editOccasionId').value = occ.id || '';
    document.getElementById('editOccasionSlug').value = occ.slug || '';
    document.getElementById('occEditName').value = occ.name || '';
    document.getElementById('occEditKicker').value = occ.kicker || '';
    document.getElementById('occEditSubtitle').value = occ.subtitle || '';
    document.getElementById('occEditDescription').value = occ.description || '';
    document.getElementById('occEditImage').value = occ.image || '';
    const prev = document.getElementById('occEditImgPreview');
    if (prev) prev.src = getOptimizedImgUrl(occ.image || occ.fallbackImage || 'assets/categories/necklaces.webp');
    document.getElementById('occasionModalTitle').textContent = `Edit "${occ.name}" Card`;
    document.getElementById('occasionModalBackdrop').classList.add('active');
}
window.openOccasionEditModal = openOccasionEditModal;

function closeOccasionEditModal() {
    const el = document.getElementById('occasionModalBackdrop');
    if (el) el.classList.remove('active');
}
window.closeOccasionEditModal = closeOccasionEditModal;

async function uploadOccasionCoverImage(input) {
    const file = input?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            const resp = await fetch('/api/admin/upload-image', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filename: file.name,
                    data: ev.target.result,
                    section: 'occasion'
                })
            });
            const data = await resp.json();
            if (data.url) {
                document.getElementById('occEditImage').value = data.url;
                const prev = document.getElementById('occEditImgPreview');
                if (prev) prev.src = data.url;
                showToast('Occasion cover photo uploaded!');
            } else {
                showToast(data.error || 'Upload failed');
            }
        } catch (err) {
            showToast('Upload error: ' + err.message);
        }
    };
    reader.readAsDataURL(file);
}
window.uploadOccasionCoverImage = uploadOccasionCoverImage;

async function handleSaveOccasionCard(e) {
    e.preventDefault();
    const payload = {
        id: document.getElementById('editOccasionId').value || undefined,
        slug: document.getElementById('editOccasionSlug').value.trim(),
        name: document.getElementById('occEditName').value.trim(),
        kicker: document.getElementById('occEditKicker').value.trim(),
        subtitle: document.getElementById('occEditSubtitle').value.trim(),
        description: document.getElementById('occEditDescription').value.trim(),
        image: document.getElementById('occEditImage').value.trim(),
        active: true
    };
    try {
        const resp = await fetch('/api/admin/occasions/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (data.success && Array.isArray(data.occasions)) {
            if (storeData) storeData.occasions = data.occasions;
            closeOccasionEditModal();
            renderOccasionsAdmin();
            showToast(data.message || 'Occasion card saved!');
        } else {
            showToast(data.error || 'Failed to save occasion card');
        }
    } catch (err) {
        showToast('Error saving occasion card: ' + err.message);
    }
}
window.handleSaveOccasionCard = handleSaveOccasionCard;


// ====================================================
// INSTAGRAM PUBLISHER & SCHEDULER AGENT UI
// ====================================================
async function loadInstagramPublishQueue() {
    const listEl = document.getElementById('igPublishQueueList');
    const badgeEl = document.getElementById('igPubTokenBadge');
    try {
        const res = await fetch('/api/instagram/publish-queue');
        const data = await res.json();
        if (badgeEl) {
            if (data.hasToken) {
                badgeEl.innerHTML = `<i class="fa-solid fa-circle-check"></i> Token Ready (@${data.handle || 'soreva_jewels'})`;
                badgeEl.className = 'insta-status-pill ready';
            } else {
                badgeEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Meta Token Needed`;
                badgeEl.className = 'insta-status-pill';
            }
        }
        if (!listEl) return;
        const queue = Array.isArray(data.queue) ? data.queue : [];
        if (queue.length === 0) {
            listEl.innerHTML = '<div style="font-size: 0.8rem; color: var(--admin-text-muted);">No scheduled or published posts yet. Use the form above to publish now or schedule a post.</div>';
            return;
        }
        listEl.innerHTML = queue.map(item => {
            const st = (item.status || 'scheduled').toLowerCase();
            const color = st === 'published' ? '#34d399' : (st === 'failed' ? '#f87171' : '#f4c6cf');
            const linkHtml = item.permalink ? `<a href="${item.permalink}" target="_blank" style="color: #f4c6cf; font-size: 0.76rem; margin-left: 8px;">View Post ↗</a>` : '';
            const errHtml = item.error ? `<div style="font-size: 0.74rem; color: #f87171; margin-top: 3px;">${String(item.error).replace(/</g, '&lt;')}</div>` : '';
            const title = (item.productName || item.skuId || item.mediaType || 'Instagram Post').replace(/</g, '&lt;');
            const capPreview = (item.caption || '').slice(0, 110).replace(/</g, '&lt;');
            return `
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08);">
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <span style="font-size:0.72rem; font-weight:700; text-transform:uppercase; color:${color};">${st}</span>
                            <span style="font-size:0.74rem; color:var(--admin-text-muted);">${item.mediaType || 'IMAGE'}</span>
                            <strong style="font-size:0.84rem; color:var(--admin-text);">${title}</strong>
                            <span style="font-size:0.74rem; color:var(--admin-text-muted);">${item.publishedAtIST || item.scheduledAtIST || ''}</span>
                            ${linkHtml}
                        </div>
                        <div style="font-size:0.76rem; color:var(--admin-text-muted); margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${capPreview}</div>
                        ${errHtml}
                    </div>
                    <button type="button" class="btn-admin-outline" onclick="deleteIgScheduleItem('${item.id}')" style="padding:4px 8px; font-size:0.72rem;">Remove</button>
                </div>`;
        }).join('');
    } catch (e) {
        if (listEl) listEl.innerHTML = '<div style="font-size:0.8rem; color:#f87171;">Could not load Instagram publish queue.</div>';
    }
}

async function generateIgAgentCaption() {
    const skuId = document.getElementById('igPubSkuId')?.value.trim() || '';
    const mediaType = document.getElementById('igPubMediaType')?.value || 'IMAGE';
    const mediaInput = document.getElementById('igPubMediaUrl');
    const capInput = document.getElementById('igPubCaption');
    try {
        const res = await fetch('/api/instagram/generate-caption', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ skuId })
        });
        const data = await res.json();
        if (data.success) {
            if (capInput) capInput.value = data.caption || '';
            if (mediaInput && !mediaInput.value.trim()) {
                mediaInput.value = (mediaType === 'REELS' && data.videoUrl) ? data.videoUrl : (data.imageUrl || data.videoUrl || '');
            }
            if (typeof showToast === 'function') showToast(`Caption generated for ${data.productName || 'Sorèva'}!`);
        }
    } catch (e) {
        if (typeof showToast === 'function') showToast('Failed to generate caption');
    }
}

async function publishToInstagramNow() {
    const btn = document.getElementById('btnIgPublishNow');
    const mediaType = document.getElementById('igPubMediaType')?.value || 'IMAGE';
    const mediaUrl = document.getElementById('igPubMediaUrl')?.value.trim() || '';
    const caption = document.getElementById('igPubCaption')?.value.trim() || '';
    const skuId = document.getElementById('igPubSkuId')?.value.trim() || '';
    if (!mediaUrl) {
        if (typeof showToast === 'function') showToast('Enter a public HTTPS image or MP4 URL first');
        return;
    }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Publishing...'; }
    try {
        const res = await fetch('/api/instagram/publish-now', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mediaType, mediaUrl, caption, skuId })
        });
        const data = await res.json();
        if (typeof showToast === 'function') showToast(data.success ? (data.message || 'Published to Instagram!') : (data.error || 'Publish failed'));
        loadInstagramPublishQueue();
    } catch (e) {
        if (typeof showToast === 'function') showToast('Network error publishing to Instagram');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-rocket"></i> Publish Now to Instagram'; }
    }
}

async function scheduleInstagramPost() {
    const mediaType = document.getElementById('igPubMediaType')?.value || 'IMAGE';
    const mediaUrl = document.getElementById('igPubMediaUrl')?.value.trim() || '';
    const caption = document.getElementById('igPubCaption')?.value.trim() || '';
    const skuId = document.getElementById('igPubSkuId')?.value.trim() || '';
    const scheduledAt = document.getElementById('igPubScheduleTime')?.value || '';
    if (!mediaUrl || !scheduledAt) {
        if (typeof showToast === 'function') showToast('Enter both Media URL and Schedule Date/Time (IST)');
        return;
    }
    try {
        const res = await fetch('/api/instagram/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mediaType, mediaUrl, caption, skuId, scheduledAt })
        });
        const data = await res.json();
        if (typeof showToast === 'function') showToast(data.success ? data.message : (data.error || 'Failed to schedule'));
        loadInstagramPublishQueue();
    } catch (e) {
        if (typeof showToast === 'function') showToast('Failed to schedule post');
    }
}

async function deleteIgScheduleItem(id) {
    try {
        await fetch('/api/instagram/schedule/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
        });
        loadInstagramPublishQueue();
    } catch (e) {}
}


// ====================================================
// CANVA CONNECT & AUTOMATED AD GENERATOR UI
// ====================================================
function toggleCanvaConfigBox() {
    const box = document.getElementById('canvaConfigFields');
    if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function loadCanvaStatus() {
    const badge = document.getElementById('canvaConnBadge');
    const btn = document.getElementById('btnConnectCanva');
    try {
        const res = await fetch('/api/canva/status');
        const data = await res.json();
        if (badge) {
            if (data.connected) {
                badge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Canva Connected';
                badge.className = 'insta-status-pill ready';
            } else if (data.hasClientCreds) {
                badge.innerHTML = '<i class="fa-solid fa-plug"></i> Canva Ready to Authorize';
                badge.className = 'insta-status-pill';
            } else {
                badge.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Local Renderer Active (Add Canva Keys for Cloud)';
                badge.className = 'insta-status-pill';
            }
        }
        if (btn) btn.textContent = data.connected ? 'Reconnect Canva' : 'Connect Canva Account';
        const tplInput = document.getElementById('canvaBrandTemplateInput');
        if (tplInput && data.brandTemplateId) tplInput.value = data.brandTemplateId;
        const redirInput = document.getElementById('canvaRedirectUriInput');
        if (redirInput && data.redirectUri) redirInput.value = data.redirectUri;
    } catch (e) {}
}

async function saveCanvaConfig() {
    const clientId = document.getElementById('canvaClientIdInput')?.value.trim() || '';
    const clientSecret = document.getElementById('canvaClientSecretInput')?.value.trim() || '';
    const brandTemplateId = document.getElementById('canvaBrandTemplateInput')?.value.trim() || '';
    const redirectUri = document.getElementById('canvaRedirectUriInput')?.value.trim() || '';
    try {
        const res = await fetch('/api/canva/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientId, clientSecret, brandTemplateId, redirectUri })
        });
        const data = await res.json();
        if (typeof showToast === 'function') showToast(data.message || data.error || 'Saved');
        loadCanvaStatus();
    } catch (e) {
        if (typeof showToast === 'function') showToast('Failed to save Canva config');
    }
}

async function connectCanvaOAuth() {
    try {
        const res = await fetch('/api/canva/oauth/start');
        const data = await res.json();
        if (data.success && data.authUrl) {
            window.location.href = data.authUrl;
        } else {
            toggleCanvaConfigBox();
            if (typeof showToast === 'function') showToast(data.error || 'Enter Canva Client ID & Secret first');
        }
    } catch (e) {
        if (typeof showToast === 'function') showToast('Failed to start Canva OAuth');
    }
}

async function generateCanvaSalesAd() {
    const skuId = document.getElementById('igPubSkuId')?.value.trim() || '';
    const mediaType = document.getElementById('igPubMediaType')?.value || 'IMAGE';
    const shade = document.getElementById('igPubShade')?.value || 'auto';
    const customHook = document.getElementById('igPubCustomHook')?.value.trim() || '';
    const btn = document.getElementById('btnGenCanvaAd');
    const statusEl = document.getElementById('igAdGenStatusText');
    if (!skuId) {
        if (typeof showToast === 'function') showToast('Enter a Product SKU (e.g. czm_51698) first');
        return;
    }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Designing Ad...'; }
    if (statusEl) statusEl.textContent = 'Generating ad & retrieving image...';
    try {
        const res = await fetch('/api/canva/generate-ad', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ skuId, mediaType, shade, customHook })
        });
        const data = await res.json();
        if (data.success) {
            const mediaInput = document.getElementById('igPubMediaUrl');
            const capInput = document.getElementById('igPubCaption');
            if (mediaInput) mediaInput.value = data.mediaUrl || '';
            if (capInput) capInput.value = data.caption || '';

            const box = document.getElementById('igAdPreviewBox');
            const img = document.getElementById('igAdPreviewImg');
            const meta = document.getElementById('igAdPreviewMeta');
            const note = document.getElementById('igAdPreviewNote');
            const link = document.getElementById('igAdCanvaEditLink');
            if (box) box.style.display = 'flex';
            if (img) img.src = data.previewUrl || data.mediaUrl || '';
            if (meta) meta.textContent = `${data.productName} · Shade: ${data.shade} · ${data.usedCanva ? 'Rendered via Canva' : 'Rendered via Sorèva Ad Engine'}`;
            if (note) note.textContent = data.note || 'Ready for 1-click publish to @soreva_jewels!';
            if (link) {
                if (data.canvaDesignUrl) {
                    link.href = data.canvaDesignUrl;
                    link.style.display = 'inline-block';
                } else {
                    link.style.display = 'none';
                }
            }
            if (statusEl) statusEl.textContent = 'Ad ready! Click "Publish Now to Instagram (1-Click)" below.';
            if (typeof showToast === 'function') showToast('Sales Ad generated & loaded for 1-click publish!');
        } else {
            if (statusEl) statusEl.textContent = data.error || 'Generation failed';
            if (typeof showToast === 'function') showToast(data.error || 'Ad generation failed');
        }
    } catch (e) {
        if (statusEl) statusEl.textContent = 'Error generating ad';
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-sparkles"></i> Generate Sales Ad (Canva → Retrieve Ready Post)'; }
    }
}
