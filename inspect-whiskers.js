const { chromium } = require('playwright');

async function run() {
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
        console.log('Adding to cart via URL...');
        await page.goto('https://whiskers.shop/cart/add?id=36188827091105&quantity=1', { waitUntil: 'load' });
        
        await page.waitForTimeout(3000);
        
        console.log('Going to checkout...');
        await page.goto('https://whiskers.shop/checkout');
        
        console.log('Waiting for checkout page to stabilize...');
        await page.waitForTimeout(10000);
        
        console.log('Analyzing frames and inputs...');
        const frames = page.frames();
        console.log(`Total frames: ${frames.length}`);
        
        for (const frame of frames) {
            console.log(`--- Frame: ${frame.url()} ---`);
            const inputs = await frame.evaluate(() => {
                return Array.from(document.querySelectorAll('input, select')).map(i => ({
                    tag: i.tagName,
                    id: i.id,
                    name: i.name,
                    placeholder: i.placeholder,
                    type: i.type,
                    ariaLabel: i.getAttribute('aria-label'),
                    autocomplete: i.getAttribute('autocomplete'),
                    value: i.value,
                    isVisible: i.offsetWidth > 0 && i.offsetHeight > 0
                }));
            });
            console.log('Elements found:', JSON.stringify(inputs.filter(i => i.isVisible), null, 2));
        }
    } catch (e) {
        console.error('Error during inspection:', e);
    } finally {
        console.log('Done. Closing in 40 seconds...');
        await new Promise(r => setTimeout(r, 40000));
        await browser.close();
    }
}

run();
