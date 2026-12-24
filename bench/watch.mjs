// Nothing in the runner may wait forever, or fail without saying where.
const after = (ms, act) => {
  const timer = setTimeout(act, ms)
  return () => clearTimeout(timer)
}

// Rejects with the label if `promise` takes longer than `seconds`.
export function limit(promise, label, seconds = 60) {
  let clear
  return Promise.race([promise, new Promise((_, fail) => { clear = after(seconds * 1000, () => fail(Error(`${label}: no answer in ${seconds} s`))) })]).finally(clear)
}

// A page that ends the benchmark when it complains, also in the middle of a call, or when it makes no progress.
// call(label, promise) waits for the promise; the page calls window.step(contender) as it goes.
export async function watch(page) {
  let fail, at = 'start', clear = () => {}
  const failed = new Promise((_, reject) => { fail = reject })
  failed.catch(() => {})       // it may come when nothing waits for it, then the next call reports it
  // WebKit's notice that a ResizeObserver is called a frame later. The one that times the work causes it, not a contender.
  page.on('pageerror', error => /^ResizeObserver loop completed/.test(error.message) || fail(error))
  page.on('crash', () => fail(Error('the page crashed')))
  page.on('console', message => message.type() === 'error' && fail(Error(message.text())))
  let restart = () => {}
  return {
    async steps(show) {
      await page.exposeFunction('step', contender => {
        at = contender
        restart()
        show?.(contender)
      })
    },
    async call(label, promise, seconds = 60) {
      const stuck = new Promise((_, reject) => {
        restart = () => {
          clear()
          clear = after(seconds * 1000, () => reject(Error(`no progress in ${seconds} s`)))
        }
        restart()
      })
      try {
        return await Promise.race([promise, failed, stuck])
      } catch (error) {
        throw Error(`${label}, at ${at}: ${error.message}`, { cause: error })
      } finally {
        clear()
        restart = () => {}
      }
    },
  }
}

// Closing can hang as well, and then it does not matter any more.
export const close = thing => limit(thing.close(), 'close', 10).catch(() => {})
