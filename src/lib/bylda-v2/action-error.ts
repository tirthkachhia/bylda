/** Distinguish a confirmed failure from a request whose server outcome is unknown. */
export class ActionOutcomeError extends Error {
  constructor(
    public readonly outcome: "failed" | "uncertain",
    message: string,
  ) {
    super(message);
  }
}
