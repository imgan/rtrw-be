export class HttpError extends Error {
  constructor(status, message, details, reason) {
    super(message);
    this.status = status;
    this.details = details;
    this.reason = reason; // kode tetap untuk ditangani frontend, mis. MUST_CHANGE_CREDENTIAL
  }
}
