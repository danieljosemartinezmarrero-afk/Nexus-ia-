import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const rec = firebaseRulesPlugin.configs['flat/recommended'];

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', '*.ts', '*.js', '*.mjs'],
  },
  ...(Array.isArray(rec) ? rec : [rec]),
];
