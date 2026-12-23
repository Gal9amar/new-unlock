# CLAUDE.md – אפיון פרויקט UNLOCK מנעולנות

## מה הפרויקט

אתר שירותי מנעולנות מקצועי עבור **גבי המנעולן – UNLOCK**.
שירות 24/7 באזור המרכז והדרום.
טלפון: 053-388-8381 | מייל: unlock.yavne@gmail.com
דומיין: https://www.hamanulan.com

---

## מבנה קבצים

```
new-unlock/
├── index.html              ← דף הבית
├── product.html            ← דף מוצר בודד
├── netlify.toml            ← הגדרות Netlify
├── CNAME                   ← hamanulan.com
├── robots.txt, sitemap.xml ← SEO
├── db/
│   └── schema.sql          ← סכמת Turso (products, surveys, invoices, auth_codes)
├── pages/
│   ├── admin.html          ← פאנל ניהול מוצרים
│   ├── sendinfo.html       ← טופס שליחת פרטי לקוח לחשבונית
│   ├── survey.html         ← סקר שביעות רצון לקוחות
│   ├── thankyou.html       ← דף תודה (לאחר מילוי sendinfo)
│   ├── accessibility.html  ← הצהרת נגישות
│   ├── privacy-policy.html ← מדיניות פרטיות
│   └── terms-of-service.html ← תנאי שימוש
├── styles/
│   ├── main.css            ← מערכת עיצוב מרכזית
│   └── ...
├── scripts/
│   ├── main.js             ← לוגיקת דף הבית ומוצרים
│   ├── product.js          ← לוגיקת דף מוצר בודד
│   └── accessibility.js    ← ווידג'ט UserWay
├── netlify/
│   └── functions/
│       └── *.js            ← Netlify Functions (products, admin-*, save-*, verify-code, update-reviews ועוד) + _lib/
├── data/
│   └── reviews.json        ← ביקורות ממדרג (נוצר אוטומטית)
└── images/                 ← תמונות, לוגו, אייקונים
```

---

## פריסה (Deploy)

- **Netlify** – פריסה ישירה מ-GitHub repo: `Gal9amar/new-unlock`
- Push ל-main → Netlify מתעדכן אוטומטית
- **אין build command** – הקבצים נפרסים as-is
- CNAME: `hamanulan.com` → Netlify

### Netlify Functions
- נפרסות אוטומטית עם ה-push, תיקייה: `netlify/functions/`
- Node.js 22

---

## צבעי הברנד

```css
--color-primary: #0a1628      /* כחול כהה – רקע ראשי */
--color-primary-700: #1a365d  /* כחול בינוני */
--color-gold: #d4a853         /* זהב – אקסנט ראשי */
--color-gold-light: #e8c87a   /* זהב בהיר */
--gradient-hero: linear-gradient(135deg, #0a1628 0%, #0f2247 40%, #1a365d 100%)
```

גופן: **Heebo** (Google Fonts) – עברית/RTL

---

## Backend (Netlify Functions + Turso)

- **מסד נתונים:** Turso (libSQL), סכמה ב-`db/schema.sql`. משתני סביבה: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`. בלי משתנים נעשה שימוש בקובץ מקומי ב-`.data/local.db`.
- **Auth לאדמין:** קוד חד-פעמי במייל (`request-code` / `verify-code`), רק `gal9amar@gmail.com`.

| Function | גישה | תיאור |
|----------|------|-------|
| `products` | ציבורי | GET כל המוצרים לפי סדר |
| `admin-products` | מוגן | GET/POST/PUT/DELETE מוצרים |
| `save-survey` | ציבורי | POST שמירת סקר שביעות רצון |
| `save-invoice` | ציבורי | POST שמירת בקשת חשבונית |
| `admin-surveys` | מוגן | GET/DELETE סקרים |
| `admin-invoices` | מוגן | GET/PATCH/DELETE חשבוניות |
| `admin-stats` | מוגן | GET סטטיסטיקות dashboard |
| `trigger-build` | מוגן | POST הפעלת GitHub Action לבניית SSG |

### מבנה מוצר (טבלת `products`)

```json
{
  "title": "שם המוצר",
  "desc": "תיאור",
  "image": "images/file.webp",
  "price": 770,
  "discount_price": 550,
  "price_from": false,
  "brand": "מולטילוק",
  "category": "צילינדרים",
  "status": "",
  "tags": ["תג1", "תג2"],
  "phone": "0533888381",
  "whatsapp": "972533888381",
  "note": "כולל שירות והתקנה",
  "including_vat": "n",
  "order": 0
}
```

---

## מערכת ביקורות ממדרג

ביקורות נמשכות מ-`midrag.co.il` ונשמרות ב-`data/reviews.json`.

### URL מקור
```
https://www.midrag.co.il/SpCard/Sp/138646?areaId=7&serviceId=1993&sortByCategory=343&isGeneric=false
```

### קבצים

| קובץ | תיאור |
|------|-------|
| `netlify/functions/update-reviews.js` | Netlify Function – POST, מופעל מכפתור "עדכן ביקורות" באדמין, מעדכן GitHub ישירות. זה המקום היחיד שמעדכן ביקורות (הוסר משכפול קודם ב-`ssg.yml`). |

### מבנה data/reviews.json
```json
{
  "updatedAt": "ISO timestamp",
  "overallRating": 9.94,
  "totalReviews": 66,
  "sourceUrl": "...",
  "featured": [
    { "name": "שם", "rating": null, "date": "DD/MM/YYYY", "text": "טקסט הביקורת" }
  ]
}
```

### לוגיקה
- ה-parser מחלץ כל ביקורת כ-block מתוך `div.feedback-container` – שם מ-`customer-name`, תאריך מ-`משוב: DD/MM/YYYY`, טקסט מ-`verbalreview`
- דירוג כללי נמשך מ-`og:description` בפורמט `דירוג כללי 9.92`
- מספר ביקורות נמשך מ-`לקוחות מאומתים`
- אם התוצאה < 4 ביקורות → fallback לרשימה hardcoded
- `featured` = 6 ביקורות ממוינות לפי תאריך (חדש ראשון)
- `HIDDEN_NAMES` – רשימת שמות לסינון (כרגע: `נועה זכריה`)
- `GITHUB_PAT` נדרש כ-env variable ב-Netlify לכתיבה ל-GitHub API

### בעמוד Admin
- כפתור "עדכן ביקורות" קורא ל-`update-reviews` Netlify Function
- בלוקאל (127.0.0.1) הכפתור מפנה ל-`https://hamanulan.com/.netlify/functions/update-reviews`

---

## שליחת חשבונית ללקוח בוואטסאפ + תשובה עם מספר

- `whatsapp-invoice-copy` (נקרא מ-Apps Script ב-Gmail) מחפש טלפון לפי שם. אם נמצא – שולח ללקוח. אם לא – שולח לבעלים הודעה "לא נמצא טלפון תואם", ושומר את המסמך בטבלת `pending_doc_sends`.
- **להשיב (Reply) להודעה הזו עם מספר טלפון** → `whatsapp-webhook` שולח את המסמך למספר ומאשר לבעלים. מספר ללא ציטוט משמש רק אם יש בדיוק מסמך ממתין אחד. תוקף 72 שעות.
- הגדרה חד-פעמית: משתנה סביבה `WHATSAPP_WEBHOOK_SECRET` ב-Netlify, ובקונסולת Green API: `webhookUrl` = `https://hamanulan.com/.netlify/functions/whatsapp-webhook?secret=<הסוד>` עם `incomingWebhook` ו-`outgoingWebhook` = yes.

### תוספות ניהול (כולן עם מתג/הגדרות בפאנל Admin → הגדרות)
- **בדיקת מספר** (`whatsapp_number_check`): לפני שליחה בודקים ב-Green API שהמספר בוואטסאפ; כישלון שליחה מדווח למנהל.
- **סקר ללקוח** (`whatsapp_survey`, `survey_delay_hours`): `send-survey-requests` (שעתי) שולח קישור לסקר X שעות אחרי החשבונית, 9:00–20:00, פעם ל-60 יום למספר.
- **דוח שבועי** (`weekly_report`, יום/שעה): `weekly-report` (שעתי, בודק שעון ישראל). בקשות חשבונית, הכנסה מחשבוניות שהופקו, דירוג ממוצע.
- **התראת סקר נמוך** (`low_survey_alert`, `low_survey_max_stars`): נשלחת מ-`save-survey`.
- **תזכורת חשבונית פתוחה** (`invoice_reminder`, שעה, `invoice_reminder_stale_hours`): `open-invoice-reminders`, פעם ביום, רק כשיש פתוחות.
- **היסטוריית לקוח** (`customer_history`): מסמכים שנשלחו נשמרים ב-`doc_sends`; כפתור "היסטוריית לקוח" בעמוד החשבוניות (`admin-customer-history`).
- **סימון אוטומטי "הופקה"** (`auto_mark_issued`): מייל העתק מ-EZcount מסמן את בקשת החשבונית הפתוחה האחרונה של אותו שם כהופקה (לא להצעות/הזמנות), כדי שהתזכורות והדוח יהיו מדויקים. תזכורת מתייחסת רק ל-`invoice_reminder_max_days` ימים אחורה (ברירת מחדל 30).
- **תיוק בדרייב** (`drive_archive`): `whatsapp-invoice-copy` שולח כל מסמך גם ל-Apps Script web app (רץ כבעל הדרייב) שמתייק ב-"עסק UNLOCK/חשבוניות/שנה/חודש". משתני סביבה: `DRIVE_ARCHIVE_URL`, `DRIVE_ARCHIVE_SECRET`. כשל מדווח למנהל.
- **שיחת וואטסאפ** (`customer_chat_view`): בחלון ההיסטוריה מוצגות 40 ההודעות האחרונות עם הלקוח, נמשכות חי מ-Green API (`getChatHistory`), לא נשמרות.
- "מנהלים" = מספר המנהל + מספרי ההעתק (`notifyManagersWhatsapp`). כפתורי בדיקה לדוח ולתזכורת באדמין.

---

## עמוד sendinfo (pages/sendinfo.html)

טופס שליחת פרטי לקוח לצורך הפקת חשבונית.

### שדות הטופס
| שדה | חובה | הערות |
|-----|------|--------|
| שם מלא | ✅ | |
| טלפון | ✅ | |
| כתובת מייל | ✅ | |
| ח.פ / ת.ז | ❌ | |
| כתובת קבלת השירות | ✅ | |
| תיאור השירות | ✅ | |
| סכום | ✅ | מספרים + נקודה בלבד |
| מע"מ | ✅ | כולל / לפני |
| שיטת תשלום | ✅ | ביט / המחאה / העברה בנקאית / מזומן |
| שם מידרג | ❌ | אופציונלי |

### שליחה
- Web3Forms API: `https://api.web3forms.com/submit`
- Access Key: `8f6811e4-edba-4ca8-8776-e39c6eaf1b72`
- שם הלקוח מועבר ב-URL לדף תודה: `/pages/thankyou.html?name=...`

### אחרי שליחה
- Redirect אוטומטי → `pages/thankyou.html?name=שם_לקוח`

---

## עמוד thankyou (pages/thankyou.html)

דף תודה אחרי שליחת sendinfo.
- מציג שם פרטי של הלקוח מה-URL param `?name=`
- עיצוב: רקע gradient כחול כהה, כרטיס glass, כפתור זהב
- CSS עצמאי (לא תלוי ב-main.css)
- `position: fixed` על main לריכוז מדויק ללא גלילה

---

## עמוד survey (pages/survey.html)

סקר שביעות רצון לקוחות לאחר מתן שירות.

### שאלות
1. דירוג כללי (כוכבים 1–5, תיבות עם מספר)
2. איכות העבודה הטכנית (4 אפשרויות)
3. זמן הגעה ומהירות (3 אפשרויות)
4. מחיר ושקיפות (3 אפשרויות)
5. שירות ויחס אישי (4 אפשרויות)
6. המלצה (3 אפשרויות)
7. הערות חופשיות (אופציונלי)

### שליחה
- Web3Forms – אותו access key
- נשלח למייל `unlock.yavne@gmail.com`

---

## פאנל Admin (pages/admin.html)

- **כניסה:** קוד במייל – רק `gal9amar@gmail.com`
- **נתונים:** Turso דרך Netlify Function `admin-products`
- **פעולות:** הוספה / עריכה / מחיקה של מוצרים

---

## Flow דפים

```
index.html
  ├── לחיצה על מוצר → product.html?name=שם_מוצר
  ├── כפתור "שלח פרטים" → pages/sendinfo.html → pages/thankyou.html
  └── סקר שביעות רצון → pages/survey.html
```

---

## מוצרים

### קטגוריות
`צילינדרים` | `מנעולים חכמים` | `מנעולים עליונים` | `מנעולים מכאניים` | `דלתות` | `מנעול ויטרינה` | `שונות`

### מותגים
`מולטילוק` | `רב בריח` | `EVVA` | `Elock` | `וועד בניין` | `שונות`

---

## תלויות חיצוניות

```html
<!-- גופן עברית -->
<link href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;600;700;800&display=swap"/>

<!-- נגישות UserWay -->
<script src="https://cdn.userway.org/widget.js" data-account="..."></script>

<!-- Web3Forms (sendinfo + survey) -->
POST https://api.web3forms.com/submit
```

- **אין npm/build** בצד לקוח – vanilla JS
- **WhatsApp:** `https://wa.me/972533888381?text=...`

---

## כללים חשובים

1. **Turso = מקור האמת** למוצרים – שינוי דרך Admin בלבד
2. עיצוב: כחול כהה `#0a1628` + זהב `#d4a853` בכל הדפים
3. כל שינוי = push ל-GitHub → Netlify מתעדכן אוטומטית
4. Netlify Functions נפרסות אוטומטית עם ה-push
5. תמיד לבדוק RTL + מובייל אחרי שינויי CSS
6. PAT לגיטהאב – לשלוח בכל session ולמחוק אחרי שימוש
