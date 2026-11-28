// Refusals that are not transitions: an unknown token, a body that names the wrong session.
// The routes map `code` to the contract's error shape.
export class WorkflowError extends Error {
  readonly code: "not_found" | "refused" | "invalid_body";
  constructor(code: "not_found" | "refused" | "invalid_body", message: string) {
    super(message);
    this.name = "WorkflowError";
    this.code = code;
  }
}
