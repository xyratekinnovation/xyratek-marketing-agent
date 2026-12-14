import next from "@xyratek/config/eslint/next";

export default [
  ...next,
  {
    // The preview build script runs in Node only.
    files: ["preview/build.mjs"],
    rules: { "no-console": "off" },
  },
];
