// Minimal local guards for tests, so the test harness does not depend on @ariestools/sdk
// (whose current release needs zod 4, while Hardhat resolves zod 3 in this package).

export function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined
}

export function isUndefined<T>(value: T | undefined): value is undefined {
  return value === undefined
}

export function assertEx<T>(value: T | null | undefined, message = 'assertEx: value is null or undefined'): T {
  if (value === null || value === undefined) throw new Error(message)
  return value
}
