const RAZORPAY_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'

let scriptPromise = null

export function loadRazorpayCheckout() {
  if (typeof window !== 'undefined' && typeof window.Razorpay === 'function') {
    return Promise.resolve(window.Razorpay)
  }
  if (scriptPromise) return scriptPromise

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', () => {
        if (typeof window.Razorpay === 'function') resolve(window.Razorpay)
        else {
          scriptPromise = null
          reject(new Error('Razorpay Checkout script failed to initialize.'))
        }
      }, { once: true })
      existing.addEventListener('error', () => {
        scriptPromise = null
        reject(new Error('Unable to load Razorpay Checkout. Check your internet connection.'))
      }, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = RAZORPAY_SCRIPT_URL
    script.async = true
    script.onload = () => {
      if (typeof window.Razorpay === 'function') {
        resolve(window.Razorpay)
      } else {
        scriptPromise = null
        reject(new Error('Razorpay Checkout failed to initialize.'))
      }
    }
    script.onerror = () => {
      scriptPromise = null
      reject(new Error('Unable to load Razorpay Checkout. Check your internet connection.'))
    }
    document.head.appendChild(script)
  })

  return scriptPromise
}
