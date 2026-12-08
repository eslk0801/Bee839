# 💎 Bee839 · 澳門至尊私局連線賭場（Vercel 部署包）

## 30 秒免費上線到 Vercel（獲得永久 https:// 網址）

### 方法一：經 GitHub 免費一鍵部署（最推薦，免裝任何軟件）
1. 解壓縮 `bee839-vercel.zip`。
2. 登入 [GitHub](https://github.com/new) 建立一個新 Repository（例如 `bee839`），將解壓後**全部檔案連 `api` 資料夾**拖入上傳並 Commit：
   - `index.html`、`vercel.json`、`package.json`、`README.md`
   - `api/room.js` ← **一定要有**（連線房間靠佢同步；漏咗就開唔到連線房）
3. 登入 [Vercel](https://vercel.com/new)，選擇剛才建立嘅 `bee839` Repository，框架揀 **Other**，按 **Deploy**！
4. 約 20 秒後就會得到專屬永久網址（例如 `https://bee839.vercel.app`）！

### 方法二：用電腦 Terminal 一句指令直接上線
```bash
cd bee839-vercel
npx vercel --prod
```

## （建議）等多人連線更穩：加 Upstash Redis
`api/room.js` 預設將訊息放喺伺服器記憶體，Vercel 開幾個實例或者冷啟動時，朋友之間可能唔同步。
免費解決：
1. Vercel 專案 → **Storage** → 加 **Upstash Redis**（免費額度夠玩）→ 連接到呢個專案。
2. 確認專案 Environment Variables 有 `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`（或 `KV_REST_API_URL` + `KV_REST_API_TOKEN`，兩種都支援）。
3. 重新 Deploy 一次。冇設定都照玩，只係會用返記憶體；Redis 一旦出事亦會自動退回記憶體。

## 上線後點玩？
- 打開你嘅 Vercel 網址，撳「🌐 連線」開房。
- 撳「📋 複製房號傳給朋友」會自動複製 **專屬直入連結**（例如 `https://bee839.vercel.app/?room=VIP888`），貼入 WhatsApp 群組，朋友一撳連結就會自動加入房間！
