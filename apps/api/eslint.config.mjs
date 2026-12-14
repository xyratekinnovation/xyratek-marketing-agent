import base from "@xyratek/config/eslint/base";

export default [
  ...base,
  {
    // NestJS injects by constructor type, so type-only imports would break injection.
    files: ["src/**/*.ts"],
    rules: { "@typescript-eslint/consistent-type-imports": "off" },
  },
];
