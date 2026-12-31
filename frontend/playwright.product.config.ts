import { defineConfig } from '@playwright/test';
import base from './playwright.config';
// A fresh distributed namespace keeps independent registration and refresh budgets intact.
export default defineConfig({ ...base, testMatch: '**/product.flow.ts' });
