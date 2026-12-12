# السير الذاتية

`cv_ground_truth_aligned.json` — 2,050 سيرة بمفاتيح مسطّحة زي ما وكيل HR بيرجّع:

```json
{"file_name": "dense_0001.pdf", "name": "...", "email": "...", "phone": "...",
 "location": "...", "linkedin": "...", "current_title": "...", "skills": ["..."],
 "experience_years": 2.0, "education": [{"degree": "...", "institution": "...", "year": "2026"}],
 "certifications": ["..."], "summary": "..."}
```

`experience_years` محسوبة من فترات الخبرة المكتوبة في السيرة (سنة النهاية − سنة البداية)،
فلو السيرة مكتوب فيها مدة مش تواريخ، بتفضل `null` بدل التخمين.

الأصل `master_ground_truth.json` في `قبل`.
