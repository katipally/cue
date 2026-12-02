export class LlmError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = new.target.name
  }
}
export class AuthError extends LlmError {}
export class RateLimitError extends LlmError {
  constructor(message: string, readonly retryAfterMs?: number) {
    super(message, 429)
  }
}
export class NetworkError extends LlmError {}
export class CorsError extends LlmError {}
export class ApiError extends LlmError {}
export class TimeoutError extends LlmError {}
