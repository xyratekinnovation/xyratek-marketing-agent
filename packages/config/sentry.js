// Removes personal data from Sentry error reports before they leave our servers or the browser.
// Every app passes this as Sentry's beforeSend (and beforeSendTransaction) hook.

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;
const SECRET_HEADER = /authorization|cookie|token|api-key|apikey|secret/i;

/** @param {unknown} text */
function redact(text) {
  return typeof text === "string" ? text.replace(EMAIL, "[email]").replace(PHONE, "[phone]") : text;
}

/**
 * @template {Record<string, any>} E
 * @param {E} event
 * @returns {E}
 */
export function scrubEvent(event) {
  // Keep only an opaque user id, never email, name or IP address.
  if (event.user) event.user = event.user.id ? { id: String(event.user.id) } : undefined;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    if (event.request.query_string) event.request.query_string = "[removed]";
    for (const key of Object.keys(event.request.headers ?? {})) {
      if (SECRET_HEADER.test(key)) delete event.request.headers[key];
    }
  }
  if (event.message) event.message = redact(event.message);
  for (const ex of event.exception?.values ?? []) ex.value = redact(ex.value);
  for (const crumb of event.breadcrumbs ?? []) {
    crumb.message = redact(crumb.message);
    // Breadcrumb data can hold URLs with queries and request bodies.
    delete crumb.data;
  }
  return event;
}

/**
 * What the Sentry SDKs may collect: no user details, cookies, bodies, query strings or database
 * query values; only a few harmless request headers.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent", "content-type", "x-request-id"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  genAI: { inputs: false, outputs: false },
};
