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

---

# 🎨 猜猜畫畫（`/draw`）

同一個專案入面嘅另一個遊戲，同賭場各玩各，唔會互相影響。上線之後網址係 `https://你個網址/draw`（例如 `https://bee839.vercel.app/draw`）。

## 三種玩法
- **開房同朋友玩**：最多 10 人。撳「開房同朋友玩」→「WhatsApp 叫人」（或者俾朋友掃 QR code），朋友撳條連結、打個名就入到房。輪流畫，其他人打字估，越快估中越多分。
- **一部機玩**：傳住部電話輪流畫，其他人大大聲估。開咗個版之後，冇網都玩到。
- **自己玩**：電腦播真人塗鴉俾你估，或者你畫、電腦估。

玩完想轉口味，房主喺大堂或者完場嗰版撳「成班轉玩 9up」，房入面所有人會一齊過去，唔使重新入房。

## 檔案
| 檔案 | 用嚟做乜 |
| --- | --- |
| `draw.html` | 成個遊戲（畫面、畫布、連線、題庫） |
| `api/draw.js` | 後備連線，**一定要有**（有人個網上唔到實時連線嗰陣就靠佢；9up 都係用佢） |
| `draw-data.js` | 「自己玩」用嘅塗鴉同識圖模型，揀咗嗰個玩法先會下載 |
| `draw-icon.png`、`draw.webmanifest` | 加落手機主畫面用嘅圖示 |
| `draw-card.png` | WhatsApp 傳連結嗰陣嘅預覽圖 |

## 連線
唔使任何設定（上面講嘅 Upstash Redis 淨係賭場用，猜猜畫畫唔使加）。幾條路一齊行，有一條通就玩到：
1. 每部機同時駁住兩部公共 MQTT 伺服器，另外有一部做後備（`draw.html` 入面嘅 `BROKERS`）。切完 App、熄完芒、轉完 WiFi 返嚟，會即刻開條新線，唔會等舊嗰條。
2. 有人個網封咗 MQTT，或者條線未駁返，就自動加行 `api/draw.js`，駁返之後自動停。Vercel 同時開幾部伺服器都唔影響。

有人話入唔到房或者成日斷線，叫佢撳大堂嗰行「連線正常」（入唔到房嗰版就係「睇下邊條線通」），影張相俾你睇，就知邊條線唔通。訊息會經公共伺服器傳，唔好喺遊戲入面打密碼之類嘅私人嘢。

## 想加題目
- 玩嗰陣加：房主喺房間設定嘅「自己出題」直接打，用逗號隔開。
- 永久加：打開 `draw.html` 搵「題庫」，每類有三行（易／中／難），用空格隔開；`=` 後面係都算啱嘅叫法，例如 `菠蘿=鳳梨`。

## 鳴謝
頭像、塗鴉同識圖訓練資料：Google [Quick, Draw! Dataset](https://github.com/googlecreativelab/quickdraw-dataset)（CC BY 4.0）。字體：Chiron GoRound TC、LXGW WenKai TC（SIL OFL）。

---

# 🍵 9up 茶餐廳（`/9up`）

鬥吹水嘅派對遊戲，網址係 `https://你個網址/9up`（例如 `https://bee839.vercel.app/9up`）。猜猜畫畫主頁都有掣入到去。

每鋪一個人做**諗樣**。餐牌出一個冇乜人識嘅字，其他人各自偷睇自己張柯打紙：淨係得一個**老實人**有真正解釋，其他全部係 **9upper**，要即場作一個。輪流講完俾諗樣質問，最後諗樣揀邊個係老實人。

| 結果 | 分數（★ = 個字有幾難，1 至 3） |
| --- | --- |
| 揀中老實人 | 諗樣同老實人各加 ★ |
| 揀錯 | 俾人揀中嗰個 9upper 加 ★ |
| 叫人收皮（一鋪一次），收中 9upper | 諗樣 +1，佢 −1 |
| 叫人收皮，收錯老實人 | 諗樣 −3 |
| 夠鐘都未揀 | 諗樣 −1 |

## 玩法
- **開房同朋友玩**：3 至 10 人。「用把口講」啱面對面或者開住群組通話；「打字」啱各有各喺屋企，每人寫低個解釋，一齊開出嚟，再打字質問。
- **一部機玩**：傳住部電話逐個睇柯打紙，跟住擺返枱中間講。
- **自己玩**：十題，三杯飲品淨係得一杯講真話。

## 檔案
| 檔案 | 用嚟做乜 |
| --- | --- |
| `9up.html` | 成個遊戲（畫面、連線、題庫） |
| `api/draw.js` | 後備連線，同猜猜畫畫共用（9up 嘅房號前面加咗個 `n`，兩邊唔會撈亂） |
| `9up-icon.png`、`9up.webmanifest` | 加落手機主畫面用嘅圖示 |
| `9up-card.png` | WhatsApp 傳連結嗰陣嘅預覽圖 |

連線做法同猜猜畫畫一樣，唔使任何設定。`9up.html` 入面「連線」嗰段（`BROKERS`、`class Line`、`class Net`）係由 `draw.html` 抄過嚟嘅，改一邊記得改埋另一邊。

## 想加題目
- 玩嗰陣加：房主喺房間設定嘅「自己出題」打，一行一個，用「＝」隔開，例如 `老竇飯＝老竇將雪櫃剩低嘅嘢炒埋一碟`。輪到房主自己做諗樣就唔會出呢啲。
- 永久加：打開 `9up.html` 搵「題庫」，一行一個字：`詞|讀音|星|真解釋|假解釋|假解釋`。兩個假解釋淨係「自己玩」用。

中藥同怪病啲解釋淨係攞嚟玩，唔好當醫學意見。

## 鳴謝
玩法參考香港桌遊《9UPPER》；題庫、畫面同程式都係自己整嘅，同原版冇關係。頭像：Google [Quick, Draw! Dataset](https://github.com/googlecreativelab/quickdraw-dataset)（CC BY 4.0）。字體：WDXL Lubrifont TC、Chiron GoRound TC、LXGW WenKai TC（SIL OFL）。
