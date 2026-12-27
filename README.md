# E2Smart iptv — تطبيق أندرويد

نسخة أندرويد من إضافة **E2Smart iptv by Mouad** (Enigma2): نفس الميزات ونفس بروتوكول التفعيل (تجربة 7 أيام ثم تفعيل مدى الحياة بتوقيع RSA).
يعمل على **أجهزة Android TV / الريموت** وعلى **الهواتف واللوحات**.

## كيف يُبنى
1. ارفع هذا المجلد كما هو إلى المستودع (الفرع `main`).
2. افتح تبويب **Actions** ← **Build Android APK** ← سيعمل تلقائياً عند كل دفع (أو اضغط *Run workflow*).
3. بعد النجاح نزّل الملف من **Artifacts → E2SmartIPTV-apk** (`app-debug.apk`) وثبّته على الجهاز (فعّل «مصادر غير معروفة»).

> التوقيع: الـ debug APK قابل للتثبيت مباشرة. لنسخة موقّعة بمفتاحك أضف في Settings → Secrets:
> `E2S_KEYSTORE_BASE64` (ملف jks بصيغة base64) و `E2S_KEYSTORE_PASSWORD` و `E2S_KEY_ALIAS` و `E2S_KEY_PASSWORD`، فيُنتج الـ workflow أيضاً `app-release.apk`.

## ضبط منصة التفعيل (مهم)
عدّل الملف `app/src/main/assets/www/license_config.json`:
```json
{
  "SERVER_URL": "https://your-server.example",
  "API_STYLE": "php",
  "PUBLIC_KEY_N": "<المعامل N للمفتاح العام بالنظام العشري>",
  "PUBLIC_KEY_E": "65537"
}
```
- `API_STYLE`: `php` ⇒ `<SERVER_URL>/api/index.php?action=hello|activate` ، و`v1` ⇒ `<SERVER_URL>/api/v1/<action>`.
- القيم هي نفسها المستعملة في إضافة Enigma2 (ملف `license_config.py`).
- إذا تُرك `SERVER_URL` فارغاً يعمل التطبيق بلا ترخيص (نسخة مطوّر).
- بصمة الجهاز في أندرويد تُحسب من `ANDROID_ID` والموديل والشركة المصنعة، والـ MAC المرسل مشتق منها (أندرويد يمنع قراءة الـ MAC الحقيقي). تأكد أن الخادم لا يشترط MAC حقيقياً.

## الهيكل
- `app/src/main/java/...` طبقة أصلية صغيرة: مشغّل Media3/ExoPlayer، الشبكة، التسجيل، تحويل XMLTV، التخزين.
- `app/src/main/assets/www/` الواجهة كاملة (HTML/JS) داخل WebView: M3U/Xtream، الدليل، الـ Catch-up، الأفلام والمسلسلات، المفضلة (قوائم مسماة)، إظهار/إخفاء التصنيفات، 8 ثيمات، 4 أنماط infobar، الترجمة، التفعيل.
- `locale/ar.json` ترجمة عربية.

## أزرار الريموت
OK تشغيل/إظهار الشريط · UP/DOWN أو CH± تغيير القناة · الأرقام قفز لقناة · LEFT/RIGHT تقديم/تأخير ·
أحمر: تسجيل/مفضلة · أخضر: الصوت/التصنيفات · أصفر: الترجمة/بحث · أزرق/MENU: الخيارات · INFO · GUIDE.

## ملاحظات
- لا توجد ميزة «Bouquets» (خاصة بـ Enigma2).
- فك ترميز AC3/EAC3 يعتمد على عتاد الجهاز.
- حقول CPU/RAM في infobar الأنيق استُبدلت بالسرعة والوقت (أندرويد يمنع قراءتها).
