# 玄機 MCP 使用說明

## 遠端連線（免安裝） · Remote setup

在支援 Streamable HTTP 的 AI 助手新增遠端 MCP，把下方網址貼到伺服器欄位。試問「請用玄機查目前官網報價」。

Add the URL below as a remote Streamable HTTP MCP server. Ask “Check the current Xuanji website price.” It supports API status and website offers. Use local setup below for a card balance.

```text
https://easylifehub.net/wp-json/xuanji/v1/mcp
```

遠端查詢無須卡號。若短時間內收到 HTTP 429，依 `Retry-After` 秒數稍後重試。 / No card is needed. On HTTP 429, wait for the `Retry-After` interval.

## 本機安裝

這個本機工具讓 AI 助手查詢玄機 API 狀態、官網公開價格和點數卡餘額。三項查詢都免費。

想提問可到官網看預覽或領號排隊。官網已完成首筆私人報告付費驗收，一般訪客的結帳狀態與金額以即時方案為準。 [玄機命盤](https://easylifehub.net/xuanji_fortune/)

1. 安裝 Node.js 22 以上版本。
2. 開啟終端機，切換到這個套件所在的資料夾，執行 `npm ci --omit=dev`。
3. 打開 AI 助手的本機 MCP 設定，新增下列設定。把 `/path/to/` 換成你電腦上存放 `server.mjs` 的位置。Windows 的設定檔可以用 `/`，例如 `C:/tools/xuanji-mcp/server.mjs`。

```json
{
  "mcpServers": {
    "xuanji": {
      "command": "node",
      "args": ["/path/to/xuanji-mcp/server.mjs"]
    }
  }
}
```

4. 重新開啟 AI 助手。輸入「請用玄機工具查詢 API 現在能做什麼」。如果助手能看到工具清單，可以使用 `get_xuanji_api_status`。

| 工具 | 可以怎麼問 | 回傳 |
| --- | --- | --- |
| `get_xuanji_api_status` | 現在可以用 API 算命嗎？ | API 版本與完整解讀開關 |
| `get_xuanji_service_catalog` | 官網目前可以付費嗎？ | 官網價格與幣別。固定價格的 `expires` 為空，沒有公開報價時整個方案回傳 `null` |
| `get_xuanji_point_balance` | 我的玄機點數還剩多少？ | 本機設定卡片的可用點數 |
| `get_xuanji_reading_quote` | 這個問題算一次要幾點？ | 免費報價及本次重試用的金鑰 |
| `submit_xuanji_reading` | 顯示費用並讓我確認解讀 | 必須透過支援互動確認的 MCP 主程式取得同意，解讀成功才扣點 |
| `get_xuanji_reading` | 查我這筆私人解讀 | 本機原卡的進度或報告，不扣點 |

要查餘額，請用 AI 助手的本機環境變數或憑證設定，將 `XUANJI_POINT_CARD` 傳給 MCP。不要把卡號貼到對話或提交到 Git。`card_not_configured` 代表 MCP 沒有讀到本機設定。`invalid_card` 或 `disabled_card` 時請確認卡號與卡片狀態。

這是本機 stdio 套件。第三方解讀的開放狀態以正式站 `public_reading_enabled` 為準。先報價，再由使用者透過 MCP 主程式的表單親自確認。0.3.0 已測試 `2025-11-25` 與 `2026-07-28` 的表單確認。主程式未支援表單時，可改用 REST。 [API 和錯誤說明](../docs/paid-readings.md) · [即時狀態](https://easylifehub.net/wp-json/xuanji/v1/service)

開發驗證可執行 `npm ci` 和 `npm test`。測試會啟動真正的 MCP 子程序並模擬上游 HTTP 回應。

## English setup

1. Install Node.js 22 or later. From the repository root, run `cd mcp` and then `npm ci --omit=dev`.
2. In an AI host supporting local stdio servers, such as Claude Desktop, add the configuration above. Set the argument to the absolute path to `mcp/server.mjs` in your checkout.
3. Restart the host and ask it to run `get_xuanji_api_status`. The tool returns the API version and public reading availability.

Use `get_xuanji_service_catalog` to check the public website offer, and `get_xuanji_point_balance` to read points without spending them. Use `get_xuanji_reading_quote`, `submit_xuanji_reading` and `get_xuanji_reading` only after live status enables paid readings. Version 0.3.0 tested form approval on the `2025-11-25` and `2026-07-28` revisions. If your host lacks confirmation, use REST. Keep `XUANJI_POINT_CARD` in local secret configuration. [Examples and errors](../docs/paid-readings.md)
