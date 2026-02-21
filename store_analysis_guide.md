# Гайд: Як аналізувати новий інтернет-магазин

Покроковий гайд для перевірки нового магазину перед додаванням на платформу.
Мета: зрозуміти що є на сайті і який метод парсингу використовувати.

---

## Крок 1: robots.txt

**URL:** `https://store.ua/robots.txt`

> ВАЖЛИВО: завжди без мовного префікса. Не `/uk/robots.txt`, а просто `/robots.txt`

```bash
curl -sL "https://store.ua/robots.txt"
```

**Що шукати:**
- Рядок `Sitemap:` — посилання на sitemap (може бути нестандартний шлях)
- Рядок `Disallow:` — які розділи сайту закриті від ботів (поважайте це)
- Посилання на фіди (рідко, але буває)

**Приклад (bereg.ua):**
```
User-agent: *
Allow:/
Disallow:/*?
Disallow:/customer/
Sitemap: https://bereg.ua/sitemap.xml    ← ось він
```

**Приклад (rpf.com.ua):**
```
Disallow: /*?page=$
Disallow: /*?sort=
                                         ← Sitemap не вказаний
```

**Якщо robots.txt повертає 404** — це нормально, не всі сайти його мають. Переходьте до кроку 2.

---

## Крок 2: Sitemap

### 2.1 Перевірити стандартні URL

```bash
# Перевірити основні варіанти (код 200 = є, 404 = немає)
for path in "/sitemap.xml" "/sitemap_index.xml" "/sitemap/sitemap.xml"; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "https://store.ua${path}")
  echo "$code  $path"
done
```

### 2.2 Якщо знайшли — подивитись вміст

```bash
curl -sL "https://store.ua/sitemap.xml" | head -30
```

**Варіант А: Sitemap Index (список інших sitemap-файлів)**

```xml
<sitemapindex>
  <sitemap>
    <loc>https://store.ua/sitemap-products.xml.gz</loc>
    <lastmod>2026-02-20</lastmod>
  </sitemap>
  <sitemap>
    <loc>https://store.ua/sitemap-categories.xml.gz</loc>
  </sitemap>
</sitemapindex>
```

Вам потрібен файл з "product" в назві. Завантажте його:

```bash
# Якщо .xml — просто curl
curl -sL "https://store.ua/sitemap-products.xml" | head -30

# Якщо .xml.gz — потрібно розпакувати
curl -sL "https://store.ua/sitemap-products.xml.gz" | gunzip | head -30
```

**Варіант Б: Звичайний sitemap (список URL)**

```xml
<urlset>
  <url>
    <loc>https://store.ua/product-name.html</loc>
    <lastmod>2026-02-15</lastmod>
  </url>
  ...
</urlset>
```

### 2.3 Порахувати кількість URL (товарів)

```bash
# Звичайний XML
curl -sL "https://store.ua/sitemap-products.xml" | grep -o '<loc>' | wc -l

# Стиснутий .gz
curl -sL "https://store.ua/sitemap-products.xml.gz" | gunzip | grep -o '<loc>' | wc -l
```

### 2.4 Витягти кілька URL для подальшої перевірки

```bash
curl -sL "https://store.ua/sitemap-products.xml" | grep -o '<loc>[^<]*</loc>' | head -5
```

### 2.5 Якщо sitemap повертає 200 але пустий

Буває (як у rpf.com.ua). Перевірте розмір:

```bash
curl -sL "https://store.ua/sitemap.xml" | wc -c
```

Якщо 0 байт — sitemap формально існує, але не згенерований. Вважайте що його немає.

---

## Крок 3: Визначити CMS (платформу магазину)

Знаючи CMS, можна передбачити де шукати фіди і який формат structured data.

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/" | grep -i "opencart\|woocommerce\|shopify\|horoshop\|magento\|bitrix\|tilda\|prestashop\|prom.ua"
```

**Додаткові способи визначення:**

```bash
# Meta generator тег
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/" | grep -i "generator"

# Специфічні шляхи до CSS/JS
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/" | grep -o 'href="[^"]*"' | grep -i "opencart\|woocommerce\|shopify\|magento\|bitrix\|horoshop" | head -5

# Cookie headers (Magento ставить свої cookies)
curl -sI "https://store.ua/" | grep -i "set-cookie\|x-powered\|server"
```

**Як розпізнати:**

| CMS | Як впізнати |
|---|---|
| **OpenCart** | В HTML є `opencart` або `catalog/view/theme/` в шляхах CSS/JS |
| **WooCommerce** | В HTML є `woocommerce` або `wp-content/plugins/woocommerce` |
| **Shopify** | В HTML є `shopify` або `cdn.shopify.com`, домен може бути на `.myshopify.com` |
| **Magento** | В HTML є `magento` або `mage`, cookies `PHPSESSID`, шляхи `/media/catalog/` |
| **Horoshop** | В HTML є `horoshop` |
| **Bitrix** | В HTML є `bitrix` або `/bitrix/` в шляхах |
| **Prom.ua** | Домен на `prom.ua` або в HTML є `prom.ua` |
| **Tilda** | В HTML є `tilda` або `tildacdn.com` |
| **PrestaShop** | В HTML є `prestashop` або `presta` |

---

## Крок 4: Перевірити structured data на сторінці товару

Візьміть URL одного товару (з sitemap або просто відкрийте магазин і скопіюйте URL будь-якого товару).

### 4.1 JSON-LD (найзручніший формат)

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -o '<script type="application/ld+json">[^<]*</script>'
```

**Якщо є — отримаєте щось таке:**

```json
{"@type":"Product","name":"Воблер Megabass...","offers":{"price":"920","priceCurrency":"UAH"}}
```

Щоб побачити красиво:

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -o '<script type="application/ld+json">[^<]*</script>' | sed 's/<[^>]*>//g' | python3 -m json.tool
```

**Які CMS зазвичай мають JSON-LD:**
- OpenCart ✓
- WooCommerce ✓
- Shopify ✓
- Horoshop ✓

### 4.2 RDFa (вбудований в HTML)

Якщо JSON-LD немає — перевіряємо RDFa:

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -i 'typeof="Product"'
```

**Якщо є — шукаємо дані:**

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -i 'typeof="Product"' -A 30 | head -35
```

**Приклад (bereg.ua / Magento):**

```html
<div vocab="http://schema.org/" typeof="Product">
    <meta property="sku" content="684666"/>
    <meta property="brand" content="DAIWA"/>
    <meta property="name" content="Котушка Daiwa BLACK WIDOW 5000LDA"/>
    <div property="offers" typeof="Offer">
        <meta property="price" content="4755.00"/>
        <meta property="priceCurrency" content="UAH"/>
        <meta property="availability" content="InStock"/>
    </div>
</div>
```

**Які CMS зазвичай мають RDFa:**
- Magento ✓

### 4.3 Microdata (ще один формат)

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -i 'itemprop="name"\|itemprop="price"\|itemprop="brand"\|itemtype.*Product'
```

**Приклад:**

```html
<div itemscope itemtype="http://schema.org/Product">
    <span itemprop="name">Воблер Megabass Vision 110</span>
    <span itemprop="price">920</span>
    <span itemprop="brand">Megabass</span>
</div>
```

**Які CMS зазвичай мають Microdata:**
- PrestaShop ✓
- Деякі версії Bitrix ✓

### 4.4 Open Graph мета-теги (мінімальні дані)

Якщо ні JSON-LD, ні RDFa, ні Microdata немає — перевіряємо OG-теги. Вони є майже скрізь (бо використовуються для превʼю при шерінгу в соцмережі):

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -i 'property="og:'
```

**Приклад:**

```html
<meta property="og:title" content="Котушка Daiwa BLACK WIDOW 5000LDA. Ціна 4 042 грн"/>
<meta property="og:image" content="https://store.ua/images/product.jpg"/>
<meta property="og:url" content="https://store.ua/product-page"/>
```

OG-теги зазвичай дають тільки назву, фото і URL. Ціну потрібно витягати з тексту назви або з HTML-сторінки іншим способом.

### 4.5 Якщо нічого немає

Це рідкісний випадок. Тоді два варіанти:
- CSS-селектори (якщо знаєте CMS і верстка стандартна)
- LLM fallback (відправити HTML в AI)

---

## Крок 5: Перевірити наявність Product Feed

### 5.1 Типові URL фідів (загальні)

```bash
for path in "/feed/" "/feed.xml" "/products.xml" "/export/" "/google-merchant.xml" "/product-feed.xml" "/yml.xml" "/yml-export/" "/prom-export.xml"; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "User-Agent: Mozilla/5.0" "https://store.ua${path}")
  [ "$code" != "404" ] && echo "$code  $path"
done
```

### 5.2 URL фідів специфічні для CMS

**OpenCart:**
```bash
for path in "/index.php?route=feed/google_sitemap" "/index.php?route=feed/google_merchant" "/index.php?route=extension/feed/google_sitemap" "/index.php?route=extension/feed/google_merchant"; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "User-Agent: Mozilla/5.0" "https://store.ua${path}")
  [ "$code" != "404" ] && echo "$code  $path"
done
```

**Shopify (завжди є!):**
```bash
# products.json — повний каталог у JSON
curl -sL "https://store.myshopify.com/products.json?limit=5" | head -100

# Також є Atom-фід
curl -s -o /dev/null -w "%{http_code}" "https://store.ua/collections/all.atom"
```

**WooCommerce:**
```bash
for path in "/feed/" "/wp-json/wc/v3/products" "/product-feed.xml"; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "User-Agent: Mozilla/5.0" "https://store.ua${path}")
  [ "$code" != "404" ] && echo "$code  $path"
done
```

**Magento:**
```bash
for path in "/media/feeds/" "/feeds/" "/export/google_shopping.xml"; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "User-Agent: Mozilla/5.0" "https://store.ua${path}")
  [ "$code" != "404" ] && echo "$code  $path"
done
```

### 5.3 Пошук фіда в HTML-коді

```bash
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/" | grep -i "feed\|rss\|atom\|merchant\|yml" | head -10
```

Шукаємо `<link rel="alternate" type="application/rss+xml" ...>` або подібне.

### 5.4 Якщо знайшли фід — перевірити вміст

```bash
# XML фід
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/feed.xml" | head -30

# Порахувати товари
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/feed.xml" | grep -c "<item>\|<product>\|<offer>"
```

---

## Крок 6: Перевірити чи сайт рендериться на сервері

Деякі сайти (SPA — Single Page Application) рендерять контент через JavaScript. Звичайний `curl` отримає порожню сторінку.

```bash
# Перевірити чи є контент без JS
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | wc -c
```

Якщо розмір дуже маленький (<5KB) або сторінка містить тільки `<div id="app"></div>` — це SPA, потрібен Playwright.

```bash
# Швидка перевірка: чи є ціна в HTML без JS
curl -sL -H "User-Agent: Mozilla/5.0" "https://store.ua/product-page" | grep -i "грн\|uah\|price" | head -5
```

Якщо ціна знаходиться — сайт рендериться на сервері, `curl` достатньо.

---

## Крок 7: Перевірити Anti-Bot захист

```bash
# Перевірити чи Cloudflare
curl -sI "https://store.ua/" | grep -i "cloudflare\|cf-ray\|server"

# Перевірити чи блокує без User-Agent
curl -s -o /dev/null -w "%{http_code}" "https://store.ua/"

# Перевірити з User-Agent
curl -s -o /dev/null -w "%{http_code}" -H "User-Agent: Mozilla/5.0" "https://store.ua/"
```

Якщо без User-Agent — 403, а з User-Agent — 200, значить просто потрібно завжди ставити User-Agent.

Якщо з User-Agent теж 403 або сторінка містить "Checking your browser" — це Cloudflare challenge, потрібен Playwright.

---

## Зведена таблиця: все разом

Ось чеклист для нового магазину. Заповнюйте для кожного:

```
Магазин: _______________
URL: _______________
CMS: _______________

[ ] robots.txt         — є / немає / що всередині
[ ] sitemap.xml        — є / немає / порожній / кількість URL: ___
[ ] Structured Data:
    [ ] JSON-LD        — є / немає
    [ ] RDFa           — є / немає
    [ ] Microdata      — є / немає
    [ ] Open Graph     — є / немає
[ ] Product Feed       — є / немає / URL: ___
[ ] JS rendering       — потрібен / не потрібен
[ ] Anti-bot           — немає / User-Agent / Cloudflare / інше

Метод парсингу: sitemap + JSON-LD / crawl + RDFa / feed / LLM / інше
Примітки: _______________
```

---

## Швидкий скрипт для перевірки магазину

Скопіюйте і запустіть, підставивши URL магазину:

```bash
STORE="https://store.ua"

echo "=== robots.txt ==="
curl -sL "${STORE}/robots.txt" | head -20

echo ""
echo "=== sitemap.xml ==="
code=$(curl -s -o /dev/null -w "%{http_code}" "${STORE}/sitemap.xml")
echo "Status: $code"
if [ "$code" = "200" ]; then
  size=$(curl -sL "${STORE}/sitemap.xml" | wc -c)
  echo "Size: $size bytes"
  if [ "$size" -gt 0 ]; then
    echo "First 5 lines:"
    curl -sL "${STORE}/sitemap.xml" | head -5
  fi
fi

echo ""
echo "=== CMS Detection ==="
curl -sL -H "User-Agent: Mozilla/5.0" "${STORE}/" | grep -oi "opencart\|woocommerce\|shopify\|horoshop\|magento\|bitrix\|tilda\|prestashop" | sort -u

echo ""
echo "=== Cloudflare? ==="
curl -sI "${STORE}/" | grep -i "cloudflare\|cf-ray"

echo ""
echo "=== Structured Data (from a product page) ==="
echo "Paste a product URL below and run separately:"
echo ""
echo '# JSON-LD:'
echo "curl -sL -H 'User-Agent: Mozilla/5.0' 'PRODUCT_URL' | grep -o '<script type=\"application/ld+json\">[^<]*</script>'"
echo ""
echo '# RDFa:'
echo "curl -sL -H 'User-Agent: Mozilla/5.0' 'PRODUCT_URL' | grep -i 'typeof=\"Product\"' -A 20 | head -25"
echo ""
echo '# Microdata:'
echo "curl -sL -H 'User-Agent: Mozilla/5.0' 'PRODUCT_URL' | grep -i 'itemprop=\"name\"\|itemprop=\"price\"\|itemtype.*Product'"
echo ""
echo '# Open Graph:'
echo "curl -sL -H 'User-Agent: Mozilla/5.0' 'PRODUCT_URL' | grep -i 'property=\"og:'"
```

---

## Шпаргалка: CMS → Що очікувати

| CMS | Sitemap | JSON-LD | RDFa | Microdata | Feed |
|---|---|---|---|---|---|
| **OpenCart** | Часто порожній | ✓ Є | — | — | Модуль є, але часто не налаштований |
| **WooCommerce** | ✓ Є | ✓ Є | — | Іноді | Через плагіни |
| **Shopify** | ✓ Є | ✓ Є | — | — | ✓ `/products.json` завжди є! |
| **Magento** | ✓ Є (часто .gz) | Рідко | ✓ Є | — | Через розширення |
| **Horoshop** | ✓ Є | ✓ Є | — | — | Часто є |
| **Bitrix** | ✓ Є | Іноді | — | Іноді | Часто є (YML) |
| **PrestaShop** | ✓ Є | Іноді | — | ✓ Є | Через модулі |
| **Tilda** | ✓ Є | ✓ Є | — | — | — |
| **Prom.ua** | ✓ Є | ✓ Є | — | — | ✓ YML/XML є |

---

## Пріоритет методів парсингу

Для кожного магазину обирайте найпростіший доступний метод:

```
1. Product Feed (XML/JSON)     — найпростіше, всі дані готові
   ↓ немає
2. Sitemap + JSON-LD           — дуже просто, надійно
   ↓ немає JSON-LD
3. Sitemap + RDFa/Microdata    — трохи складніше парсити, але дані є
   ↓ немає sitemap
4. Crawl категорій + JSON-LD   — потрібен конфіг категорій
   ↓ немає structured data
5. Crawl + CSS-селектори       — хрупкий, залежить від верстки
   ↓ нічого не працює
6. LLM                         — працює з будь-чим, але коштує гроші
   ↓ сайт заблокував
7. Пропустити магазин           — завжди є інші
```
