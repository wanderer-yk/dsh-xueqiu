#!/usr/bin/env bash
# 数据获取层基准：复刻 dsh-xueqiu host 的真实请求路径（登录态 → 单标的行情 → K线），
# 输出 README「装与不装」对照表需要的真实数字。
# 传输走 curl（与插件 fetch 失败后的 curl 兜底同款 TLS 指纹——Node fetch 会被 EdgeOne WAF 拒）。
# Cookie 来源：环境变量 XQ_COOKIE（与 CI live 步骤同约定）。**必须提供**：匿名播种不在此脚本
# 模拟（播种属风控对抗链路，内嵌脚本会随上游策略漂移而腐烂；插件宿主内已实现自愈）。
# 可复现：XQ_COOKIE='xq_a_token=...' bash scripts/benchmark.sh
set -u
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

STEP() { # STEP <名称> <url...> —— 输出一行 JSON（非 200 时 snippet 收在对象内，保持可解析）
  local name="$1"; shift
  local body code ms nb snippet
  local ckH=(-H "Cookie: $XQ_COOKIE")
  if ! body=$(curl -sSL --compressed -A "$UA" -H 'Accept-Language: zh-CN,zh;q=0.9' \
    -H 'Referer: https://www.xueqiu.com/' "${ckH[@]}" -w '\n%{http_code} %{time_total}' "$@"); then
    printf '{"name":"%s","error":"curl failed"}\n' "$name"; return
  fi
  code=$(printf %s "$body" | tail -n1 | awk '{print $1}')
  ms=$(printf %s "$body" | tail -n1 | awk '{printf "%d", $2*1000}')
  body=$(printf %s "$body" | sed '$d')
  nb=$(printf %s "$body" | wc -c | tr -d ' ')
  snippet=''
  if [ "$code" != "200" ]; then
    snippet=$(printf %s "$body" | head -c 120 | tr -d '"')
    printf '{"name":"%s","ms":%s,"http":%s,"bytes":%d,"snippet":"%s"}\n' "$name" "$ms" "$code" "$nb" "$snippet"
  else
    printf '{"name":"%s","ms":%s,"http":%s,"bytes":%d}\n' "$name" "$ms" "$code" "$nb"
  fi
}

echo "== dsh-xueqiu 数据获取层基准（$(date '+%F %T')）=="
if [ "${XQ_COOKIE:-}" = "" ]; then
  echo '需要 XQ_COOKIE（如 xq_a_token=...；与面板登录/CI live 同约定）。'
  echo '匿名播种不在此脚本模拟——该链路属风控对抗，会随上游策略漂移；本机 IP 被拦截时（2026-12-23 实测）脚本无法取数，与 README 对照表的"未装插件不可达"结论一致。'
  exit 2
fi
echo '{"name":"cookie(login)","via":"XQ_COOKIE"}'
STEP 'quote 茅台(SH600519)' 'https://stock.xueqiu.com/v5/stock/quote.json?symbol=SH600519&extend=detail'
STEP 'quote 上证指数(SH000001)' 'https://stock.xueqiu.com/v5/stock/quote.json?symbol=SH000001&extend=detail'
BEGIN=$(python3 -c 'import time;print(int(time.time()*1000))')
STEP 'kline x250 (day,前复权)' "https://stock.xueqiu.com/v5/stock/chart/kline.json?symbol=SH600519&begin=${BEGIN}&period=day&type=before&count=-250&indicator=kline"
echo '== 说明：agent 侧一个 xueqiu_quote / xueqiu_kline 调用 ≈ 上述一步；摘要预计算使模型无需消费 K线原始行（README 表中 ~300B 为估算值）=='
