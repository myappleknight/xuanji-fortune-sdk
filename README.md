# 玄機命盤開發者範例 · Xuanji Fortune Client

**一行指令，確認你的程式能不能連上玄機。** 執行 `node status.mjs`，從正式站讀到 API 版本與完整解讀的開放狀態。不用帳號、點數卡或個人資料。

[玄機命盤 · 解出你的困惑](https://easylifehub.net/xuanji_fortune/) · [API 使用說明](https://easylifehub.net/xuanji-api/) · [MCP 安裝說明](mcp/README.md)

## 第一次使用

有瀏覽器就能試。打開 [API 即時回傳](https://easylifehub.net/wp-json/xuanji/v1/service)，看到 `"api_version":"v1"` 就代表連線成功。

有 Node.js 22 以上版本的話，下載這個倉庫，在資料夾裡執行下列指令。這個範例程式不需要先安裝套件。

```sh
node status.mjs
node status.mjs --json
```

要直接用 HTTP 讀取時，執行下列指令。在 Windows PowerShell 可以用 `curl.exe`。

```sh
curl https://easylifehub.net/wp-json/xuanji/v1/service
```

`public_reading_enabled` 為 `false` 時，第三方程式還不能下單解讀。官網可查看預覽或領號排隊，私人付費報告已完成首筆驗收。一般訪客能否結帳及目前金額，以 [官網即時方案](https://easylifehub.net/wp-json/xuanji/v1/paid-reading/status) 為準。`offer: null` 表示沒有公開報價。

## 用 AI 助手查詢

支援遠端 MCP（Streamable HTTP）的助手，可直接貼上 `https://easylifehub.net/wp-json/xuanji/v1/mcp`，再問「請用玄機查目前官網報價」。這個入口提供免費的狀態與報價查詢。

在 `mcp` 資料夾執行 `npm ci --omit=dev`，接著依 [MCP 安裝說明](mcp/README.md) 設定 AI 助手。完成後可試問：「幫我查玄機命盤 API 現在能用什麼？」

## 用 Postman 試 API · Try the API in Postman

下載並匯入 [玄機免費查詢集合](examples/xuanji-free-checks.postman_collection.json)。選「查詢 API 狀態」再按 Send。看到 `api_version: "v1"` 表示成功。兩個請求都不需要授權。 / Import the collection and send “Check API status.” Both requests are free and require no credentials.

## 查點數餘額

將自己的點數卡存入本機環境變數 `XUANJI_POINT_CARD`。下列 Python 3 範例會查詢餘額，查詢不扣點。卡號只透過 HTTPS 傳給玄機，請勿貼到對話或放進網址。

```python
import json
import os
from urllib.request import HTTPRedirectHandler, Request, build_opener

class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None

request = Request(
    'https://easylifehub.net/wp-json/xuanji/v1/points/balance',
    data=json.dumps({'card_token': os.environ['XUANJI_POINT_CARD']}).encode(),
    headers={'Content-Type': 'application/json'},
)
with build_opener(RejectRedirect()).open(request, timeout=5) as response:
    print(json.load(response)['current_points'])
```

[`OpenAPI`](mcp/openapi.json) 列出服務狀態、公開方案和餘額查詢的請求與回應。用來購卡或查詢網頁餘額時，請前往 [API 點數卡](https://easylifehub.net/points/)。正式價格以官網顯示為準。

## English quick start

**Connect to the live Xuanji API in one command.** With Node.js 22 or later, run `node status.mjs` to check the version and public reading availability, or add `--json` for scripts. The status check is free and requires no account or API key. The local MCP server also checks public website pricing and the balance of a card configured on your device. [Live API guide](https://easylifehub.net/xuanji-api/)

The website offers a question preview, free reading queue and fixed-price private checkout. For current website pricing, see `/paid-reading/status`. Use third-party paid reads when `public_reading_enabled` is `true`. The [OpenAPI contract](mcp/openapi.json) and [paid-reading guide](docs/paid-readings.md) cover quotes, approval, retries and authorized report retrieval.

[English MCP setup](mcp/README.md#english-setup)

## Run the tests

Run `npm test` at the repository root. To test the MCP server, run `npm ci` and `npm test` in the `mcp` folder.

## 免費互動教學 · Notebook

[在 Google Colab 開啟 / Open in Colab](https://colab.research.google.com/github/myappleknight/xuanji-fortune-sdk/blob/main/examples/xuanji-quickstart.ipynb)

下載 [玄機命盤入門 Notebook](examples/xuanji-quickstart.ipynb)，上傳到 Colab 後逐格按 ▶。前兩格程式練習五行分類和六爻畫圖，選做的最後一格會查詢免費 API 狀態。範例使用教學資料，沒有付費解讀請求。

The MIT license covers the example client and MCP source included in this repository. [License](LICENSE)
