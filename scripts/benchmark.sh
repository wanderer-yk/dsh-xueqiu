#!/usr/bin/env bash
# 数据获取层基准：复刻 dsh-xueqiu host 的真实请求路径（登录态/匿名播种 → 批量行情 → K线），
# 输出 README「装与不装」对照表需要的真实数字。
# 传输走 curl（与插件 fetch 失败后的 curl 兜底同款 TLS 指纹——Node fetch 会被 EdgeOne WAF 拒）。
# Cookie 来源：环境变量 XQ_COOKIE（与 CI live 步骤同约定，登录态路径）；缺省走匿名播种（插件冷启动路径）。
# 可复现：XQ_COOKIE='xq_a_token=...' bash scripts/benchmark.sh
set -u
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
JAR=$(mktemp)
STEP() { # STEP <名称> <curl 参数...>  —— 输出 {name, ms, http_code, bytes} 一行 JSON
  local name="$1"; shift
  local t0=$(date +%s%3N 2>/dev/null || python3 -c 'import time;print(int(time.time()*1000))')
  local body code ms
  local ckH=()
  [ "${XQ_COOKIE:-}" != "" ] && ckH=(-H "Cookie: $XQ_COOKIE")
  body=$(curl -sSL --compressed -A "$UA" -H 'Accept-Language: zh-CN,zh;q=0.9' \
    -H 'Referer: https://www.xueqiu.com/' "${ckH[@]}" -w '\n%{http_code} %{time_total}' "$@") || { echo "{\"name\":\"$name\",\"error\":\"curl failed\"}"; return; }
  code=$(echo "$body" | tail -1 | awk '{print $1}')
  ms=$(echo "$body" | tail -1 | awk '{print $2}' | awk '{printf "%d", $1*1000}')
  body=$(echo "$body" | sed '$d')
  local nb=$(printf %s "$body" | wc -c | tr -d ' ')
  printf '{"name":"%s","ms":%s,"http":%s,"bytes":%d}' "$name" "$ms" "$code" "$nb"
  [ "$code" != "200" ] && printf ' snippet:%s' "$(printf %s "$body" | head -c 120)"
  printf '\n'
}

echo "== dsh-xueqiu 数据获取层基准（$(date '+%F %T')）=="
if [ "${XQ_COOKIE:-}" != "" ]; then
  echo '{"name":"cookie(login)","ms":0,"http":0,"bytes":0}'
else
  echo '{"name":"seed(匿名播种)","error":"匿名链路需先取得 xq_a_token；当前网络被 EdgeOne 拦截时请提供 XQ_COOKIE"}'
  echo '（匿名播种路径见插件宿主：访问 xueqiu.com/hq 换取 token；此处不模拟，避免脚本内嵌风控对抗）'
fi
STEP 'quote 茅台(SH600519)' 'https://stock.xueqiu.com/v5/stock/quote.json?symbol=SH600519&extend=detail'
STEP 'quote 上证指数(SH000001)' 'https://stock.xueqiu.com/v5/stock/quote.json?symbol=SH000001&extend=detail'
BEGIN=$(python3 -c 'import time;print(int(time.time()*1000))')
STEP 'kline x250 (day,前复权)' "https://stock.xueqiu.com/v5/stock/chart/kline.json?symbol=SH600519&begin=${BEGIN}&period=day&type=before&count=-250&indicator=kline"
rm -f "$JAR"
echo "== 说明：agent 侧一个 xueqiu_quote / xueqiu_kline 调用 ≈ 上述一步；摘要预计算使模型无需消费 K线原始行 =="
