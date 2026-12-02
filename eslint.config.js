import js from '@eslint/js';
import tsPlugin from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tsPlugin.config(
  {
    ignores: ['dist', 'node_modules', '**/*.mjs'],
  },
  js.configs.recommended,
  ...tsPlugin.configs.recommended,
  {
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
  }
);

