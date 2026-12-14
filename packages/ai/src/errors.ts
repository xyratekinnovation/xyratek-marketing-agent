/** The gateway would not make the call. Nothing was sent to a provider. */
export class ModelCallRefused extends Error {
  constructor(
    readonly reason:
      "personal_data_to_training_provider" | "budget_exceeded" | "unknown_model" | "provider_not_configured",
    message: string,
  ) {
    super(message);
    this.name = "ModelCallRefused";
  }
}

/** The provider failed. The call was recorded with status "error". */
export class ModelCallFailed extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ModelCallFailed";
  }
}
