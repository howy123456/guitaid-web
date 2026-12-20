# GuitAId AI 老師（選用）

## 教學設計
- 模型負責自然語言提問、情緒支持、樂理說明、依學習摘要建議一個小練習。
- 音域／音準計算、讀譜、轉調、和弦播放、練習歷程仍由既有瀏覽器工具負責；模型不能操作工具、不能寫入或捏造測量結果。
- 首次使用須勾選同意。使用者選擇儲存在 Supabase Auth 的 user_metadata.guitaid_ai_v1。關閉對話框不代表同意，選擇本機助教會記住停用設定。日後可在「••• → AI 老師設定」變更。
- 適用的提問和必要學習摘要會傳給 Gemini。請勿在提問或目標中放入密碼或敏感資料。登入不觸發模型請求，模型不可用時提供本機協助。

## 部署與驗證
GitHub Pages 使用 public/app-config.js 指向 Railway 的 guitaid-ai-teacher。Railway 使用 npm start，設定 GEMINI_API_KEY，選用 GEMINI_MODEL、GUITAID_COACH_DAILY_LIMIT 與 GUITAID_COACH_ALLOWED_ORIGINS。舊的 GUITAID_COACH_CODE 已不參與驗證。

每次 POST /api/coach 使用目前的 Supabase access token。後端向同一專案的 Auth user 端點驗證使用者及最新同意狀態，不轉送登入憑證給 Gemini。即使使用者從其他裝置撤回同意，下一次模型請求也會被拒絕。GET /api/coach/status 僅回報服務設定與登入要求。

每個服務程序共用原本的限制，每分鐘 8 次、同時 2 次，UTC 每日預設 60 次（可配置 1–200）。計數保存在程序記憶體，重新部署或重啟會重置。執行 node --test tests/coach-api.test.cjs 和 node tests/guided-flow.cjs 可在不呼叫真實模型的情況下驗證。
