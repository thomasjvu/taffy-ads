/**
 * Public serve/click never need cookies. Cross-origin absolute baseUrls
 * must omit credentials so CORS without Access-Control-Allow-Credentials works.
 */
export function adsFetchInit(baseUrl: string, init?: RequestInit): RequestInit {
  const absolute = /^https?:\/\//i.test(baseUrl)
  return {
    ...init,
    credentials: absolute ? 'omit' : 'include',
  }
}
