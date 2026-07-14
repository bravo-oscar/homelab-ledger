// Errors carrying an HTTP status. The global error handler in server.ts maps
// anything else to a sanitized 500, so route-level validation and missing-row
// checks must throw these to reach the client with the right code and message.
export class HttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export function badRequest(message: string) {
  return new HttpError(400, message);
}

export function notFound(what: string) {
  return new HttpError(404, `${what} not found`);
}

export function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw badRequest(`${field} is required`);
  }
  return value.trim();
}
