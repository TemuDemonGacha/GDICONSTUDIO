// Typed failure reasons so the UI can say what actually went wrong.
export const FailureKind = Object.freeze({
  NOT_FOUND: 'not-found',            // HTTP 404/403/410
  HTTP: 'http-error',                // other non-2xx
  CORS: 'cors-blocked',              // server reachable, browser refused to expose response
  NETWORK: 'network',                // unreachable / offline / DNS
  OFFLINE: 'offline',
  TIMEOUT: 'timeout',
  MIXED_CONTENT: 'mixed-content',    // http:// source from an https:// page
  INVALID: 'invalid-file',           // body is not a PNG / plist
  MISMATCH: 'size-mismatch',         // PNG size differs from plist metadata (wrong resolution/version)
  SKIPPED: 'skipped',                // source cannot serve this request (see detail)
  NEG_CACHED: 'recently-failed',     // failed recently; not retried yet
});

export class AssetError extends Error {
  constructor(message, attempts = []) {
    super(message);
    this.name = 'AssetError';
    this.attempts = attempts;        // [{sourceId, url, kind, detail}]
  }
}
