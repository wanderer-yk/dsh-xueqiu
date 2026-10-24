// qa/scheduler.mjs — 调度闸单测（假时钟注入，确定性、毫秒级跑完）。
// makeScheduler(timeoutFn) 的 timeoutFn 接缝使全部定时行为可离线驱动：
// 覆盖并发上限 2、最小间隔 100ms、看门狗「报错不放槽」的并发不变式
// （v1.25.1 修复：旧实现超时即释放槽位，判死的 curl 仍在飞，瞬时并发突破
// 上限且 shell 挂死时形成孤儿风暴）、结算后的单次释放。
import { makeScheduler } from '../src/host/scheduler.js'

let pass = 0, fail = 0
function ok(cond, name) { if (cond) { pass++; console.log('  ✅ ' + name) } else { fail++; console.log('  ❌ ' + name) } }

// 假时钟：timeoutFn 登记到手动推进的时间轴；返回取消函数（对齐 ctx.timeout 契约）
function fakeClock() {
  let now = 0
  const timers = []
  return {
    timeoutFn(fn, ms) {
      const t = { at: now + ms, fn, done: false }
      timers.push(t)
      return function () { t.done = true }
    },
    advance(dt) {
      now += dt
      for (let i = 0; i < timers.length; i++) {
        const t = timers[i]
        if (!t.done && t.at <= now) { t.done = true; t.fn() }
      }
    },
    now: function () { return now },
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

console.log('== S1 并发上限与最小间隔 ==')
{
  const ck = fakeClock()
  const sched = makeScheduler(ck.timeoutFn)
  const events = []
  const resolvers = {}
  const mk = (id) => function () {
    return new Promise(function (res) { events.push('start' + id); resolvers[id] = function () { res(id) } })
  }
  const pA = sched.gate(mk('A'))
  const pB = sched.gate(mk('B'))
  const pC = sched.gate(mk('C'))
  await tick()
  ok(events.join() === 'startA', '首个请求立即启动 [' + events.join() + ']')
  ck.advance(100); await tick()
  ok(events.join() === 'startA,startB', '最小间隔 100ms 后第二个启动 [' + events.join() + ']')
  ok(sched.stats().running === 2 && sched.stats().waiters === 1, '并发钳在 2、第三个排队 (running=' + sched.stats().running + ', waiters=' + sched.stats().waiters + ')')
  resolvers.A(); await tick()
  ok(events.indexOf('startC') === -1, 'A 结算释放后才放行 C（槽位由 finally 单次释放）')
  ck.advance(100); await tick()
  ok(events.join() === 'startA,startB,startC', '释放后排队者启动 [' + events.join() + ']')
  resolvers.B(); await tick()
  resolvers.C(); await tick()
  const vals = await Promise.all([pA, pB, pC])
  ok(vals.join() === 'A,B,C', '三个请求全部正常结算')
  ok(sched.stats().running === 0 && sched.stats().waiters === 0, '全部结算后 running=0（无重复释放）')
}

console.log('== S2 看门狗并发不变式（v1.25.1 修复回归）==')
{
  const ck = fakeClock()
  const sched = makeScheduler(ck.timeoutFn)
  const events = []
  const resolvers = {}
  const hang = (id) => function () {
    return new Promise(function (res) { events.push('start' + id); resolvers[id] = function () { res(id) } })
  }
  const pA = sched.gate(hang('A'))   // 挂死（结算由测试手动控制）
  const pB = sched.gate(hang('B'))
  const pC = sched.gate(hang('C'))   // 排队（并发 2 满）
  ck.advance(100); await tick()
  ok(events.join() === 'startA,startB' && sched.stats().waiters === 1, '两槽占满、C 排队 [' + events.join() + ']')
  // 30s 看门狗触发：两个执行中的 waiter 都被报错，但 C 必须仍被钳制在队列里。
  // 先挂拒绝处理器再推进时钟——advance 同步触发 reject，若 await 让微任务先排空，
  // 无处理器的拒绝会被 Node 默认 unhandled-rejections=throw 当场崩掉测试进程
  const rejAp = pA.then(() => null, (e) => e)
  const rejBp = pB.then(() => null, (e) => e)
  ck.advance(30000); await tick()
  const rejA = await rejAp
  const rejB = await rejBp
  ok(rejA instanceof Error && /\[timeout\]/.test(rejA.message), 'A 收到 [timeout] 拒绝')
  ok(rejB instanceof Error && /\[timeout\]/.test(rejB.message), 'B 收到 [timeout] 拒绝')
  ok(events.indexOf('startC') === -1, 'C 未被放行（修复前超时释放槽位会立即启动 C——并发不变式被突破）')
  ok(sched.stats().running === 2, '挂起请求诚实占槽 (running=' + sched.stats().running + '，修复前虚假归 0)')
  // 挂死的 A 真正结算后：槽位释放，C 才启动
  resolvers.A(); await tick()
  ck.advance(100); await tick()
  ok(events.join() === 'startA,startB,startC', '挂起请求结算后 C 正常启动 [' + events.join() + ']')
  resolvers.C(); await tick()
  resolvers.B(); await tick()
  ok(sched.stats().running === 0, '全部结算后槽位归零、无重复扣减 (running=' + sched.stats().running + ')')
}

console.log('== S3 正常结算取消看门狗 ==')
{
  const ck = fakeClock()
  const sched = makeScheduler(ck.timeoutFn)
  let resolveFn
  const p = sched.gate(function () { return new Promise(function (res) { resolveFn = res }) })
  await tick()
  resolveFn('ok'); await tick()
  const v = await p
  ok(v === 'ok', 'fn 先于看门狗结算：正常返回不报超时')
  ck.advance(60000); await tick()   // 推过看门狗时刻：已取消不得再触发
  ok(sched.stats().running === 0, '看门狗已随结算取消（推进 60s 无副作用）')
}

console.log('\n' + (fail === 0 ? '✅' : '❌') + ` scheduler: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
