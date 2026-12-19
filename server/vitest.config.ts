import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["dist/**", "node_modules/**"],
    fileParallelism: false,
    hookTimeout: 120000,
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-jwt-secret",
      PAYMONGO_MOCK: "true",
      OTP_LOG_CODE: "true",
      DOCUMENT_ENCRYPTION_KEY: "test-document-key",
      GMAIL_USER: "",
      GMAIL_APP_PASSWORD: "",
      BREVO_API_KEY: "",
      BREVO_SENDER_EMAIL: "",
      CLIENT_ORIGIN: "http://localhost:5173",
    },
  },
});
