#!/usr/bin/env node
// probe-sentinel.mjs — 播种探针哨兵（CI seed-probe job 专用，2026-12-15）。
// 背景：qa/probe-seed.mjs 恒 exit 0（信息性探针），GitHub 出口 IP 被雪球拦截时
// e2e 数据类测试恒 skip——若无跨天状态跟踪，"播种路径持续不可用"不会触发任何可见信号。
// 机制：状态存 ci-state 分支的 probe-state.json（不污染 main）；连续 ≥5 天无可用播种
// 路径自动开 issue，恢复后自动关闭并留言。
// 依赖 env：GITHUB_TOKEN（contents:write + issues:write）、GITHUB_REPOSITORY、
//           PROBE_OK（true/false，由 workflow 在探针输出里 grep '✅ 可播种' 得出）。
const token = process.env.GH_TOKEN
const repo = process.env.GITHUB_REPOSITORY
const ok = process.env.PROBE_OK === 'true'
const BRANCH = 'ci-state'
const STATE_PATH = 'probe-state.json'
const ISSUE_TITLE_PREFIX = '[ci-sentinel] 播种探针连续失败'
const STREAK_LIMIT = 5
const API = 'https://api.github.com'

if (!token || !repo) { console.error('缺少 GH_TOKEN / GITHUB_REPOSITORY'); process.exit(1) }

async function gh(path, opts = {}) {
  const r = await fetch(API + path, Object.assign({
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'dsh-xueqiu-probe-sentinel',
    },
  }, opts))
  const text = await r.text()
  let body = null
  try { body = JSON.parse(text) } catch (e) { /* 空响应 */ }
  return { status: r.status, body }
}

async function main() {
  const today = new Date().toISOString().slice(0, 10)

  // 1. 读默认分支 sha（建 ci-state 用）
  const repoInfo = await gh('/repos/' + repo)
  if (repoInfo.status !== 200) { console.error('读仓库失败: ' + repoInfo.status); process.exit(1) }
  const defaultSha = repoInfo.body.default_branch && (await gh('/repos/' + repo + '/git/ref/heads/' + repoInfo.body.default_branch)).body.object.sha

  // 2. 确保 ci-state 分支存在
  let ref = await gh('/repos/' + repo + '/git/ref/heads/' + BRANCH)
  if (ref.status === 404) {
    const created = await gh('/repos/' + repo + '/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + BRANCH, sha: defaultSha }) })
    if (created.status >= 300) { console.error('创建 ci-state 分支失败: ' + JSON.stringify(created.body).slice(0, 200)); process.exit(1) }
    console.log('已创建 ci-state 分支')
  }

  // 3. 读旧状态（无文件/损坏 → 零起点）
  let prev = { streak: 0, lastDate: '', lastOk: null }
  const content = await gh('/repos/' + repo + '/contents/' + STATE_PATH + '?ref=' + BRANCH)
  if (content.status === 200) {
    try { prev = Object.assign(prev, JSON.parse(Buffer.from(content.body.content, 'base64').toString('utf8'))) } catch (e) { /* 损坏重置 */ }
  }
  if (prev.lastDate === today) { console.log('今日状态已记录（重跑跳过）：streak=' + prev.streak); return }

  // 4. 推进 streak
  const streak = ok ? 0 : (prev.streak || 0) + 1
  const next = { streak: streak, lastDate: today, lastOk: ok }
  const put = await gh('/repos/' + repo + '/contents/' + STATE_PATH, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'ci: probe state ' + today + ' ok=' + ok + ' streak=' + streak,
      content: Buffer.from(JSON.stringify(next, null, 2)).toString('base64'),
      branch: BRANCH,
      sha: content.status === 200 ? content.body.sha : undefined,
    }),
  })
  if (put.status >= 300) { console.error('写状态失败: ' + JSON.stringify(put.body).slice(0, 200)); process.exit(1) }
  console.log('状态已更新：ok=' + ok + ' streak=' + streak)

  // 5. 找现有哨兵 issue（open，标题前缀匹配）
  const issues = await gh('/repos/' + repo + '/issues?state=open&per_page=50')
  const openList = (issues.body || []).filter((i) => !i.pull_request && i.title.startsWith(ISSUE_TITLE_PREFIX))
  const existing = openList[0] || null

  // 6. 阈值开 issue / 恢复关闭
  if (!ok && streak >= STREAK_LIMIT && !existing) {
    const created = await gh('/repos/' + repo + '/issues', {
      method: 'POST',
      body: JSON.stringify({
        title: ISSUE_TITLE_PREFIX + streak + ' 天（' + today + '）',
        labels: ['ci-sentinel'],
        body: 'seed-probe 每日探针已连续 ' + streak + ' 天（自 ' + prev.lastDate + ' 起）在 GitHub 出口 IP 上拿不到 xq_a_token。\n\n' +
          '影响：e2e 数据类测试持续 skip（CI 对数据渲染失去验证能力）；插件匿名播种在 GitHub IP 不可用属已知情况，但若本地/用户网络也出现同款失败则需扩 seedUrls 候选。\n\n' +
          '处理：跑 `node qa/probe-seed.mjs`（本地网络）核实用途；扩容候选前先按 AGENTS/qa 注释实测。恢复后本 issue 由哨兵自动关闭。',
      }),
    })
    console.log('已开哨兵 issue #' + (created.body && created.body.number))
  } else if (ok && prev.lastOk === false && prev.streak >= STREAK_LIMIT && existing) {
    await gh('/repos/' + repo + '/issues/' + existing.number + '/comments', {
      method: 'POST',
      body: JSON.stringify({ body: '播种路径已恢复（' + today + ' 探针拿到 xq_a_token），哨兵自动关闭。' }),
    })
    await gh('/repos/' + repo + '/issues/' + existing.number, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) })
    console.log('播种恢复：已关闭哨兵 issue #' + existing.number)
  } else {
    console.log(existing ? '哨兵 issue 已存在 #' + existing.number + '（streak=' + streak + '）' : '未达阈值或无待办')
  }
}

main().catch(function (e) { console.error('sentinel 异常: ' + (e && e.stack || e)); process.exit(1) })
