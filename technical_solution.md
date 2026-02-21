# Рибальський агрегатор — Technical Solution

## Зміст

1. [High-Level архітектура](#1-high-level-архітектура)
2. [Технологічний стек](#2-технологічний-стек)
3. [Scraping Pipeline](#3-scraping-pipeline)
   - [3.1 Store Config](#31-store-config)
   - [3.2 URL Discovery](#32-url-discovery)
   - [3.3 Product Parser](#33-product-parser)
   - [3.4 Category Mapper](#34-category-mapper)
   - [3.5 Data Normalizer](#35-data-normalizer)
   - [3.6 Product Matching](#36-product-matching-across-stores)
4. [Database Schema](#4-database-schema)
5. [Backend API](#5-backend-api)
6. [Frontend](#6-frontend)
7. [Cron та оновлення даних](#7-cron-та-оновлення-даних)
8. [Моніторинг та алерти](#8-моніторинг-та-алерти)
9. [Anti-bot та обмеження](#9-anti-bot-та-обмеження)
10. [Інфраструктура та деплой](#10-інфраструктура-та-деплой)
11. [Вартість](#11-вартість)
12. [Фази розвитку — технічний план](#12-фази-розвитку--технічний-план)

---

## 1. High-Level архітектура

```
┌─────────────────────────────────────────────────────────────┐
│                        КОРИСТУВАЧ                           │
│                     (рибалка в браузері)                     │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                        FRONTEND                              │
│         Next.js / Nuxt.js — каталог, пошук, фільтри         │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                      API (Backend)                           │
│          Node.js + Express/Fastify — REST API                │
│          Пошук, фільтрація, категорії, магазини              │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                        DATABASE                              │
│                 PostgreSQL + Redis (cache)                    │
│        Товари, магазини, категорії, пропозиції, маппінги      │
└──────────────────────────▲──────────────────────────────────┘
                           │
                           │ записує
                           │
┌─────────────────────────────────────────────────────────────┐
│                   SCRAPING PIPELINE                           │
│                 (запускається по cron)                        │
│                                                              │
│  ┌────────────┐   ┌────────────┐   ┌────────────────────┐   │
│  │    URL      │ → │  Product   │ → │  Category Mapper   │   │
│  │  Discovery  │   │  Parser    │   │  + Data Normalizer │   │
│  └────────────┘   └────────────┘   └────────────────────┘   │
│                                                              │
│  Store Configs (JSON) ─── визначають поведінку для кожного   │
│                           магазину                           │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Технологічний стек

| Компонент | Технологія | Чому |
|---|---|---|
| **Backend API** | Node.js + Fastify (або Express) | Знайомий стек, швидкий, достатній для задачі |
| **Frontend** | Next.js (React) або Nuxt.js (Vue) | SSR для SEO (критично для агрегатора), сучасний UI |
| **Database** | PostgreSQL | Надійна, безкоштовна, підтримує повнотекстовий пошук, JSON-поля для specs |
| **Cache** | Redis | Кешування популярних запитів, сесії |
| **Scraper** | Node.js + node-fetch / axios | Для HTTP-запитів з контролем rate limiting |
| **Headless Browser** | Playwright | Для сайтів з JavaScript-рендерингом або складним захистом |
| **Job Queue** | BullMQ (Redis-based) | Черга задач для парсингу з пріоритетами, ретраями, конкурентністю |
| **Cron Scheduler** | node-cron або системний cron | Запуск парсингу по розкладу |
| **LLM (fallback)** | OpenAI API (GPT-4o-mini) | Для парсингу сторінок без JSON-LD та категоризації. Найдешевший варіант |
| **Пошук** | PostgreSQL Full-Text Search (MVP) → Elasticsearch/Meilisearch (потім) | Для MVP вистачить вбудованого FTS. Якщо потрібна швидкість/релевантність — Meilisearch |
| **Сповіщення** | Telegram Bot API | Алерти для адміна про помилки парсингу |
| **Хостинг** | VPS (Hetzner / DigitalOcean) або Railway/Render | Дешево, просто, достатньо |
| **CI/CD** | GitHub Actions | Безкоштовно для публічних репо |

---

## 3. Scraping Pipeline

Пайплайн парсингу — серце платформи. Він збирає дані з магазинів і нормалізує їх у єдиний формат.

### 3.1 Store Config

Кожен магазин описується JSON-конфігом. Конфіг визначає: як знаходити URL-и товарів, як парсити дані, як маппити категорії.

#### Магазин із sitemap.xml

```json
{
  "id": "flagman",
  "name": "Flagman",
  "base_url": "https://flagman.ua",
  "enabled": true,
  "discovery": {
    "method": "sitemap",
    "sitemap_url": "/sitemap.xml",
    "product_url_pattern": "\\/p\\d+$"
  },
  "parser": {
    "method": "json-ld",
    "fallback": "llm"
  },
  "rate_limit": {
    "requests_per_second": 0.5,
    "max_concurrent": 1
  },
  "category_map": {
    "Спінінгові вудлища": "Вудки > Спінінгові",
    "Фідерні вудлища": "Вудки > Фідерні",
    "Коропові вудлища": "Вудки > Коропові",
    "Тверді приманки": "Приманки > Воблери",
    "М'які приманки": "Приманки > Силіконові приманки",
    "Котушки безінерційні": "Котушки > Безінерційні",
    "Крісла та стільці туристичні": "Меблі"
  }
}
```

#### Магазин без sitemap (краулінг категорій)

```json
{
  "id": "rpf",
  "name": "RPF",
  "base_url": "https://rpf.com.ua",
  "enabled": true,
  "discovery": {
    "method": "crawl",
    "category_urls": [
      "/vudlyshcha",
      "/kotushky",
      "/prymanka-vobler",
      "/prymanka-silikon",
      "/shnury-ta-volosini",
      "/gachky",
      "/godivnyci",
      "/sumky-ta-chokhly"
    ],
    "product_link_selector": ".product-card a.product-link",
    "next_page_selector": ".pagination a.next",
    "max_pages_per_category": 50
  },
  "parser": {
    "method": "json-ld",
    "fallback": "llm"
  },
  "rate_limit": {
    "requests_per_second": 0.3,
    "max_concurrent": 1
  },
  "category_map": {
    "Вудлища": "Вудки",
    "Котушки": "Котушки",
    "Воблери": "Приманки > Воблери",
    "Силікон": "Приманки > Силіконові приманки"
  }
}
```

#### Магазин з продуктовим фідом

```json
{
  "id": "fisherman",
  "name": "Fisherman",
  "base_url": "https://fisherman.com.ua",
  "enabled": true,
  "discovery": {
    "method": "feed",
    "feed_url": "/export/google_merchant.xml",
    "feed_format": "google_merchant"
  },
  "parser": {
    "method": "feed"
  },
  "rate_limit": {
    "requests_per_second": 1,
    "max_concurrent": 1
  },
  "category_map": {}
}
```

### 3.2 URL Discovery

Модуль, який отримує список URL-ів товарів з магазину. Три стратегії:

#### Стратегія 1: Sitemap

```
sitemap.xml
    │
    ▼
Парсити XML → витягти всі <url><loc>...</loc></url>
    │
    ▼
Фільтрувати по product_url_pattern (regex)
    │
    ▼
Порівняти з тим, що вже є в БД:
  - Нові URL → додати в чергу на парсинг
  - Існуючі URL з <lastmod> новішим за останній парсинг → оновити
  - Існуючі URL без змін → пропустити
  - URL в БД, яких немає в sitemap → позначити як видалені
    │
    ▼
Список URL-ів для парсингу
```

**Додатково:** sitemap може бути sitemap index (список інших sitemap-файлів). Потрібно обробляти рекурсивно:
```xml
<sitemapindex>
  <sitemap><loc>https://store.ua/sitemap-products-1.xml</loc></sitemap>
  <sitemap><loc>https://store.ua/sitemap-products-2.xml</loc></sitemap>
</sitemapindex>
```

#### Стратегія 2: Краулінг категорій

```
category_urls з конфігу
    │
    ▼
Для кожної категорії:
    │
    ├── Завантажити сторінку категорії
    ├── Витягти посилання на товари (product_link_selector)
    ├── Перевірити чи є наступна сторінка (next_page_selector)
    ├── Якщо є → завантажити наступну, повторити
    └── Обмеження: max_pages_per_category
    │
    ▼
Список URL-ів товарів
```

**Fallback для пошуку посилань на товари:**
Якщо CSS-селектор не працює (змінилась верстка), можна використати евристики:
- Шукати `<a>` з URL, що містить `/product/`, `/p/`, `/tovar/`
- Або використати LLM: "Знайди на цій сторінці всі посилання на товари"

#### Стратегія 3: Product Feed

```
feed_url з конфігу
    │
    ▼
Завантажити XML/CSV фід
    │
    ▼
Парсити відповідно до формату:
  - Google Merchant XML → витягти title, price, link, image, availability, brand, gtin, category
  - Prom.ua YML → аналогічно
  - CSV → маппінг колонок
    │
    ▼
Нормалізовані дані (вже без потреби парсити сторінки товарів)
```

**Де знайти фіди:**
- Перевірити `robots.txt` на наявність посилань
- Спробувати стандартні URL: `/feed/`, `/export/`, `/google-merchant.xml`, `/yml-export/`
- Запитати у магазину

#### Стратегія 4: Ручний список (для початку)

Для перших 1-2 магазинів або для магазинів з дуже маленьким каталогом можна просто вручну додати URL-и товарів у файл:
```json
{
  "method": "manual",
  "urls": [
    "https://store.ua/product-1",
    "https://store.ua/product-2"
  ]
}
```

### 3.3 Product Parser

Отримує URL товару, повертає структуровані дані.

#### Основний метод: JSON-LD

Більшість українських рибальських магазинів побудовані на OpenCart, WooCommerce, Horoshop або Shopify — всі вони автоматично генерують JSON-LD на сторінках товарів для Google.

**Алгоритм:**

```
HTML сторінки товару
    │
    ▼
Знайти всі <script type="application/ld+json">
    │
    ▼
Парсити JSON кожного блоку
    │
    ▼
Знайти блок з "@type": "Product"
    │
    ▼
Витягти поля:
  - name          ← "@type": "Product" → "name"
  - price         ← "offers" → "price" або "lowPrice"
  - currency      ← "offers" → "priceCurrency"
  - in_stock      ← "offers" → "availability" (contains "InStock"?)
  - brand         ← "brand" → "name"
  - image         ← "image" (може бути string або array)
  - description   ← "description"
  - sku           ← "sku"
  - gtin          ← "gtin13" або "gtin" (якщо є — золото для матчингу)
  - mpn           ← "mpn" (manufacturer part number)
  - url           ← "url" або поточний URL
    │
    ▼
Знайти блок з "@type": "BreadcrumbList"
    │
    ▼
Витягти breadcrumbs:
  - Масив елементів "itemListElement" → "name"
  - Результат: ["Приманки", "Тверді приманки", "Воблери"]
    │
    ▼
Raw Product Data
```

**Приклад реальних даних (Flagman):**

```json
{
  "@type": "Product",
  "name": "Крісло розкладне Forrest Voyager Compact Chair Gray L",
  "sku": "FVCC-LG",
  "brand": { "@type": "Brand", "name": "Forrest" },
  "offers": {
    "@type": "AggregateOffer",
    "lowPrice": "1336",
    "highPrice": "1670",
    "priceCurrency": "UAH",
    "offers": [
      {
        "@type": "Offer",
        "price": "1336",
        "priceCurrency": "UAH",
        "availability": "https://schema.org/InStock"
      }
    ]
  }
}
```

**Нюанси обробки:**
- `price` може бути в `offers.price`, `offers.lowPrice`, або `offers.offers[0].price`
- `availability` — це URL, потрібно перевіряти чи містить "InStock"
- `image` може бути строкою або масивом
- `description` може містити HTML-теги (потрібно очистити)
- Деякі магазини мають кілька `ld+json` блоків — потрібно знайти саме `Product`

#### Fallback метод: LLM

Для магазинів без JSON-LD (рідкісні випадки):

```
HTML сторінки товару
    │
    ▼
Очистити HTML від <script>, <style>, <nav>, <footer>
(залишити тільки основний контент — зменшує кількість токенів)
    │
    ▼
Відправити в LLM з промптом:
    │
    ▼
"Витягни з цього HTML інформацію про рибальський товар.
 Поверни JSON:
 {
   "name": "назва товару",
   "price": число (тільки число, без валюти),
   "currency": "UAH",
   "in_stock": true або false,
   "brand": "бренд або null",
   "image_url": "URL головного фото або null",
   "description": "короткий опис до 200 символів",
   "specs": { будь-які знайдені характеристики як key-value }
 }"
    │
    ▼
Парсити JSON-відповідь від LLM
    │
    ▼
Raw Product Data
```

**Оптимізація витрат на LLM:**
- Використовувати GPT-4o-mini ($0.15/1M input, $0.60/1M output)
- Очищати HTML перед відправкою (видаляти навігацію, футер, скрипти)
- Кешувати результати
- Використовувати тільки як fallback (90%+ товарів парситимуться через JSON-LD)

#### Fallback метод: CSS-селектори

Для відомих CMS-платформ можна визначити CSS-селектори один раз:

```json
{
  "parser": {
    "method": "css",
    "selectors": {
      "name": "h1.product-title",
      "price": ".product-price .current-price",
      "image": ".product-image img[src]",
      "in_stock": ".stock-status.in-stock",
      "brand": ".product-brand",
      "description": ".product-description"
    }
  }
}
```

### 3.4 Category Mapper

Перетворює категорії кожного магазину у єдину платформну таксономію.

#### Платформна таксономія (визначається один раз)

```
Вудки
  ├── Спінінгові
  ├── Фідерні
  ├── Коропові
  ├── Поплавочні
  ├── Для морської ловлі
  └── Інші
Котушки
  ├── Безінерційні
  ├── Мультиплікаторні
  └── Інші
Приманки
  ├── Воблери
  ├── Силіконові приманки
  ├── Блешні
  ├── Балансири
  ├── Спінербейти
  ├── Мандули
  └── Інші
Шнури та волосіні
  ├── Плетені шнури
  ├── Монофільна волосінь
  ├── Флюорокарбон
  └── Лідкор
Гачки
Годівниці та грузила
Підгодовування та насадки
  ├── Підгодовування
  ├── Бойли
  ├── Пелетс
  └── Живі насадки
Садки та підсаки
Сумки та чохли
Одяг та взуття
Меблі (крісла, розкладачки, намети)
Електроніка (ехолоти, камери, сигналізатори)
Аксесуари
Некатегоризоване
```

Кожна категорія має унікальний `slug` (наприклад: `rods.spinning`, `lures.wobblers`, `reels.spinning`).

#### Алгоритм маппінгу

```
Breadcrumbs від магазину (наприклад: ["Приманки", "Тверді приманки", "Воблери"])
    │
    ▼
Крок 1: Перевірити store_category_map (ручний маппінг)
  - Обʼєднати breadcrumbs в строку: "Приманки > Тверді приманки > Воблери"
  - Шукати точний збіг у category_map конфігу магазину
  - Також шукати часткові збіги (по останньому елементу breadcrumb)
    │
    ├── Знайшов → використати маппінг → ГОТОВО
    │
    └── Не знайшов ↓
    │
    ▼
Крок 2: Fuzzy match по назві
  - Порівняти кожен елемент breadcrumb з назвами платформних категорій
  - Використати нормалізацію: lowercase, прибрати закінчення, транслітерація
  - "Воблери" ≈ "Воблери" → точний збіг
  - "Безінерційні котушки" ≈ "Котушки > Безінерційні" → fuzzy збіг
  - Поріг схожості: > 85%
    │
    ├── Знайшов → використати → ГОТОВО
    │
    └── Не знайшов ↓
    │
    ▼
Крок 3: LLM категоризація (опціонально)
  - Відправити назву товару + breadcrumbs в LLM
  - "Визнач категорію для товару 'Воблер Megabass Vision 110'.
     Breadcrumbs магазину: 'Тверді приманки'.
     Доступні категорії: [список платформних категорій]"
  - LLM повертає: "Приманки > Воблери"
    │
    ├── Впевнений → використати → ГОТОВО
    │
    └── Не впевнений ↓
    │
    ▼
Крок 4: "Некатегоризоване"
  - Зберегти товар з категорією "Некатегоризоване"
  - Додати в чергу для ручного розгляду адміном
  - Адмін встановлює категорію → система запамʼятовує маппінг для майбутніх товарів
```

#### Як заповнювати category_map

Для нового магазину:

1. Запустити парсинг без category_map (всі товари потраплять у Крок 2-4)
2. Зібрати всі унікальні breadcrumb-шляхи, які зустрілись:
   ```
   "Спінінгові вудлища" — 45 товарів
   "Фідерні вудлища" — 32 товари
   "Тверді приманки" — 128 товарів
   "Крісла та стільці туристичні" — 15 товарів
   "???" (без breadcrumbs) — 8 товарів
   ```
3. Для кожного рядка вказати відповідну платформну категорію
4. Зберегти в конфіг магазину
5. Перезапустити парсинг — тепер все категоризується автоматично

Час: 10-15 хвилин на магазин.

### 3.5 Data Normalizer

Після парсингу і категоризації — приведення даних до єдиного формату.

#### Нормалізація ціни

```
Вхід:  "1 336 грн", "1336", "1336.00", "1,336.00 UAH"
Вихід: { amount: 1336, currency: "UAH" }
```

Правила:
- Прибрати пробіли, коми (як роздільник тисяч), текст ("грн", "UAH", "₴")
- Привести до числа (integer — копійки або float)
- Валюта завжди UAH (якщо не вказано інше)

#### Нормалізація наявності

```
Вхід:  "https://schema.org/InStock", "В наявності", "в наличии", true, "instock"
Вихід: true

Вхід:  "https://schema.org/OutOfStock", "Немає в наявності", "нет в наличии", false
Вихід: false
```

#### Нормалізація бренду

Словник синонімів брендів:

```json
{
  "megabass": {
    "canonical": "Megabass",
    "aliases": ["мегабас", "мегабасс", "megabas", "MEGABASS"]
  },
  "shimano": {
    "canonical": "Shimano",
    "aliases": ["шимано", "шімано", "simano", "SHIMANO"]
  },
  "daiwa": {
    "canonical": "Daiwa",
    "aliases": ["дайва", "дайво", "daywa", "DAIWA"]
  },
  "rapala": {
    "canonical": "Rapala",
    "aliases": ["рапала", "RAPALA"]
  }
}
```

50-100 рибальських брендів. Заповнюється поступово по мірі зустрічі нових брендів.

#### Нормалізація зображень

- Перевірити що URL зображення валідний (не відносний шлях)
- Якщо відносний → додати base_url магазину
- Перевірити доступність (HEAD запит)
- Зберегти URL (не завантажувати зображення, показувати з оригінального сервера)

#### Очищення опису

- Видалити HTML-теги
- Видалити зайві пробіли, переноси рядків
- Обрізати до розумної довжини (500-1000 символів)

### 3.6 Product Matching (across stores)

Визначення що товар з магазину А = товар з магазину Б. Один з найскладніших компонентів.

#### MVP: Без матчингу

Для першої версії кожен товар — окремий запис. Користувач шукає "Megabass Vision 110" — бачить результати з різних магазинів. Сам порівнює.

**Це вже корисно і вирішує основну проблему.**

#### Версія 2: Автоматичний матчинг

**Рівень 1: Універсальні ідентифікатори (100% надійність)**

```
Якщо два товари з різних магазинів мають:
  - Однаковий GTIN/EAN (штрих-код) → це один товар
  - Однаковий MPN (manufacturer part number) → це один товар
```

Не всі магазини вказують ці поля, але коли вони є — це ідеальний матч.

**Рівень 2: Бренд + Модель (висока надійність)**

```
Назва товару
    │
    ▼
Нормалізація:
  - Привести бренд до канонічної форми ("Мегабас" → "Megabass")
  - Прибрати "шумові" слова: "воблер", "вудка", "котушка", "спінінгова", "купити"
  - Lowercase, прибрати зайві пробіли
    │
    ▼
Витяг fingerprint:
  "Воблер Megabass Vision 110 SP, 110мм, 14г"
  → brand: "megabass"
  → model tokens: ["vision", "110", "sp"]
  → fingerprint: "megabass:vision:110:sp"
    │
    ▼
Порівняння fingerprints:
  "megabass:vision:110:sp" == "megabass:vision:110:sp" → MATCH
  "megabass:vision:oneten:sp" ≠ "megabass:vision:110:sp" → ПОТРІБНА ДОДАТКОВА ЛОГІКА
```

**Рівень 3: Fuzzy matching**

Для випадків коли fingerprint не збігається точно:
- Jaro-Winkler або Levenshtein distance між назвами
- Порівняння token sets (множина слів у назві)
- Врахування числових параметрів (110 = oneten, 240 = 2.40m)

```
Якщо:
  - Той самий бренд
  - Схожість назви > 80%
  - Та сама категорія
→ Кандидат на матч → в чергу на підтвердження адміном
```

**Рівень 4: Напівавтоматичний матчинг (адмін-панель)**

```
Система знайшла можливий матч (схожість 78%):

  [A] Megabass Vision 110 SP — Flagman, 920 грн
  [B] MEGABASS VISION ONETEN SP — RPF, 885 грн

  Це один товар?  [Так]  [Ні]  [Не впевнений]
```

Кожне рішення адміна навчає систему:
- "Vision Oneten" = "Vision 110" → зберігається як alias
- Наступного разу такий матч відбудеться автоматично

**Рівень 5: LLM для складних випадків**

```
Промпт: "Це один і той самий рибальський товар?
  A: Воблер Megabass Vision 110 SP, 110мм, 14г, суспендер
  B: MEGABASS VISION ONETEN SP 110mm 14g suspending

  Відповідь (JSON): { "same_product": true, "confidence": 0.95 }"
```

#### Структура в БД

```
┌──────────────────┐         ┌──────────────────┐
│     products     │ 1 ── N  │     offers       │
├──────────────────┤         ├──────────────────┤
│ id               │         │ id               │
│ name             │         │ product_id (FK)  │
│ brand            │         │ store_id (FK)    │
│ category_id (FK) │         │ price            │
│ image_url        │         │ in_stock         │
│ description      │         │ source_url       │
│ specs (JSONB)    │         │ last_scraped_at  │
│ gtin             │         └──────────────────┘
│ mpn              │
└──────────────────┘

Один product = один фізичний товар.
Кілька offers = пропозиції цього товару від різних магазинів.
```

---

## 4. Database Schema

### Основні таблиці

```sql
-- Категорії (дерево)
CREATE TABLE categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    parent_id INTEGER REFERENCES categories(id),
    sort_order INTEGER DEFAULT 0
);

-- Магазини
CREATE TABLE stores (
    id VARCHAR(50) PRIMARY KEY,         -- "flagman", "rpf"
    name VARCHAR(255) NOT NULL,
    base_url VARCHAR(500) NOT NULL,
    logo_url VARCHAR(500),
    description TEXT,
    contacts JSONB,                     -- { phone, email, telegram, address }
    enabled BOOLEAN DEFAULT true,
    last_scraped_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Бренди
CREATE TABLE brands (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,  -- канонічна назва
    aliases TEXT[],                      -- масив альтернативних написань
    logo_url VARCHAR(500)
);

-- Товари (один фізичний товар)
CREATE TABLE products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(500) NOT NULL,
    brand_id INTEGER REFERENCES brands(id),
    category_id INTEGER REFERENCES categories(id),
    description TEXT,
    image_url VARCHAR(500),
    specs JSONB,                        -- { length_mm, weight_g, depth_min_m, depth_max_m, ... }
    gtin VARCHAR(20),                   -- EAN/UPC якщо є
    mpn VARCHAR(100),                   -- manufacturer part number
    fingerprint VARCHAR(500),           -- для матчингу: "megabass:vision:110:sp"
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Пропозиції (ціна товару в конкретному магазині)
CREATE TABLE offers (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    store_id VARCHAR(50) NOT NULL REFERENCES stores(id),
    price INTEGER NOT NULL,             -- ціна в копійках (1336 грн = 133600)
    original_price INTEGER,             -- ціна до знижки (якщо є)
    currency VARCHAR(3) DEFAULT 'UAH',
    in_stock BOOLEAN DEFAULT true,
    source_url VARCHAR(1000) NOT NULL,  -- URL товару на сайті магазину
    last_scraped_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(store_id, source_url)        -- один URL = одна пропозиція
);

-- Історія цін (для графіків і аналітики)
CREATE TABLE price_history (
    id SERIAL PRIMARY KEY,
    offer_id INTEGER NOT NULL REFERENCES offers(id),
    price INTEGER NOT NULL,
    recorded_at TIMESTAMP DEFAULT NOW()
);

-- Маппінг категорій (альтернатива JSON-конфігу)
CREATE TABLE category_mappings (
    id SERIAL PRIMARY KEY,
    store_id VARCHAR(50) NOT NULL REFERENCES stores(id),
    store_category_path VARCHAR(500) NOT NULL,   -- "Тверді приманки > Воблери"
    platform_category_id INTEGER NOT NULL REFERENCES categories(id),
    UNIQUE(store_id, store_category_path)
);

-- Черга на ручний матчинг (адмін розбирає)
CREATE TABLE match_candidates (
    id SERIAL PRIMARY KEY,
    product_a_id INTEGER REFERENCES products(id),
    product_b_id INTEGER REFERENCES products(id),
    similarity FLOAT,
    status VARCHAR(20) DEFAULT 'pending',   -- pending, matched, rejected
    decided_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Логи парсингу
CREATE TABLE scrape_logs (
    id SERIAL PRIMARY KEY,
    store_id VARCHAR(50) NOT NULL REFERENCES stores(id),
    started_at TIMESTAMP NOT NULL,
    finished_at TIMESTAMP,
    status VARCHAR(20),                     -- running, success, partial, failed
    products_found INTEGER DEFAULT 0,
    products_new INTEGER DEFAULT 0,
    products_updated INTEGER DEFAULT 0,
    products_removed INTEGER DEFAULT 0,
    errors JSONB,                           -- масив помилок
    created_at TIMESTAMP DEFAULT NOW()
);
```

### Індекси

```sql
-- Для пошуку
CREATE INDEX idx_products_name_trgm ON products USING gin (name gin_trgm_ops);
CREATE INDEX idx_products_brand ON products(brand_id);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_fingerprint ON products(fingerprint);
CREATE INDEX idx_products_gtin ON products(gtin) WHERE gtin IS NOT NULL;

-- Для фільтрації пропозицій
CREATE INDEX idx_offers_product ON offers(product_id);
CREATE INDEX idx_offers_store ON offers(store_id);
CREATE INDEX idx_offers_price ON offers(price);
CREATE INDEX idx_offers_in_stock ON offers(in_stock);

-- Для повнотекстового пошуку (PostgreSQL FTS)
ALTER TABLE products ADD COLUMN search_vector tsvector;
CREATE INDEX idx_products_search ON products USING gin(search_vector);

-- Тригер для автооновлення search_vector
CREATE OR REPLACE FUNCTION update_search_vector()
RETURNS trigger AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('simple', COALESCE(NEW.name, '')), 'A') ||
        setweight(to_tsvector('simple', COALESCE(
            (SELECT name FROM brands WHERE id = NEW.brand_id), ''
        )), 'B') ||
        setweight(to_tsvector('simple', COALESCE(NEW.description, '')), 'C');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

---

## 5. Backend API

### Основні ендпоінти

```
GET  /api/products                  — список товарів (пошук, фільтри, пагінація)
GET  /api/products/:id              — деталі товару з усіма пропозиціями
GET  /api/products/:id/price-history — історія цін
GET  /api/categories                — дерево категорій
GET  /api/categories/:slug/products — товари в категорії
GET  /api/stores                    — список магазинів
GET  /api/stores/:id                — деталі магазину
GET  /api/brands                    — список брендів
GET  /api/search/suggest            — автодоповнення пошуку
```

### Приклад запиту пошуку

```
GET /api/products?q=megabass+vision&category=lures.wobblers&price_min=500&price_max=2000&in_stock=true&sort=price_asc&page=1&limit=20
```

### Приклад відповіді

```json
{
  "data": [
    {
      "id": 1234,
      "name": "Воблер Megabass Vision 110 SP",
      "brand": { "id": 5, "name": "Megabass" },
      "category": { "id": 12, "slug": "lures.wobblers", "name": "Воблери" },
      "image_url": "https://flagman.ua/images/vision110.jpg",
      "specs": { "length_mm": 110, "weight_g": 14, "depth_min_m": 1.0, "depth_max_m": 1.8 },
      "offers_count": 3,
      "min_price": 885,
      "max_price": 950,
      "offers": [
        { "store": { "id": "rpf", "name": "RPF" }, "price": 885, "in_stock": true, "url": "https://rpf.com.ua/..." },
        { "store": { "id": "flagman", "name": "Flagman" }, "price": 920, "in_stock": true, "url": "https://flagman.ua/..." },
        { "store": { "id": "fishshop", "name": "FishShop" }, "price": 950, "in_stock": false, "url": "https://fishshop.ua/..." }
      ]
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 47 },
  "filters": {
    "categories": [{ "slug": "lures.wobblers", "name": "Воблери", "count": 47 }],
    "brands": [{ "id": 5, "name": "Megabass", "count": 12 }],
    "price_range": { "min": 120, "max": 4500 },
    "stores": [{ "id": "flagman", "name": "Flagman", "count": 35 }]
  }
}
```

---

## 6. Frontend

### Основні сторінки

| Сторінка | URL | Опис |
|---|---|---|
| Головна | `/` | Категорії, популярні товари, пошук |
| Каталог | `/category/:slug` | Товари в категорії з фільтрами |
| Пошук | `/search?q=...` | Результати пошуку |
| Товар | `/product/:id` | Деталі товару, всі пропозиції від магазинів |
| Магазин | `/store/:id` | Інформація про магазин, його товари |
| Порівняння | `/compare` | Порівняння кількох товарів |

### Фільтри на сторінці каталогу

- **Категорія** (дерево з чекбоксами)
- **Ціна** (range slider: від — до)
- **Бренд** (чекбокси з кількістю товарів)
- **Магазин** (чекбокси)
- **Наявність** (тільки в наявності)
- **Тип ловлі** (спінінг, фідер, карп, поплавок) — специфічні для рибалки
- **Сортування:** за ціною, за назвою, за популярністю

### SEO

Критично важливо для агрегатора:
- SSR (Server-Side Rendering) через Next.js/Nuxt.js
- Семантичні URL: `/category/lures/wobblers` замість `/category?id=12`
- Meta tags: title, description для кожної сторінки
- Structured data (JSON-LD) на своїх сторінках
- Sitemap.xml для Google
- Канонічні URL

---

## 7. Cron та оновлення даних

### Розклад

```
┌─────────────────────────────────────────────────┐
│ Щоночі 02:00-06:00  │  Повний парсинг          │
│                      │  Всі магазини по черзі    │
│                      │  Оновлення цін і наявності│
├──────────────────────┼──────────────────────────┤
│ Кожні 6 годин        │  Швидка перевірка        │
│                      │  Тільки ціни і наявність  │
│                      │  По sitemap lastmod       │
├──────────────────────┼──────────────────────────┤
│ Щотижня (неділя)     │  Глибокий аудит          │
│                      │  Пошук нових товарів      │
│                      │  Перевірка видалених       │
│                      │  Оновлення категорій       │
└──────────────────────┴──────────────────────────┘
```

### Логіка оновлення

```
Для кожного магазину:
  1. URL Discovery
     - Якщо sitemap: перевірити lastmod, парсити тільки змінені
     - Якщо crawl: обійти всі категорії
  2. Для кожного URL:
     - Є в БД? → порівняти ціну, наявність. Змінилось → оновити + записати в price_history
     - Немає в БД? → новий товар → парсити повністю → категоризувати → зберегти
  3. Товари в БД, яких немає на сайті:
     - Не видаляти одразу (може тимчасова помилка)
     - Позначити як "не знайдено"
     - Якщо не знайдено 3 рази поспіль → позначити як видалений
  4. Записати в scrape_logs: скільки нових, оновлених, видалених, помилок
```

---

## 8. Моніторинг та алерти

### Що моніторити

| Подія | Серйозність | Дія |
|---|---|---|
| Магазин повертає 403/503 | Висока | Telegram-алерт адміну. Можливо заблоковані — зменшити rate |
| Кількість товарів з магазину впала на >50% | Висока | Telegram-алерт. Можливо змінився сайт |
| Конкретний URL повертає 404 | Низька | Логувати. Після 3 разів — видалити товар |
| JSON-LD не знайдено на сторінці де раніше був | Середня | Логувати. Перейти на fallback parser |
| Парсинг магазину зайняв >2x від звичного часу | Середня | Логувати. Можливо rate limiting |
| Новий бренд зустрічається (немає в словнику) | Низька | Додати в чергу на додавання в словник |
| Товар без категорії | Низька | Додати в чергу на ручну категоризацію |

### Telegram-бот для алертів

```
🔴 Flagman: 403 Forbidden на 15 з 500 URL-ів
🟡 RPF: Знайдено 120 товарів (було 450, -73%)
🟢 Парсинг завершено: 5 магазинів, 3240 товарів оновлено, 12 нових
```

---

## 9. Anti-bot та обмеження

### Реальність для українських рибальських магазинів

Більшість — невеликі сайти на OpenCart/WooCommerce. Серйозного антибот-захисту немає. Що можна зустріти:

| Захист | Імовірність | Рішення |
|---|---|---|
| **Cloudflare (базовий)** | Середня | Паузи 2-3 сек між запитами + нормальний User-Agent |
| **Rate limiting** | Середня | 1 запит на 2-3 секунди, парсинг вночі |
| **Перевірка User-Agent** | Висока | Ставити User-Agent браузера Chrome |
| **JavaScript rendering** | Низька | Playwright/Puppeteer як fallback |
| **CAPTCHA** | Дуже низька | Пропустити магазин, взяти інший |
| **IP blocking** | Дуже низька | Зменшити rate, спробувати через день |

### Стратегія запитів

```javascript
const REQUEST_CONFIG = {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'uk-UA,uk;q=0.9'
    },
    timeout: 15000,
    follow_redirects: true
};

// Rate limiting per store (з конфігу магазину)
// flagman: 0.5 req/sec → 1 запит кожні 2 секунди
// rpf: 0.3 req/sec → 1 запит кожні 3 секунди
```

### Правила ввічливого бота

1. Дотримуватись `robots.txt` (не парсити заборонені шляхи)
2. Максимум 1 запит на 2-3 секунди на магазин
3. Парсити переважно вночі (02:00-06:00)
4. Не завантажувати зображення, CSS, JS — тільки HTML
5. Кешувати: якщо товар не змінився — не перезапитувати
6. Ідентифікувати себе (опціонально): можна додати контактний email в User-Agent

---

## 10. Інфраструктура та деплой

### MVP інфраструктура

```
┌────────────────────────────────────────┐
│           VPS (Hetzner CX22)           │
│           4GB RAM, 2 vCPU              │
│           ~€4.5/міс                    │
│                                        │
│  ┌──────────────────────────────────┐  │
│  │  Docker Compose                   │  │
│  │                                   │  │
│  │  ┌─────────┐  ┌──────────────┐   │  │
│  │  │ Backend  │  │  PostgreSQL  │   │  │
│  │  │ (API +   │  │              │   │  │
│  │  │  Scraper)│  └──────────────┘   │  │
│  │  └─────────┘                      │  │
│  │  ┌─────────┐  ┌──────────────┐   │  │
│  │  │ Frontend │  │    Redis     │   │  │
│  │  │ (Next.js)│  │              │   │  │
│  │  └─────────┘  └──────────────┘   │  │
│  │  ┌─────────┐                      │  │
│  │  │  Nginx  │ (reverse proxy)      │  │
│  │  └─────────┘                      │  │
│  └──────────────────────────────────┘  │
└────────────────────────────────────────┘
```

### Альтернатива: Free/Cheap hosted

| Сервіс | Що | Ціна |
|---|---|---|
| Railway / Render | Backend + Frontend | Free tier або $5/міс |
| Supabase / Neon | PostgreSQL | Free tier (500MB) |
| Upstash | Redis | Free tier |
| Vercel | Frontend (Next.js) | Free tier |
| GitHub Actions | CI/CD + Cron для парсингу | Free |

---

## 11. Вартість

### MVP (місячні витрати)

| Компонент | Варіант A (VPS) | Варіант B (Hosted) |
|---|---|---|
| Сервер/хостинг | €4.5 (Hetzner) | $0-5 (free tiers) |
| Домен | ~$1 | ~$1 |
| LLM API (fallback) | $0-5 | $0-5 |
| **Разом** | **~$7-12/міс** | **~$1-11/міс** |

---

## 12. Фази розвитку — технічний план

### Фаза 1: MVP (тижні 1-6)

**Тиждень 1: Підготовка**
- [ ] Зібрати список 15-20 магазинів
- [ ] Перевірити наявність sitemap.xml та JSON-LD для кожного
- [ ] Визначити таксономію категорій (15-20 категорій)
- [ ] Ініціалізувати проєкт: Node.js, PostgreSQL, базова структура

**Тижні 2-3: Scraping Pipeline**
- [ ] Store config формат
- [ ] URL Discovery: sitemap parser + category crawler
- [ ] Product Parser: JSON-LD extractor
- [ ] Category Mapper: ручний маппінг + fuzzy match
- [ ] Data Normalizer: ціни, бренди, наявність
- [ ] Scrape logs та базовий моніторинг
- [ ] Спарсити 5-10 магазинів, наповнити БД

**Тижні 4-5: Backend + Frontend**
- [ ] REST API: пошук, фільтри, категорії, магазини
- [ ] Frontend: каталог, пошук, сторінка товару, порівняння цін
- [ ] SEO: SSR, meta tags, sitemap.xml
- [ ] Мобільна адаптивність

**Тиждень 6: Запуск**
- [ ] Деплой на VPS або hosted платформу
- [ ] Налаштувати cron для парсингу
- [ ] Дати батьку і друзям для тестування
- [ ] Зібрати фідбек
- [ ] Виправити критичні баги

### Фаза 2: Зростання (місяці 2-4)

- [ ] Додати решту магазинів (до 20-30)
- [ ] LLM fallback для магазинів без JSON-LD
- [ ] Product matching (fingerprint + fuzzy + адмін-панель)
- [ ] Історія цін (графіки)
- [ ] Telegram-бот для алертів
- [ ] SEO оптимізація, публікація в рибальських спільнотах
- [ ] Сторінка "Додати свій магазин" для продавців

### Фаза 3: Монетизація (місяці 4-8)

- [ ] Реєстрація для дрібних магазинів (Telegram-бот або форма)
- [ ] Адмін-панель для магазинів: статистика переглядів і переходів
- [ ] Платні переходи / пріоритетне розміщення
- [ ] Email-розсилка: зниження ціни на товар з вішлісту
- [ ] Розширений пошук (Meilisearch/Elasticsearch)

### Фаза 4: Маркетплейс (місяці 8+)

- [ ] Єдиний кошик
- [ ] Інтеграція з платіжними системами (LiqPay, mono)
- [ ] Інтеграція з Новою Поштою (API для створення ТТН)
- [ ] Відгуки від покупців
- [ ] Рекомендаційна система
- [ ] Мобільний додаток (React Native або PWA)
