/** Runs a console action with the shared busy, error and success handling. */
export type Run = (action: () => Promise<string>, fallback: string) => Promise<void>
