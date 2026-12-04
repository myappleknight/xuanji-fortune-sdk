# 玄機點數解讀 · Xuanji Point Card readings

## 中文快速開始

先查 `GET /wp-json/xuanji/v1/service`。只有 `public_reading_enabled` 為 `true` 時才可使用第三方付費解讀。官網 NT$89 結帳和點數 API 是兩個獨立入口。API 費用以伺服器回傳的點數報價為準。

1. 在本機安全設定 `XUANJI_POINT_CARD`。單卡用 `Authorization: Bearer <CARD_TOKEN>`。REST 多卡則在 JSON 放 `point_cards` 陣列，依排列順序預留與扣點。
2. 產生新的 `Idempotency-Key`。把固定問題與命盤輸入送到 `/point-readings/quote`。這一步免費，回傳點數、兩分鐘有效的報價與驗證資料。
3. 讓使用者先看金額。確認後用同一組資料、卡片、報價與金鑰呼叫 `/point-readings/submit`，並加上 `confirm_charge: true`。成功才扣點。
4. 回傳 `reserved` 或 `running` 時，依 `Retry-After` 等待，再用 `/point-readings/result` 查 `operation_id`。若連線中斷且還沒拿到 ID，用原本同一請求重送，切勿產生新金鑰。
5. 完成報告包含可用的四柱、日主、五行、原卦、動爻與變卦。只用原卡片可查報告，保存查閱期限為七天。

REST 目前支援 `person` 和 `company` 的國曆資料，時區為 `Asia/Taipei`。不要猜測出生或成立時間。點數卡號請勿貼到對話或放進網址。

## English quick start

Call `GET /wp-json/xuanji/v1/service`. Use paid readings only when `public_reading_enabled` is `true`. Website checkout is separate. The points price comes from the REST quote.

1. Set `XUANJI_POINT_CARD` in your local secret settings. Send one card as `Authorization: Bearer <CARD_TOKEN>`, or use the ordered JSON array `point_cards` for multiple cards.
2. Create an `Idempotency-Key` and send your reading input to `/point-readings/quote`. The quote is free and normally valid for two minutes.
3. Show the price before acceptance. Submit the identical reading and quote with `confirm_charge: true` using `/point-readings/submit`. Keep the original card, order and idempotency key.
4. If the result is `reserved` or `running`, follow `Retry-After` and call `/point-readings/result` with `operation_id`. After a network failure, retry the exact same submission with its original key.
5. A completed report includes available Four Pillars, Day Master, five elements and I Ching cast facts. The original active card set can read it for seven days. Points are charged only on completed reports.

The initial API accepts Gregorian birth or incorporation dates in `Asia/Taipei` for `person` and `company`. Avoid making up missing dates or times.

## Example · 可執行範例

This Python 3 example uses test birth data. It begins with a free quote. Enter `yes` only when you want to authorize a charge. Set `XUANJI_POINT_CARD` in your environment first.

```python
import json, os, uuid
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

api = 'https://easylifehub.net/wp-json/xuanji/v1/point-readings/'
key = str(uuid.uuid4())
reading = {'question': '適合先面談嗎？', 'birth': {'birth_date': '1990-02-04', 'birth_time': '12:00', 'gender': '女性'}}

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file, code, message, headers, new_url):
        return None

opener = build_opener(NoRedirect())

def request(path, data):
    req = Request(api + path, data=json.dumps(data).encode(), headers={
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + os.environ['XUANJI_POINT_CARD'],
        'Idempotency-Key': key,
    })
    try:
        with opener.open(req, timeout=125) as response:
            return json.load(response)
    except HTTPError as error:
        try:
            code = json.load(error).get('code', 'request_failed')
        except ValueError:
            code = 'request_failed'
        raise SystemExit(f'HTTP {error.code} {code}') from None

quote = request('quote', reading)
print(f"Price / 點數 {quote['points']}")
if input('Confirm / 確認 (yes): ') == 'yes':
    confirmed_request = dict(reading, quote=quote, confirm_charge=True)
    while True:
        try:
            response = request('submit', confirmed_request)
            print(response['operation_id'], response['status'])
            break
        except (URLError, TimeoutError):
            if input('Unknown outcome. Retry same order / 結果未確認。重試原訂單 (yes): ') != 'yes':
                print('Check the original order before making a new request. / 請先查原訂單，勿直接重跑。')
                break
```

## Errors · 錯誤處理

| Code | 中文 | English |
| --- | --- | --- |
| `invalid_card`, `disabled_card` | 檢查本機卡號及卡片狀態。 | Check the local card and its status. |
| `insufficient_points` | 餘額不足，本次不扣點。 | The card set has insufficient points. No points charged. |
| `invalid_quote`, `quote_expired` | 尚未送出可重新報價。已確認但斷線時先用原請求查進度。 | If unsubmitted, get a new quote. For an interrupted submission, check the original operation first. |
| `idempotency_conflict` | 用原卡片順序、原題目與報價重送。 | Retry with the original inputs, card order and quote. |
| `rate_limited`, `rate_limit_unavailable` | 依 `Retry-After` 等待後重試。 | Retry after the `Retry-After` interval. |
| `provider_budget_exceeded` | 目前模型預算暫停接單，本次不扣點。 | The provider budget is at its limit. No points charged. |
| `reading_not_found` | 檢查作業編號與原本的卡片。 | Verify the operation ID and original cards. |
| `reading_not_ready`, `invalid_request` | 檢查日期、時間及 50 字內的一題問題。 | Check the date, time and one question of at most 50 characters. |
| `released`, `expired` | `released` 代表已退回預留點數，`expired` 表示作業或報告逾期。查回傳的 `charged_points`。 | A released attempt returned reserved points. An expired result is past its access window or timed out. Check `charged_points`. |
| `confirmation_unavailable`, `charge_declined` | MCP 未取得付款同意，這一步不會送出付費請求。 | No interactive approval was received. MCP did not send the paid request. |
| `submission_unconfirmed` | 結果未確認，保留相同預約金鑰及報價重試。 | Outcome is unknown. Keep the same quote and idempotency key when retrying. |

See the [OpenAPI contract](../mcp/openapi.json) and the [MCP setup](../mcp/README.md).
