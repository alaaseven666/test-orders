const express = require('express');
const cors = require('cors');
const { chromium } = require('playwright');
const fs = require('fs');
const app = express();

app.use(cors());
app.use(express.json());

let globalBrowser = null;
let globalContext = null;

function getExecutablePath() {
    const paths = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ];
    for (let p of paths) {
        if (fs.existsSync(p)) return p;
    }
    return undefined;
}

async function getBrowserContext() {
    if (!globalBrowser) {
        globalBrowser = await chromium.launch({ 
            headless: false,
            executablePath: getExecutablePath()
        });
        globalContext = await globalBrowser.newContext({
            ignoreHTTPSErrors: true,
            viewport: { width: 1280, height: 720 }
        });
    }
    return globalContext;
}

app.post('/api/process-url', async (req, res) => {
    let { url } = req.body;
    if (!url) return res.status(400).json({ success: false, error: 'URL is required' });

    console.log(`Processing URL: ${url}`);

    try {
        const context = await getBrowserContext();
        const page = await context.newPage();

        // 1. Go to the URL
        if (!url.startsWith('http')) url = 'https://' + url;
        
        // Listen to console logs inside the browser for debugging
        page.on('console', msg => console.log(`[${url} BROWSER] ${msg.text()}`));

        await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(() => console.log('Timeout or error on initial load'));

        // 2. Platform Detection
        const platform = await page.evaluate(() => {
            if (window.Shopify) return 'shopify';
            if (window.woocommerce_params || document.querySelector('.woocommerce')) return 'woocommerce';
            if (window.Salla || document.querySelector('meta[content*="Salla"]')) return 'salla';
            if (window.zid || document.querySelector('meta[content*="Zid"]')) return 'zid';
            if (document.querySelector('meta[content*="Wix"]')) return 'wix';
            return 'unknown';
        });
        
        console.log(`[${url}] Detected Platform: ${platform}`);

        // 3. Navigate to cheapest product list
        let listingUrl = '';
        const urlObj = new URL(page.url());
        
        if (platform === 'shopify') {
            listingUrl = `${urlObj.origin}/collections/all?sort_by=price-ascending`;
        } else if (platform === 'woocommerce') {
            listingUrl = `${urlObj.origin}/shop/?orderby=price`;
        } else if (platform === 'salla') {
            listingUrl = `${urlObj.origin}/products?sort=price_asc`;
        } else if (platform === 'zid') {
            listingUrl = `${urlObj.origin}/products?sort_by=price&order=asc`;
        } else {
            // Unknown platform, stay on current page and try to find any product
            listingUrl = page.url();
        }

        if (listingUrl !== page.url()) {
            await page.goto(listingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('Timeout going to listing'));
        }

        await page.waitForTimeout(3000); // wait for dynamic lists to load

        // Heuristic to find the best product link
        let productLinkClicked = false;

        // Handle popups (new tabs)
        context.on('page', async popup => {
            console.log(`[${url}] Potential product popup detected: ${popup.url()}`);
            // If we're still waiting for a product page, this might be it
            if (!productLinkClicked) {
                // ... logic to switch to this page if needed ...
            }
        });

        const productHref = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('a'));
            let productLinks = [];
            
            for (let a of links) {
                const href = a.getAttribute('href') || '';
                if (!href || href === '#' || href.startsWith('javascript')) continue;
                if (href.match(/(cart|checkout|login|account|contact|about|collections|category|shop)/i) && !href.includes('product')) continue;

                const rect = a.getBoundingClientRect();
                const hasImage = a.querySelector('img');
                
                if (rect.width > 50 && rect.height > 50 && hasImage) {
                    let priceText = '';
                    const container = a.closest('div[class*="product"], div[class*="item"], li, .s-product-card-entry') || a.parentElement;
                    priceText = container ? container.innerText : a.innerText;

                    let match = priceText.match(/[\d,]+(\.\d{1,2})?/g);
                    let price = 999999;
                    if (match) {
                        let prices = match.map(m => parseFloat(m.replace(/,/g, ''))).filter(p => p > 0);
                        if (prices.length > 0) price = Math.min(...prices);
                    }
                    
                    productLinks.push({ href: a.href, price });
                }
            }
            
            if (productLinks.length > 0) {
                productLinks.sort((a, b) => a.price - b.price);
                return productLinks[0].href;
            }
            
            // Final fallback
            for (let a of links) {
                const rect = a.getBoundingClientRect();
                if (rect.width > 100 && rect.height > 100 && a.href && !a.href.includes('user')) return a.href;
            }
            return null;
        });

        if (productHref) {
            console.log(`[${url}] Navigating to product: ${productHref}`);
            await page.goto(productHref, { waitUntil: 'load', timeout: 30000 }).catch(e => console.log('Timeout going to product page'));
            productLinkClicked = true;
        }
        
        if (!productLinkClicked && page.url() !== urlObj.origin + '/') {
            console.log(`[${url}] Failed to find product on listing page, falling back to homepage...`);
            await page.goto(urlObj.origin, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('Timeout going to origin'));
            await page.waitForTimeout(4000);
            productLinkClicked = await clickProduct();
        }

        console.log(`[${url}] Product link clicked:`, productLinkClicked);
        
        // Wait for product page to load
        await page.waitForTimeout(5000);
        
        // 5. Add to Cart
        let addedToCart = false;
        try {
            const btnTexts = ['add to cart', 'add to bag', 'اضف للسلة', 'إضافة للسلة', 'إضافة إلى السلة', 'أضف إلى السلة', 'اضافة للسلة', 'شراء الآن', 'buy now'];
            const selectors = [
                'button[name="add"]',
                '.add-to-cart',
                '#AddToCart',
                '[data-add-to-cart]',
                'input[type="submit"][value*="Add" i]',
                ...btnTexts.map(t => `button:has-text("${t}")`),
                ...btnTexts.map(t => `a:has-text("${t}")`)
            ];
            
            for (const sel of selectors) {
                const loc = page.locator(sel).first();
                if (await loc.isVisible({ timeout: 2000 })) {
                    await loc.click();
                    addedToCart = true;
                    console.log(`[${url}] Clicked Add to Cart using locator: ${sel}`);
                    break;
                }
            }
        } catch (e) { console.log(`[${url}] Native click failed:`, e.message); }

        if (!addedToCart) {
            addedToCart = await page.evaluate(async () => {
                // ... same AJAX fallback ...
                try {
                    const res = await fetch('/cart/add.js', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ items: [{ id: window.ShopifyAnalytics?.meta?.product?.variants[0]?.id, quantity: 1 }] })
                    });
                    return res.ok;
                } catch (e) { return false; }
            });
        }

        
        console.log(`[${url}] Add to cart clicked:`, addedToCart);
        await page.waitForTimeout(4000);

        // Verify cart has items before checkout
        const cartCount = await page.evaluate(async () => {
            try {
                const res = await fetch('/cart.js');
                const cart = await res.json();
                return cart.item_count;
            } catch (e) { return 0; }
        });
        console.log(`[${url}] Cart count check:`, cartCount);

        // 6. Proceed to Checkout
        const checkoutClicked = await page.evaluate(() => {
            const checkoutTexts = ['checkout', 'إتمام الطلب', 'الدفع', 'اتمام الطلب', 'متابعة الطلب', 'متابعة الشراء', 'إنهاء الطلب', 'إكمال الطلب', 'استكمال الطلب', 'proceed to checkout', 'secure checkout'];
            const buttons = Array.from(document.querySelectorAll('button, a, input'));
            
            for (let btn of buttons) {
                const text = (btn.innerText || btn.value || '').toLowerCase().trim();
                const href = (btn.getAttribute('href') || '').toLowerCase();
                
                if (checkoutTexts.some(t => text.includes(t)) || href.includes('checkout')) {
                    btn.click();
                    return true;
                }
            }
            return false;
        });
        
        console.log(`[${url}] Checkout clicked:`, checkoutClicked);
        
        // Wait for navigation to the actual checkout page
        try {
            await page.waitForURL(u => u.includes('checkout') || u.includes('payment'), { timeout: 15000 });
            console.log(`[${url}] Navigated to checkout URL: ${page.url()}`);
        } catch(e) {
            console.log(`[${url}] Did not detect checkout URL change. Current URL: ${page.url()}. Forcing /checkout navigation...`);
            await page.goto(`${urlObj.origin}/checkout`, { waitUntil: 'load', timeout: 30000 }).catch(e2 => console.log('Final fallback to /checkout failed'));
        }

        // 7. Perform the Checkout Automation
        console.log(`[${url}] Ready for checkout automation...`);
        
        let customerData;
        try {
            customerData = JSON.parse(fs.readFileSync('./checkout-config.json', 'utf8'));
        } catch (e) {
            throw new Error('Failed to read checkout-config.json. Please ensure it exists.');
        }

        // Wait for any visible input to appear (React/Shopify hydration)
        try {
            await page.waitForSelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])', { timeout: 20000 });
            console.log(`[${url}] Checkout form detected. URL: ${page.url()}`);
        } catch(e) {
            console.log(`[${url}] Timeout waiting for checkout form.`);
        }
        await page.waitForTimeout(3000); // Extra wait for React hydration

        // Use Playwright's native fill (handles React inputs) across all frames
        const fillField = async (selectors, value) => {
            if (!value) return false;
            let filledAny = false;
            const frames = page.frames();
            for (const frame of frames) {
                for (const sel of selectors) {
                    try {
                        const locs = frame.locator(sel);
                        const count = await locs.count();
                        for (let i = 0; i < count; i++) {
                            const loc = locs.nth(i);
                            if (await loc.isVisible({ timeout: 500 })) {
                                await loc.click({ timeout: 500 });
                                await loc.fill(value, { timeout: 1000 });
                                // Trigger blur and input/change events just in case
                                await loc.evaluate(el => {
                                    el.dispatchEvent(new Event('input', { bubbles: true }));
                                    el.dispatchEvent(new Event('change', { bubbles: true }));
                                    el.blur();
                                });
                                console.log(`[${url}] Filled element ${i+1}/${count} of "${sel}" in frame ${frame.url()}`);
                                filledAny = true;
                            }
                        }
                    } catch (e) { /* skip errors */ }
                }
            }
            if (!filledAny) console.log(`[${url}] MISSING field for: ${selectors[0]}`);
            return filledAny;
        };

        // Fill all form fields using Playwright native API
        await fillField(['[name="email"]', '[placeholder*="email" i]', '[id*="email" i]', '[autocomplete="email"]'], customerData.email);
        await fillField(['[name="firstName"]', '[name="first_name"]', '[placeholder*="first" i]', '[id*="first" i]', '[autocomplete="given-name"]'], customerData.firstName);
        await fillField(['[name="lastName"]', '[name="last_name"]', '[placeholder*="last" i]', '[id*="last" i]', '[autocomplete="family-name"]'], customerData.lastName);
        // Fallback full name field
        await fillField(['[name="name"]', '[placeholder*="name" i]:not([placeholder*="first" i]):not([placeholder*="last" i])'], `${customerData.firstName} ${customerData.lastName}`);
        await fillField(['[name="phone"]', '[name="mobile"]', '[type="tel"]', '[autocomplete="tel"]', '[placeholder*="phone" i]', '[placeholder*="mobile" i]', '[placeholder*="هاتف" i]', '[placeholder*="جوال" i]', '[placeholder*="موبايل" i]', '[aria-label*="هاتف" i]', '[aria-label*="mobile" i]', '[placeholder*="Mobile Number" i]'], customerData.phone);
        await fillField(['[name="address1"]', '[placeholder*="address" i]', '[id*="address" i]', '[autocomplete="address-line1"]'], customerData.address);
        await fillField(['[name="city"]', '[placeholder*="city" i]', '[id*="city" i]', '[autocomplete="address-level2"]'], customerData.city);

        // Handle country dropdown
        try {
            for (const frame of page.frames()) {
                const countrySelect = frame.locator('select[name="countryCode"], select[name="country"], select[id*="country" i]').first();
                if (await countrySelect.isVisible({ timeout: 1000 })) {
                    await countrySelect.selectOption({ label: customerData.country });
                    console.log(`[${url}] Selected country: ${customerData.country} in frame ${frame.url()}`);
                    await page.waitForTimeout(1500); // wait for state dropdown to update
                    break;
                }
            }
        } catch(e) { console.log(`[${url}] Country select not found`); }

        // Handle state/province dropdown
        try {
            for (const frame of page.frames()) {
                const stateSelect = frame.locator('select[name="zone"], select[name="state"], select[name="province"], select[id*="province" i], select[id*="state" i]').first();
                if (await stateSelect.isVisible({ timeout: 1000 })) {
                    const stateOptions = ['alexandria', 'الإسكندرية', 'الاسكندرية', customerData.state];
                    for (const opt of stateOptions) {
                        try { 
                            await stateSelect.selectOption({ label: new RegExp(opt, 'i') });
                            console.log(`[${url}] Selected state: ${opt} in frame ${frame.url()}`);
                            break;
                        } catch(e2) { /* try next */ }
                    }
                    break;
                }
            }
        } catch(e) { console.log(`[${url}] State select not found`); }

        // Wait for page to settle after filling
        await page.waitForTimeout(2000);

        // Now handle COD selection + final order button across all frames
        let checkoutResult = { success: false, message: 'Cash on Delivery option not found. Aborted.' };
        
        for (const frame of page.frames()) {
            try {
                const result = await frame.evaluate(async () => {
                    const sleep = ms => new Promise(r => setTimeout(r, ms));
                    const codKeywords = ['cash on delivery', 'cod', 'دفع عند الاستلام', 'الدفع عند الاستلام', 'الدفع عند الإستلام', 'الدفع عند الاستلام (cod)'];
                    
                    const potentialCodElements = Array.from(document.querySelectorAll('label, div, span, p, b, strong, h1, h2, h3, h4, h5, h6'));
                    let codFoundInFrame = false;
                    let successInFrame = false;

                    for (const el of potentialCodElements) {
                        const text = el.innerText.toLowerCase().trim();
                        if (el.offsetWidth > 0 && text.length < 50 && codKeywords.some(k => text.includes(k))) {
                            const container = el.closest('label, [role="radio"], [role="checkbox"], .payment-method, .radio-wrapper, ._n89f5k2, [data-payment-method], .payment-method-wrapper, fieldset > div') || el;
                            container.click();
                            codFoundInFrame = true;
                            break;
                        }
                    }

                    if (codFoundInFrame) {
                        await sleep(3000);
                        const orderKeywords = ['complete order', 'pay now', 'place order', 'تأكيد الطلب', 'إكمال الطلب', 'إتمام الطلب', 'اعتمد الطلب', 'submit order', 'إرسال الطلب', 'الطلب الكامل'];
                        const buttons = Array.from(document.querySelectorAll('button, input[type="submit"], a.btn, [type="button"], [role="button"]'));
                        for (const btn of buttons) {
                            const btnText = (btn.innerText || btn.value || '').toLowerCase().trim();
                            if (btn.offsetWidth > 0 && btn.offsetHeight > 0 && orderKeywords.some(k => btnText.includes(k))) {
                                btn.click();
                                successInFrame = true;
                                break;
                            }
                        }
                        if (successInFrame) return { success: true, message: "Order placed using Cash on Delivery." };
                        return { success: false, message: "Found COD but could not find the Place Order button to finalize." };
                    }
                    return null;
                });

                if (result) {
                    checkoutResult = result;
                    if (result.success) break;
                }
            } catch (e) { }
        }

        console.log(`[${url}] Checkout Result:`, checkoutResult.message);

        // Wait a bit to observe success/failure page
        await page.waitForTimeout(5000);
        
        // After success/failure, close the tab and move to the next URL
        console.log(`[${url}] Closing tab...`);
        await page.close();
        
        if (checkoutResult.success) {
            res.json({ success: true, message: checkoutResult.message });
        } else {
            res.json({ success: false, message: checkoutResult.message });
        }

    } catch (err) {
        console.error(`[${url}] Error:`, err);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: err.message });
        }
    }
});

const PORT = 3000;
app.listen(PORT, () => console.log(`Test Orders API server listening on port ${PORT}`));
