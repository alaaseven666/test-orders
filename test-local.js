const { chromium } = require('playwright');
const fs = require('fs');

async function testUrl(url) {
    console.log(`\n===========================================`);
    console.log(`Testing URL: ${url}`);
    let browser;
    try {
        browser = await chromium.launch({ headless: true });
        const context = await browser.newContext();
        const page = await context.newPage();

        if (!url.startsWith('http')) url = 'https://' + url;
        await page.goto(url, { waitUntil: 'load', timeout: 30000 }).catch(() => console.log('Timeout or error on initial load'));

        const platform = await page.evaluate(() => {
            if (window.Shopify) return 'shopify';
            if (window.woocommerce_params || document.querySelector('.woocommerce')) return 'woocommerce';
            if (window.Salla || document.querySelector('meta[content*="Salla"]')) return 'salla';
            if (window.zid || document.querySelector('meta[content*="Zid"]')) return 'zid';
            if (document.querySelector('meta[content*="Wix"]')) return 'wix';
            return 'unknown';
        });
        
        console.log(`[${url}] Detected Platform: ${platform}`);

        let listingUrl = '';
        const urlObj = new URL(page.url());
        
        if (platform === 'shopify') {
            listingUrl = `${urlObj.origin}/collections/all?sort_by=price-ascending`;
        } else if (platform === 'woocommerce') {
            listingUrl = `${urlObj.origin}/shop/?orderby=price`;
        } else if (platform === 'salla') {
            listingUrl = `${urlObj.origin}/products?sort=price_asc`;
        } else {
            listingUrl = page.url();
        }

        if (listingUrl !== page.url()) {
            await page.goto(listingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('Timeout going to listing'));
        }

        await page.waitForTimeout(3000);

        const productLinkClicked = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('a'));
            for (let a of links) {
                const href = a.getAttribute('href') || '';
                if (!href || href === '#' || href.startsWith('javascript')) continue;
                if (href.match(/(cart|checkout|login|account|contact|about|collections|category|shop)/i)) {
                    if (!href.includes('product')) continue; 
                }
                const rect = a.getBoundingClientRect();
                const hasImage = a.querySelector('img');
                if (rect.width > 50 && rect.height > 50 && hasImage) {
                    a.click();
                    return true;
                }
            }
            for (let a of links) {
                const rect = a.getBoundingClientRect();
                if (rect.width > 100 && rect.height > 100 && a.href && !a.href.includes('user')) {
                    a.click();
                    return true;
                }
            }
            return false;
        });

        console.log(`[${url}] Product link clicked:`, productLinkClicked);
        if (!productLinkClicked) {
            console.log(`[${url}] Failed to click a product link.`);
            await browser.close();
            return;
        }
        
        await page.waitForTimeout(5000);
        
        const addedToCart = await page.evaluate(() => {
            const btnTexts = ['add to cart', 'add to bag', 'اضف للسلة', 'إضافة للسلة', 'إضافة إلى السلة', 'أضف إلى السلة'];
            const buttons = Array.from(document.querySelectorAll('button, a, input[type="submit"], input[type="button"]'));
            for (let btn of buttons) {
                const text = (btn.innerText || btn.value || '').toLowerCase().trim();
                const aria = (btn.getAttribute('aria-label') || '').toLowerCase().trim();
                if (btnTexts.some(t => text.includes(t) || aria.includes(t))) {
                    btn.click();
                    return true;
                }
            }
            const form = document.querySelector('form[action*="cart"]');
            if (form) {
                const submit = form.querySelector('button, input[type="submit"]');
                if (submit) {
                    submit.click();
                    return true;
                }
            }
            return false;
        });
        
        console.log(`[${url}] Add to cart clicked:`, addedToCart);
        if (!addedToCart) {
            console.log(`[${url}] Failed to click add to cart.`);
            await browser.close();
            return;
        }
        
        await page.waitForTimeout(4000);

        const checkoutClicked = await page.evaluate(() => {
            const checkoutTexts = ['checkout', 'إتمام الطلب', 'الدفع', 'اتمام الطلب'];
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
    } catch (err) {
        console.error(`[${url}] Error:`, err);
    } finally {
        if (browser) await browser.close();
    }
}

async function runTests() {
    const urls = [
        'rahek.net',
        'https://regal-honey.com/',
        'koueider.com',
        'aseeleg.com',
        'epimedyumlu1.myeasyorders.com',
        'https://assaloon.com/'
    ];
    for (let u of urls) {
        await testUrl(u);
    }
}

runTests();
