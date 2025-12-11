import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // Add ignores to replace .eslintignore file
    ignores: [
      // Build artifacts
      ".next/**",
      "out/**",
      "build/**",
      // Generated files
      "src/generated/**",
      // Node modules
      "node_modules/**",
      // Cache
      ".eslintcache",
      ".cache/**"
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      // Enforce max file size according to Frontend Playbook
      "max-lines": ["error", {
        "max": 2100,
        "skipBlankLines": true,
        "skipComments": true
      }],
      // Prevent deep imports from generated code
      "no-restricted-imports": [
        "error",
        {
          "paths": [],
          "patterns": [
            {
              "group": ["../generated/*", "../../generated/*"],
              "message": "Import from '@/generated' instead of deep imports."
            }
          ]
        }
      ]
    },


  },
];

export default eslintConfig;
