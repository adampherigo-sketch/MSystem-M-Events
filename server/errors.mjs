export class DomainError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  constructor(message, details = []) {
    super('VALIDATION_ERROR', message);
    this.details = details;
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Event not found.') {
    super('EVENT_NOT_FOUND', message);
  }
}

export class StorageError extends DomainError {
  constructor(message = 'Development storage is unavailable.') {
    super('STORAGE_ERROR', message);
  }
}
