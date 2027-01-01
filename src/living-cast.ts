export interface LivingCastSettings {
  connectionId: string
  useCustomLivingCastUrl: boolean
  customLivingCastUrl: string
}

const loopback = ['localhost', '127.0.0.1', '[::1]']

// Match SCE's allowed browser origins. These strings only identify assignments
// in the current chat. QuickGen never uses them as network destinations.
export function livingCastOrigin(input: string): string | undefined {
  try {
    const value = input.trim()
    if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value)) return
    const url = new URL(value)
    const host = url.hostname
    const lan = /^\d+\.\d+\.\d+\.\d+$/.test(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    if (loopback.includes(host) || lan) return url.origin
  } catch { /* Incomplete or invalid URL. */ }
}

export function livingCastSettings(raw: unknown): LivingCastSettings | undefined {
  const { connectionId, useCustomLivingCastUrl, customLivingCastUrl } = (raw ?? {}) as Partial<LivingCastSettings>
  if (typeof connectionId !== 'string' || !connectionId || typeof useCustomLivingCastUrl !== 'boolean' ||
      typeof customLivingCastUrl !== 'string') return
  const origin = livingCastOrigin(customLivingCastUrl)
  if (!origin && (useCustomLivingCastUrl || customLivingCastUrl)) return
  return { connectionId, useCustomLivingCastUrl, customLivingCastUrl: origin ?? '' }
}

export function portraitOrigins(origin: string | undefined, settings?: LivingCastSettings): string[] {
  if (settings?.useCustomLivingCastUrl) return [settings.customLivingCastUrl]
  if (!origin) return []
  const url = new URL(origin)
  if (!loopback.includes(url.hostname)) return [origin]
  // Only change the host. Keep the exact protocol and port.
  return [origin, ...loopback.filter(host => host !== url.hostname).map(host =>
    url.protocol + '//' + host + (url.port ? ':' + url.port : ''))]
}
