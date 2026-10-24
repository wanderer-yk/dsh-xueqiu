// src/client/ui-store.js — 共享 UI 状态仓库工厂（open/tab/badgePos/dockH + 订阅通知）。
// persist() 为防抖落盘；水合前用户已交互过的字段不做回滚。qa 直接 import 直测。

// 共享 UI 状态仓库工厂：persist() 为防抖落盘。水合前用户已交互过的字段不做回滚
// （页面刚加载就点开面板/切标签，不被迟到的旧持久化打回）。
export function makeUiStore(persist) {
  const ui = {
    open: false, tab: 'market', badgePos: null, badgeW: null, dockH: null, hydrated: false,
    _fns: [],
    subscribe: function (fn) {
      this._fns.push(fn)
      const self = this
      return function () {
        const i = self._fns.indexOf(fn)
        if (i !== -1) self._fns.splice(i, 1)
      }
    },
    notify: function () {
      const fns = this._fns.slice()
      for (let i = 0; i < fns.length; i++) { try { fns[i]() } catch (e) { /* ignore */ } }
    },
    set: function (patch) {
      let ch = false
      for (const k in patch) {
        if (this[k] !== patch[k]) { this[k] = patch[k]; ch = true }
        if (k === 'open') this.openTouched = true
        if (k === 'tab') this.tabTouched = true
      }
      if (ch) {
        this.notify()
        // 打开面板的 set 发生在面板组件订阅建立之前（订阅在挂载后才生效）——
        // 若无人续触发 ui.set，open=true 永远不落盘，刷新后面板关着。open 翻转直接触发落盘。
        if ('open' in patch) { try { persist() } catch (e) { /* 初始化前忽略 */ } }
      }
    }
  }
  return ui
}
