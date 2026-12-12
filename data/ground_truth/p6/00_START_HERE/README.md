# بعد — النسخة النهائية من بيانات P6

الفولدر ده هو النسخة المنظّمة والمصحّحة من شغل P6، جاهزة للشغل عليها.
الأصل زي ما هو، من غير أي تعديل، في فولدر `قبل/` اللي جنبه في نفس المكان.

## شكل الفولدر

```
بعد/
  00_START_HERE/     ابدأ من هنا: الملف ده + CHANGES.md + تقرير PDF
  01_knowledge_base/ مستندات قاعدة المعرفة + الـ manifest
  02_invoices/       جدول الفواتير + ground truth للـ 100 فاتورة
  03_resumes/        ground truth للسير الذاتية (2,050 سجل)
  04_emails/         الإيميلات بعد التنظيف + خريطة التصنيفات
  05_scripts/        السكربتات بعد الإصلاح
```

## إيه اللي في كل فولدر

| الفولدر | الملفات | الحالة |
|---|---|---|
| `01_knowledge_base/data/knowledge_bases/` | 10 مستندات: `hr/` 4، `finance/` 4، `company/` 2 | جاهزة للفهرسة |
| `01_knowledge_base/data/metadata/` | `knowledge_base_manifest.json` | الباك إند بيقرأ منه |
| `02_invoices/` | `invoices.csv` (10,000 صف) | فيه `total` و`due_date` |
| `02_invoices/` | `ground_truth_batch1_pdf50.json` (50) | مقروء من نص الـ PDF نفسه |
| `02_invoices/` | `ground_truth_batch2_img50.json` (50) | مقروء من الصور بالـ OCR ومتراجع بالعين |
| `03_resumes/` | `cv_ground_truth_aligned.json` (2,050 سجل) | مفلطح على مفاتيح المشروع |
| `04_emails/` | `emails_normalised.csv` (4,993 صف) | مطابق لعقد الـ ingest |
| `04_emails/` | `label_mapping.md` | يشرح إن الداتا ham/spam مش تصنيف أعمال |
| `05_scripts/` | `clean_emails.py`، `tests_data_p4.py` | اتشغّلوا فعليًا وبيشتغلوا |

## فين ملفات المصدر الأصلية

الصور والـ PDF الأصلية زي ما هي في `قبل/`:

- `قبل/invoices_pdfs_and_labels/invoice_pdfs/` — 50 فاتورة PDF (batch 1)
- `قبل/invoices_batch2_50/invoice_images/` — 50 صورة فاتورة (batch 2)
- `قبل/AGENTICA_FINAL_2050 (1) (3)/` — 100 سيرة ذاتية PDF
- `قبل/knowledge_docs_T6/` — نسخة P6 الأصلية من مستندات قاعدة المعرفة

مش منقولين هنا عن قصد: الملفات دي ما اتغيرتش، فمفيش نسختين من نفس الملف.

## طريقة الاستخدام

1. مستندات قاعدة المعرفة: انسخ `01_knowledge_base/data/` زي ما هو جوه الباك إند. الباك إند بيقرأ `data/metadata/knowledge_base_manifest.json` ويلاقي 10 مستندات (hr 4، finance 4، company 2).
2. الفواتير: `invoices.csv` للجدول، و`ground_truth_batch*.json` للتقييم. كل سجل فيه `document_id` = اسم الملف في `قبل/`.
3. السير الذاتية: `cv_ground_truth_aligned.json`، كل سجل فيه `document_id` = اسم ملف الـ PDF.
4. الإيميلات: `emails_normalised.csv` فيه `subject` و`sender` و`body` منفصلين زي ما الـ API بيطلب.
5. السكربتات: `python clean_emails.py --input raw.csv` و`python tests_data_p4.py --invoices-pdfs ... --invoices-images ... --cvs ... --output ...`.

## حاجات لازم تعرفها قبل ما تقيس

- الفواتير الـ 50 اللي في `batch1` مفيهاش عملة ولا ضريبة ولا تاريخ استحقاق مطبوع، فالحقول دي `null` عن قصد مش ناقصة.
- فواتير `batch2` كلها بنسبة ضريبة 10% وعملة `$`، والتواريخ بنسخة (MM/DD/YYYY) حوّلناها لـ ISO.
- الإيميلات داتا ham/spam، فمينفعش تقيس بيها تصنيف الأعمال التسعة. التفاصيل في `04_emails/label_mapping.md`.
