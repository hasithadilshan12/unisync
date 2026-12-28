import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // The app deliberately resets dialog/form state and toggles loading flags
      // inside effects when props or query parameters change (e.g. reopening an
      // edit dialog, switching terms). Those cascading renders are bounded and
      // intentional, so the React Compiler advisory rule is disabled.
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
