const API_BASE =
  "https://wishlist.what-the-fuck.men";

const TOKEN_KEY =
  "amazon-wishlist-sync-token";

const DEBUG_METADATA =
  false;

const RUN_STATE_KEY = "amazon-wishlist-sync-run-state";
let previousRunState = null;
let tracksRun = false;

await main();
finishRun();

async function main() {
  const shared = getSharedAmazonData();
  if (await handoffToApp(shared)) return;
  previousRunState = readRunState();
  tracksRun = true;
  recordRunStage("started");

  if (!shared) {
    const token = await getToken();
    if (!token) return;

    await showMainMenu(token);
    return;
  }

  const token = await getToken();
  if (!token) return;

  if (isWishlistUrl(shared.url)) {
    await registerWishlist(shared.url, token);
    return;
  }

  if (isProductUrl(shared.url)) {
    await addProduct(shared, token);
    return;
  }

  await showMessage(
    "Unsupported URL",
    `Received URL:\n${shared.url}`
  );
}

async function handoffToApp(shared) {
  if (config.runsInApp || !(config.runsInActionExtension || config.runsWithSiri)) return false;
  if (args.queryParameters?.wishlistAppHandoff === "1") {
    await showMessage("Open Scriptable", "Open Wishlist Sync directly in the Scriptable app to continue.");
    return true;
  }
  const base = URLScheme.forRunningScript();
  const parameters = { wishlistAppHandoff: "1" };
  if (shared) {
    parameters.amazonUrl = shared.url;
    parameters.amazonTitle = (shared.title || "").slice(0, 1500);
    parameters.amazonText = (shared.rawText || shared.url).slice(0, 4000);
  }
  const query = Object.entries(parameters).map(([key, value]) =>
    `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  // Open the main app before loading Amazon; never pass the sync token in the URL.
  Safari.open(`${base}${base.includes("?") ? "&" : "?"}${query}`);
  return true;
}

function executionContext() {
  return { runsInApp: Boolean(config.runsInApp),
    runsInActionExtension: Boolean(config.runsInActionExtension),
    runsWithSiri: Boolean(config.runsWithSiri) };
}

function readRunState() {
  try { return Keychain.contains(RUN_STATE_KEY) ? JSON.parse(Keychain.get(RUN_STATE_KEY)) : null; }
  catch { return null; }
}

function recordRunStage(stage, details = {}) {
  if (!tracksRun) return;
  try {
    Keychain.set(RUN_STATE_KEY, JSON.stringify({ version: "app-run-7", stage,
      time: new Date().toISOString(), ...executionContext(), ...details }));
  } catch {}
}

function finishRun() {
  recordRunStage("finished");
  // The main app can finish naturally. Explicit completion is for external execution.
  if (!config.runsInApp) Script.complete();
}

async function copyRunDiagnostics() {
  Pasteboard.copyString(JSON.stringify({ previousRun: previousRunState,
    currentRun: readRunState(), execution: executionContext() }, null, 2));
  await showMessage("Report Copied", "The report contains execution flags and the last recorded stage. It does not contain your sync token.");
}

function getSharedAmazonData() {
  const query = args.queryParameters || {};
  if (query.amazonUrl && (isProductUrl(query.amazonUrl) || isWishlistUrl(query.amazonUrl))) {
    return { url: query.amazonUrl, title: query.amazonTitle || null,
      rawText: query.amazonText || query.amazonUrl };
  }
  const values = [];
  collectInputValues(args.plainTexts, values);
  collectInputValues(args.shortcutParameter, values);
  collectInputValues(args.urls, values);

  let fallback = null;

  for (const value of values) {
    const result = extractAmazonData(String(value));
    if (!result) continue;
    if (result.title) return result;
    fallback ??= result;
  }

  return fallback;
}

function collectInputValues(value, output) {
  if (value === null || value === undefined) return;

  if (typeof value === "string" || typeof value === "number") {
    output.push(String(value));
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectInputValues(item, output);
    return;
  }

  if (typeof value === "object") {
    for (const item of Object.values(value)) collectInputValues(item, output);
  }
}

function extractAmazonData(text) {
  const match = text.match(
    /https?:\/\/(?:www\.)?amazon\.(?:jp|co\.jp)\/[^\s<>"']+/i
  );

  if (!match) return null;

  const url = match[0].replace(/[)\],.!?]+$/, "");
  const beforeUrl = text.slice(0, match.index).trim();

  return {
    url,
    title: beforeUrl || null,
    rawText: text
  };
}

function isWishlistUrl(url) {
  return /^https?:\/\/(?:www\.)?amazon\.(?:jp|co\.jp)\/hz\/wishlist\/ls\/[A-Z0-9]+/i.test(
    url
  );
}

function isProductUrl(url) {
  return (
    /^https?:\/\/(?:www\.)?amazon\.(?:jp|co\.jp)\/dp\/[A-Z0-9]{10}(?:[/?]|$)/i.test(
      url
    ) ||
    /^https?:\/\/(?:www\.)?amazon\.(?:jp|co\.jp)\/gp\/product\/[A-Z0-9]{10}(?:[/?]|$)/i.test(
      url
    ) ||
    /^https?:\/\/(?:www\.)?amazon\.(?:jp|co\.jp)\/gp\/aw\/d\/[A-Z0-9]{10}(?:[/?]|$)/i.test(
      url
    )
  );
}

function extractAsin(url) {
  const patterns = [
    /\/dp\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/gp\/product\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?]|$)/i
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1].toUpperCase();
  }

  return null;
}

async function getToken() {
  if (Keychain.contains(TOKEN_KEY)) {
    return Keychain.get(TOKEN_KEY).trim();
  }

  const alert = new Alert();
  alert.title = "Wishlist Sync Setup";
  alert.message = "Enter your SYNC_TOKEN.";
  alert.addSecureTextField("SYNC_TOKEN");
  alert.addAction("Save");
  alert.addCancelAction("Cancel");

  const result = await alert.presentAlert();
  if (result === -1) return null;

  const token = alert.textFieldValue(0).trim();
  if (!token) {
    await showMessage("Error", "SYNC_TOKEN cannot be empty.");
    return null;
  }

  Keychain.set(TOKEN_KEY, token);
  return token;
}

async function registerWishlist(url, token) {
  const alert = new Alert();
  alert.title = "Register Wishlist";
  alert.message = "Enter a name for this Amazon wishlist.";
  alert.addTextField("Name", "");
  alert.addTextField("Slug", "");
  alert.addAction("Register");
  alert.addCancelAction("Cancel");

  const result = await alert.presentAlert();
  if (result === -1) return;

  const name = alert.textFieldValue(0).trim();
  let slug = alert.textFieldValue(1).trim();

  if (!name) {
    await showMessage("Error", "Wishlist name is required.");
    return;
  }

  if (!slug) slug = makeSlug(name);

  if (!slug) {
    await showMessage(
      "Error",
      "Enter a simple English slug such as main, books, or pc."
    );
    return;
  }

  const response = await apiRequest(
    "/api/wishlists",
    "POST",
    {
      name,
      slug,
      amazonUrl: url
    },
    token
  );

  if (!response.ok) {
    await showMessage(
      "Could Not Register",
      response.data?.error || `HTTP ${response.status}`
    );
    return;
  }

  await showMessage(
    "Wishlist Registered",
    `${name} was registered successfully.`
  );
}

async function addProduct(shared, token) {
  let title = shared.title;
  recordRunStage("product-start", { asin: extractAsin(shared.url) });
  const metadata = await fetchAmazonMetadata(shared.url);

  if (metadata.cancelled) return;
  if (!metadata.imageUrl || (metadata.price === null && metadata.availability !== "unavailable")) {
    if (!await showMetadataFailureReport(metadata)) return;
  }
  if (DEBUG_METADATA) await showMetadataDebug(metadata);
  if (!title && metadata.title) title = metadata.title;

  let price = null;
  let priceMode = "none";

  if (metadata.availability === "unavailable") {
    const manual = await requestManualPrice(true);
    if (manual.cancelled) return;

    price = manual.price;
    priceMode = price !== null ? "manual" : "none";
  } else {
    const sharedPrice = extractPriceFromText(shared.rawText);

    if (metadata.price !== null) {
      price = metadata.price;
      priceMode = "auto";
    } else if (sharedPrice !== null) {
      price = sharedPrice;
      priceMode = "auto";
    } else {
      const manual = await requestManualPrice(false);
      if (manual.cancelled) return;

      price = manual.price;
      priceMode = price !== null ? "manual" : "none";
    }
  }

  if (priceMode === "auto") {
    recordRunStage("price-confirmation");
    const checked = await confirmDetectedPrice(price, metadata);
    if (checked.cancelled) return;
    if (checked.price !== price) priceMode = checked.price === null ? "none" : "manual";
    price = checked.price;
  }
  const clearPrice = price === null;

  recordRunStage("priority");
  const priority = await choosePriority(
    "Set Priority",
    "Choose a priority for this item."
  );

  if (priority === null) return;

  const body = {
    url: shared.url,
    title,
    imageUrl: metadata.imageUrl,
    price,
    currency: price !== null ? "JPY" : null,
    clearPrice,
    priority
  };

  recordRunStage("sending");
  const response = await apiRequest(
    "/api/items",
    "POST",
    body,
    token
  );

  if (response.ok) {
    await showAddedMessage(response, priceMode);
    return;
  }

  if (
    response.status === 409 &&
    response.data?.needsWishlist &&
    Array.isArray(response.data?.wishlists)
  ) {
    const selected = await chooseWishlist(response.data.wishlists);
    if (!selected) return;

    const retry = await apiRequest(
      "/api/items",
      "POST",
      {
        ...body,
        list: selected.slug
      },
      token
    );

    if (!retry.ok) {
      await showMessage(
        "Could Not Add Item",
        retry.data?.error || `HTTP ${retry.status}`
      );
      return;
    }

    await showAddedMessage(retry, priceMode);
    return;
  }

  await showMessage(
    "Could Not Add Item",
    response.data?.error || `HTTP ${response.status}`
  );
}

async function confirmDetectedPrice(price, metadata, options = {}) {
  while (true) {
    const alert = new Alert();
    alert.title = "Check Price Before Saving";
    alert.message = options.preserveEmpty
      ? "Compare this price with the Amazon page. Edit it if needed. Leave it empty to skip this item and keep its saved price."
      : "Compare this price with the Amazon page. Edit it if needed. Leave it empty to save without a price and clear any previous price.";
    alert.addTextField("Price in JPY", String(price));
    alert.addAction("Save This Price");
    alert.addAction("Copy Price Report");
    alert.addCancelAction("Cancel");
    const choice = await alert.presentAlert();
    if (choice === -1) return { cancelled: true };
    if (choice === 1) {
      Pasteboard.copyString(JSON.stringify({ version: "metadata-refresh-15",
        detectedPrice: metadata.price, priceSource: metadata.priceSource,
        imageDetected: Boolean(metadata.imageUrl),
        attempts: metadata.debug.attempts || [] }, null, 2));
      continue;
    }
    const raw = alert.textFieldValue(0).trim();
    if (!raw) return { cancelled: false, price: null };
    const value = parseManualPrice(raw);
    if (value !== null) return { cancelled: false, price: value };
    await showMessage("Invalid Price", "Enter a valid positive price in JPY.");
  }
}

function withTimeout(operation, milliseconds, label) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = Timer.schedule(milliseconds, false, () => {
      if (settled) return;
      settled = true;
      const error = new Error(`${label} timed out after ${Math.round(milliseconds / 1000)} seconds.`);
      error.code = "NATIVE_TIMEOUT";
      reject(error);
    });
    Promise.resolve(operation).then(value => {
      if (settled) return;
      settled = true; timer.invalidate(); resolve(value);
    }, error => {
      if (settled) return;
      settled = true; timer.invalidate(); reject(error);
    });
  });
}

async function unloadAmazonView(view) {
  try { await withTimeout(view.evaluateJavaScript("window.stop();"), 2000, "Stopping Amazon"); } catch {}
  try {
    await withTimeout(view.loadHTML("<html><body></body></html>"), 3000, "Closing Amazon");
    return true;
  } catch { return false; }
}

async function fetchAmazonMetadata(url, options = {}) {
  const asin = extractAsin(url);
  if (!asin) return emptyMetadata("ASIN not found.");
  // Preserve the shared language, variant, and offer parameters.
  const productUrl = String(url).replace(/#.*$/, "");
  let result = emptyMetadata("No product metadata was found.");
  const attempts = [];
  let view = null;
  try {
    // Use one browser and return only metadata, never the full product HTML.
    view = options.view || new WebView();
    view.shouldAllowRequest = allowAmazonMetadataRequest;
    const request = new Request(productUrl);
    request.timeoutInterval = 20;
    recordRunStage("amazon-loading", { asin });
    let loadingError = null;
    try {
      await withTimeout(view.loadRequest(request), 8000, "Amazon loading");
    } catch (error) {
      if (error.code !== "NATIVE_TIMEOUT") throw error;
      // A product DOM can be usable while other page resources are still loading.
      // Read it before clearing the page; never treat a load timeout as no price.
      loadingError = error;
    }
    recordRunStage("amazon-extracting", { asin });
    let data = await readRenderedAmazonMetadata(view, asin, options.interactive === false);
    result = finalizeAmazonMetadata(data);
    if (loadingError) {
      result.debug.loadingTimedOut = true;
      if (!data.validProduct || (data.price === null && data.availability !== "unavailable" && data.diagnostics?.readyState !== "complete")) {
        result.debug.browserError = String(loadingError);
        result.debug.timedOut = true;
      }
    }
    attempts.push({ transport: "webview", ...data.diagnostics,
      loadingTimedOut: Boolean(loadingError), error: data.error || result.debug.error });

    if (options.interactive !== false && (!result.imageUrl || (result.price === null && result.availability !== "unavailable"))) {
      const alert = new Alert();
      alert.title = "Amazon Metadata Incomplete";
      alert.message = `${result.debug.error || "The product price or image could not be read."}\nOpen the product page, complete any verification, then tap Done to retry.`;
      alert.addAction("Open Amazon and Retry");
      alert.addAction("Continue with Available Data");
      alert.addCancelAction("Cancel");
      const choice = await alert.presentAlert();
      if (choice === -1) return { ...result, cancelled: true };
      if (choice === 0) {
        // Show the main product image without enabling all recommendation media.
        view.shouldAllowRequest = request => allowAmazonMetadataRequest(request, true);
        await withTimeout(view.evaluateJavaScript(`
          for (const img of document.querySelectorAll('#main-image, #landingImage, #imgBlkFront')) {
            const src = img.getAttribute('src');
            if (src) { img.removeAttribute('src'); img.setAttribute('src', src); }
          }
        `), 3000, "Preparing Amazon page");
        await view.present();
        data = await readRenderedAmazonMetadata(view, asin);
        const retry = finalizeAmazonMetadata(data);
        attempts.push({ transport: "webview-after-done", ...data.diagnostics, error: data.error || retry.debug.error });
        // Keep earlier valid metadata if a later navigation is not the requested product.
        if (retry.debug.validProduct) {
          result = {
            ...retry,
            imageUrl: retry.imageUrl || result.imageUrl,
            imageSource: retry.imageSource || result.imageSource,
            price: retry.price ?? (retry.availability === "unavailable" ? null : result.price),
            priceSource: retry.priceSource || result.priceSource
          };
        } else if (!result.debug.validProduct) {
          result = retry;
        }
      }
    }
  } catch (error) {
    result.debug.browserError = String(error);
    result.debug.timedOut = error.code === "NATIVE_TIMEOUT";
    attempts.push({ transport: "webview", error: String(error) });
  } finally {
    if (view) {
      // Stop the Amazon document before showing item-management dialogs.
      recordRunStage("amazon-unloading", { asin });
      result.debug.cleanupFailed = !await unloadAmazonView(view);
      recordRunStage("amazon-unloaded", { asin });
      view = null;
    }
  }
  result.debug.attempts = attempts;
  return result;
}

function allowAmazonMetadataRequest(request, showImages = false) {
  const url = String(request.url || "");
  if (/captcha|validateCaptcha/i.test(url)) return true;
  if (/\.(?:mp4|webm|m3u8|woff2?|ttf|otf)(?:[?#]|$)/i.test(url)) return false;
  if (!showImages && (/\/images\/I\//i.test(url) || /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i.test(url))) return false;
  return true;
}

async function readRenderedAmazonMetadata(view, asin, priceOnly = false) {
  return withTimeout(view.evaluateJavaScript(`
    (() => {
      const read = (${readAmazonProductDocument.toString()});
      let attempts = 0;
      function sample() {
        try {
          let data = read(document, ${JSON.stringify(asin)}, true);
          if ((data.validProduct && (${priceOnly} || data.imageUrl) && (data.price !== null || data.availability === "unavailable")) || data.diagnostics?.captchaFound || attempts++ >= 10) {
            if (!(data.validProduct && (${priceOnly} || data.imageUrl) && (data.price !== null || data.availability === "unavailable"))) {
              data = read(document, ${JSON.stringify(asin)}, true, true);
            }
            completion(data);
          } else {
            setTimeout(sample, 500);
          }
        } catch (error) {
          completion({ validProduct: false, error: String(error) });
        }
      }
      sample();
    })();
  `, true), 9000, "Amazon price parsing");
}

async function showMetadataFailureReport(metadata) {
  const report = JSON.stringify({
    version: "metadata-refresh-15",
    price: metadata.price,
    imageDetected: Boolean(metadata.imageUrl),
    availability: metadata.availability,
    attempts: metadata.debug.attempts || [],
    error: metadata.debug.error,
    browserError: metadata.debug.browserError
  }, null, 2);
  const alert = new Alert();
  alert.title = "Amazon Retrieval Report";
  alert.message = "The product data is incomplete. You can copy a compact report for troubleshooting, or continue with the data already found.";
  alert.addAction("Copy Report and Continue");
  alert.addAction("Continue");
  alert.addCancelAction("Cancel");
  const choice = await alert.presentAlert();
  if (choice === 0) Pasteboard.copyString(report);
  return choice !== -1;
}

function finalizeAmazonMetadata(data) {
  const status = 0;
  if (!data || !data.validProduct) {
    const result = emptyMetadata(data?.error || "Amazon did not return the requested product page.");
    result.debug.status = status;
    result.debug.page = data?.diagnostics;
    return result;
  }
  const imageUrl = cleanAmazonImageUrl(data.imageUrl);
  return {
    title: data.title,
    price: data.price,
    availability: data.availability,
    priceSource: data.priceSource,
    imageUrl,
    imageSource: imageUrl ? data.imageSource : null,
    debug: { status, validProduct: true, availability: data.availability,
      page: data.diagnostics,
      priceMissing: data.priceMissing === true,
      priceAmbiguous: data.diagnostics?.priceAmbiguous === true,
      priceSource: data.priceSource, imageSource: data.imageSource,
      error: !imageUrl || (data.price === null && data.availability !== "unavailable")
        ? "Amazon returned a product page with incomplete metadata." : null }
  };
}

function readAmazonProductDocument(doc, expectedAsin, rendered = false, includeDetails = false) {
  const text = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();
  const titleNode = doc.querySelector("#productTitle, #title #titleText, #btAsinTitle");
  let title = text(titleNode);
  const pageAsin = doc.querySelector('input#ASIN, input[name="ASIN"]')?.value ||
    doc.querySelector("#dp[data-asin]")?.getAttribute("data-asin");
  const diagnostics = {
    expectedAsin, pageAsin: pageAsin || null, productTitleFound: Boolean(title),
    documentTitle: doc.title || null, readyState: doc.readyState || null,
    path: rendered ? doc.location?.pathname || null : null,
    captchaFound: Boolean(doc.querySelector('form[action*="validateCaptcha"], #captchacharacters')),
  };
  if (includeDetails) {
    Object.assign(diagnostics, {
    priceRegions: [...doc.querySelectorAll('[id*="corePrice"], [id*="apexPrice"], #apex_desktop, #apex_mobile, #price_inside_buybox, #newBuyBoxPrice')].slice(0, 12).map(node => ({
      id: node.id,
      priceClasses: [...node.querySelectorAll('.a-price')].slice(0, 8).map(n => n.className)
    })),
    priceCandidates: [...doc.querySelectorAll('.a-price, #priceblock_ourprice, #priceblock_dealprice, #priceblock_saleprice')].slice(0, 15).map(node => ({
      text: text(node).slice(0, 100), classes: node.className,
      ancestors: [node.parentElement, node.parentElement?.parentElement, node.parentElement?.parentElement?.parentElement].filter(Boolean).map(n => ({ id: n.id || null, classes: n.className }))
    })),
    mainImages: [...doc.querySelectorAll('#landingImage, #imgBlkFront, #main-image, #mainImage, #imageBlock img, #main-image-container img')].slice(0, 8).map(node => ({
      id: node.id || null, src: node.getAttribute("src"), dataSrc: node.getAttribute("data-src"),
      hasDynamicImage: Boolean(node.getAttribute("data-a-dynamic-image")),
      hidden: node.hidden, style: node.getAttribute("style")
    }))
    });
  }
  const locationAsin = rendered ? doc.location?.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i)?.[1] : null;
  if ((pageAsin && pageAsin.toUpperCase() !== expectedAsin) ||
      (locationAsin && locationAsin.toUpperCase() !== expectedAsin)) {
    return { validProduct: false, diagnostics, error: "The loaded product ASIN does not match the shared product." };
  }
  const canonicalUrl = doc.querySelector('link[rel="canonical"]')?.getAttribute("href") || "";
  const canonicalAsin = canonicalUrl.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i)?.[1] || null;

  diagnostics.canonicalUrl = canonicalUrl || null;
  diagnostics.canonicalAsin = canonicalAsin;
  diagnostics.canonicalMismatch = Boolean(
    canonicalAsin && canonicalAsin.toUpperCase() !== expectedAsin
  );
  const identityMatches = [pageAsin, locationAsin, canonicalAsin].some(
    value => value?.toUpperCase() === expectedAsin
  );
  diagnostics.identityMatches = identityMatches;
  if (!title && identityMatches && !diagnostics.captchaFound) {
    const documentTitle = doc.title || "";
    if (/^Amazon(?:\.co\.jp)?\s*[:：|｜]/i.test(documentTitle)) {
      title = documentTitle.replace(/^Amazon(?:\.co\.jp)?\s*[:：|｜]\s*/i, "").trim();
      if (/^Amazon\s*[|｜]/i.test(documentTitle)) {
        title = title.replace(/\s*[|｜][^|｜]*$/, "").trim();
      }
      diagnostics.titleSource = "document-title";
    }
  }
  const hasMainProductImage = Boolean(doc.querySelector("#main-image, #landingImage, #imgBlkFront"));
  if (diagnostics.captchaFound || (!title && !(identityMatches && hasMainProductImage))) {
    return { validProduct: false, diagnostics, error: diagnostics.captchaFound
      ? "Amazon returned a CAPTCHA page."
      : "The product title was not found. See the retrieval report for page details." };
  }
  const visibilityCache = new WeakMap();
  const visibilityReasons = new WeakMap();
  const visible = (node) => {
    if (!node) return false;
    const blocked = (parent, reason) => {
      visibilityReasons.set(node, { id: parent.id || null, classes: parent.className, reason });
      return false;
    };
    for (let parent = node; parent && parent.nodeType === 1; parent = parent.parentElement) {
      if (parent.hidden ||
          /(?:^|\s)aok-hidden(?:\s|$)/.test(parent.className || "") ||
          /display\s*:\s*none|visibility\s*:\s*hidden/i.test(parent.getAttribute("style") || "")) return blocked(parent, "hidden-attribute-class-or-style");
      if (rendered) {
        let style = visibilityCache.get(parent);
        if (!style) { style = doc.defaultView.getComputedStyle(parent); visibilityCache.set(parent, style); }
        if (style.display === "none" || style.visibility === "hidden") return blocked(parent, `computed:${style.display}/${style.visibility}`);
      }
    }
    return true;
  };
  const parsePrice = (value) => {
    const clean = String(value).normalize("NFKC").replace(/[,\s]/g, "");
    const match = clean.match(/^(?:￥|¥)?(\d+)(?:[.]00)?(?:円)?$/);
    const number = match ? Number(match[1]) : NaN;
    return Number.isFinite(number) && number > 0 && number <= 100000000 ? number : null;
  };
  const selectors = [
    "#corePrice_feature_div .priceToPay", "#corePriceDisplay_desktop_feature_div .priceToPay",
    "#corePrice_mobile_feature_div .priceToPay",
    "#corePriceDisplay_mobile_feature_div .priceToPay", "#apex_desktop .priceToPay",
    "#apex_mobile .priceToPay", "#price_inside_buybox", "#newBuyBoxPrice",
    "#priceblock_ourprice", "#priceblock_dealprice", "#priceblock_saleprice",
    "#corePrice_feature_div .a-price", "#corePriceDisplay_desktop_feature_div .a-price",
    "#corePrice_mobile_feature_div .a-price",
    "#corePriceDisplay_mobile_feature_div .a-price", "#apex_desktop .a-price",
    "#apex_mobile .a-price", "#apex_price .apex-pricetopay-value"
  ];
  let price = null;
  let priceSource = null;
  const priceParsing = [];
  const priceEvidence = [];
  const primaryPrices = new Map();
  const fallbackPrices = new Map();
  const eligiblePriceNodes = new Set();
  let primaryNumberConflict = false;
  const excluded = ".reinventMobileHeaderPrice, .show-on-unselected, .a-text-price, .basisPrice, .listPrice, .a-price-range, .pricePerUnit, #usedBuySection, #sponsoredProducts";
  for (const selector of selectors) {
    const fallback = selector === "#apex_price .apex-pricetopay-value";
    const matchedPrices = fallback ? fallbackPrices : primaryPrices;
    for (const node of doc.querySelectorAll(selector)) {
      const isVisible = visible(node);
      const isExcluded = Boolean(node.closest(excluded));
      if (isVisible && !isExcluded) eligiblePriceNodes.add(node);
      const offscreen = node.querySelector(".a-offscreen");
      const whole = node.querySelector(".a-price-whole");
      const fraction = text(node.querySelector(".a-price-fraction"));
      let detected = null;
      let reason = !isVisible ? "not-displayed" : isExcluded ? "excluded-price" : "unparseable";
      if (isVisible && !isExcluded && (!fraction || /^0+$/.test(fraction))) {
        // ARIA-hidden is an accessibility setting, not a visual visibility setting.
        // Try both accessible and split-number representations of this same price.
        const parts = [offscreen ? parsePrice(text(offscreen)) : null,
          whole ? parsePrice(text(whole).replace(/[.]$/, "")) : null].filter(value => value !== null);
        if (parts.length === 0) {
          const fromText = parsePrice(text(node));
          if (fromText !== null) parts.push(fromText);
        }
        const distinct = new Set(parts);
        if (distinct.size === 1) { detected = [...distinct][0]; reason = "parsed"; }
        else if (distinct.size > 1) reason = "conflicting-number-parts";
      } else if (isVisible && !isExcluded) {
        reason = "nonzero-fraction";
      }
      if (!fallback && reason === "conflicting-number-parts") primaryNumberConflict = true;
      if (includeDetails && priceParsing.length < 20) {
        priceParsing.push({ selector, reason, detected, hiddenBy: visibilityReasons.get(node) || null,
          ariaHidden: node.getAttribute("aria-hidden"),
          offscreen: text(offscreen).slice(0, 80), whole: text(whole).slice(0, 80), fraction,
          text: text(node).slice(0, 100) });
      }
      if (detected !== null) {
        if (priceEvidence.length < 16) priceEvidence.push({ selector, value: detected, tier: fallback ? "fallback" : "primary" });
        if (!matchedPrices.has(detected)) matchedPrices.set(detected, selector);
      }
    }
  }
  // Generic apex regions may contain multiple offers or quantities. Use them
  // only when no main product price is available; do not mix the two scopes.
  const usePrimary = primaryPrices.size > 0 || primaryNumberConflict;
  const matchedPrices = usePrimary ? primaryPrices : fallbackPrices;
  diagnostics.priceTier = usePrimary ? "primary" : fallbackPrices.size ? "fallback" : null;
  if (matchedPrices.size === 1 && !primaryNumberConflict) {
    price = [...matchedPrices.keys()][0];
    priceSource = `dom:${matchedPrices.get(price)}`;
  } else if (matchedPrices.size > 1 || primaryNumberConflict) {
    diagnostics.priceAmbiguous = true;
  }
  diagnostics.priceEvidence = priceEvidence;
  diagnostics.priceCandidateCount = eligiblePriceNodes.size;
  if (includeDetails) diagnostics.priceParsing = priceParsing;

  const availabilityNodes = [...doc.querySelectorAll("#availability, #availabilityInsideBuyBox_feature_div, #outOfStock")].filter(visible);
  const unavailable = availabilityNodes.some(node => /現在在庫切れ|現在(?:この商品は)?お取り扱いできません|一時的に在庫切れ|currently unavailable|temporarily out of stock|out of stock|not currently available/i.test(text(node)));
  // An explicit no-offer message takes precedence over any incidental price
  // still present elsewhere in the product page.
  if (unavailable) {
    diagnostics.ignoredUnavailablePrice = price;
    price = null;
    priceSource = null;
  }
  // Unparseable or conflicting candidates are retrieval problems, not proof
  // that the product has no price.
  const priceMissing = unavailable ||
    (price === null && eligiblePriceNodes.size === 0 && !diagnostics.priceAmbiguous);
  let imageUrl = null;
  let imageSource = null;
  for (const selector of ["#landingImage", "#imgBlkFront", "#main-image", "#mainImage", '[data-a-image-name="landingImage"]', "#imageBlock img", "#main-image-container img"]) {
    for (const node of doc.querySelectorAll(selector)) {
      // A blocked image download can leave the primary image hidden while its URL is valid.
      const primary = ["main-image", "landingImage", "imgBlkFront", "mainImage"].includes(node.id);
      if (!primary && !visible(node)) continue;
      const candidates = [node.getAttribute("data-old-hires")];
      try {
        const dynamic = JSON.parse(node.getAttribute("data-a-dynamic-image") || "{}");
        candidates.push(...Object.keys(dynamic).sort((a, b) =>
          (dynamic[b]?.[0] || 0) * (dynamic[b]?.[1] || 0) - (dynamic[a]?.[0] || 0) * (dynamic[a]?.[1] || 0)));
      } catch {}
      candidates.push(node.getAttribute("data-src"), node.getAttribute("data-a-hires"), node.currentSrc, node.getAttribute("src"));
      imageUrl = candidates.find(value => value && /^(?:https:)?\/\/(?:m\.media-amazon\.com|[a-z0-9.-]+\.(?:media-amazon|ssl-images-amazon)\.com)\/images\/I\//i.test(value)) || null;
      if (imageUrl) { imageSource = `dom:${selector}`; break; }
    }
    if (imageUrl) break;
  }
  if (!imageUrl) {
    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
      const value = doc.querySelector(selector)?.getAttribute("content");
      if (value && /\/images\/I\//i.test(value)) { imageUrl = value; imageSource = selector; break; }
    }
  }
  return { validProduct: true, diagnostics, title, price, priceSource, priceMissing, imageUrl, imageSource,
    availability: unavailable ? "unavailable" : price !== null ? "available" : "unknown" };
}

function emptyMetadata(error) {
  return {
    title: null,
    price: null,
    availability: "unknown",
    priceSource: null,
    imageUrl: null,
    imageSource: null,
    debug: {
      status: 0,
      error
    }
  };
}

function normalizeEmbeddedAmazonText(value) {
  return decodeHtmlEntities(String(value))
    .replace(/\\u0026/gi, "&")
    .replace(/\\u003d/gi, "=")
    .replace(/\\u002f/gi, "/")
    .replace(/\\u003a/gi, ":")
    .replace(/\\\//g, "/");
}

function cleanAmazonImageUrl(value) {
  if (!value) return null;

  let url = normalizeEmbeddedAmazonText(value)
    .trim()
    .replace(/[}\],;]+$/, "");

  if (url.startsWith("//")) url = `https:${url}`;
  if (!/^https:\/\//i.test(url)) return null;
  if (!isAmazonProductImageHost(url)) return null;
  if (!/\/images\/I\//i.test(url)) return null;

  url = url.replace(
    /\._[^/]+_\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i,
    ".$1"
  );

  const imageMatch = url.match(
    /^(https:\/\/[^"'<>\\\s]+?\.(?:jpg|jpeg|png|webp))/i
  );

  return imageMatch ? imageMatch[1] : null;
}

function isAmazonProductImageHost(url) {
  return (
    /^https:\/\/m\.media-amazon\.com\//i.test(url) ||
    /^https:\/\/[^/]+\.media-amazon\.com\//i.test(url) ||
    /^https:\/\/[^/]+\.ssl-images-amazon\.com\//i.test(url)
  );
}

function extractPriceFromText(text) {
  if (!text) return null;

  const patterns = [/(?:￥|¥)\s*([\d,]+)/, /([\d,]+)\s*円/];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const price = normalizeDetectedPrice(match[1]);
      if (price !== null) return price;
    }
  }

  return null;
}

function normalizeDetectedPrice(value) {
  const normalized = String(value).replace(/,/g, "").trim();
  if (!/^\d+$/.test(normalized)) return null;

  const price = Number(normalized);
  if (!Number.isFinite(price) || price <= 0 || price > 100000000) {
    return null;
  }

  return Math.round(price);
}

function cleanHtmlText(value) {
  return decodeHtmlEntities(String(value).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&yen;/gi, "¥")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, number) =>
      String.fromCharCode(Number(number))
    );
}

async function requestManualPrice(unavailable) {
  while (true) {
    const alert = new Alert();
    alert.title = "Enter Price";
    alert.message = unavailable
      ? "Amazon does not currently show a price for this product. Enter a price manually in JPY, or leave it empty to clear the saved price."
      : "The current Amazon price could not be detected. Enter a price manually in JPY, or leave it empty to clear the saved price.";

    alert.addTextField("Price in JPY", "");
    alert.addAction("Save");
    alert.addCancelAction("Cancel");

    const result = await alert.presentAlert();

    if (result === -1) {
      return {
        cancelled: true,
        price: null
      };
    }

    const raw = alert.textFieldValue(0).trim();

    if (!raw) {
      return {
        cancelled: false,
        price: null
      };
    }

    const price = parseManualPrice(raw);
    if (price !== null) {
      return {
        cancelled: false,
        price
      };
    }

    await showMessage(
      "Invalid Price",
      "Enter a whole JPY amount such as 19980 or 19,980."
    );
  }
}

function parseManualPrice(value) {
  const normalized = String(value)
    .replace(/[０-９]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) - 0xFEE0)
    )
    .replace(/[￥¥円,\s]/g, "");

  if (!/^\d+$/.test(normalized)) return null;
  return normalizeDetectedPrice(normalized);
}

async function showMetadataDebug(metadata) {
  const debug = metadata.debug || {};

  await showMessage(
    "Metadata Debug",
    [
      `HTTP: ${debug.status ?? "unknown"}`,
      `Availability: ${metadata.availability}`,
      `Price: ${metadata.price ?? "NULL"}`,
      `Price source: ${metadata.priceSource || "none"}`,
      `Image URL: ${metadata.imageUrl || "NULL"}`,
      `Image source: ${metadata.imageSource || "none"}`,
      debug.error ? `Error: ${debug.error}` : ""
    ]
      .filter(Boolean)
      .join("\n")
  );
}

async function showAddedMessage(response, priceMode) {
  recordRunStage("saved-awaiting-ok", { asin: response.data?.asin || null });
  const wishlistName = response.data?.wishlist?.name || "wishlist";
  const price = response.data?.price;
  const hasImage = Boolean(response.data?.image_url);
  const priority = normalizePriority(response.data?.priority);

  let firstLine = "No price saved";
  if (price !== null && price !== undefined) firstLine = formatYen(price);

  let priceText = "";
  if (priceMode === "auto") priceText = "\nPrice detected automatically.";
  if (priceMode === "manual") priceText = "\nPrice entered manually.";
  if (priceMode === "none") priceText = "\nSaved without a price.";

  const imageText = hasImage
    ? "\nProduct image detected."
    : "\nProduct image unavailable.";

  const priorityText =
    priority === "none"
      ? "\nPriority: None"
      : `\nPriority: ${capitalize(priority)}`;

  await showMessage(
    "Added",
    `${firstLine}\nSaved to ${wishlistName}.${priceText}${imageText}${priorityText}`
  );
  recordRunStage("saved-ok-dismissed");
}

function formatYen(value) {
  return `¥${Math.round(Number(value)).toLocaleString("ja-JP")}`;
}

async function chooseWishlist(wishlists) {
  const alert = new Alert();
  alert.title = "Choose Wishlist";
  alert.message = "Where should this item be saved?";

  for (const wishlist of wishlists) alert.addAction(wishlist.name);
  alert.addCancelAction("Cancel");

  const index = await alert.presentSheet();
  if (index < 0 || index >= wishlists.length) return null;
  return wishlists[index];
}

async function apiRequest(path, method, body, token) {
  const request = new Request(`${API_BASE}${path}`);
  request.method = method;
  request.headers = {
    Accept: "application/json",
    Authorization: `Bearer ${token.trim()}`
  };

  if (body !== null && body !== undefined) {
    request.headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(body);
  }

  try {
    const data = await withTimeout(request.loadJSON(), 35000, "Server request");
    const status = request.response?.statusCode ?? 0;

    return {
      ok: status >= 200 && status < 300,
      status,
      data
    };
  } catch (error) {
    return {
      ok: false,
      status: request.response?.statusCode ?? 0,
      data: {
        error: String(error),
        timedOut: error.code === "NATIVE_TIMEOUT"
      }
    };
  }
}

function makeSlug(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizePriority(value) {
  const priority = String(value ?? "none").trim().toLowerCase();
  return ["high", "medium", "low"].includes(priority) ? priority : "none";
}

function capitalize(value) {
  const text = String(value ?? "");
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : "";
}

async function choosePriority(title, message) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction("High");
  alert.addAction("Medium");
  alert.addAction("Low");
  alert.addAction("None");
  alert.addCancelAction("Cancel");

  const index = await alert.presentSheet();
  if (index === -1) return null;

  return ["high", "medium", "low", "none"][index] ?? "none";
}

async function getWishlistsFromApi(token) {
  const response = await apiRequest(
    "/api/wishlists",
    "GET",
    null,
    token
  );

  if (!response.ok) {
    await showMessage(
      "Could Not Load Wishlists",
      response.data?.error || `HTTP ${response.status}`
    );
    return null;
  }

  return Array.isArray(response.data?.wishlists)
    ? response.data.wishlists
    : [];
}

async function getItemsFromApi(token, listSlug = null) {
  const path = listSlug
    ? `/api/items?list=${encodeURIComponent(listSlug)}`
    : "/api/items";

  const response = await apiRequest(
    path,
    "GET",
    null,
    token
  );

  if (!response.ok) {
    await showMessage(
      "Could Not Load Items",
      response.data?.error || `HTTP ${response.status}`
    );
    return null;
  }

  return Array.isArray(response.data?.items)
    ? response.data.items
    : [];
}

async function chooseWishlistForManagement(wishlists, includeAll = false) {
  const alert = new Alert();
  alert.title = "Choose Wishlist";

  if (includeAll) {
    alert.addAction("All Wishlists");
  }

  for (const wishlist of wishlists) {
    alert.addAction(wishlist.name);
  }

  alert.addCancelAction("Cancel");
  const index = await alert.presentSheet();
  if (index === -1) return null;

  if (includeAll && index === 0) {
    return {
      name: "All Wishlists",
      slug: null
    };
  }

  const offset = includeAll ? 1 : 0;
  return wishlists[index - offset] ?? null;
}

function formatItemSubtitle(item) {
  const parts = [];

  if (item.price !== null && item.price !== undefined) {
    parts.push(formatYen(item.price));
  } else {
    parts.push("No price");
  }

  const priority = normalizePriority(item.priority);
  parts.push(
    priority === "none"
      ? "No priority"
      : `${capitalize(priority)} priority`
  );

  if (item.wishlist_name) parts.push(item.wishlist_name);
  if (item.asin) parts.push(item.asin);

  return parts.join(" · ");
}

async function selectMultipleItems(items, title, subtitle = formatItemSubtitle) {
  const selected = new Set();
  const table = new UITable();
  table.showSeparators = true;

  function itemKey(item) {
    return `${item.wishlist_slug}:${item.asin}`;
  }

  function render() {
    table.removeAllRows();

    const header = new UITableRow();
    header.isHeader = true;
    header.addText(
      title,
      `${selected.size} selected · ${items.length} shown`
    );
    table.addRow(header);

    const selectAllRow = new UITableRow();
    selectAllRow.dismissOnSelect = false;
    selectAllRow.addText(
      selected.size === items.length ? "Clear all" : "Select all",
      `${items.length} items`
    );

    selectAllRow.onSelect = () => {
      if (selected.size === items.length) {
        selected.clear();
      } else {
        for (const item of items) {
          selected.add(itemKey(item));
        }
      }

      render();
      table.reload();
    };

    table.addRow(selectAllRow);

    for (const item of items) {
      const key = itemKey(item);
      const isSelected = selected.has(key);

      const row = new UITableRow();
      row.dismissOnSelect = false;
      row.addText(
        `${isSelected ? "✓" : "○"} ${item.title || item.asin || "Amazon item"}`,
        subtitle(item)
      );

      row.onSelect = () => {
        if (selected.has(key)) selected.delete(key);
        else selected.add(key);

        render();
        table.reload();
      };

      table.addRow(row);
    }

    const done = new UITableRow();
    done.dismissOnSelect = true;
    done.addText(
      selected.size > 0 ? `Done (${selected.size})` : "Done",
      selected.size > 0
        ? "Continue with selected items"
        : "No items selected"
    );
    done.onSelect = () => {};
    table.addRow(done);
  }

  render();
  await table.present(true);

  return items.filter((item) => selected.has(itemKey(item)));
}

async function chooseBulkAction() {
  const alert = new Alert();
  alert.title = historyText("Manage Selected Items", "選択した商品を管理");
  alert.addAction(historyText("Change Priority", "優先度を変更"));
  alert.addAction(historyText("Move Wishlist", "別のリストに移動"));
  alert.addAction(historyText("Clear Prices", "現在価格を削除"));
  alert.addAction(historyText("Manage Price History", "価格履歴を管理"));
  alert.addDestructiveAction(historyText("Delete Items", "商品を削除"));
  alert.addCancelAction(historyText("Cancel", "キャンセル"));

  const index = await alert.presentSheet();
  return ["priority", "move", "clear-price", "history", "delete"][index] ?? null;
}

async function runBulkAction(token, items, action, wishlists) {
  if (action === "history") {
    await manageSelectedPriceHistory(token, items);
    return;
  }

  const refs = items.map((item) => ({
    asin: item.asin,
    list: item.wishlist_slug
  }));

  const body = {
    action,
    items: refs
  };

  if (action === "priority") {
    const priority = await choosePriority(
      "Change Priority",
      `Apply a priority to ${items.length} selected item${items.length === 1 ? "" : "s"}.`
    );

    if (priority === null) return;
    body.priority = priority;
  }

  if (action === "move") {
    const currentSlugs = new Set(items.map((item) => item.wishlist_slug));
    const choices = wishlists.filter(
      (wishlist) => !(
        currentSlugs.size === 1 &&
        currentSlugs.has(wishlist.slug)
      )
    );

    if (choices.length === 0) {
      await showMessage(
        "No Destination",
        "There is no other wishlist to move these items to."
      );
      return;
    }

    const target = await chooseWishlistForManagement(choices, false);
    if (!target) return;
    body.targetList = target.slug;
  }

  if (action === "clear-price") {
    const confirm = new Alert();
    confirm.title = "Clear Prices?";
    confirm.message =
      `This will remove the current saved price from ${items.length} item${items.length === 1 ? "" : "s"}. Price history will be kept.`;
    confirm.addAction("Clear Prices");
    confirm.addCancelAction("Cancel");

    if (await confirm.presentAlert() === -1) return;
  }

  if (action === "delete") {
    const confirm = new Alert();
    confirm.title = "Delete Items?";
    confirm.message =
      `Delete ${items.length} selected item${items.length === 1 ? "" : "s"}? This also removes their stored price history.`;
    confirm.addDestructiveAction("Delete");
    confirm.addCancelAction("Cancel");

    if (await confirm.presentAlert() === -1) return;
  }

  const response = await apiRequest(
    "/api/items/bulk",
    "POST",
    body,
    token
  );

  if (!response.ok) {
    await showMessage(
      "Bulk Update Failed",
      response.data?.error || `HTTP ${response.status}`
    );
    return;
  }

  const skipped = Array.isArray(response.data?.skipped)
    ? response.data.skipped
    : [];

  const skippedText = skipped.length > 0
    ? `\n${skipped.length} skipped.\n\n${skipped
        .slice(0, 5)
        .map((item) => `${item.asin}: ${item.reason}`)
        .join("\n")}${skipped.length > 5 ? "\n…" : ""}`
    : "";

  await showMessage(
    "Done",
    `${response.data?.updated ?? 0} item${response.data?.updated === 1 ? "" : "s"} updated.${skippedText}`
  );
}

function historyText(english, japanese) {
  try {
    return /^ja(?:[-_]|$)/i.test(String(Device.language())) ? japanese : english;
  } catch {
    return english;
  }
}

function formatHistoryPrice(entry) {
  try {
    return new Intl.NumberFormat(historyText("en-US", "ja-JP"), {
      style: "currency", currency: entry.currency || "JPY"
    }).format(Number(entry.price));
  } catch {
    return `${entry.currency || "JPY"} ${entry.price}`;
  }
}

function formatHistoryDate(value) {
  const raw = String(value || "");
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(" ", "T")}Z` : raw;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(historyText("en-US", "ja-JP")) : raw;
}

async function manageSelectedPriceHistory(token, items) {
  if (items.length === 1) return manageItemPriceHistory(token, items[0]);
  if (items.length === 0) return;

  while (true) {
    let selected = null;
    const table = new UITable();
    table.showSeparators = true;
    const header = new UITableRow();
    header.isHeader = true;
    header.addText(historyText("Manage Price History", "価格履歴を管理"),
      historyText("Choose an item.", "商品を選択してください。"));
    table.addRow(header);
    for (const item of items) {
      const row = new UITableRow();
      row.addText(item.title || item.asin, item.wishlist_name || item.wishlist_slug);
      row.dismissOnSelect = true;
      row.onSelect = () => { selected = item; };
      table.addRow(row);
    }
    await table.present(true);
    if (!selected) return;
    await manageItemPriceHistory(token, selected);
  }
}

async function manageItemPriceHistory(token, item) {
  const base = `/api/items/${encodeURIComponent(item.asin)}/history?list=${encodeURIComponent(item.wishlist_slug)}`;
  while (true) {
    const response = await apiRequest(base, "GET", null, token);
    if (!response.ok) {
      await showMessage(historyText("Could Not Load History", "価格履歴を読み込めません"),
        response.data?.error || `HTTP ${response.status}`);
      return;
    }
    const entries = Array.isArray(response.data?.history) ? response.data.history : [];
    if (entries.length === 0) {
      await showMessage(historyText("No Price History", "価格履歴なし"),
        historyText("No price records are saved for this item. Its current price has not changed.",
          "この商品の価格履歴はありません。現在価格は変更されません。"));
      return;
    }

    let selection = null;
    const table = new UITable();
    table.showSeparators = true;
    const header = new UITableRow();
    header.isHeader = true;
    header.addText(response.data.item?.title || item.title || item.asin,
      historyText("Tap a record to delete it. The current price will be kept.",
        "削除する記録を選択してください。現在価格は残ります。"));
    table.addRow(header);
    const clear = new UITableRow();
    clear.addText(historyText("Clear All History", "この商品の履歴をすべて削除"),
      historyText(`${entries.length} records`, `${entries.length}件の記録`));
    clear.dismissOnSelect = true;
    clear.onSelect = () => { selection = { all: true }; };
    table.addRow(clear);

    for (const entry of entries) {
      // Older Workers do not return entry IDs. Do not expose a record action
      // that could accidentally clear all history on an older deployment.
      if (!Number.isSafeInteger(entry.id) || entry.id < 1) continue;
      const row = new UITableRow();
      row.addText(formatHistoryPrice(entry), formatHistoryDate(entry.recorded_at));
      row.dismissOnSelect = true;
      row.onSelect = () => { selection = { entry }; };
      table.addRow(row);
    }
    const done = new UITableRow();
    done.addText(historyText("Done", "閉じる"));
    done.dismissOnSelect = true;
    done.onSelect = () => {};
    table.addRow(done);
    await table.present(true);
    if (!selection) return;

    const confirm = new Alert();
    confirm.title = selection.all
      ? historyText("Clear All Price History?", "価格履歴をすべて削除しますか？")
      : historyText("Delete Price Record?", "この価格の記録を削除しますか？");
    const record = selection.entry;
    const details = selection.all
      ? historyText(`${entries.length} records will be permanently deleted.`, `${entries.length}件の記録を削除します。`)
      : `${formatHistoryPrice(record)}\n${formatHistoryDate(record.recorded_at)}`;
    confirm.message = `${details}\n\n${historyText("The current saved price and the item will be kept.", "現在価格と商品は削除されません。")}`;
    confirm.addDestructiveAction(historyText("Delete", "削除"));
    confirm.addCancelAction(historyText("Cancel", "キャンセル"));
    if (await confirm.presentAlert() === -1) continue;

    const endpoint = selection.all ? base : `${base}&entry=${encodeURIComponent(record.id)}`;
    const deleted = await apiRequest(endpoint, "DELETE", null, token);
    if (!deleted.ok) {
      await showMessage(historyText("Could Not Delete History", "価格履歴を削除できません"),
        deleted.data?.error || `HTTP ${deleted.status}`);
      return;
    }
    if (selection.all) {
      await showMessage(historyText("Price History Cleared", "価格履歴を削除しました"),
        historyText("The current saved price and the item were kept.", "現在価格と商品は残っています。"));
      return;
    }
  }
}

async function askSearchQuery() {
  const alert = new Alert();
  alert.title = "Search Items";
  alert.message = "Search by title, ASIN, wishlist name, or wishlist slug.";
  alert.addTextField("Search", "");
  alert.addAction("Search");
  alert.addCancelAction("Cancel");

  const result = await alert.presentAlert();
  if (result === -1) return null;

  return alert.textFieldValue(0).trim();
}

function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase();
}

function filterItems(items, query) {
  const needle = normalizeSearchText(query).trim();
  if (!needle) return items;

  const terms = needle.split(/\s+/).filter(Boolean);

  return items.filter((item) => {
    const haystack = normalizeSearchText([
      item.title,
      item.asin,
      item.wishlist_name,
      item.wishlist_slug
    ].filter(Boolean).join(" "));

    return terms.every((term) => haystack.includes(term));
  });
}

async function manageItems(token) {
  const wishlists = await getWishlistsFromApi(token);

  if (!wishlists || wishlists.length === 0) {
    if (wishlists) {
      await showMessage(
        "No Wishlists",
        "Register a wishlist first."
      );
    }
    return;
  }

  const selectedWishlist =
    await chooseWishlistForManagement(wishlists, true);

  if (!selectedWishlist) return;

  const items = await getItemsFromApi(
    token,
    selectedWishlist.slug
  );

  if (!items) return;

  if (items.length === 0) {
    await showMessage(
      "No Items",
      "No items are available in that selection."
    );
    return;
  }

  const mode = new Alert();
  mode.title = selectedWishlist.name;
  mode.message =
    `${items.length} item${items.length === 1 ? "" : "s"}`;
  mode.addAction("Search Items");
  mode.addAction("Browse All Items");
  mode.addCancelAction("Cancel");

  const modeIndex = await mode.presentSheet();
  if (modeIndex === -1) return;

  let visibleItems = items;
  let tableTitle = selectedWishlist.name;

  if (modeIndex === 0) {
    const query = await askSearchQuery();
    if (query === null) return;

    visibleItems = filterItems(items, query);
    tableTitle = query ? `Search: ${query}` : selectedWishlist.name;

    if (visibleItems.length === 0) {
      await showMessage(
        "No Results",
        `No items matched “${query}”.`
      );
      return;
    }
  }

  const selected = await selectMultipleItems(
    visibleItems,
    tableTitle
  );

  if (selected.length === 0) return;

  const action = await chooseBulkAction();
  if (!action) return;

  await runBulkAction(
    token,
    selected,
    action,
    wishlists
  );
}

async function manageWishlists(token) {
  while (true) {
    const wishlists = await getWishlistsFromApi(token);
    if (!wishlists) return;

    if (wishlists.length === 0) {
      await showMessage(
        "No Wishlists",
        "Register a wishlist first."
      );
      return;
    }

    const selected =
      await chooseWishlistForManagement(wishlists, false);

    if (!selected) return;

    const action = new Alert();
    action.title = selected.name;
    action.message =
      `Slug: ${selected.slug}\n\n${selected.amazonUrl || ""}`;
    action.addAction("Rename Wishlist");
    action.addAction("Change Amazon URL");
    action.addDestructiveAction("Delete Wishlist");
    action.addCancelAction("Back");

    const index = await action.presentSheet();

    if (index === -1) continue;
    if (index === 0) await renameWishlist(token, selected);
    if (index === 1) await changeWishlistUrl(token, selected);
    if (index === 2) await deleteWishlist(token, selected);
  }
}

async function renameWishlist(token, wishlist) {
  const alert = new Alert();
  alert.title = "Rename Wishlist";
  alert.message =
    `Slug stays unchanged: ${wishlist.slug}`;
  alert.addTextField("Name", wishlist.name || "");
  alert.addAction("Save");
  alert.addCancelAction("Cancel");

  const result = await alert.presentAlert();
  if (result === -1) return;

  const name = alert.textFieldValue(0).trim();

  if (!name) {
    await showMessage(
      "Invalid Name",
      "Wishlist name cannot be empty."
    );
    return;
  }

  const response = await apiRequest(
    "/api/wishlists",
    "POST",
    {
      name,
      slug: wishlist.slug,
      amazonUrl: wishlist.amazonUrl
    },
    token
  );

  if (!response.ok) {
    await showMessage(
      "Rename Failed",
      response.data?.error || `HTTP ${response.status}`
    );
    return;
  }

  await showMessage(
    "Renamed",
    `${wishlist.name} → ${name}`
  );
}

async function changeWishlistUrl(token, wishlist) {
  const alert = new Alert();
  alert.title = "Change Amazon URL";
  alert.message =
    "Paste the Amazon wishlist URL.";
  alert.addTextField(
    "Amazon Wishlist URL",
    wishlist.amazonUrl || ""
  );
  alert.addAction("Save");
  alert.addCancelAction("Cancel");

  const result = await alert.presentAlert();
  if (result === -1) return;

  const amazonUrl =
    alert.textFieldValue(0).trim();

  if (!amazonUrl) {
    await showMessage(
      "Invalid URL",
      "Amazon wishlist URL cannot be empty."
    );
    return;
  }

  if (!isWishlistUrl(amazonUrl)) {
    await showMessage(
      "Invalid URL",
      "Enter a valid Amazon Japan wishlist URL."
    );
    return;
  }

  const response = await apiRequest(
    "/api/wishlists",
    "POST",
    {
      name: wishlist.name,
      slug: wishlist.slug,
      amazonUrl
    },
    token
  );

  if (!response.ok) {
    await showMessage(
      "Update Failed",
      response.data?.error || `HTTP ${response.status}`
    );
    return;
  }

  await showMessage(
    "Updated",
    "Amazon wishlist URL was updated."
  );
}

async function deleteWishlist(token, wishlist) {
  const items = await getItemsFromApi(token, wishlist.slug);
  if (!items) return;

  const confirm = new Alert();
  confirm.title = "Delete Wishlist?";
  confirm.message =
    `Delete “${wishlist.name}” (${wishlist.slug}) and all ` +
    `${items.length} item${items.length === 1 ? "" : "s"} in it, ` +
    "including their stored price history?\n\n" +
    "This cannot be undone. The wishlist on Amazon itself is not deleted.";
  confirm.addDestructiveAction("Delete Wishlist");
  confirm.addCancelAction("Cancel");

  if (await confirm.presentAlert() === -1) return;

  const response = await apiRequest(
    `/api/wishlists/${encodeURIComponent(wishlist.slug)}`,
    "DELETE",
    null,
    token
  );

  if (!response.ok) {
    await showMessage(
      "Delete Failed",
      response.data?.error || `HTTP ${response.status}`
    );
    return;
  }

  const deletedItems =
    Number.isInteger(response.data?.deletedItems)
      ? response.data.deletedItems
      : items.length;

  await showMessage(
    "Wishlist Deleted",
    `“${wishlist.name}” and ${deletedItems} ` +
      `item${deletedItems === 1 ? "" : "s"} were deleted.`
  );
}

function formatBackupTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");

  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join("") + "-" + [
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join("");
}

async function apiTextRequest(path, token) {
  const request = new Request(`${API_BASE}${path}`);
  request.method = "GET";
  request.headers = {
    Accept: "*/*",
    Authorization: `Bearer ${token.trim()}`
  };

  try {
    const text = await request.loadString();
    const status = request.response?.statusCode ?? 0;

    return {
      ok: status >= 200 && status < 300,
      status,
      text
    };
  } catch (error) {
    return {
      ok: false,
      status: request.response?.statusCode ?? 0,
      text: String(error)
    };
  }
}

async function saveExportFile(filename, contents) {
  const manager = FileManager.iCloud();

  const backupDirectory = manager.joinPath(
    manager.documentsDirectory(),
    "Wishlist Sync Backups"
  );

  if (!manager.fileExists(backupDirectory)) {
    manager.createDirectory(backupDirectory, true);
  }

  const path = manager.joinPath(
    backupDirectory,
    filename
  );

  manager.writeString(path, contents);
  return path;
}

async function exportBackup(token) {
  const alert = new Alert();
  alert.title = "Export / Backup";
  alert.message = "Choose an export format.";
  alert.addAction("Full JSON Backup");
  alert.addAction("Items CSV");
  alert.addCancelAction("Cancel");

  const index = await alert.presentSheet();
  if (index === -1) return;

  const isJson = index === 0;
  const format = isJson ? "json" : "csv";
  const extension = isJson ? "json" : "csv";

  const response = await apiTextRequest(
    `/api/export?format=${format}`,
    token
  );

  if (!response.ok) {
    await showMessage(
      "Export Failed",
      `HTTP ${response.status}\n${response.text}`
    );
    return;
  }

  const filename =
    `wishlist-${isJson ? "backup" : "items"}-${formatBackupTimestamp()}.${extension}`;

  await saveExportFile(
    filename,
    response.text
  );

  await showMessage(
    "Export Saved",
    `${filename}\n\nSaved in iCloud Drive > Scriptable > Wishlist Sync Backups.`
  );
}

async function resetSyncToken() {
  const alert = new Alert();
  alert.title = "Reset SYNC_TOKEN?";
  alert.message =
    "The next run will ask for the token again.";
  alert.addDestructiveAction("Reset Token");
  alert.addCancelAction("Cancel");

  if (await alert.presentAlert() === -1) return;

  if (Keychain.contains(TOKEN_KEY)) {
    Keychain.remove(TOKEN_KEY);
  }

  await showMessage(
    "Token Reset",
    "The saved SYNC_TOKEN was removed."
  );
}

function refreshStore() {
  const fm = FileManager.local();
  return { fm, paths: ["a", "b"].map(slot =>
    fm.joinPath(fm.documentsDirectory(), `wishlist-price-refresh-${slot}.json`)) };
}

function loadRefreshState() {
  const { fm, paths } = refreshStore();
  const candidates = [];
  for (const path of paths) {
    try {
      if (!fm.fileExists(path)) continue;
      const data = JSON.parse(fm.readString(path));
      if (data.version === 1 && Array.isArray(data.items) &&
          Number.isInteger(data.next) && data.next >= 0 && data.next <= data.items.length &&
          Number.isInteger(data.sequence)) candidates.push(data);
    } catch {}
  }
  return candidates.sort((a, b) => b.sequence - a.sequence)[0] || null;
}

function saveRefreshState(state) {
  const { fm, paths } = refreshStore();
  const previous = loadRefreshState();
  state.sequence = Math.max(state.sequence || 0, previous?.sequence || 0) + 1;
  state.updatedAt = new Date().toISOString();
  // Alternating files keep the last valid checkpoint if a write is interrupted.
  fm.writeString(paths[state.sequence % 2], JSON.stringify(state));
}

function refreshItemKey(item) {
  return `${item.wishlist_slug || item.list}:${item.asin}`;
}

async function updatePricesMenu(token) {
  let state = loadRefreshState();
  if (state && state.next < state.items.length) {
    const alert = new Alert();
    alert.title = "Resume Price Refresh";
    alert.message = `${state.next} of ${state.items.length} processed. Updated: ${state.updated}. Skipped: ${state.skipped}.\n${state.message || "An unfinished refresh is saved."}`;
    alert.addAction("Resume");
    alert.addAction("Skip Current Item and Resume");
    alert.addAction("Start a New Refresh");
    alert.addAction("View Refresh Results");
    alert.addCancelAction("Cancel");
    const choice = await alert.presentAlert();
    if (choice === -1) return;
    if (choice === 3) { await showRefreshResults(); return; }
    if (choice === 1) {
      const ref = state.items[state.next];
      state.errors.push({ asin: ref.asin, list: ref.list, reason: "Skipped by user before resuming." });
      if (state.errors.length > 20) state.errors.shift();
      state.next++; state.skipped++; saveRefreshState(state);
    }
    if (choice === 0 || choice === 1) { await runPriceRefresh(token, state); return; }
  }

  const items = await getItemsFromApi(token);
  if (!items || items.length === 0) {
    if (items) await showMessage("No Items", "There are no saved items to update.");
    return;
  }
  const scope = new Alert();
  scope.title = "Update Prices";
  scope.addAction("All Items");
  scope.addAction("Choose Wishlists");
  scope.addAction("Choose Individual Items");
  scope.addCancelAction("Cancel");
  const choice = await scope.presentSheet();
  if (choice === -1) return;
  let targets = items;
  if (choice === 1) {
    const wishlists = await getWishlistsFromApi(token);
    if (!wishlists) return;
    const choices = wishlists.map(w => ({ ...w, title: w.name,
      wishlist_slug: w.slug, asin: w.slug,
      count: items.filter(item => item.wishlist_slug === w.slug).length }));
    const selected = await selectMultipleItems(choices, "Choose Wishlists", item => `${item.count} saved items`);
    const slugs = new Set(selected.map(w => w.slug));
    targets = items.filter(item => slugs.has(item.wishlist_slug));
  } else if (choice === 2) {
    const query = await askSearchQuery();
    if (query === null) return;
    targets = await selectMultipleItems(filterItems(items, query), "Choose Items to Update");
  }
  if (targets.length === 0) return;
  const mode = new Alert();
  mode.title = "Price Refresh Mode";
  mode.message = `Update ${targets.length} items one at a time. Confirmed unavailable or unpriced products clear the saved price and keep price history. Failed or conflicting results keep the previous price. Automatic mode saves changes without a review prompt.`;
  mode.addAction("Review Each Price");
  mode.addAction("Automatic Updates");
  mode.addCancelAction("Cancel");
  const selectedMode = await mode.presentAlert();
  if (selectedMode === -1) return;
  state = { version: 1, sequence: 0, next: 0, updated: 0, skipped: 0,
    review: selectedMode === 0, status: "pending", message: "", errors: [],
    items: targets.map(item => ({ asin: item.asin, list: item.wishlist_slug })) };
  saveRefreshState(state);
  await runPriceRefresh(token, state);
}

function compactRefreshDiagnostics(metadata) {
  return {
    detectedPrice: metadata.price, priceSource: metadata.priceSource || null,
    availability: metadata.availability, error: metadata.debug?.error || null,
    priceMissing: Boolean(metadata.debug?.priceMissing),
    identityMatches: Boolean(metadata.debug?.page?.identityMatches),
    readyState: metadata.debug?.page?.readyState || null,
    priceCandidateCount: metadata.debug?.page?.priceCandidateCount ?? null,
    ignoredUnavailablePrice: metadata.debug?.page?.ignoredUnavailablePrice ?? null,
    browserError: metadata.debug?.browserError || null,
    loadingTimedOut: Boolean(metadata.debug?.loadingTimedOut),
    timedOut: Boolean(metadata.debug?.timedOut), cleanupFailed: Boolean(metadata.debug?.cleanupFailed),
    attempts: (metadata.debug?.attempts || []).slice(-2).map(attempt => ({
      captchaFound: Boolean(attempt.captchaFound), error: attempt.error || null,
      documentTitle: attempt.documentTitle || null,
      readyState: attempt.readyState || null, path: attempt.path || null,
      loadingTimedOut: Boolean(attempt.loadingTimedOut),
      priceAmbiguous: Boolean(attempt.priceAmbiguous), priceTier: attempt.priceTier || null,
      priceEvidence: (attempt.priceEvidence || []).slice(0, 10),
      priceParsing: (attempt.priceParsing || []).slice(0, 10)
    }))
  };
}

async function showRefreshResults() {
  const state = loadRefreshState();
  if (!state) { await showMessage("No Refresh Results", "No saved price refresh was found."); return; }
  const report = {
    version: "refresh-results-15", status: state.status,
    processed: state.next, total: state.items.length,
    updated: state.updated, skipped: state.skipped,
    message: state.message, pauseDetails: state.pauseDetails || null, recentSkippedItems: state.errors || []
  };
  const summary = [`${state.next}/${state.items.length} processed · ${state.updated} updated · ${state.skipped} skipped`,
    state.message || "", "", "Recent skipped items (up to 20):",
    ...(state.errors || []).map(item => `${item.title || item.asin} [${item.list}]\n${item.reason}`)].join("\n");
  const alert = new Alert();
  alert.title = "Price Refresh Results";
  alert.message = summary;
  alert.addAction("Copy Refresh Report");
  alert.addCancelAction("Close");
  if (await alert.presentAlert() === 0) Pasteboard.copyString(JSON.stringify(report, null, 2));
}

async function refreshOneItem(token, item, options) {
  const metadata = await fetchAmazonMetadata(item.url, { view: options.view, interactive: false });
  if (options.shouldStop()) return { kind: "paused", message: "Paused by user." };
  if (metadata.debug.cleanupFailed) {
    return { kind: "paused", message: "The Amazon page did not close in time. Progress is saved; reopen the script to resume.", details: compactRefreshDiagnostics(metadata) };
  }
  if (metadata.debug.timedOut) {
    return { kind: "paused", message: "Amazon did not respond in time. The current item is saved for retry; reopen the script and resume.", details: compactRefreshDiagnostics(metadata) };
  }
  if (metadata.debug.attempts?.some(attempt => attempt.captchaFound)) {
    return { kind: "paused", message: "Amazon verification is required. Verify the product using the normal add-item flow, then resume." };
  }
  if (metadata.debug.browserError || !metadata.debug.validProduct || metadata.debug.page?.identityMatches !== true) {
    return { kind: "skipped", message: metadata.debug.browserError || metadata.debug.error ||
      "The product page could not be verified. The saved price was kept.", details: compactRefreshDiagnostics(metadata) };
  }
  const confirmedNoPrice = metadata.debug.page?.identityMatches === true && (
    metadata.availability === "unavailable" ||
    (metadata.price === null && metadata.debug.priceMissing &&
      metadata.debug.page?.readyState === "complete" && !metadata.debug.priceAmbiguous)
  );
  if (!confirmedNoPrice && (metadata.price === null || metadata.availability === "unavailable" || metadata.debug.priceAmbiguous)) {
    const ambiguous = metadata.debug.priceAmbiguous || metadata.debug.attempts?.some(attempt => attempt.priceAmbiguous);
    const reason = ambiguous ? "Conflicting product prices were found. The saved price was kept."
      : metadata.availability === "unavailable" ? "The product was unavailable. The saved price was kept."
      : metadata.debug.browserError || metadata.debug.error || "No usable product price was found. The saved price was kept.";
    return { kind: "skipped", message: reason, details: compactRefreshDiagnostics(metadata) };
  }
  let price = confirmedNoPrice ? null : metadata.price;
  if (options.review && confirmedNoPrice) {
    const alert = new Alert();
    alert.title = "No Current Price";
    alert.message = "The product page has no current price. Clear the saved price? Price history will be kept.";
    alert.addAction("Clear Saved Price");
    alert.addAction("Keep Saved Price");
    alert.addCancelAction("Pause");
    const choice = await alert.presentAlert();
    if (choice === -1) return { kind: "paused", message: "Paused during price review." };
    if (choice === 1) return { kind: "skipped", message: "The saved price was kept by request." };
  } else if (options.review) {
    const checked = await confirmDetectedPrice(price, metadata);
    if (checked.cancelled) return { kind: "paused", message: "Paused during price review." };
    price = checked.price;
  }
  if (options.shouldStop()) return { kind: "paused", message: "Paused by user." };
  recordRunStage("refresh-sending", { asin: item.asin, list: item.wishlist_slug });
  const response = await apiRequest("/api/items", "POST", {
    url: item.url, list: item.wishlist_slug, price,
    currency: price === null ? null : "JPY", clearPrice: price === null
  }, token);
  if (!response.ok) {
    const message = response.data?.error || `HTTP ${response.status}`;
    return { kind: response.status === 0 || response.status === 401 || response.status >= 500 ? "paused" : "skipped", message };
  }
  return { kind: "updated", price, cleared: price === null,
    ...(price === null ? { message: "No current price. The saved price was cleared; price history was kept." } : {}) };
}

async function runPriceRefresh(token, state) {
  const liveItems = await getItemsFromApi(token);
  if (!liveItems) return;
  const byKey = new Map(liveItems.map(item => [refreshItemKey(item), item]));
  let stopRequested = false;
  let finished = false;
  let currentTitle = "Starting";
  let view = null;
  const table = new UITable();
  table.showSeparators = true;
  function render() {
    table.removeAllRows();
    const header = new UITableRow();
    header.isHeader = true;
    header.addText(finished ? "Price Refresh Complete" : "Updating Prices",
      `${state.next}/${state.items.length} processed · ${state.updated} updated · ${state.skipped} skipped`);
    table.addRow(header);
    const current = new UITableRow();
    current.addText(currentTitle, state.message || "One product is processed at a time.");
    current.dismissOnSelect = false;
    table.addRow(current);
    const pause = new UITableRow();
    pause.addText(finished || state.status === "paused" ? "Close" : "Pause After Current Item",
      "Progress is saved for resuming later.");
    pause.dismissOnSelect = true;
    pause.onSelect = () => { stopRequested = true; };
    table.addRow(pause);
  }
  render();
  const presented = table.present(true);
  presented.then(() => { if (!finished) stopRequested = true; });
  try {
    // One native WebView is reused across the queue and unloaded after each item.
    view = new WebView();
    state.status = "running";
    while (state.next < state.items.length && !stopRequested) {
      const ref = state.items[state.next];
      const item = byKey.get(refreshItemKey(ref));
      currentTitle = item?.title || ref.asin;
      state.message = "Fetching the current product price.";
      saveRefreshState(state);
      recordRunStage("refresh-fetching", { asin: ref.asin, list: ref.list, index: state.next });
      render(); table.reload();
      let outcome;
      try {
        outcome = item ? await refreshOneItem(token, item, { view, review: state.review,
          shouldStop: () => stopRequested }) : { kind: "skipped", message: "Item is no longer in this wishlist." };
      } catch (error) {
        outcome = { kind: "paused", message: String(error) };
      }
      state.message = outcome.message || `Saved ${formatYen(outcome.price)}.`;
      if (outcome.kind === "paused") { state.status = "paused"; state.pauseDetails = outcome.details || null; saveRefreshState(state); break; }
      if (outcome.kind === "updated") state.updated++;
      else {
        state.skipped++;
        state.errors.push({ asin: ref.asin, list: ref.list, title: currentTitle, reason: outcome.message, details: outcome.details || null });
        if (state.errors.length > 20) state.errors.shift();
      }
      state.next++;
      saveRefreshState(state);
      render(); table.reload();
    }
    finished = state.next >= state.items.length;
    state.status = finished ? "complete" : "paused";
    if (stopRequested) state.message = "Paused. Resume from Update Prices.";
    saveRefreshState(state);
  } finally {
    if (view) {
      await unloadAmazonView(view);
      view = null;
    }
    render(); table.reload();
  }
  await presented;
}

async function showMainMenu(token) {
  while (true) {
    const alert = new Alert();
    alert.title = "Wishlist Sync";
    alert.message =
      "Manage your wishlist from Scriptable.";
    alert.addAction("Manage Items");
    alert.addAction("Manage Wishlists");
    alert.addAction("Export / Backup");
    alert.addAction("Reset SYNC_TOKEN");
    alert.addAction("Copy Run Diagnostics");
    alert.addAction("Update Prices");
    alert.addAction("View Refresh Results");
    alert.addCancelAction("Done");

    const result = await alert.presentSheet();

    if (result === -1) return;
    if (result === 0) await manageItems(token);
    if (result === 1) await manageWishlists(token);
    if (result === 2) await exportBackup(token);
    if (result === 4) await copyRunDiagnostics();
    if (result === 5) await updatePricesMenu(token);
    if (result === 6) await showRefreshResults();

    if (result === 3) {
      await resetSyncToken();
      return;
    }
  }
}

async function showMessage(title, message) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction("OK");
  await alert.presentAlert();
}


