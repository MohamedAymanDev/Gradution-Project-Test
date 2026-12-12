# الإيميلات

`emails_normalised.csv` — 4,993 صف بأعمدة الـ API:

```
message_id, subject, sender, body, label, category, department, priority, split
```

- `subject` اتطلّع من أول سطر `Subject:` في النص الأصلي، و`body` بقى النص من بعده.
- `label` زي ما هو (`ham` / `spam`)، و`category` هو التحويل لفئات المشروع.
- `split` زي ما P6 عمله: train 3,495 / val 749 / test 749.

## تحذير لازم يوصلك

الداتاسِت دي **سبام/هام**، مش تصنيف بريد أعمال. وكيل البريد في المشروع بيصنّف 9 فئات
وبيوجّه 3 أقسام، والبوابة بتطلب "دقة ≥ 90%" على التصنيف ده — والرقم ده **مش قابل
للقياس** بالداتا الحالية.

التوصية: نضيف داتاسِت تذاكر دعم (مثلاً `Tobi-Bueck/customer-support-tickets` على
Hugging Face) ونشتق منها الفئات، ونسيب السبام/هام كاختبار فرعي.

`label_mapping.md` فيه الخريطة الكاملة.
