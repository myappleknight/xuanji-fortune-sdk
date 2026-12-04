const endpoint = 'https://easylifehub.net/wp-json/xuanji/v1/service';
const guide = 'https://easylifehub.net/xuanji-api/';
const website = 'https://easylifehub.net/xuanji_fortune/';

try {
  const response = await fetch(endpoint, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('HTTP error');

  const { name, api_version, public_reading_enabled } = await response.json();
  if (name !== '玄機命盤' || api_version !== 'v1' || typeof public_reading_enabled !== 'boolean') {
    throw new Error('Unexpected service response');
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ name, api_version, public_reading_enabled, guide_url: guide, reading_website_url: website }));
  } else {
    console.log(`${name} API ${api_version} 連線成功`);
    console.log(public_reading_enabled ? '完整解讀 API 已開放。' : '完整解讀 API 尚未開放，可先從官網體驗。');
    console.log(`使用說明 ${guide}`);
  }
} catch {
  console.error('目前無法讀取玄機 API，請稍後再試。');
  process.exitCode = 1;
}
