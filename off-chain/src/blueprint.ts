// Access to the CIP-57 blueprint bundled at build time from ../blueprint/plutus.json
// (see scripts/bundle-blueprint.mjs). The blueprint is the only seam between the
// on-chain and off-chain components.
import { bundledBlueprint } from "./blueprint.generated.js";

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/** Compiled code of the validator whose title ends with `suffix`, e.g. "praetor.spend". */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const v = blueprint.validators.find((x) => x.title === suffix || x.title.endsWith(`.${suffix}`));
  if (!v) {
    const known = blueprint.validators.map((x) => x.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return v.compiledCode;
}

/** The unparameterised `praetor` validator from the bundled blueprint. */
export function praetorCode(): string {
  if (bundledBlueprint === null) {
    throw new Error("No blueprint bundled: run the on-chain `just build`, then the off-chain build.");
  }
  return findValidator(bundledBlueprint as Blueprint, "praetor.spend");
}
