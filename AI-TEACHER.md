# GuitAId AI 老師（選用）

## 教學設計
- 模型負責自然語言提問、情緒支持、樂理說明、依學習摘要建議一個小練習。
- 音域／音準計算、讀譜、轉調、和弦播放、練習歷程仍由既有瀏覽器工具負責；模型不能操作工具、不能寫入或捏造測量結果。
- 預設 GitHub Pages 使用本機情境助教（非語言模型）。模型連線失敗時回到本機助教。
- 使用者需主動開啟並同意傳送提問及必要摘要。不傳原始錄音、附件、完整對話或完整譜面。避免在提問或自評中放個資和密碼。

## 啟用方式（尚未配置真正模型）
1. 將這個 Node 專案部署到獨立服務（不要覆蓋既有 LINE 服務），啟動命令 `npm start`。
2. 在後端服務的私密環境變數設定 `OPENAI_API_KEY`、`GUITAID_COACH_CODE`（隨機、至少 8 字元），可選 `OPENAI_MODEL`、`GUITAID_COACH_DAILY_LIMIT`（預設 60）、`GUITAID_COACH_ALLOWED_ORIGINS`。不要把金鑰或體驗碼提交 Git。
3. 打開 Node 服務的網頁可見「AI 老師設定」，在其中輸入體驗碼。若要沿用 GitHub Pages 網址，需另將 `public/app-config.js` 設定 `coachEnabled: true`、`coachApiBase: 'https://你的後端網域'`，並更新 HTML 中 app-config 的版本參數。
4. 確認 `GET /api/coach/status` 回覆 `enabled: true`，再以實際模型測試基本樂理與追問、個人學習摘要、斷線備援。請先確認供應商計費與額度；目前後端的每日、每分鐘與並行限制在服務記憶體內，重啟會重設，不能視為帳單上限。
5. 在公開展示前設定服務商的額度與監控；多人正式運作需要正式驗證、分使用者限流、資料保護和持久化方案。體驗碼不等於正式帳號。

## 測試狀態
`node --test tests/coach-api.test.cjs` 驗證 API 請求格式、來源及體驗碼驗證、輸入限制、用量限制、錯誤備援（模擬上游，不產生實際 API 帳單）。
`node tests/guided-flow.cjs` 驗證本機教學、選用設定、模擬模型回覆及連線失敗後的備援。這些不是實際模型品質或真人易用性測試。
