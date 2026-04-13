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
        globalContext = await globalBrowser.newContext();
    }
    return globalContext;
}

app.post('/api/process-url', async (req, res) => {
    let { url } = req.body;
    if (!url) return res.status(400).json({ success: false, error: 'URL is required' });

    console.log(`Processing URL: ${url}`);
    // Immediately respond to the frontend so it doesn't wait for Playwright to finish
    res.json({ success: true, message: 'Processing started in browser.' });

    try {
        const context = await getBrowserContext();
        const page = await context.newPage();

        // 1. Go to the URL
        if (!url.startsWith('http')) url = 'https://' + url;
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
        } else {
            // Unknown platform, stay on current page and try to find any product
            listingUrl = page.url();
        }

        if (listingUrl !== page.url()) {
            await page.goto(listingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('Timeout going to listing'));
        }

        await page.waitForTimeout(3000); // wait for dynamic lists to load

        // 4. Find the first product link and click it
        const productLinkClicked = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('a'));
            
            // Heuristic for product cards
            for (let a of links) {
                const href = a.getAttribute('href') || '';
                if (!href || href === '#' || href.startsWith('javascript')) continue;
                
                // Exclude common non-product links
                if (href.match(/(cart|checkout|login|account|contact|about|collections|category|shop)/i)) {
                    if (!href.includes('product')) continue; 
                }

                // Make sure the link wraps an image or is substantial
                const rect = a.getBoundingClientRect();
                const hasImage = a.querySelector('img');
                
                if (rect.width > 50 && rect.height > 50 && hasImage) {
                    a.click();
                    return true;
                }
            }
            
            // Fallback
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
        
        // Wait for product page to load
        await page.waitForTimeout(5000);
        
        // 5. Add to Cart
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
            
            // Form submission fallback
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
        
        await page.waitForTimeout(4000); // Wait for cart drawer/modal

        // 6. Proceed to Checkout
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

        // Intentionally leaving the browser open for the user to see checkout page

    } catch (err) {
        console.error(`[${url}] Error:`, err);
    }
});

const PORT = 3000;
app.listen(PORT, () => console.log(`Test Orders API server listening on port ${PORT}`));
