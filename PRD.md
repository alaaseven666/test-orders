# Product Requirements Document (PRD)
**Product Name:** Automated E-commerce Checkout Testing Tool (Test Orders)
**Version:** 1.0

## 1. Introduction
The "Test Orders" tool is a Node.js and Playwright-based automation application designed to streamline the process of testing e-commerce checkout flows directly on competitor or client websites. It allows users to input a list of e-commerce store URLs, sequentially navigate to each, add the cheapest product to the cart, fill out shipping and billing details, and complete the order using the "Cash on Delivery" (COD) method. 

## 2. Objectives and Goals
- **Automate Repetitive Tasks:** Eliminate the need for manual data entry and navigation when placing test orders across dozens or hundreds of websites.
- **Platform Agnosticism (Targeted):** Support multiple common e-commerce platforms primarily focusing on Shopify, with heuristic support for WooCommerce, Salla, Zid, and Wix.
- **Resilience:** Handle complex DOM structures, React-based synthetic events, and iframe-embedded checkout forms natively.
- **Sequential Processing:** Ensure requests are processed one by one to avoid browser overload and tracking confusion.

## 3. System Architecture
The application is structured into three main components:

1.  **Frontend Interface (`app.js` & HTML UI)**
    *   Allows the user to upload a list of competitor URLs (e.g., via Excel spreadsheet `standard form for testing.xlsx` or text box).
    *   Iterates through the provided URLs sequentially.
    *   Communicates with the backend API to trigger the automation for a single URL at a time.
    *   Displays progress, success, and error logs for each URL.

2.  **Backend API & Automation Engine (`server.js`)**
    *   An Express.js server providing an endpoint `/api/process-url`.
    *   Utilizes **Playwright (`chromium`)** for browser automation.
    *   Handles platform detection, intelligent product selection, cart operations, form filling (across all frames to bypass iframe restrictions), and final order placement.

3.  **Configuration (`checkout-config.json`)**
    *   A static JSON file storing the mock/test user data required for checkout (Name, Email, Phone, Address, City, State, Country). 

## 4. Core Features & User Flow

### 4.1 URL Ingestion and Management
- The system accepts a batch of URLs.
- It processes them sequentially (waits for URL 1 to finish before starting URL 2).

### 4.2 Automation Flow (Per URL)
For every URL processed, the Playwright engine executes the following steps:

1.  **Navigation & Platform Detection:**
    *   Navigates to the base URL.
    *   Injects JavaScript to detect `window.Shopify`, `window.woocommerce_params`, `window.Salla`, or `window.zid` to categorize the platform.

2.  **Cheapest Product Sourcing:**
    *   Based on the platform, navigates to the "All Products" list sorted by lowest price.
        *   Shopify: `/collections/all?sort_by=price-ascending`
        *   WooCommerce: `/shop/?orderby=price`
        *   Salla: `/products?sort=price_asc`
        *   Zid: `/products?sort_by=price&order=asc`
    *   Scans the page for product links containing images.
    *   Extracts price text contextually, sorts valid products by price, and clicks the cheapest valid product link.

3.  **Cart Operations:**
    *   Attempts to click the "Add to Cart" button using a robust list of multi-lingual selectors (English/Arabic).
    *   If UI clicking fails (especially on Shopify), falls back to the Shopify AJAX API (`/cart/add.js`) to add the item directly.
    *   Verifies the cart count to ensure an item is present.
    *   Finds and clicks the "Checkout" button to proceed.

4.  **Checkout Form Filling:**
    *   Navigates to the checkout URL if not automatically redirected.
    *   **Frame Agnostic:** Scans all available iframes on the page to locate inputs, defeating Shopify's newer iframe-based protected checkout layouts.
    *   **Playwright Native Filling:** Uses native `locator.fill()` and synthesizes `input`/`change` events to ensure React and SPAs register the typed data.
    *   Fills: Email, First/Last Name, Phone (with extensive multi-lingual selectors including "Confirm Mobile Number"), Address, and City.
    *   Selects Country and State/Province using dropdown interaction.

5.  **Cash On Delivery (COD) Selection:**
    *   Scans the DOM for COD keywords (`cash on delivery`, `cod`, `الدفع عند الاستلام`).
    *   Locates the closest radio button or clickable container associated with the COD text.
    *   Simulates clicks and radio selections to enforce COD.

6.  **Order Finalization:**
    *   Scans for "Place Order", "Complete Order", or "تأكيد الطلب" buttons.
    *   Clicks the final button to submit the order.
    *   Returns success or failure status back to the frontend.

## 5. Technical Specifications
- **Runtime:** Node.js (v18+)
- **Dependencies:** 
  - `express`: Local web server.
  - `cors`: Cross-origin resource sharing.
  - `playwright`: Headless/headful browser automation.
  - `xlsx`: For parsing Excel sheets containing target URLs.
- **Browser:** Chromium (locally installed or Playwright-provided).

## 6. Known Limitations & Edge Cases
- **Non-Standard DOMs:** Extremely bespoke themes or heavily modified checkout flows might fail heuristic-based CSS selector targeting.
- **Captchas/Cloudflare:** Sites heavily protected by Cloudflare Turnstile or reCAPTCHA at checkout will block the headless execution.
- **Multi-Step Checkouts:** While logic exists to step through "Continue to Shipping/Payment" buttons, highly segmented checkouts on obscure platforms may break the flow.
- **Strict Validations:** Some checkouts require exact phone formats or postal codes which might not match the static `checkout-config.json` payload.

## 7. Future Enhancements
- **Dynamic Data Generation:** Replace static `checkout-config.json` with Faker.js to generate unique user details per order to avoid fraud flags.
- **Screenshot Logging:** Capture screenshots on failure to improve debugging layout changes on target sites.
- **Proxy Support:** Route Playwright instances through rotating proxies to avoid IP blocking by Shopify/Cloudflare.
- **Headless Mode Toggle:** Add a UI toggle to switch between visible browser debugging and silent background execution.
